import type { Page } from "playwright";
import type {
  DomControlsConfig,
  IgnoreMaskRect,
  ReadinessConfig,
} from "../contracts/schemas/common.schema.js";

export interface AppliedDomControlsResult {
  dismissedSelectors: string[];
  resolvedMaskRects: IgnoreMaskRect[];
}

/**
 * Applies deterministic pre-capture DOM adjustments:
 * - Dismisses cookie/consent modals
 * - Hides/removes dynamic selectors
 * - Freezes CSS animations & pauses media
 * - Injects custom CSS/JS
 * - Computes bounding-box masks for maskSelectors
 */
export async function applyPreCaptureDomControls(
  page: Page,
  domControls: DomControlsConfig,
  readiness: ReadinessConfig,
): Promise<AppliedDomControlsResult> {
  const dismissedSelectors: string[] = [];

  for (const selector of domControls.dismissSelectors) {
    try {
      const locator = page.locator(selector).first();
      if (await locator.isVisible({ timeout: 500 })) {
        await locator.click({ timeout: 1500 });
        dismissedSelectors.push(selector);
      }
    } catch {
      // Optional dismiss selector not present or non-clickable
    }
  }

  const cssRules: string[] = [];
  if (readiness.freezeAnimations) {
    cssRules.push(
      `*, *::before, *::after {
        animation-duration: 0s !important;
        animation-delay: 0s !important;
        animation-iteration-count: 1 !important;
        transition-duration: 0s !important;
        transition-delay: 0s !important;
        caret-color: transparent !important;
        scroll-behavior: auto !important;
      }`,
    );
  }
  if (domControls.hideSelectors.length > 0) {
    cssRules.push(`${domControls.hideSelectors.join(", ")} { visibility: hidden !important; }`);
  }
  if (domControls.removeSelectors.length > 0) {
    cssRules.push(`${domControls.removeSelectors.join(", ")} { display: none !important; }`);
  }
  if (domControls.injectCss) {
    cssRules.push(domControls.injectCss);
  }

  if (cssRules.length > 0) {
    await page.addStyleTag({ content: cssRules.join("\n") });
  }

  if (readiness.pauseMedia) {
    await page
      .evaluate(() => {
        const mediaNodes = document.querySelectorAll<HTMLMediaElement>("video, audio");
        for (const media of mediaNodes) {
          try {
            media.pause();
            if (Number.isFinite(media.duration) && media.duration > 0) {
              media.currentTime = 0;
            }
          } catch {
            // Ignore cross-origin or unready media errors
          }
        }
      })
      .catch(() => {});
  }

  if (domControls.injectJs) {
    await page.evaluate(domControls.injectJs);
  }

  const resolvedMaskRects = await resolveMaskSelectors(page, domControls.maskSelectors);

  return {
    dismissedSelectors,
    resolvedMaskRects,
  };
}

/**
 * Resolves CSS selectors into absolute page-coordinate bounding boxes for visual diff masking.
 */
export async function resolveMaskSelectors(
  page: Page,
  selectors: string[],
): Promise<IgnoreMaskRect[]> {
  if (selectors.length === 0) return [];
  const dpr = await page.evaluate(() => window.devicePixelRatio || 1);
  const masks: IgnoreMaskRect[] = [];

  for (const selector of selectors) {
    try {
      const boxes = await page.evaluate((sel) => {
        const nodes = document.querySelectorAll(sel);
        const rects: Array<{ x: number; y: number; width: number; height: number }> = [];
        for (const el of nodes) {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) {
            rects.push({
              x: Math.max(0, Math.floor(r.left + window.scrollX)),
              y: Math.max(0, Math.floor(r.top + window.scrollY)),
              width: Math.ceil(r.width),
              height: Math.ceil(r.height),
            });
          }
        }
        return rects;
      }, selector);

      for (const box of boxes) {
        masks.push({
          x: Math.round(box.x * dpr),
          y: Math.round(box.y * dpr),
          width: Math.max(1, Math.round(box.width * dpr)),
          height: Math.max(1, Math.round(box.height * dpr)),
          label: selector,
        });
      }
    } catch {
      // Ignore invalid or absent mask selectors
    }
  }

  return masks;
}
