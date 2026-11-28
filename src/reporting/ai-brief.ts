import type {
  DesignIssue,
  DiffRegion,
  JobManifest,
  MeasuredMetric,
} from "../contracts/schemas/manifest.schema.js";

export interface AiBrief {
  schemaVersion: "1.0.0";
  jobId: string;
  status: JobManifest["status"];
  url: string;
  finalUrl: string | null;
  httpStatus: number | null;
  durationMs: number;
  designScore: number | null;
  designScoreDelta: number | null;
  overflowPx: number | null;
  brokenImages: number | null;
  consoleErrors: number;
  pageErrors: number;
  failedRequests: number;
  httpErrors: number;
  cwv: {
    ttfbMs: number | string;
    fcpMs: number | string;
    lcpMs: number | string;
    cls: number | string;
  };
  topDesignIssues: DesignIssue[];
  screenshots: Array<{ id: string; label: string; path: string }>;
  diff: {
    passed: boolean;
    diffPixels: number;
    diffPercent: number;
    ssim: number;
    diffImagePath: string | null;
    topRegions: DiffRegion[];
  } | null;
  warnings: string[];
  errors: JobManifest["errors"];
}

function compactMetric(m: MeasuredMetric | undefined): number | string {
  if (!m || m.status !== "measured" || m.value === null) {
    return m?.status ?? "unavailable";
  }
  return m.value;
}

/**
 * Produces an ultra-compact (~1-2 KB) AI-ready summary from a full JobManifest
 * so AI agents inspect designScore, actionable fixes, and artifact paths without
 * wasting context window on hundreds of raw network records.
 */
export function buildAiBrief(manifest: JobManifest, previousManifest?: JobManifest): AiBrief {
  const designAudit = manifest.inspection?.designAudit ?? null;
  const prevScore = previousManifest?.inspection?.designAudit?.designScore ?? null;
  const designScore = designAudit?.designScore ?? null;
  const designScoreDelta =
    designScore !== null && prevScore !== null ? designScore - prevScore : null;

  const perf = manifest.monitoring?.performance;

  return {
    schemaVersion: "1.0.0",
    jobId: manifest.jobId,
    status: manifest.status,
    url: manifest.requestedUrl,
    finalUrl: manifest.finalUrl,
    httpStatus: manifest.httpStatus,
    durationMs: manifest.durationMs,
    designScore,
    designScoreDelta,
    overflowPx: manifest.inspection?.documentDimensions.horizontalOverflowPx ?? null,
    brokenImages: manifest.inspection?.imagesSummary.broken ?? null,
    consoleErrors: manifest.monitoring?.consoleErrorCount ?? 0,
    pageErrors: manifest.monitoring?.pageErrorCount ?? 0,
    failedRequests: manifest.monitoring?.failedRequestCount ?? 0,
    httpErrors: manifest.monitoring?.httpErrorCount ?? 0,
    cwv: {
      ttfbMs: compactMetric(perf?.ttfbMs),
      fcpMs: compactMetric(perf?.firstContentfulPaintMs),
      lcpMs: compactMetric(perf?.largestContentfulPaintMs),
      cls: compactMetric(perf?.cumulativeLayoutShift),
    },
    topDesignIssues: (designAudit?.issues ?? []).slice(0, 12),
    screenshots: manifest.artifacts
      .filter((a) => a.kind === "screenshot")
      .map((a) => ({ id: a.id, label: a.label, path: a.path })),
    diff: manifest.visualComparison
      ? {
          passed: manifest.visualComparison.passed,
          diffPixels: manifest.visualComparison.diffPixels,
          diffPercent: manifest.visualComparison.diffPercent,
          ssim: manifest.visualComparison.ssim,
          diffImagePath: manifest.visualComparison.diffImagePath,
          topRegions: manifest.visualComparison.regions.slice(0, 8),
        }
      : null,
    warnings: manifest.warnings.slice(0, 10),
    errors: manifest.errors,
  };
}
