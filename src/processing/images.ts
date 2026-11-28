import sharp from "sharp";
import { WebIntelError } from "../contracts/errors.js";
import type { ImageFormat } from "../contracts/schemas/common.schema.js";

export const MAX_WEBP_DIMENSION = 16_383;

export interface EncodeImageOptions {
  format: ImageFormat;
  quality: number;
  omitBackground?: boolean | undefined;
}

export interface TileInput {
  buffer: Buffer;
  top: number;
  left: number;
}

export interface OptimizedCopyResult {
  buffer: Buffer;
  mimeType: string;
  ext: "webp" | "jpg";
  warning?: string | undefined;
}

/**
 * Encodes a PNG screenshot buffer into the requested target format respecting alpha/lossy
 * and codec dimension limits.
 */
export async function encodeImageBuffer(
  pngBuffer: Buffer,
  options: EncodeImageOptions,
): Promise<{ buffer: Buffer; mimeType: string }> {
  const pipeline = sharp(pngBuffer);

  switch (options.format) {
    case "png": {
      if (options.quality === 100) {
        return { buffer: pngBuffer, mimeType: "image/png" };
      }
      const out = await pipeline.png({ compressionLevel: 9 }).toBuffer();
      return { buffer: out, mimeType: "image/png" };
    }
    case "jpeg": {
      // JPEG does not support alpha transparency; flatten cleanly onto white
      const out = await pipeline
        .flatten({ background: "#ffffff" })
        .jpeg({ quality: options.quality, mozjpeg: true })
        .toBuffer();
      return { buffer: out, mimeType: "image/jpeg" };
    }
    case "webp": {
      const meta = await pipeline.metadata();
      const w = meta.width ?? 0;
      const h = meta.height ?? 0;
      if (w > MAX_WEBP_DIMENSION || h > MAX_WEBP_DIMENSION) {
        throw new WebIntelError({
          code: "CAPTURE_FAILED",
          origin: "engine",
          retryable: false,
          message: `Image dimensions ${w}x${h} exceed WebP ${MAX_WEBP_DIMENSION}px limit; use "png" or "jpeg" for ultra-tall captures`,
          details: { width: w, height: h, maxWebpDimension: MAX_WEBP_DIMENSION },
        });
      }
      const out = await sharp(pngBuffer)
        .webp(
          options.quality === 100
            ? { lossless: true }
            : { quality: options.quality },
        )
        .toBuffer();
      return { buffer: out, mimeType: "image/webp" };
    }
  }
}

/**
 * Generates a lightweight preview derivative alongside lossless master captures.
 * Automatically falls back to optimized JPEG when dimensions exceed WebP's 16,383px limit
 * (such as tall 3x DPR mobile full-page captures).
 */
export async function generateOptimizedCopy(
  buffer: Buffer,
  maxWidth = 1440,
): Promise<OptimizedCopyResult> {
  const meta = await sharp(buffer).metadata();
  const origWidth = meta.width ?? maxWidth;
  const origHeight = meta.height ?? 0;
  const targetWidth = Math.min(origWidth, maxWidth);
  const projectedHeight =
    origWidth > 0 ? Math.round(origHeight * (targetWidth / origWidth)) : origHeight;

  const pipeline = sharp(buffer);
  if (origWidth > maxWidth) {
    pipeline.resize({ width: maxWidth, withoutEnlargement: true });
  }

  if (targetWidth <= MAX_WEBP_DIMENSION && projectedHeight <= MAX_WEBP_DIMENSION) {
    const out = await pipeline.webp({ quality: 82 }).toBuffer();
    return { buffer: out, mimeType: "image/webp", ext: "webp" };
  }

  const jpgOut = await pipeline
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer();

  return {
    buffer: jpgOut,
    mimeType: "image/jpeg",
    ext: "jpg",
    warning: `Scaled preview height (${projectedHeight}px) exceeds WebP ${MAX_WEBP_DIMENSION}px limit; generated optimized JPEG preview instead`,
  };
}

/**
 * Composites viewport tiles vertically into a single seamless full-page PNG buffer.
 */
export async function stitchVerticalTiles(
  tiles: TileInput[],
  width: number,
  totalHeight: number,
): Promise<Buffer> {
  return sharp({
    create: {
      width,
      height: totalHeight,
      channels: 4,
      background: { r: 255, g: 255, b: 255, alpha: 1 },
    },
  })
    .composite(
      tiles.map((t) => ({
        input: t.buffer,
        top: t.top,
        left: t.left,
      })),
    )
    .png()
    .toBuffer();
}
