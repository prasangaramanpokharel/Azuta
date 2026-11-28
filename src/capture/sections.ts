import type { Page } from "playwright";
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
        id: `section-${i + 1}-${sanitizeSlug(sel, 24)}`,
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
        id: `section-${i + 1}-${slug}`,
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
