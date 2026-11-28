import type { Page } from "playwright";
import type { ImageFormat } from "../contracts/schemas/common.schema.js";
import type { ClipRect } from "../contracts/schemas/capture.schema.js";
import type { RawCaptureItem } from "./types.js";

export interface ViewportCaptureOptions {
  format: ImageFormat;
  quality: number;
  omitBackground: boolean;
  generateOptimizedCopy: boolean;
  clip?: ClipRect | undefined;
}

export async function captureViewport(
  page: Page,
  options: ViewportCaptureOptions,
): Promise<RawCaptureItem> {
  const dims = await page.evaluate(() => ({
    w: window.innerWidth || 1440,
    h: window.innerHeight || 900,
    dpr: window.devicePixelRatio || 1,
  }));

  const pngBuffer = await page.screenshot({
    fullPage: false,
    type: "png",
    omitBackground: options.omitBackground,
    ...(options.clip ? { clip: options.clip } : {}),
  });

  const expectedWidth = Math.round((options.clip?.width ?? dims.w) * dims.dpr);
  const expectedHeight = Math.round((options.clip?.height ?? dims.h) * dims.dpr);

  return {
    id: "viewport",
    label: "Viewport",
    pngBuffer,
    format: options.format,
    quality: options.quality,
    omitBackground: options.omitBackground,
    generateOptimizedCopy: options.generateOptimizedCopy,
    captureMethod: "viewport",
    expectedWidth,
    expectedHeight,
  };
}
