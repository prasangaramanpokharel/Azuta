import fs from "node:fs/promises";
import pixelmatch from "pixelmatch";
import sharp from "sharp";
import { ssim as computeSsim } from "ssim.js";
import type { VisualCompareConfig } from "../contracts/schemas/common.schema.js";
import type { VisualComparisonResult } from "../contracts/schemas/manifest.schema.js";
import { extractDiffRegions } from "./diff.js";
import {
  buildIgnoreMask,
  neutralizeMaskedPixelsForSsim,
  tintMaskedRegionsInDiff,
} from "./masks.js";

export type ImageSource = Buffer | string;

export interface CompareVisualOutput {
  result: VisualComparisonResult;
  diffPngBuffer: Buffer | null;
}

async function loadRawRgba(source: ImageSource): Promise<{
  data: Uint8Array;
  width: number;
  height: number;
  rawBuffer: Buffer;
}> {
  const inputBuf = typeof source === "string" ? await fs.readFile(source) : source;
  const { data, info } = await sharp(inputBuf)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  return {
    data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
    width: info.width,
    height: info.height,
    rawBuffer: inputBuf,
  };
}

async function padImageToDimensions(
  buf: Buffer,
  targetWidth: number,
  targetHeight: number,
): Promise<Uint8Array> {
  const { data } = await sharp(buf)
    .ensureAlpha()
    .extend({
      top: 0,
      left: 0,
      right: Math.max(0, targetWidth - ((await sharp(buf).metadata()).width ?? 0)),
      bottom: Math.max(0, targetHeight - ((await sharp(buf).metadata()).height ?? 0)),
      background: { r: 255, g: 255, b: 255, alpha: 1 },
    })
    .raw()
    .toBuffer({ resolveWithObject: true });

  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

/**
 * Performs deterministic pixelmatch + SSIM visual regression comparison with ignore masks
 * and connected-region clustering.
 */
export async function compareImages(
  baselineSource: ImageSource,
  currentSource: ImageSource,
  config: VisualCompareConfig,
  labels: { baselinePath: string; currentPath: string; diffImagePath?: string | null },
): Promise<CompareVisualOutput> {
  const base = await loadRawRgba(baselineSource);
  const curr = await loadRawRgba(currentSource);

  const dimsMatched = base.width === curr.width && base.height === curr.height;
  if (!dimsMatched && config.dimensionMismatchPolicy === "strict") {
    return {
      diffPngBuffer: null,
      result: {
        passed: false,
        baselinePath: labels.baselinePath,
        currentPath: labels.currentPath,
        diffImagePath: null,
        dimensions: {
          baselineWidth: base.width,
          baselineHeight: base.height,
          currentWidth: curr.width,
          currentHeight: curr.height,
          matched: false,
        },
        totalPixels: base.width * base.height,
        diffPixels: base.width * base.height,
        diffPercent: 100,
        ssim: 0,
        appliedMasks: [],
        regions: [],
        thresholds: {
          maxDiffPercent: config.maxDiffPercent,
          minSsim: config.minSsim,
          maxDiffPixels: config.maxDiffPixels ?? null,
        },
        reason: `Dimension mismatch: baseline is ${base.width}x${base.height}, current is ${curr.width}x${curr.height}`,
      },
    };
  }

  const width = Math.max(base.width, curr.width);
  const height = Math.max(base.height, curr.height);

  const img1 = dimsMatched ? base.data : await padImageToDimensions(base.rawBuffer, width, height);
  const img2 = dimsMatched ? curr.data : await padImageToDimensions(curr.rawBuffer, width, height);

  const { mask, appliedMasks } = buildIgnoreMask(width, height, config.masks);

  // 1. Highlighted diff output overlaid on dimmed baseline
  const diffVisualOut = new Uint8Array(width * height * 4);
  const diffPixels = pixelmatch(img1, img2, diffVisualOut, width, height, {
    threshold: config.pixelmatchThreshold,
    includeAA: false,
    alpha: 0.2,
    diffColor: [255, 0, 128],
    diffColorAlt: [0, 200, 255],
    ...(appliedMasks.length > 0 ? { ignoreMask: mask } : {}),
  });

  // 2. Clean diffMask for exact region bounding-box extraction
  const diffMaskOnly = new Uint8Array(width * height * 4);
  if (diffPixels > 0) {
    pixelmatch(img1, img2, diffMaskOnly, width, height, {
      threshold: config.pixelmatchThreshold,
      includeAA: false,
      diffMask: true,
      ...(appliedMasks.length > 0 ? { ignoreMask: mask } : {}),
    });
  }

  if (appliedMasks.length > 0) {
    tintMaskedRegionsInDiff(diffVisualOut, mask);
  }

  // 3. Structural Similarity (SSIM) — full-res up to 8MP, fast proportional downsample above 8MP
  const ssimBuffers =
    appliedMasks.length > 0
      ? neutralizeMaskedPixelsForSsim(img1, img2, mask)
      : { a: new Uint8ClampedArray(img1), b: new Uint8ClampedArray(img2) };

  const rawMssim = await computeScalableSsim(ssimBuffers.a, ssimBuffers.b, width, height);
  const ssimScore = Number(Math.max(0, Math.min(1, rawMssim)).toFixed(6));

  const totalPixels = Math.max(1, width * height);
  const diffPercent = Number(((diffPixels / totalPixels) * 100).toFixed(4));
  const regions = diffPixels > 0 ? extractDiffRegions(diffMaskOnly, width, height) : [];

  const diffPngBuffer = await sharp(Buffer.from(diffVisualOut), {
    raw: { width, height, channels: 4 },
  })
    .png()
    .toBuffer();

  const passed =
    diffPercent <= config.maxDiffPercent &&
    ssimScore >= config.minSsim &&
    (config.maxDiffPixels === undefined || diffPixels <= config.maxDiffPixels);

  return {
    diffPngBuffer,
    result: {
      passed,
      baselinePath: labels.baselinePath,
      currentPath: labels.currentPath,
      diffImagePath: labels.diffImagePath ?? null,
      dimensions: {
        baselineWidth: base.width,
        baselineHeight: base.height,
        currentWidth: curr.width,
        currentHeight: curr.height,
        matched: dimsMatched,
      },
      totalPixels,
      diffPixels,
      diffPercent,
      ssim: ssimScore,
      appliedMasks,
      regions,
      thresholds: {
        maxDiffPercent: config.maxDiffPercent,
        minSsim: config.minSsim,
        maxDiffPixels: config.maxDiffPixels ?? null,
      },
      ...(!passed
        ? {
            reason: `Visual diff exceeded thresholds (diffPercent=${diffPercent}%, diffPixels=${diffPixels}, ssim=${ssimScore})`,
          }
        : {}),
    },
  };
}

const MAX_FULLRES_SSIM_PIXELS = 8_000_000;
const TARGET_DOWNSAMPLED_SSIM_PIXELS = 2_000_000;

async function computeScalableSsim(
  a: Uint8ClampedArray,
  b: Uint8ClampedArray,
  width: number,
  height: number,
): Promise<number> {
  const totalPixels = width * height;
  if (totalPixels <= MAX_FULLRES_SSIM_PIXELS) {
    return computeSsim({ data: a, width, height }, { data: b, width, height }).mssim;
  }

  // Pixelmatch still checks 100% of full-resolution pixels; downsample proportionally for fast SSIM
  const scale = Math.sqrt(TARGET_DOWNSAMPLED_SSIM_PIXELS / totalPixels);
  const targetWidth = Math.max(32, Math.round(width * scale));
  const targetHeight = Math.max(32, Math.round(height * scale));

  const [resA, resB] = await Promise.all([
    sharp(Buffer.from(a.buffer, a.byteOffset, a.byteLength), {
      raw: { width, height, channels: 4 },
    })
      .resize(targetWidth, targetHeight, { fit: "fill" })
      .raw()
      .toBuffer({ resolveWithObject: true }),
    sharp(Buffer.from(b.buffer, b.byteOffset, b.byteLength), {
      raw: { width, height, channels: 4 },
    })
      .resize(targetWidth, targetHeight, { fit: "fill" })
      .raw()
      .toBuffer({ resolveWithObject: true }),
  ]);

  return computeSsim(
    {
      data: new Uint8ClampedArray(resA.data.buffer, resA.data.byteOffset, resA.data.byteLength),
      width: resA.info.width,
      height: resA.info.height,
    },
    {
      data: new Uint8ClampedArray(resB.data.buffer, resB.data.byteOffset, resB.data.byteLength),
      width: resB.info.width,
      height: resB.info.height,
    },
  ).mssim;
}
