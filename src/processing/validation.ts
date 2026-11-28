import crypto from "node:crypto";
import sharp, { type Metadata, type Stats } from "sharp";
import { WebIntelError } from "../contracts/errors.js";
import type { ImageFormat } from "../contracts/schemas/common.schema.js";
import type { ImageIntegrity } from "../contracts/schemas/manifest.schema.js";

export interface ImageValidationExpectation {
  format: ImageFormat;
  expectedWidth?: number | undefined;
  expectedHeight?: number | undefined;
  tolerancePx?: number | undefined;
  allowBlankImage?: boolean | undefined;
  checkBottomStrip?: boolean | undefined;
}

const BLANK_STDEV_THRESHOLD = 0.5;

/**
 * Validates decoded image headers, dimensions, SHA-256 fingerprint, blank frames,
 * bottom-tile blanking on tall pages, and unexpected height truncation.
 */
export async function validateImageIntegrity(
  buffer: Buffer,
  expectation: ImageValidationExpectation,
): Promise<ImageIntegrity> {
  if (!buffer || buffer.byteLength === 0) {
    throw new WebIntelError({
      code: "IMAGE_INVALID",
      origin: "engine",
      message: "Captured image buffer is empty",
    });
  }

  let metadata: Metadata;
  let stats: Stats;
  try {
    const img = sharp(buffer);
    metadata = await img.metadata();
    stats = await img.stats();
  } catch (err) {
    throw new WebIntelError({
      code: "IMAGE_INVALID",
      origin: "engine",
      message: `Failed to decode captured image: ${err instanceof Error ? err.message : String(err)}`,
      cause: err,
    });
  }

  const width = metadata.width ?? 0;
  const height = metadata.height ?? 0;
  const channels = metadata.channels ?? 0;

  if (width < 1 || height < 1) {
    throw new WebIntelError({
      code: "IMAGE_INVALID",
      origin: "engine",
      message: `Decoded image has invalid dimensions ${width}x${height}`,
    });
  }

  const colorChannels = stats.channels.slice(0, 3);
  const maxChannelStdev = colorChannels.reduce((max, c) => Math.max(max, c.stdev), 0);
  const blankDetected = maxChannelStdev < BLANK_STDEV_THRESHOLD;

  const warnings: string[] = [];
  if (blankDetected && !expectation.allowBlankImage) {
    throw new WebIntelError({
      code: "CAPTURE_BLANK_IMAGE",
      origin: "engine",
      message: `Captured image appears completely blank (max channel stdev ${maxChannelStdev.toFixed(3)})`,
      details: { width, height, maxChannelStdev },
    });
  }
  if (blankDetected) {
    warnings.push("Captured image has uniform color (low pixel variance)");
  }

  let bottomStripBlankDetected = false;
  if (expectation.checkBottomStrip && height >= 2000) {
    const stripHeight = Math.max(200, Math.floor(height * 0.2));
    const top = Math.max(0, height - stripHeight);
    try {
      const stripBuf = await sharp(buffer)
        .extract({ left: 0, top, width, height: stripHeight })
        .png()
        .toBuffer();
      const bottomStats = await sharp(stripBuf).stats();
      const bottomStdev = bottomStats.channels
        .slice(0, 3)
        .reduce((max, c) => Math.max(max, c.stdev), 0);
      if (bottomStdev < 0.25) {
        bottomStripBlankDetected = true;
        warnings.push("Bottom 20% strip of tall capture has near-zero pixel variance");
      }
    } catch (err) {
      warnings.push(
        `Could not inspect bottom strip variance: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  let truncatedDetected = false;
  const tolerance = expectation.tolerancePx ?? 4;
  if (
    expectation.expectedWidth !== undefined &&
    Math.abs(width - expectation.expectedWidth) > tolerance
  ) {
    warnings.push(`Width mismatch: expected ~${expectation.expectedWidth}px, got ${width}px`);
  }
  if (
    expectation.expectedHeight !== undefined &&
    Math.abs(height - expectation.expectedHeight) > tolerance
  ) {
    truncatedDetected = height < expectation.expectedHeight - tolerance;
    warnings.push(`Height mismatch: expected ~${expectation.expectedHeight}px, got ${height}px`);
  }

  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");

  return {
    valid: !blankDetected || Boolean(expectation.allowBlankImage),
    format: expectation.format,
    width,
    height,
    channels,
    byteSize: buffer.byteLength,
    sha256,
    blankDetected,
    bottomStripBlankDetected,
    truncatedDetected,
    maxChannelStdev: Number(maxChannelStdev.toFixed(4)),
    warnings,
  };
}
