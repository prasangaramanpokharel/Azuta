import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  BrowserLifecycleManager,
  ContextPool,
  resolveViewport,
} from "../../src/browser/index.js";
import {
  captureElement,
  captureFullPage,
  captureInteractiveFlow,
  captureSections,
  captureViewport,
} from "../../src/capture/index.js";
import {
  AuthConfigSchema,
  EnvironmentConfigSchema,
  NetworkControlsConfigSchema,
  ScrollConfigSchema,
  SecurityPolicySchema,
  TilingConfigSchema,
  createLogger,
} from "../../src/contracts/index.js";
import { safeNavigate } from "../../src/navigation/index.js";
import { validateImageIntegrity } from "../../src/processing/index.js";
import { runLazyLoadScroll } from "../../src/scroll/index.js";
import { resolveAuthCredentials } from "../../src/security/index.js";
import { startFixtureServer, type FixtureServer } from "../fixtures/server.js";

describe("scroll & capture: M2-M4 full-page, tiled, lazy, element, responsive & interactive", () => {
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

  it("captures long pages (>18,000px) using tiled Sharp stitching and validates integrity", async () => {
    const url = `${server.baseUrl}/long-page`;
    const auth = resolveAuthCredentials(AuthConfigSchema.parse({}), url);

    await pool.withIsolatedSession(
      {
        jobId: "long-tiled",
        viewport: resolveViewport("desktop"),
        environment: EnvironmentConfigSchema.parse({}),
        security,
        networkControls: NetworkControlsConfigSchema.parse({}),
        auth,
      },
      async ({ page }) => {
        await safeNavigate(page, url, {
          timeoutMs: 15_000,
          security,
          failOnHttpError: true,
          scrubber: auth.scrubber,
        });
        await page.waitForLoadState("load");

        const scrollCfg = ScrollConfigSchema.parse({
          enabled: true,
          intervalMs: 20,
          stabilizeMs: 50,
          stickyHeaderMode: "hide-after-first",
        });
        await runLazyLoadScroll(page, scrollCfg);

        const raw = await captureFullPage(page, {
          format: "png",
          quality: 100,
          omitBackground: false,
          generateOptimizedCopy: false,
          scroll: scrollCfg,
          tiling: TilingConfigSchema.parse({ maxNativeHeightPx: 4000, maxTiles: 30 }),
        });

        expect(raw.captureMethod).toBe("tiled");
        expect(raw.tileCount).toBeGreaterThanOrEqual(4);

        const integrity = await validateImageIntegrity(raw.pngBuffer, {
          format: "png",
          expectedWidth: 1440,
          expectedHeight: raw.expectedHeight,
          checkBottomStrip: true,
        });
        expect(integrity.valid).toBe(true);
        expect(integrity.height).toBeGreaterThan(15_000);
        expect(integrity.bottomStripBlankDetected).toBe(false);
      },
    );
  });

  it("triggers lazy-loaded images via scroll and bounds infinite scroll", async () => {
    const lazyUrl = `${server.baseUrl}/lazy-load`;
    const auth = resolveAuthCredentials(AuthConfigSchema.parse({}), lazyUrl);

    await pool.withIsolatedSession(
      {
        jobId: "lazy-1",
        viewport: resolveViewport("desktop"),
        environment: EnvironmentConfigSchema.parse({}),
        security,
        networkControls: NetworkControlsConfigSchema.parse({}),
        auth,
      },
      async ({ page }) => {
        await safeNavigate(page, lazyUrl, {
          timeoutMs: 10_000,
          security,
          failOnHttpError: true,
          scrubber: auth.scrubber,
        });
        await page.waitForLoadState("load");

        const scrollDiag = await runLazyLoadScroll(
          page,
          ScrollConfigSchema.parse({ intervalMs: 40, stabilizeMs: 100 }),
        );
        expect(scrollDiag.stabilized).toBe(true);

        const lazyNaturalWidth = await page.evaluate(
          () => (document.getElementById("lazy-img") as HTMLImageElement).naturalWidth,
        );
        expect(lazyNaturalWidth).toBeGreaterThan(0);
      },
    );

    const infUrl = `${server.baseUrl}/infinite-scroll`;
    await pool.withIsolatedSession(
      {
        jobId: "inf-1",
        viewport: resolveViewport("desktop"),
        environment: EnvironmentConfigSchema.parse({}),
        security,
        networkControls: NetworkControlsConfigSchema.parse({}),
        auth: resolveAuthCredentials(AuthConfigSchema.parse({}), infUrl),
      },
      async ({ page }) => {
        await safeNavigate(page, infUrl, {
          timeoutMs: 10_000,
          security,
          failOnHttpError: true,
          scrubber: auth.scrubber,
        });
        await page.waitForLoadState("load");

        const scrollDiag = await runLazyLoadScroll(
          page,
          ScrollConfigSchema.parse({
            intervalMs: 20,
            stabilizeMs: 50,
            maxHeightPx: 6000,
            maxIterations: 20,
          }),
        );
        expect(scrollDiag.infiniteScrollDetected).toBe(true);
        expect(scrollDiag.truncatedByMaxHeight).toBe(true);
        expect(scrollDiag.heightDeltaPx).toBeGreaterThan(0);
      },
    );
  });

  it("captures viewport, element, auto-discovered sections, and mobile DPR dimensions", async () => {
    const url = `${server.baseUrl}/basic`;
    const auth = resolveAuthCredentials(AuthConfigSchema.parse({}), url);

    await pool.withIsolatedSession(
      {
        jobId: "mobile-1",
        viewport: resolveViewport("iphone-15"),
        environment: EnvironmentConfigSchema.parse({}),
        security,
        networkControls: NetworkControlsConfigSchema.parse({}),
        auth,
      },
      async ({ page }) => {
        await safeNavigate(page, url, {
          timeoutMs: 10_000,
          security,
          failOnHttpError: true,
          scrubber: auth.scrubber,
        });
        await page.waitForLoadState("load");

        const vp = await captureViewport(page, {
          format: "png",
          quality: 100,
          omitBackground: false,
          generateOptimizedCopy: false,
        });
        const vpIntegrity = await validateImageIntegrity(vp.pngBuffer, {
          format: "png",
          expectedWidth: 393 * 3,
          expectedHeight: 852 * 3,
        });
        expect(vpIntegrity.width).toBe(393 * 3);
        expect(Math.abs(vpIntegrity.height - 852 * 3)).toBeLessThanOrEqual(2);
        expect(vpIntegrity.truncatedDetected).toBe(false);

        const el = await captureElement(page, {
          selector: "#hero",
          paddingPx: 8,
          format: "png",
          quality: 100,
          omitBackground: false,
          generateOptimizedCopy: false,
        });
        const elIntegrity = await validateImageIntegrity(el.pngBuffer, { format: "png" });
        expect(elIntegrity.valid).toBe(true);

        const sections = await captureSections(page, {
          selectors: [],
          autoDiscoverLandmarks: true,
          format: "png",
          quality: 100,
          omitBackground: false,
          generateOptimizedCopy: false,
        });
        expect(sections.length).toBeGreaterThanOrEqual(3);
      },
    );
  });

  it("captures interactive state transitions step by step", async () => {
    const url = `${server.baseUrl}/interactive`;
    const auth = resolveAuthCredentials(AuthConfigSchema.parse({}), url);

    await pool.withIsolatedSession(
      {
        jobId: "interactive-1",
        viewport: resolveViewport("desktop"),
        environment: EnvironmentConfigSchema.parse({}),
        security,
        networkControls: NetworkControlsConfigSchema.parse({}),
        auth,
      },
      async ({ page }) => {
        await safeNavigate(page, url, {
          timeoutMs: 10_000,
          security,
          failOnHttpError: true,
          scrubber: auth.scrubber,
        });
        await page.waitForLoadState("load");

        const captures = await captureInteractiveFlow(page, {
          steps: [
            { name: "fill-name", action: "fill", selector: "#name-input", value: "Alice", sensitive: false, capture: true },
            { name: "open-panel", action: "click", selector: "#toggle-btn", capture: true },
            { action: "waitForSelector", selector: "#panel", timeoutMs: 3000, capture: false },
          ],
          fullPage: false,
          format: "png",
          quality: 100,
          omitBackground: false,
          generateOptimizedCopy: false,
          security,
          scrubber: auth.scrubber,
        });

        expect(captures).toHaveLength(2);
        expect(await page.textContent("#panel")).toBe("Opened!");
        expect(Buffer.compare(captures[0]!.pngBuffer, captures[1]!.pngBuffer)).not.toBe(0);
      },
    );
  });
});
