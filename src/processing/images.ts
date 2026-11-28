import sharp from "sharp";
import type { ImageFormat } from "../contracts/schemas/common.schema.js";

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

/**
 * Encodes a PNG screenshot buffer into the requested target format respecting alpha/lossy rules.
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
      const out = await pipeline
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
 * Generates a lightweight WebP preview derivative alongside lossless master captures.
 */
export async function generateOptimizedCopy(
  buffer: Buffer,
  maxWidth = 1440,
): Promise<Buffer> {
  const meta = await sharp(buffer).metadata();
  const pipeline = sharp(buffer);
  if (meta.width && meta.width > maxWidth) {
    pipeline.resize({ width: maxWidth, withoutEnlargement: true });
  }
  return pipeline.webp({ quality: 82 }).toBuffer();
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
