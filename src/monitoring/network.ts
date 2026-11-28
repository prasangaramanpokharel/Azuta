import type { Page, Request, Response } from "playwright";
import type { NetworkRequestRecord } from "../contracts/schemas/manifest.schema.js";
import type { SecretScrubber } from "../security/redactor.js";

export interface NetworkMonitor {
  records: () => NetworkRequestRecord[];
  failedCount: () => number;
  httpErrorCount: () => number;
  slowCount: () => number;
  dispose: () => void;
}

interface PendingMeta {
  startedAt: number;
  method: string;
  resourceType: string;
  redirectedFrom: string | null;
}

export function attachNetworkMonitor(
  page: Page,
  scrubber: SecretScrubber,
  slowThresholdMs = 2000,
): NetworkMonitor {
  const entries: NetworkRequestRecord[] = [];
  const pending = new WeakMap<Request, PendingMeta>();
  let failed = 0;
  let httpErrors = 0;
  let slow = 0;

  const onRequest = (req: Request) => {
    pending.set(req, {
      startedAt: performance.now(),
      method: req.method(),
      resourceType: req.resourceType(),
      redirectedFrom: req.redirectedFrom() ? scrubber.sanitizeUrl(req.redirectedFrom()!.url()) : null,
    });
  };

  const onResponse = async (res: Response) => {
    const req = res.request();
    const meta = pending.get(req);
    const durationMs = meta ? Math.max(0, Math.round(performance.now() - meta.startedAt)) : null;
    const status = res.status();
    const ok = status < 400;
    if (!ok) httpErrors++;
    if (durationMs !== null && durationMs >= slowThresholdMs) slow++;

    let encodedBodySize: number | null = null;
    try {
      const contentLen = res.headers()["content-length"];
      if (contentLen && /^\d+$/.test(contentLen)) {
        encodedBodySize = Number(contentLen);
      }
    } catch {
      // Ignore header read failures on aborted responses
    }

    entries.push({
      url: scrubber.sanitizeUrl(req.url()),
      method: meta?.method ?? req.method(),
      resourceType: meta?.resourceType ?? req.resourceType(),
      status,
      ok,
      failed: false,
      failureText: null,
      durationMs,
      encodedBodySize,
      fromCache: status === 304,
      redirectedFrom: meta?.redirectedFrom ?? null,
    });
  };

  const onFailed = (req: Request) => {
    const meta = pending.get(req);
    const durationMs = meta ? Math.max(0, Math.round(performance.now() - meta.startedAt)) : null;
    failed++;

    entries.push({
      url: scrubber.sanitizeUrl(req.url()),
      method: meta?.method ?? req.method(),
      resourceType: meta?.resourceType ?? req.resourceType(),
      status: null,
      ok: false,
      failed: true,
      failureText: req.failure()?.errorText ?? "Request failed",
      durationMs,
      encodedBodySize: null,
      fromCache: false,
      redirectedFrom: meta?.redirectedFrom ?? null,
    });
  };

  page.on("request", onRequest);
  page.on("response", onResponse);
  page.on("requestfailed", onFailed);

  return {
    records: () => [...entries],
    failedCount: () => failed,
    httpErrorCount: () => httpErrors,
    slowCount: () => slow,
    dispose: () => {
      page.off("request", onRequest);
      page.off("response", onResponse);
      page.off("requestfailed", onFailed);
    },
  };
}
