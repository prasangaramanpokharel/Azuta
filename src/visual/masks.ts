import type { IgnoreMaskRect } from "../contracts/schemas/common.schema.js";

/**
 * Rasterizes rectangular ignore masks into a 1-byte-per-pixel mask compatible with pixelmatch@8.
 * Non-zero pixels (1) are excluded from visual comparison.
 */
export function buildIgnoreMask(
  width: number,
  height: number,
  rects: IgnoreMaskRect[],
): { mask: Uint8Array; appliedMasks: IgnoreMaskRect[] } {
  const mask = new Uint8Array(width * height);
  const appliedMasks: IgnoreMaskRect[] = [];

  for (const r of rects) {
    const x0 = Math.max(0, Math.min(width, r.x));
    const y0 = Math.max(0, Math.min(height, r.y));
    const x1 = Math.max(0, Math.min(width, r.x + r.width));
    const y1 = Math.max(0, Math.min(height, r.y + r.height));

    if (x1 <= x0 || y1 <= y0) continue;

    appliedMasks.push({
      x: x0,
      y: y0,
      width: x1 - x0,
      height: y1 - y0,
      ...(r.label ? { label: r.label } : {}),
    });

    for (let y = y0; y < y1; y++) {
      const rowOffset = y * width;
      mask.fill(1, rowOffset + x0, rowOffset + x1);
    }
  }

  return { mask, appliedMasks };
}

/**
 * Produces RGBA copies where masked pixels are neutralized identically across both buffers
 * so SSIM ignores masked regions consistently with pixelmatch.
 */
export function neutralizeMaskedPixelsForSsim(
  img1: Uint8Array,
  img2: Uint8Array,
  mask: Uint8Array,
): { a: Uint8ClampedArray; b: Uint8ClampedArray } {
  const a = new Uint8ClampedArray(img1);
  const b = new Uint8ClampedArray(img2);

  for (let p = 0; p < mask.length; p++) {
    if (mask[p] !== 0) {
      const i = p * 4;
      a[i] = 128;
      a[i + 1] = 128;
      a[i + 2] = 128;
      a[i + 3] = 255;
      b[i] = 128;
      b[i + 1] = 128;
      b[i + 2] = 128;
      b[i + 3] = 255;
    }
  }

  return { a, b };
}

/**
 * Overlays a subtle blue tint over masked regions in the highlighted diff output image.
 */
export function tintMaskedRegionsInDiff(diffRgba: Uint8Array, mask: Uint8Array): void {
  for (let p = 0; p < mask.length; p++) {
    if (mask[p] !== 0) {
      const i = p * 4;
      diffRgba[i] = Math.round((diffRgba[i] ?? 0) * 0.5 + 30);
      diffRgba[i + 1] = Math.round((diffRgba[i + 1] ?? 0) * 0.5 + 80);
      diffRgba[i + 2] = Math.round((diffRgba[i + 2] ?? 0) * 0.5 + 220);
      diffRgba[i + 3] = 255;
    }
  }
}
