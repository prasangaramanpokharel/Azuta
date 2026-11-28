import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { JobManifestSchema, type JobManifest } from "../../src/contracts/index.js";
import {
  buildExecutiveBatchSummary,
  exportReportsForManifest,
} from "../../src/reporting/index.js";
import { LocalFilesystemStorage } from "../../src/storage/index.js";

describe("reporting: JSON, HTML, Markdown, JUnit & SARIF exporters", () => {
  let tmpDir: string;

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "webintel-rep-"));
  });

  afterAll(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  const sampleManifest: JobManifest = JobManifestSchema.parse({
    schemaVersion: "1.0.0",
    jobId: "rep-job-1",
    status: "PARTIAL",
    requestedUrl: "https://example.com",
    finalUrl: "https://example.com/",
    httpStatus: 200,
    startedAt: "2026-11-28T00:00:00.000Z",
    completedAt: "2026-11-28T00:00:01.500Z",
    durationMs: 1500,
    environment: {
      osPlatform: "darwin",
      osRelease: "24.0.0",
      nodeVersion: "v24.22.0",
      playwrightVersion: "1.65.1",
      browserEngine: "chromium",
      browserVersion: "159.0",
      viewport: { width: 1440, height: 1000, deviceScaleFactor: 1, isMobile: false, hasTouch: false },
      locale: "en-US",
      timezoneId: "UTC",
      colorScheme: "light",
      reducedMotion: "no-preference",
      userAgent: null,
    },
    redirectChain: [],
    readiness: {
      strategy: "hybrid",
      satisfied: true,
      timedOut: false,
      totalElapsedMs: 250,
      phases: [],
      fontsLoaded: 2,
      fontsFailed: 0,
      imagesTotal: 3,
      imagesDecoded: 2,
      imagesBroken: 1,
      pendingRequestsAtEnd: 0,
    },
    scroll: null,
    artifacts: [],
    inspection: {
      title: "Sample",
      lang: "en",
      canonicalUrl: null,
      metaDescription: null,
      robots: null,
      viewportMeta: null,
      openGraph: {},
      documentDimensions: {
        scrollWidth: 1460,
        scrollHeight: 2000,
        innerWidth: 1440,
        innerHeight: 1000,
        horizontalOverflowPx: 20,
      },
      headings: [],
      headingWarnings: [],
      linksSummary: { total: 1, internal: 1, external: 0, emptyOrInvalid: 0 },
      imagesSummary: { total: 3, broken: 1, missingAlt: 1, entries: [] },
      accessibilitySummary: {
        ariaSnapshot: null,
        missingLandmarks: ["main"],
        unlabeledInteractiveCount: 2,
        duplicateIdCount: 0,
      },
    },
    monitoring: {
      consoleEntries: [
        { type: "error", origin: "website", text: "Boom <script>", timestamp: "2026-11-28T00:00:01Z" },
      ],
      consoleErrorCount: 1,
      consoleWarningCount: 0,
      pageErrorCount: 0,
      networkRequests: [],
      failedRequestCount: 0,
      httpErrorCount: 0,
      slowRequestCount: 0,
      performance: null,
    },
    visualComparison: null,
    warnings: ["1 broken image"],
    errors: [],
  });

  it("exports all 5 report formats cleanly and prevents HTML XSS injection", async () => {
    const storage = new LocalFilesystemStorage(tmpDir);
    const written = await exportReportsForManifest(
      sampleManifest,
      ["json", "html", "markdown", "junit", "sarif"],
      storage,
    );

    expect(written).toHaveLength(5);

    const html = await storage.readText("reports", "rep-job-1/report.html");
    expect(html).toContain("WebIntel Capture Report");
    expect(html).toContain("Boom &lt;script&gt;");
    expect(html).not.toContain("Boom <script>");

    const junit = await storage.readText("reports", "rep-job-1/junit.xml");
    expect(junit).toContain("<testsuite");
    expect(junit).toContain("console-errors:rep-job-1");

    const sarif = JSON.parse(await storage.readText("reports", "rep-job-1/report.sarif"));
    expect(sarif.version).toBe("2.1.0");
    expect(sarif.runs[0].results.length).toBeGreaterThanOrEqual(4);

    const summary = buildExecutiveBatchSummary([sampleManifest]);
    expect(summary.totalJobs).toBe(1);
    expect(summary.partial).toBe(1);
    expect(summary.totalConsoleErrors).toBe(1);
    expect(summary.totalBrokenImages).toBe(1);
  });
});
