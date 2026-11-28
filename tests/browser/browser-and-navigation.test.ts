import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  BrowserLifecycleManager,
  ContextPool,
  resolveViewport,
} from "../../src/browser/index.js";
import {
  AuthConfigSchema,
  DomControlsConfigSchema,
  EnvironmentConfigSchema,
  NetworkControlsConfigSchema,
  ReadinessConfigSchema,
  SecurityPolicySchema,
  WebIntelError,
  createLogger,
} from "../../src/contracts/index.js";
import {
  applyPreCaptureDomControls,
  attachNetworkQuietTracker,
  safeNavigate,
  waitForPageReadiness,
} from "../../src/navigation/index.js";
import { resolveAuthCredentials } from "../../src/security/index.js";
import { startFixtureServer, type FixtureServer } from "../fixtures/server.js";

describe("browser & navigation: M1 lifecycle, isolation, auth & readiness", () => {
  let server: FixtureServer;
  let lifecycle: BrowserLifecycleManager;
  let pool: ContextPool;
  const logger = createLogger({ level: "silent" });
  const security = SecurityPolicySchema.parse({ allowlist: ["127.0.0.1"] });

  beforeAll(async () => {
    server = await startFixtureServer();
    lifecycle = new BrowserLifecycleManager({
      engine: "chromium",
      headless: true,
      logger,
    });
    pool = new ContextPool(lifecycle, 2, logger);
  });

  afterAll(async () => {
    await lifecycle.close();
    await server.close();
  });

  it("launches Chromium cleanly, enforces isolated context storage, and releases slots", async () => {
    const url = `${server.baseUrl}/basic`;
    const auth = resolveAuthCredentials(AuthConfigSchema.parse({}), url);

    await pool.withIsolatedSession(
      {
        jobId: "iso-1",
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
        await page.evaluate(() => localStorage.setItem("leakCheck", "secret-val"));
        expect(await page.evaluate(() => localStorage.getItem("leakCheck"))).toBe("secret-val");
      },
    );

    expect(pool.activeCount()).toBe(0);

    await pool.withIsolatedSession(
      {
        jobId: "iso-2",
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
        expect(await page.evaluate(() => localStorage.getItem("leakCheck"))).toBeNull();
      },
    );
    expect(pool.activeCount()).toBe(0);
  });

  it("records redirect chains and blocks 302 redirects to cloud metadata IPs", async () => {
    const auth = resolveAuthCredentials(AuthConfigSchema.parse({}), server.baseUrl);

    await pool.withIsolatedSession(
      {
        jobId: "redir-ok",
        viewport: resolveViewport("desktop"),
        environment: EnvironmentConfigSchema.parse({}),
        security,
        networkControls: NetworkControlsConfigSchema.parse({}),
        auth,
      },
      async ({ page }) => {
        const nav = await safeNavigate(page, `${server.baseUrl}/redirect-to-basic`, {
          timeoutMs: 10_000,
          security,
          failOnHttpError: true,
          scrubber: auth.scrubber,
        });
        expect(nav.httpStatus).toBe(200);
        expect(nav.redirectChain).toHaveLength(2);
        expect(nav.redirectChain[0]?.status).toBe(302);
        expect(nav.redirectChain[1]?.status).toBe(200);
      },
    );

    await pool.withIsolatedSession(
      {
        jobId: "redir-ssrf",
        viewport: resolveViewport("desktop"),
        environment: EnvironmentConfigSchema.parse({}),
        security,
        networkControls: NetworkControlsConfigSchema.parse({}),
        auth,
      },
      async ({ page }) => {
        await expect(
          safeNavigate(page, `${server.baseUrl}/redirect-ssrf`, {
            timeoutMs: 10_000,
            security,
            failOnHttpError: true,
            scrubber: auth.scrubber,
          }),
        ).rejects.toThrow(WebIntelError);
      },
    );
  });

  it("injects Bearer token on target origin and satisfies hybrid readiness despite analytics polling", async () => {
    const protectedUrl = `${server.baseUrl}/protected`;
    const auth = resolveAuthCredentials(
      AuthConfigSchema.parse({ bearerToken: "secret-test-token-999" }),
      protectedUrl,
    );

    await pool.withIsolatedSession(
      {
        jobId: "auth-1",
        viewport: resolveViewport("desktop"),
        environment: EnvironmentConfigSchema.parse({}),
        security,
        networkControls: NetworkControlsConfigSchema.parse({}),
        auth,
      },
      async ({ page }) => {
        const nav = await safeNavigate(page, protectedUrl, {
          timeoutMs: 10_000,
          security,
          failOnHttpError: true,
          scrubber: auth.scrubber,
        });
        expect(nav.httpStatus).toBe(200);
        expect(await page.textContent("#auth-status")).toBe("Access Granted");
      },
    );

    const pollingUrl = `${server.baseUrl}/polling-analytics`;
    const pollingAuth = resolveAuthCredentials(AuthConfigSchema.parse({}), pollingUrl);

    await pool.withIsolatedSession(
      {
        jobId: "polling-1",
        viewport: resolveViewport("desktop"),
        environment: EnvironmentConfigSchema.parse({}),
        security,
        networkControls: NetworkControlsConfigSchema.parse({}),
        auth: pollingAuth,
      },
      async ({ page }) => {
        const tracker = attachNetworkQuietTracker(page, ["analytics-ping"]);
        try {
          await safeNavigate(page, pollingUrl, {
            timeoutMs: 10_000,
            security,
            failOnHttpError: true,
            scrubber: pollingAuth.scrubber,
          });
          const report = await waitForPageReadiness(
            page,
            ReadinessConfigSchema.parse({
              strategy: "hybrid",
              selector: "#ready-title",
              ignoredNetworkPatterns: ["analytics-ping"],
              networkQuietMs: 300,
            }),
            tracker,
          );
          expect(report.satisfied).toBe(true);
          expect(report.timedOut).toBe(false);
        } finally {
          tracker.dispose();
        }
      },
    );
  });

  it("applies pre-capture DOM controls (dismiss cookie banner, hide, mask bounding boxes)", async () => {
    const url = `${server.baseUrl}/basic`;
    const auth = resolveAuthCredentials(AuthConfigSchema.parse({}), url);

    await pool.withIsolatedSession(
      {
        jobId: "dom-ctrl",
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
        const applied = await applyPreCaptureDomControls(
          page,
          DomControlsConfigSchema.parse({
            dismissSelectors: ["#accept-cookies"],
            hideSelectors: ["header nav"],
            maskSelectors: ["#dynamic-clock"],
          }),
          ReadinessConfigSchema.parse({ freezeAnimations: true }),
        );
        expect(applied.dismissedSelectors).toEqual(["#accept-cookies"]);
        expect(applied.resolvedMaskRects).toHaveLength(1);
        expect(applied.resolvedMaskRects[0]?.width).toBeGreaterThan(0);
        expect(await page.locator("#cookie-banner").count()).toBe(0);
      },
    );
  });
});
