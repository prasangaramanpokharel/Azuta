import type { Page } from "playwright";
import type { ScrollConfig, StickyHeaderMode } from "../contracts/schemas/common.schema.js";
import type { ScrollDiagnostics } from "../contracts/schemas/manifest.schema.js";

/**
 * Deterministically scrolls through a page to trigger lazy-loaded images,
 * IntersectionObservers, and deferred sections:
 * - Skips scrolling immediately (~2ms) on short pages with no deferred lazy elements
 * - Uses an in-page MutationObserver + pending image counter to avoid blind sleep delays
 * - Enforces maxIterations, maxHeightPx, and timeoutMs circuit breakers for infinite scroll
 */
export async function runLazyLoadScroll(
  page: Page,
  config: ScrollConfig,
): Promise<ScrollDiagnostics> {
  const started = performance.now();

  const initialMetrics = await page.evaluate(() => {
    const lazyEl = document.querySelector(
      'img[loading="lazy"], img[data-src], [data-lazy], [data-srcset]',
    );
    return {
      scrollHeight: document.documentElement.scrollHeight,
      viewportHeight: window.innerHeight || 800,
      hasLazyCandidates: lazyEl !== null,
    };
  });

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

  if (
    config.smartSkipShortPages &&
    initialMetrics.scrollHeight <= initialMetrics.viewportHeight &&
    !initialMetrics.hasLazyCandidates
  ) {
    return {
      enabled: true,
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

  await page.evaluate((useObs) => {
    document.documentElement.style.scrollBehavior = "auto";
    const w = window as unknown as {
      __webintelMutCount?: number;
      __webintelObs?: MutationObserver;
    };
    w.__webintelMutCount = 0;
    if (useObs && document.body && !w.__webintelObs) {
      w.__webintelObs = new MutationObserver((records) => {
        w.__webintelMutCount = (w.__webintelMutCount ?? 0) + records.length;
      });
      w.__webintelObs.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["src", "srcset", "style", "class"],
      });
    }
  }, config.useMutationObserver);

  while (iterations < config.maxIterations) {
    if (performance.now() - started >= config.timeoutMs) {
      break;
    }

    iterations++;
    currentY += stepPx;

    const state = await page.evaluate((targetY) => {
      const w = window as unknown as { __webintelMutCount?: number };
      const mutsBefore = w.__webintelMutCount ?? 0;
      window.scrollTo(0, targetY);
      return {
        scrollY: window.scrollY,
        viewportHeight: window.innerHeight || 800,
        scrollHeight: document.documentElement.scrollHeight,
        mutsBefore,
      };
    }, currentY);

    if (config.intervalMs > 0) {
      await page.waitForTimeout(config.intervalMs);
    }

    const post = await page.evaluate(() => {
      const w = window as unknown as { __webintelMutCount?: number };
      const pendingImgs = Array.from(document.querySelectorAll<HTMLImageElement>("img")).filter(
        (img) => !img.complete && Boolean(img.currentSrc || img.getAttribute("src")),
      ).length;
      return {
        scrollHeight: document.documentElement.scrollHeight,
        mutsNow: w.__webintelMutCount ?? 0,
        pendingImgs,
      };
    });

    if (post.scrollHeight > lastHeight) {
      heightGrowthCount++;
      lastHeight = post.scrollHeight;
      stableBottomCycles = 0;
      if (post.scrollHeight >= config.maxHeightPx) {
        truncatedByMaxHeight = true;
        break;
      }
    }

    const reachedBottom = state.scrollY + state.viewportHeight >= post.scrollHeight - 2;
    if (reachedBottom) {
      const mutsOccurred = post.mutsNow > state.mutsBefore || post.pendingImgs > 0;
      const waitDuration =
        config.useMutationObserver && !mutsOccurred
          ? Math.min(80, config.stabilizeMs)
          : config.stabilizeMs;

      await page.waitForTimeout(waitDuration);

      const settled = await page.evaluate(() => {
        const w = window as unknown as { __webintelMutCount?: number };
        return {
          scrollHeight: document.documentElement.scrollHeight,
          mutsAfter: w.__webintelMutCount ?? 0,
        };
      });

      if (settled.scrollHeight > post.scrollHeight) {
        heightGrowthCount++;
        lastHeight = settled.scrollHeight;
        stableBottomCycles = 0;
        if (settled.scrollHeight >= config.maxHeightPx) {
          truncatedByMaxHeight = true;
          break;
        }
      } else if (
        config.useMutationObserver &&
        settled.mutsAfter === post.mutsNow &&
        post.pendingImgs === 0
      ) {
        // Zero DOM mutations, zero pending images, and unchanged height -> stabilized in 1 check
        break;
      } else {
        stableBottomCycles++;
        if (stableBottomCycles >= 2) {
          break;
        }
      }
    }
  }

  await page
    .evaluate((shouldReset) => {
      const w = window as unknown as { __webintelObs?: MutationObserver };
      w.__webintelObs?.disconnect();
      delete w.__webintelObs;
      if (shouldReset) {
        window.scrollTo(0, 0);
      }
    }, config.resetToTop)
    .catch(() => {});

  if (config.resetToTop) {
    await page.waitForTimeout(40);
  }

  const finalHeight = await page.evaluate(() => document.documentElement.scrollHeight);
  const infiniteScrollDetected =
    truncatedByMaxHeight || (iterations >= config.maxIterations && heightGrowthCount >= 3);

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
