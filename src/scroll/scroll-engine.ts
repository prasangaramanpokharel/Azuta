import type { Page } from "playwright";
import type { ScrollConfig, StickyHeaderMode } from "../contracts/schemas/common.schema.js";
import type { ScrollDiagnostics } from "../contracts/schemas/manifest.schema.js";

/**
 * Deterministically scrolls through a page to trigger lazy-loaded images,
 * IntersectionObservers, and deferred sections, stopping safely on infinite scroll.
 */
export async function runLazyLoadScroll(
  page: Page,
  config: ScrollConfig,
): Promise<ScrollDiagnostics> {
  const started = performance.now();

  const initialMetrics = await page.evaluate(() => ({
    scrollHeight: document.documentElement.scrollHeight,
    viewportHeight: window.innerHeight || 800,
  }));

  if (!config.enabled) {
    return {
      enabled: false,
      initialHeightPx: initialMetrics.scrollHeight,
      finalHeightPx: initialMetrics.scrollHeight,
      heightDeltaPx: 0,
      iterations: 0,
      stabilized: true,
      infiniteScrollDetected: false,
      truncatedByMaxHeight: false,
      elapsedMs: Math.round(performance.now() - started),
    };
  }

  const stepPx = config.stepPx ?? Math.max(200, Math.floor(initialMetrics.viewportHeight * 0.85));
  let currentY = 0;
  let iterations = 0;
  let lastHeight = initialMetrics.scrollHeight;
  let stableBottomCycles = 0;
  let heightGrowthCount = 0;
  let truncatedByMaxHeight = false;

  await page.evaluate(() => {
    document.documentElement.style.scrollBehavior = "auto";
  });

  while (iterations < config.maxIterations) {
    if (performance.now() - started >= config.timeoutMs) {
      break;
    }

    iterations++;
    currentY += stepPx;

    const state = await page.evaluate((targetY) => {
      window.scrollTo(0, targetY);
      return {
        scrollY: window.scrollY,
        viewportHeight: window.innerHeight || 800,
        scrollHeight: document.documentElement.scrollHeight,
      };
    }, currentY);

    if (config.intervalMs > 0) {
      await page.waitForTimeout(config.intervalMs);
    }

    const postHeight = await page.evaluate(() => document.documentElement.scrollHeight);

    if (postHeight > lastHeight) {
      heightGrowthCount++;
      lastHeight = postHeight;
      stableBottomCycles = 0;
      if (postHeight >= config.maxHeightPx) {
        truncatedByMaxHeight = true;
        break;
      }
    }

    const reachedBottom = state.scrollY + state.viewportHeight >= postHeight - 2;
    if (reachedBottom) {
      await page.waitForTimeout(config.stabilizeMs);
      const settledHeight = await page.evaluate(() => document.documentElement.scrollHeight);
      if (settledHeight > postHeight) {
        heightGrowthCount++;
        lastHeight = settledHeight;
        stableBottomCycles = 0;
        if (settledHeight >= config.maxHeightPx) {
          truncatedByMaxHeight = true;
          break;
        }
      } else {
        stableBottomCycles++;
        if (stableBottomCycles >= 2) {
          break;
        }
      }
    }
  }

  if (config.resetToTop) {
    await page.evaluate(() => {
      window.scrollTo(0, 0);
    });
    await page.waitForTimeout(100);
  }

  const finalHeight = await page.evaluate(() => document.documentElement.scrollHeight);
  const infiniteScrollDetected = truncatedByMaxHeight || (iterations >= config.maxIterations && heightGrowthCount >= 3);

  return {
    enabled: true,
    initialHeightPx: initialMetrics.scrollHeight,
    finalHeightPx: finalHeight,
    heightDeltaPx: finalHeight - initialMetrics.scrollHeight,
    iterations,
    stabilized: !truncatedByMaxHeight && iterations < config.maxIterations,
    infiniteScrollDetected,
    truncatedByMaxHeight,
    elapsedMs: Math.round(performance.now() - started),
  };
}

/**
 * Temporarily neutralizes position:fixed and position:sticky elements during tiled captures
 * so headers/banners do not repeat in every vertical tile.
 */
export async function applyStickyHeaderPolicy(
  page: Page,
  mode: StickyHeaderMode,
  isFirstTile: boolean,
): Promise<() => Promise<void>> {
  if (mode === "preserve" || (mode === "hide-after-first" && isFirstTile)) {
    return async () => {};
  }

  const styleId = "__webintel_sticky_override__";
  await page.evaluate(
    ({ id, policyMode }) => {
      if (document.getElementById(id)) return;
      const nodes = document.querySelectorAll<HTMLElement>("*");
      const tagged: HTMLElement[] = [];
      for (const el of nodes) {
        const pos = getComputedStyle(el).position;
        if (pos === "fixed" || pos === "sticky") {
          el.setAttribute("data-webintel-sticky", "1");
          tagged.push(el);
        }
      }
      if (tagged.length === 0) return;

      const style = document.createElement("style");
      style.id = id;
      style.textContent =
        policyMode === "static"
          ? `[data-webintel-sticky="1"] { position: static !important; }`
          : `[data-webintel-sticky="1"] { visibility: hidden !important; }`;
      document.head.appendChild(style);
    },
    { id: styleId, policyMode: mode },
  );

  return async () => {
    await page
      .evaluate((id) => {
        document.getElementById(id)?.remove();
        for (const el of document.querySelectorAll('[data-webintel-sticky="1"]')) {
          el.removeAttribute("data-webintel-sticky");
        }
      }, styleId)
      .catch(() => {});
  };
}
