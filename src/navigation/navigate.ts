import type { Page } from "playwright";
import { WebIntelError } from "../contracts/errors.js";
import type { SecurityPolicy } from "../contracts/schemas/common.schema.js";
import type { RedirectHop } from "../contracts/schemas/manifest.schema.js";
import type { SecretScrubber } from "../security/redactor.js";
import { assertUrlAllowed, type DnsLookupFn } from "../security/url-guard.js";
import { attachRedirectTracker } from "./redirects.js";

export interface NavigateOptions {
  timeoutMs: number;
  security: SecurityPolicy;
  failOnHttpError: boolean;
  scrubber: SecretScrubber;
  dnsLookup?: DnsLookupFn | undefined;
}

export interface NavigationOutcome {
  requestedUrl: string;
  finalUrl: string;
  httpStatus: number | null;
  redirectChain: RedirectHop[];
  elapsedMs: number;
}

/**
 * Performs preflight SSRF check, safe Playwright navigation, redirect tracking,
 * and optional HTTP error enforcement.
 */
export async function safeNavigate(
  page: Page,
  targetUrl: string,
  options: NavigateOptions,
): Promise<NavigationOutcome> {
  await assertUrlAllowed(targetUrl, options.security, options.dnsLookup);

  const started = performance.now();
  const tracker = attachRedirectTracker(page, options.security.maxRedirects, options.scrubber);

  let responseStatus: number | null = null;
  try {
    const response = await page.goto(targetUrl, {
      waitUntil: "commit",
      timeout: options.timeoutMs,
    });
    responseStatus = response?.status() ?? tracker.finalStatus;
  } catch (err) {
    tracker.dispose();
    const message = err instanceof Error ? err.message : String(err);
    const isTimeout = /timeout/i.test(message);
    throw new WebIntelError({
      code: isTimeout ? "NAVIGATION_TIMEOUT" : "NAVIGATION_FAILED",
      origin: "website",
      message: options.scrubber.scrubText(`Navigation to "${targetUrl}" failed: ${message}`),
      cause: err,
    });
  }

  tracker.dispose();

  const finalUrl = options.scrubber.sanitizeUrl(page.url());
  const elapsedMs = Math.max(0, Math.round(performance.now() - started));

  if (options.failOnHttpError && responseStatus !== null && responseStatus >= 400) {
    throw new WebIntelError({
      code: "NAVIGATION_FAILED",
      origin: "website",
      retryable: false,
      message: `HTTP ${responseStatus} error navigating to "${finalUrl}"`,
      details: { httpStatus: responseStatus, finalUrl },
    });
  }

  return {
    requestedUrl: options.scrubber.sanitizeUrl(targetUrl),
    finalUrl,
    httpStatus: responseStatus,
    redirectChain: tracker.hops,
    elapsedMs,
  };
}
