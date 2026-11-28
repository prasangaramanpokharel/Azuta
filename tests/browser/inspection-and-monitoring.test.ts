import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  BrowserLifecycleManager,
  ContextPool,
  resolveViewport,
} from "../../src/browser/index.js";
import {
  AuthConfigSchema,
  EnvironmentConfigSchema,
  InspectionConfigSchema,
  NetworkControlsConfigSchema,
  SecurityPolicySchema,
  createLogger,
} from "../../src/contracts/index.js";
import { inspectWebsite } from "../../src/inspection/index.js";
import {
  attachConsoleMonitor,
  attachNetworkMonitor,
  collectPerformanceMetrics,
  installPerformanceObservers,
} from "../../src/monitoring/index.js";
import { safeNavigate } from "../../src/navigation/index.js";
import { resolveAuthCredentials } from "../../src/security/index.js";
import { startFixtureServer, type FixtureServer } from "../fixtures/server.js";

describe("inspection & monitoring: M5-M6 DOM, a11y, console, network & performance", () => {
  let server: FixtureServer;
  let lifecycle: BrowserLifecycleManager;
  let pool: ContextPool;
  const logger = createLogger({ level: "silent" });
  const security = SecurityPolicySchema.parse({ allowlist: ["127.0.0.1"] });

  beforeAll(async () => {
    server = await startFixtureServer();
    lifecycle = new BrowserLifecycleManager({ engine: "chromium", headless: true, logger });
    pool = new ContextPool(lifecycle, 2, logger);
  });

  afterAll(async () => {
    await lifecycle.close();
    await server.close();
  });

  it("extracts DOM metadata, headings, links, images, and accessibility snapshot on /basic", async () => {
    const url = `${server.baseUrl}/basic`;
    const auth = resolveAuthCredentials(AuthConfigSchema.parse({}), url);

    await pool.withIsolatedSession(
      {
        jobId: "inspect-1",
        viewport: resolveViewport("desktop"),
        environment: EnvironmentConfigSchema.parse({}),
        security,
        networkControls: NetworkControlsConfigSchema.parse({}),
        auth,
      },
      async ({ page }) => {
        await installPerformanceObservers(page);
        await safeNavigate(page, url, {
          timeoutMs: 10_000,
          security,
          failOnHttpError: true,
          scrubber: auth.scrubber,
        });
        await page.waitForLoadState("load");

        const inspection = await inspectWebsite(
          page,
          InspectionConfigSchema.parse({ depth: "deep", includeAccessibilityTree: true }),
          auth.scrubber,
        );

        expect(inspection.title).toBe("Basic Fixture");
        expect(inspection.lang).toBe("en");
        expect(inspection.canonicalUrl).toBe("https://example.test/basic");
        expect(inspection.metaDescription).toBe("A deterministic fixture page");
        expect(inspection.headings.length).toBeGreaterThanOrEqual(2);
        expect(inspection.linksSummary.internal).toBe(1);
        expect(inspection.accessibilitySummary.ariaSnapshot).toContain("heading");

        const perf = await collectPerformanceMetrics(page);
        expect(perf.ttfbMs.status).toBe("measured");
        expect(perf.domContentLoadedMs.status).toBe("measured");
      },
    );
  });

  it("captures console errors, uncaught pageerror, 404/500 network responses, and broken images", async () => {
    const url = `${server.baseUrl}/errors-and-broken`;
    const auth = resolveAuthCredentials(AuthConfigSchema.parse({}), url);

    await pool.withIsolatedSession(
      {
        jobId: "mon-1",
        viewport: resolveViewport("desktop"),
        environment: EnvironmentConfigSchema.parse({}),
        security,
        networkControls: NetworkControlsConfigSchema.parse({}),
        auth,
      },
      async ({ page }) => {
        const consoleMon = attachConsoleMonitor(page, auth.scrubber);
        const netMon = attachNetworkMonitor(page, auth.scrubber, 2000);

        try {
          await safeNavigate(page, url, {
            timeoutMs: 10_000,
            security,
            failOnHttpError: false,
            scrubber: auth.scrubber,
          });
          await page.waitForLoadState("load");
          await page.waitForTimeout(100); // allow setTimeout uncaught exception & fetch /api-500

          const inspection = await inspectWebsite(
            page,
            InspectionConfigSchema.parse({ depth: "standard" }),
            auth.scrubber,
          );

          expect(inspection.imagesSummary.total).toBe(2);
          expect(inspection.imagesSummary.broken).toBe(1);
          expect(inspection.imagesSummary.missingAlt).toBe(1);

          expect(consoleMon.errorCount()).toBeGreaterThanOrEqual(1);
          expect(consoleMon.warningCount()).toBeGreaterThanOrEqual(1);
          expect(consoleMon.pageErrorCount()).toBe(1);
          expect(consoleMon.entries.every((e) => e.origin === "website")).toBe(true);

          expect(netMon.httpErrorCount()).toBeGreaterThanOrEqual(2); // /missing-image.png 404 + /api-500 500
          const records = netMon.records();
          expect(records.some((r) => r.url.includes("/api-500") && r.status === 500)).toBe(true);
        } finally {
          consoleMon.dispose();
          netMon.dispose();
        }
      },
    );
  });
});
