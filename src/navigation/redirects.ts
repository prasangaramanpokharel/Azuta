import type { Page, Request, Response } from "playwright";
import { WebIntelError } from "../contracts/errors.js";
import type { RedirectHop } from "../contracts/schemas/manifest.schema.js";
import type { SecretScrubber } from "../security/redactor.js";

export interface RedirectTracker {
  hops: RedirectHop[];
  finalStatus: number | null;
  dispose: () => void;
}

/**
 * Tracks main-frame navigation requests and responses to build an exact redirect chain
 * and enforce maxRedirects limits.
 */
export function attachRedirectTracker(
  page: Page,
  maxRedirects: number,
  scrubber: SecretScrubber,
): RedirectTracker {
  const hops: RedirectHop[] = [];
  const startTimes = new WeakMap<Request, number>();
  let finalStatus: number | null = null;
  let exceededError: WebIntelError | null = null;

  const onRequest = (req: Request) => {
    if (!req.isNavigationRequest() || req.frame() !== page.mainFrame()) return;
    startTimes.set(req, performance.now());
  };

  const onResponse = (res: Response) => {
    const req = res.request();
    if (!req.isNavigationRequest() || req.frame() !== page.mainFrame()) return;

    const started = startTimes.get(req) ?? performance.now();
    const durationMs = Math.max(0, Math.round(performance.now() - started));
    const status = res.status();
    finalStatus = status;

    hops.push({
      url: scrubber.sanitizeUrl(res.url()),
      status,
      method: req.method(),
      durationMs,
    });

    const redirectCount = Math.max(0, hops.length - 1);
    if (redirectCount > maxRedirects && !exceededError) {
      exceededError = new WebIntelError({
        code: "NAVIGATION_FAILED",
        origin: "website",
        message: `Exceeded maximum redirect limit (${maxRedirects})`,
        details: { redirectCount, maxRedirects },
      });
    }
  };

  page.on("request", onRequest);
  page.on("response", onResponse);

  return {
    hops,
    get finalStatus() {
      return finalStatus;
    },
    dispose: () => {
      page.off("request", onRequest);
      page.off("response", onResponse);
      if (exceededError) {
        throw exceededError;
      }
    },
  };
}
