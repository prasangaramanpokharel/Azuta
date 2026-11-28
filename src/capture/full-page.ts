import type { Page } from "playwright";
import sharp from "sharp";
import { WebIntelError } from "../contracts/errors.js";
import type { ImageFormat, ScrollConfig, TilingConfig } from "../contracts/schemas/common.schema.js";
import { stitchVerticalTiles, type TileInput } from "../processing/images.js";
import { applyStickyHeaderPolicy } from "../scroll/scroll-engine.js";
import type { RawCaptureItem } from "./types.js";

export interface FullPageCaptureOptions {
  format: ImageFormat;
  quality: number;
  omitBackground: boolean;
  generateOptimizedCopy: boolean;
  scroll: ScrollConfig;
  tiling: TilingConfig;
}

/**
 * Captures the full scrollable page using native Playwright fullPage screenshot
 * or automatic viewport-tiled Sharp stitching when document height exceeds maxNativeHeightPx.
 */
export async function captureFullPage(
  page: Page,
  options: FullPageCaptureOptions,
): Promise<RawCaptureItem> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    scrollHeight: document.documentElement.scrollHeight,
    viewportWidth: window.innerWidth || 1440,
    viewportHeight: window.innerHeight || 900,
    dpr: window.devicePixelRatio || 1,
  }));

  const expectedWidth = Math.round(metrics.viewportWidth * metrics.dpr);
  const expectedHeight = Math.round(metrics.scrollHeight * metrics.dpr);

  // Use native fullPage only when both CSS height and DPR-scaled pixel height fit safely
  if (
    metrics.scrollHeight <= options.tiling.maxNativeHeightPx &&
    expectedHeight <= options.tiling.maxNativeHeightPx
  ) {
    try {
      const pngBuffer = await page.screenshot({
        fullPage: true,
        type: "png",
        omitBackground: options.omitBackground,
      });
      return {
        id: "full-page",
        label: "Full Page",
        pngBuffer,
        format: options.format,
        quality: options.quality,
        omitBackground: options.omitBackground,
        generateOptimizedCopy: options.generateOptimizedCopy,
        captureMethod: "native",
        expectedWidth,
        expectedHeight,
        checkBottomStrip: metrics.scrollHeight > 2000,
      };
    } catch {
      // Fall through to tiled stitching if native fullPage fails on GPU/texture bounds
    }
  }

  return captureTiledFullPage(page, metrics, options);
}

async function captureTiledFullPage(
  page: Page,
  metrics: {
    scrollWidth: number;
    scrollHeight: number;
    viewportWidth: number;
    viewportHeight: number;
    dpr: number;
  },
  options: FullPageCaptureOptions,
): Promise<RawCaptureItem> {
  const maxCssHeight = Math.min(
    metrics.scrollHeight,
    options.tiling.maxTiles * metrics.viewportHeight,
  );
  const totalPixelWidth = Math.round(metrics.viewportWidth * metrics.dpr);
  const totalPixelHeight = Math.round(maxCssHeight * metrics.dpr);

  const tiles: TileInput[] = [];
  let restoreSticky: (() => Promise<void>) | null = null;
  let tileIndex = 0;

  try {
    for (let y = 0; y < maxCssHeight && tileIndex < options.tiling.maxTiles; y += metrics.viewportHeight) {
      const actualY = await page.evaluate((targetY) => {
        window.scrollTo(0, targetY);
        return window.scrollY;
      }, y);

      if (tileIndex === 1) {
        restoreSticky = await applyStickyHeaderPolicy(page, options.scroll.stickyHeaderMode, false);
      }

      await page.waitForTimeout(40);
      const rawTile = await page.screenshot({
        fullPage: false,
        type: "png",
        omitBackground: options.omitBackground,
      });

      const meta = await sharp(rawTile).metadata();
      const tileW = meta.width ?? totalPixelWidth;
      const tileH = meta.height ?? Math.round(metrics.viewportHeight * metrics.dpr);
      const topPx = Math.round(actualY * metrics.dpr);

      let tileBuffer = rawTile;
      if (topPx + tileH > totalPixelHeight) {
        const clampedHeight = Math.max(1, totalPixelHeight - topPx);
        tileBuffer = await sharp(rawTile)
          .extract({ left: 0, top: 0, width: tileW, height: clampedHeight })
          .png()
          .toBuffer();
      }

      tiles.push({ buffer: tileBuffer, top: topPx, left: 0 });
      tileIndex++;

      if (actualY + metrics.viewportHeight >= maxCssHeight) {
        break;
      }
    }
  } catch (err) {
    throw new WebIntelError({
      code: "CAPTURE_FAILED",
      origin: "engine",
      message: `Tiled full-page capture failed: ${err instanceof Error ? err.message : String(err)}`,
      cause: err,
    });
  } finally {
    if (restoreSticky) {
      await restoreSticky();
    }
    await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
  }

  const stitched = await stitchVerticalTiles(tiles, totalPixelWidth, totalPixelHeight);

  return {
    id: "full-page",
    label: "Full Page (Tiled)",
    pngBuffer: stitched,
    format: options.format,
    quality: options.quality,
    omitBackground: options.omitBackground,
    generateOptimizedCopy: options.generateOptimizedCopy,
    captureMethod: "tiled",
    tileCount: tiles.length,
    expectedWidth: totalPixelWidth,
    expectedHeight: totalPixelHeight,
    checkBottomStrip: true,
    metadata: {
      truncatedByMaxTiles: maxCssHeight < metrics.scrollHeight,
      originalScrollHeightPx: metrics.scrollHeight,
    },
  };
}
