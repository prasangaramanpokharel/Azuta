import type { Page } from "playwright";
import { WebIntelError } from "../contracts/errors.js";
import type { ImageFormat } from "../contracts/schemas/common.schema.js";
import type { RawCaptureItem } from "./types.js";

export interface ElementCaptureOptions {
  selector: string;
  paddingPx: number;
  format: ImageFormat;
  quality: number;
  omitBackground: boolean;
  generateOptimizedCopy: boolean;
}

export async function captureElement(
  page: Page,
  options: ElementCaptureOptions,
): Promise<RawCaptureItem> {
  const locator = page.locator(options.selector).first();
  const count = await locator.count();
  if (count === 0) {
    throw new WebIntelError({
      code: "SELECTOR_NOT_FOUND",
      origin: "website",
      retryable: false,
      message: `Element selector "${options.selector}" matched no DOM elements`,
      details: { selector: options.selector },
    });
  }

  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (!box || box.width <= 0 || box.height <= 0) {
    throw new WebIntelError({
      code: "SELECTOR_NOT_FOUND",
      origin: "website",
      retryable: false,
      message: `Element "${options.selector}" is hidden or has zero bounding box`,
      details: { selector: options.selector, box },
    });
  }

  const dpr = await page.evaluate(() => window.devicePixelRatio || 1);

  if (options.paddingPx > 0) {
    const scrollInfo = await page.evaluate(() => ({
      scrollX: window.scrollX,
      scrollY: window.scrollY,
      docW: document.documentElement.scrollWidth,
      docH: document.documentElement.scrollHeight,
    }));

    const x = Math.max(0, box.x + scrollInfo.scrollX - options.paddingPx);
    const y = Math.max(0, box.y + scrollInfo.scrollY - options.paddingPx);
    const maxW = Math.max(1, scrollInfo.docW - x);
    const maxH = Math.max(1, scrollInfo.docH - y);
    const width = Math.min(maxW, box.width + options.paddingPx * 2);
    const height = Math.min(maxH, box.height + options.paddingPx * 2);

    const pngBuffer = await page.screenshot({
      fullPage: true,
      type: "png",
      omitBackground: options.omitBackground,
      clip: { x, y, width, height },
    });

    return {
      id: "element",
      label: `Element (${options.selector})`,
      pngBuffer,
      format: options.format,
      quality: options.quality,
      omitBackground: options.omitBackground,
      generateOptimizedCopy: options.generateOptimizedCopy,
      captureMethod: "element",
      expectedWidth: Math.round(width * dpr),
      expectedHeight: Math.round(height * dpr),
      metadata: { selector: options.selector, boundingBox: box, paddingPx: options.paddingPx },
    };
  }

  const pngBuffer = await locator.screenshot({
    type: "png",
    omitBackground: options.omitBackground,
  });

  return {
    id: "element",
    label: `Element (${options.selector})`,
    pngBuffer,
    format: options.format,
    quality: options.quality,
    omitBackground: options.omitBackground,
    generateOptimizedCopy: options.generateOptimizedCopy,
    captureMethod: "element",
    expectedWidth: Math.round(box.width * dpr),
    expectedHeight: Math.round(box.height * dpr),
    metadata: { selector: options.selector, boundingBox: box },
  };
}
