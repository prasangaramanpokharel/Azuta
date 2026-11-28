import type { Page, Request } from "playwright";
import { WebIntelError } from "../contracts/errors.js";
import type { ReadinessConfig } from "../contracts/schemas/common.schema.js";
import type { ReadinessPhaseResult, ReadinessReport } from "../contracts/schemas/manifest.schema.js";

const ALWAYS_IGNORED_RESOURCE_TYPES = new Set(["websocket", "eventsource", "ping"]);

export interface NetworkQuietTracker {
  waitForQuiet: (quietMs: number, maxWaitMs: number) => Promise<{
    satisfied: boolean;
    timedOut: boolean;
    elapsedMs: number;
    pendingCount: number;
  }>;
  pendingCount: () => number;
  dispose: () => void;
}

/**
 * Tracks active requests while filtering out streaming transports and configured analytics beacons
 * so continuous polling sites do not hang readiness checks indefinitely.
 */
export function attachNetworkQuietTracker(
  page: Page,
  ignoredPatterns: string[],
): NetworkQuietTracker {
  const inflight = new Set<Request>();
  const compiledPatterns = ignoredPatterns.map((p) => {
    try {
      return new RegExp(p, "i");
    } catch {
      return p.toLowerCase();
    }
  });

  const shouldIgnore = (req: Request): boolean => {
    if (ALWAYS_IGNORED_RESOURCE_TYPES.has(req.resourceType())) {
      return true;
    }
    const url = req.url();
    for (const pattern of compiledPatterns) {
      if (typeof pattern === "string") {
        if (url.toLowerCase().includes(pattern)) return true;
      } else if (pattern.test(url)) {
        return true;
      }
    }
    return false;
  };

  let quietResolvers: Array<() => void> = [];
  let quietTimer: ReturnType<typeof setTimeout> | null = null;
  let activeQuietMs = 0;

  const scheduleQuietCheck = () => {
    if (quietTimer) {
      clearTimeout(quietTimer);
      quietTimer = null;
    }
    if (inflight.size === 0 && quietResolvers.length > 0) {
      quietTimer = setTimeout(() => {
        if (inflight.size === 0) {
          const resolvers = quietResolvers;
          quietResolvers = [];
          for (const resolve of resolvers) resolve();
        }
      }, activeQuietMs);
    }
  };

  const onRequest = (req: Request) => {
    if (shouldIgnore(req)) return;
    inflight.add(req);
    if (quietTimer) {
      clearTimeout(quietTimer);
      quietTimer = null;
    }
  };

  const onDone = (req: Request) => {
    if (!inflight.has(req)) return;
    inflight.delete(req);
    scheduleQuietCheck();
  };

  page.on("request", onRequest);
  page.on("requestfinished", onDone);
  page.on("requestfailed", onDone);

  return {
    pendingCount: () => inflight.size,
    waitForQuiet: async (quietMs: number, maxWaitMs: number) => {
      const start = performance.now();
      activeQuietMs = quietMs;

      if (inflight.size === 0) {
        await new Promise((r) => setTimeout(r, Math.min(quietMs, maxWaitMs)));
        if (inflight.size === 0) {
          return {
            satisfied: true,
            timedOut: false,
            elapsedMs: Math.round(performance.now() - start),
            pendingCount: 0,
          };
        }
      }

      const satisfied = await new Promise<boolean>((resolve) => {
        const onQuiet = () => {
          clearTimeout(cap);
          resolve(true);
        };
        const cap = setTimeout(() => {
          quietResolvers = quietResolvers.filter((fn) => fn !== onQuiet);
          resolve(false);
        }, maxWaitMs);

        quietResolvers.push(onQuiet);
        scheduleQuietCheck();
      });

      return {
        satisfied,
        timedOut: !satisfied,
        elapsedMs: Math.round(performance.now() - start),
        pendingCount: inflight.size,
      };
    },
    dispose: () => {
      if (quietTimer) clearTimeout(quietTimer);
      page.off("request", onRequest);
      page.off("requestfinished", onDone);
      page.off("requestfailed", onDone);
      inflight.clear();
    },
  };
}

export async function waitForFontsReady(page: Page, timeoutMs: number): Promise<{
  loaded: number;
  failed: number;
  timedOut: boolean;
  elapsedMs: number;
}> {
  const start = performance.now();
  try {
    const result = await Promise.race([
      page.evaluate(async () => {
        if (!document.fonts) {
          return { loaded: 0, failed: 0 };
        }
        await document.fonts.ready;
        let loaded = 0;
        let failed = 0;
        document.fonts.forEach((face) => {
          if (face.status === "loaded") loaded++;
          else if (face.status === "error") failed++;
        });
        return { loaded, failed };
      }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ]);

    const elapsedMs = Math.round(performance.now() - start);
    if (!result) {
      return { loaded: 0, failed: 0, timedOut: true, elapsedMs };
    }
    return { ...result, timedOut: false, elapsedMs };
  } catch {
    return {
      loaded: 0,
      failed: 0,
      timedOut: true,
      elapsedMs: Math.round(performance.now() - start),
    };
  }
}

export async function waitForImagesDecoded(page: Page, timeoutMs: number): Promise<{
  total: number;
  decoded: number;
  broken: number;
  timedOut: boolean;
  elapsedMs: number;
}> {
  const start = performance.now();
  try {
    const result = await Promise.race([
      page.evaluate(async () => {
        const imgs = Array.from(document.querySelectorAll<HTMLImageElement>("img"));
        let decoded = 0;
        let broken = 0;

        await Promise.all(
          imgs.map(async (img) => {
            // Skip offscreen native-lazy images before scroll phase triggers them
            const rect = img.getBoundingClientRect();
            const isLikelyDeferredLazy =
              img.loading === "lazy" && !img.complete && rect.top > window.innerHeight * 1.5;
            if (isLikelyDeferredLazy) return;

            if (!img.complete) {
              await new Promise<void>((res) => {
                const timer = setTimeout(res, 4000);
                const done = () => {
                  clearTimeout(timer);
                  res();
                };
                img.addEventListener("load", done, { once: true });
                img.addEventListener("error", done, { once: true });
              });
            }

            if (img.naturalWidth === 0) {
              broken++;
              return;
            }

            if (typeof img.decode === "function") {
              try {
                await Promise.race([
                  img.decode(),
                  new Promise<void>((res) => setTimeout(res, 2000)),
                ]);
              } catch {
                // Ignore decode rejection for animated/SVG edge cases
              }
            }
            decoded++;
          }),
        );

        return { total: imgs.length, decoded, broken };
      }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ]);

    const elapsedMs = Math.round(performance.now() - start);
    if (!result) {
      return { total: 0, decoded: 0, broken: 0, timedOut: true, elapsedMs };
    }
    return { ...result, timedOut: false, elapsedMs };
  } catch {
    return {
      total: 0,
      decoded: 0,
      broken: 0,
      timedOut: true,
      elapsedMs: Math.round(performance.now() - start),
    };
  }
}

/**
 * Executes the configured readiness strategy and returns granular per-phase diagnostics.
 */
export async function waitForPageReadiness(
  page: Page,
  config: ReadinessConfig,
  quietTracker: NetworkQuietTracker,
): Promise<ReadinessReport> {
  const totalStart = performance.now();
  const phases: ReadinessPhaseResult[] = [];
  let fontsLoaded = 0;
  let fontsFailed = 0;
  let imagesTotal = 0;
  let imagesDecoded = 0;
  let imagesBroken = 0;
  let hardTimedOut = false;

  const remainingMs = () =>
    Math.max(250, config.timeoutMs - Math.round(performance.now() - totalStart));

  const runLoadState = async (state: "domcontentloaded" | "load", soft = false) => {
    const start = performance.now();
    try {
      await page.waitForLoadState(state, { timeout: remainingMs() });
      phases.push({
        phase: state,
        satisfied: true,
        timedOut: false,
        elapsedMs: Math.round(performance.now() - start),
      });
    } catch (err) {
      phases.push({
        phase: state,
        satisfied: false,
        timedOut: true,
        elapsedMs: Math.round(performance.now() - start),
      });
      if (!soft) {
        hardTimedOut = true;
        throw new WebIntelError({
          code: "READINESS_TIMEOUT",
          origin: "website",
          message: `Timed out waiting for "${state}"`,
          cause: err,
        });
      }
    }
  };

  const runSelectorGate = async () => {
    if (!config.selector) return;
    const start = performance.now();
    try {
      await page.locator(config.selector).first().waitFor({
        state: "visible",
        timeout: remainingMs(),
      });
      phases.push({
        phase: "selector-visible",
        satisfied: true,
        timedOut: false,
        elapsedMs: Math.round(performance.now() - start),
        details: { selector: config.selector },
      });
    } catch (err) {
      phases.push({
        phase: "selector-visible",
        satisfied: false,
        timedOut: true,
        elapsedMs: Math.round(performance.now() - start),
        details: { selector: config.selector },
      });
      hardTimedOut = true;
      throw new WebIntelError({
        code: "SELECTOR_NOT_FOUND",
        origin: "website",
        retryable: false,
        message: `Selector "${config.selector}" did not become visible within ${config.timeoutMs}ms`,
        cause: err,
      });
    }
  };

  const runCustomCondition = async () => {
    if (!config.customExpression) return;
    const start = performance.now();
    try {
      await page.waitForFunction(config.customExpression, undefined, {
        timeout: remainingMs(),
      });
      phases.push({
        phase: "custom-condition",
        satisfied: true,
        timedOut: false,
        elapsedMs: Math.round(performance.now() - start),
      });
    } catch (err) {
      phases.push({
        phase: "custom-condition",
        satisfied: false,
        timedOut: true,
        elapsedMs: Math.round(performance.now() - start),
      });
      hardTimedOut = true;
      throw new WebIntelError({
        code: "READINESS_TIMEOUT",
        origin: "website",
        message: "Timed out waiting for custom readiness condition",
        cause: err,
      });
    }
  };

  switch (config.strategy) {
    case "domcontentloaded": {
      await runLoadState("domcontentloaded");
      break;
    }
    case "load": {
      await runLoadState("load");
      break;
    }
    case "networkidle": {
      await runLoadState("domcontentloaded");
      const quiet = await quietTracker.waitForQuiet(
        config.networkQuietMs,
        Math.min(config.networkQuietTimeoutMs, remainingMs()),
      );
      phases.push({
        phase: "network-quiet",
        satisfied: quiet.satisfied,
        timedOut: quiet.timedOut,
        elapsedMs: quiet.elapsedMs,
        details: { pendingCount: quiet.pendingCount },
      });
      if (!quiet.satisfied) hardTimedOut = true;
      break;
    }
    case "selector-visible": {
      await runLoadState("domcontentloaded");
      await runSelectorGate();
      break;
    }
    case "custom-condition": {
      await runLoadState("domcontentloaded");
      await runCustomCondition();
      break;
    }
    case "hybrid": {
      await runLoadState("domcontentloaded");
      await runLoadState("load", true);
      if (config.selector) await runSelectorGate();
      if (config.customExpression) await runCustomCondition();

      const quiet = await quietTracker.waitForQuiet(
        config.networkQuietMs,
        Math.min(config.networkQuietTimeoutMs, remainingMs()),
      );
      phases.push({
        phase: "network-quiet",
        satisfied: quiet.satisfied,
        timedOut: quiet.timedOut,
        elapsedMs: quiet.elapsedMs,
        details: { pendingCount: quiet.pendingCount },
      });
      break;
    }
  }

  if (config.waitForFonts) {
    const fontRes = await waitForFontsReady(page, Math.min(5_000, remainingMs()));
    fontsLoaded = fontRes.loaded;
    fontsFailed = fontRes.failed;
    phases.push({
      phase: "fonts-ready",
      satisfied: !fontRes.timedOut,
      timedOut: fontRes.timedOut,
      elapsedMs: fontRes.elapsedMs,
      details: { loaded: fontRes.loaded, failed: fontRes.failed },
    });
  }

  if (config.waitForImages) {
    const imgRes = await waitForImagesDecoded(page, Math.min(8_000, remainingMs()));
    imagesTotal = imgRes.total;
    imagesDecoded = imgRes.decoded;
    imagesBroken = imgRes.broken;
    phases.push({
      phase: "images-decoded",
      satisfied: !imgRes.timedOut,
      timedOut: imgRes.timedOut,
      elapsedMs: imgRes.elapsedMs,
      details: { total: imgRes.total, decoded: imgRes.decoded, broken: imgRes.broken },
    });
  }

  if (config.waitBeforeCaptureMs > 0) {
    await page.waitForTimeout(config.waitBeforeCaptureMs);
    phases.push({
      phase: "final-settle",
      satisfied: true,
      timedOut: false,
      elapsedMs: config.waitBeforeCaptureMs,
    });
  }

  return {
    strategy: config.strategy,
    satisfied: !hardTimedOut && phases.every((p) => p.satisfied || p.phase === "network-quiet" || p.phase === "load"),
    timedOut: hardTimedOut,
    totalElapsedMs: Math.round(performance.now() - totalStart),
    phases,
    fontsLoaded,
    fontsFailed,
    imagesTotal,
    imagesDecoded,
    imagesBroken,
    pendingRequestsAtEnd: quietTracker.pendingCount(),
  };
}
