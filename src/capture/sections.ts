import type { Page } from "playwright";
import sharp from "sharp";
import type { ImageFormat } from "../contracts/schemas/common.schema.js";
import { sanitizeSlug } from "../security/path-safety.js";
import type { RawCaptureItem } from "./types.js";

export interface SectionCaptureOptions {
  selectors: string[];
  autoDiscoverLandmarks: boolean;
  format: ImageFormat;
  quality: number;
  omitBackground: boolean;
  generateOptimizedCopy: boolean;
}

interface DiscoveredSectionBox {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  tag: string;
  domId: string | null;
}

/**
 * Extracts all requested or auto-discovered semantic sections directly from an existing
 * full-page PNG buffer in ~25ms using parallel Sharp crops (eliminating N Playwright
 * screenshot round-trips and sticky-header duplication).
 */
export async function extractSectionsFromFullPageBuffer(
  page: Page,
  fullPagePngBuffer: Buffer,
  options: SectionCaptureOptions,
): Promise<RawCaptureItem[]> {
  const meta = await sharp(fullPagePngBuffer).metadata();
  const imgW = meta.width ?? 0;
  const imgH = meta.height ?? 0;
  if (imgW < 2 || imgH < 2) return [];

  const boxes = await page.evaluate(
    ({ explicitSelectors, autoDiscover }) => {
      const dpr = window.devicePixelRatio || 1;
      const sx = window.scrollX;
      const sy = window.scrollY;
      const out: Array<{
        rawId: string;
        label: string;
        x: number;
        y: number;
        width: number;
        height: number;
        tag: string;
        domId: string | null;
      }> = [];

      const pushEl = (el: Element, idx: number, customLabel?: string) => {
        const r = el.getBoundingClientRect();
        if (r.width < 40 || r.height < 40) return;
        const tag = el.tagName.toLowerCase();
        const domId = el.id || null;
        out.push({
          rawId: customLabel ?? domId ?? `${tag}-${idx}`,
          label: customLabel
            ? `Section: ${customLabel}`
            : `Section <${tag}>${domId ? `#${domId}` : ""}`,
          x: Math.max(0, Math.floor((r.left + sx) * dpr)),
          y: Math.max(0, Math.floor((r.top + sy) * dpr)),
          width: Math.ceil(r.width * dpr),
          height: Math.ceil(r.height * dpr),
          tag,
          domId,
        });
      };

      if (explicitSelectors.length > 0) {
        explicitSelectors.forEach((sel, idx) => {
          const el = document.querySelector(sel);
          if (el) pushEl(el, idx + 1, sel);
        });
        return out;
      }

      if (!autoDiscover) return out;
      const candidates = document.querySelectorAll("header, nav, main, section, article, footer");
      let count = 0;
      for (const el of candidates) {
        if (count >= 25) break;
        const before = out.length;
        pushEl(el, count + 1);
        if (out.length > before) count++;
      }
      return out;
    },
    { explicitSelectors: options.selectors, autoDiscover: options.autoDiscoverLandmarks },
  );

  const clamped: DiscoveredSectionBox[] = [];
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i]!;
    const left = Math.max(0, Math.min(imgW - 1, b.x));
    const top = Math.max(0, Math.min(imgH - 1, b.y));
    const width = Math.min(imgW - left, b.width);
    const height = Math.min(imgH - top, b.height);
    if (width < 2 || height < 2) continue;
    clamped.push({
      id: `section-${String(i + 1).padStart(2, "0")}-${sanitizeSlug(b.rawId, 28)}`,
      label: b.label,
      x: left,
      y: top,
      width,
      height,
      tag: b.tag,
      domId: b.domId,
    });
  }

  const cropped = await Promise.all(
    clamped.map(async (b): Promise<RawCaptureItem> => {
      const pngBuffer = await sharp(fullPagePngBuffer)
        .extract({ left: b.x, top: b.y, width: b.width, height: b.height })
        .png()
        .toBuffer();

      return {
        id: b.id,
        label: b.label,
        pngBuffer,
        format: options.format,
        quality: options.quality,
        omitBackground: options.omitBackground,
        generateOptimizedCopy: options.generateOptimizedCopy,
        captureMethod: "element",
        expectedWidth: b.width,
        expectedHeight: b.height,
        metadata: {
          tag: b.tag,
          domId: b.domId,
          boundingBox: { x: b.x, y: b.y, width: b.width, height: b.height },
          croppedFromFullPage: true,
        },
      };
    }),
  );

  return cropped;
}

export async function captureSections(
  page: Page,
  options: SectionCaptureOptions,
): Promise<RawCaptureItem[]> {
  const results: RawCaptureItem[] = [];
  const dpr = await page.evaluate(() => window.devicePixelRatio || 1);

  if (options.selectors.length > 0) {
    for (let i = 0; i < options.selectors.length; i++) {
      const sel = options.selectors[i]!;
      const loc = page.locator(sel).first();
      if ((await loc.count()) === 0) continue;
      await loc.scrollIntoViewIfNeeded();
      const box = await loc.boundingBox();
      if (!box || box.width <= 0 || box.height <= 0) continue;

      const pngBuffer = await loc.screenshot({
        type: "png",
        omitBackground: options.omitBackground,
      });
      results.push({
        id: `section-${String(i + 1).padStart(2, "0")}-${sanitizeSlug(sel, 24)}`,
        label: `Section: ${sel}`,
        pngBuffer,
        format: options.format,
        quality: options.quality,
        omitBackground: options.omitBackground,
        generateOptimizedCopy: options.generateOptimizedCopy,
        captureMethod: "element",
        expectedWidth: Math.round(box.width * dpr),
        expectedHeight: Math.round(box.height * dpr),
        metadata: { selector: sel, boundingBox: box },
      });
    }
    return results;
  }

  if (!options.autoDiscoverLandmarks) {
    return results;
  }

  const discovered = await page.evaluate(() => {
    const candidates = document.querySelectorAll("header, nav, main, section, article, footer");
    const list: Array<{ selector: string; tag: string; id: string | null }> = [];
    let idx = 0;
    for (const el of candidates) {
      const r = el.getBoundingClientRect();
      if (r.width >= 40 && r.height >= 40) {
        idx++;
        const attr = `data-webintel-sec-${idx}`;
        el.setAttribute(attr, "1");
        list.push({
          selector: `[${attr}="1"]`,
          tag: el.tagName.toLowerCase(),
          id: el.id || null,
        });
      }
      if (list.length >= 25) break;
    }
    return list;
  });

  for (let i = 0; i < discovered.length; i++) {
    const item = discovered[i]!;
    const loc = page.locator(item.selector).first();
    try {
      await loc.scrollIntoViewIfNeeded();
      const box = await loc.boundingBox();
      if (!box || box.width <= 0 || box.height <= 0) continue;
      const pngBuffer = await loc.screenshot({
        type: "png",
        omitBackground: options.omitBackground,
      });
      const slug = sanitizeSlug(item.id ?? `${item.tag}-${i + 1}`, 28);
      results.push({
        id: `section-${String(i + 1).padStart(2, "0")}-${slug}`,
        label: `Section <${item.tag}>${item.id ? `#${item.id}` : ""}`,
        pngBuffer,
        format: options.format,
        quality: options.quality,
        omitBackground: options.omitBackground,
        generateOptimizedCopy: options.generateOptimizedCopy,
        captureMethod: "element",
        expectedWidth: Math.round(box.width * dpr),
        expectedHeight: Math.round(box.height * dpr),
        metadata: { tag: item.tag, domId: item.id, boundingBox: box },
      });
    } catch {
      // Skip ephemeral or detached nodes
    }
  }

  return results;
}
