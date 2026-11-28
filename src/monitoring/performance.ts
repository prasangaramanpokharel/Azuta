import type { Page } from "playwright";
import type { MeasuredMetric, PerformanceMetrics } from "../contracts/schemas/manifest.schema.js";

/**
 * Installs early PerformanceObservers in the page before navigation so LCP, CLS,
 * and paint metrics are captured reliably.
 */
export async function installPerformanceObservers(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as {
      __webintelPerf?: { lcp: number | null; cls: number; clsObserved: boolean };
    };
    w.__webintelPerf = { lcp: null, cls: 0, clsObserved: false };

    if (typeof PerformanceObserver === "undefined") return;

    try {
      const lcpObs = new PerformanceObserver((list) => {
        const entries = list.getEntries();
        const last = entries[entries.length - 1];
        if (last && w.__webintelPerf) {
          w.__webintelPerf.lcp = Math.round(last.startTime);
        }
      });
      lcpObs.observe({ type: "largest-contentful-paint", buffered: true });
    } catch {
      // Unsupported in browser engine
    }

    try {
      const clsObs = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const shift = entry as PerformanceEntry & { value?: number; hadRecentInput?: boolean };
          if (!shift.hadRecentInput && typeof shift.value === "number" && w.__webintelPerf) {
            w.__webintelPerf.clsObserved = true;
            w.__webintelPerf.cls += shift.value;
          }
        }
      });
      clsObs.observe({ type: "layout-shift", buffered: true });
    } catch {
      // Unsupported in browser engine
    }
  });
}

function measured(value: number | null, unit: string, unavailableNote?: string): MeasuredMetric {
  if (value === null || !Number.isFinite(value) || value < 0) {
    return {
      value: null,
      unit,
      status: "unavailable",
      ...(unavailableNote ? { note: unavailableNote } : {}),
    };
  }
  return {
    value: Number(value.toFixed(4)),
    unit,
    status: "measured",
  };
}

/**
 * Collects Navigation Timing L2, Resource Timing, Paint Timing, LCP, and CLS,
 * clearly distinguishing measured values from unavailable browser metrics.
 */
export async function collectPerformanceMetrics(page: Page): Promise<PerformanceMetrics> {
  const raw = await page.evaluate(() => {
    const nav = performance.getEntriesByType("navigation")[0] as
      | PerformanceNavigationTiming
      | undefined;
    const paints = performance.getEntriesByType("paint");
    const fp = paints.find((p) => p.name === "first-paint")?.startTime ?? null;
    const fcp = paints.find((p) => p.name === "first-contentful-paint")?.startTime ?? null;
    const resources = performance.getEntriesByType("resource") as PerformanceResourceTiming[];

    let totalTransferBytes = nav?.transferSize ?? 0;
    for (const r of resources) {
      totalTransferBytes += r.transferSize || 0;
    }

    const w = window as unknown as {
      __webintelPerf?: { lcp: number | null; cls: number; clsObserved: boolean };
    };

    return {
      ttfbMs: nav ? Math.round(nav.responseStart - nav.requestStart) : null,
      domInteractiveMs: nav ? Math.round(nav.domInteractive) : null,
      domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
      loadEventMs: nav && nav.loadEventEnd > 0 ? Math.round(nav.loadEventEnd) : null,
      firstPaintMs: fp !== null ? Math.round(fp) : null,
      firstContentfulPaintMs: fcp !== null ? Math.round(fcp) : null,
      lcpMs: w.__webintelPerf?.lcp ?? null,
      cls: w.__webintelPerf?.clsObserved ? w.__webintelPerf.cls : 0,
      clsSupported: typeof PerformanceObserver !== "undefined",
      totalTransferBytes,
      resourceCount: resources.length,
    };
  });

  return {
    ttfbMs: measured(raw.ttfbMs, "ms", "Navigation timing unavailable"),
    domInteractiveMs: measured(raw.domInteractiveMs, "ms"),
    domContentLoadedMs: measured(raw.domContentLoadedMs, "ms"),
    loadEventMs: measured(raw.loadEventMs, "ms", "Load event not yet completed"),
    firstPaintMs: measured(raw.firstPaintMs, "ms", "First Paint not emitted"),
    firstContentfulPaintMs: measured(raw.firstContentfulPaintMs, "ms", "FCP not emitted"),
    largestContentfulPaintMs: measured(
      raw.lcpMs,
      "ms",
      "LCP observer unavailable or no LCP candidate painted",
    ),
    cumulativeLayoutShift: raw.clsSupported
      ? measured(raw.cls, "score")
      : { value: null, unit: "score", status: "unavailable", note: "LayoutShift API unsupported" },
    totalTransferBytes: measured(raw.totalTransferBytes, "bytes"),
    resourceCount: measured(raw.resourceCount, "count"),
  };
}
