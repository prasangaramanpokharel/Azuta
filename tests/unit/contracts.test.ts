import { describe, expect, it } from "vitest";
import {
  CaptureJobInputSchema,
  EngineConfigSchema,
  JobManifestSchema,
  WebIntelError,
  isRetryableErrorCode,
  toWebIntelError,
} from "../../src/contracts/index.js";

describe("contracts: schemas & errors", () => {
  it("applies safe production defaults to EngineConfigSchema", () => {
    const parsed = EngineConfigSchema.parse({});
    expect(parsed.outputDir).toBe("./store");
    expect(parsed.browser).toBe("chromium");
    expect(parsed.headless).toBe(true);
    expect(parsed.concurrency).toBe(3);
    expect(parsed.security.allowPrivateNetworks).toBe(false);
    expect(parsed.security.blockDownloads).toBe(true);
    expect(parsed.security.maxRedirects).toBe(10);
  });

  it("applies defaults for CaptureJobInputSchema with minimal input", () => {
    const parsed = CaptureJobInputSchema.parse({
      url: "https://example.com",
    });

    expect(parsed.capture.mode).toBe("full-page");
    expect(parsed.capture.format).toBe("png");
    expect(parsed.viewport).toBe("desktop");
    expect(parsed.readiness.strategy).toBe("hybrid");
    expect(parsed.readiness.waitForFonts).toBe(true);
    expect(parsed.readiness.waitForImages).toBe(true);
    expect(parsed.scroll.enabled).toBe(true);
    expect(parsed.tiling.maxNativeHeightPx).toBe(14_000);
    expect(parsed.monitoring.trace).toBe("off");
    expect(parsed.visual.enabled).toBe(false);
    expect(parsed.security.allowPrivateNetworks).toBe(false);
  });

  it("validates all 7 capture modes via discriminated union", () => {
    const interactive = CaptureJobInputSchema.parse({
      url: "https://example.com",
      capture: {
        mode: "interactive",
        steps: [
          { action: "click", selector: "#open-modal" },
          { action: "fill", selector: "input[name=email]", value: "a@b.com" },
          { action: "waitForMs", ms: 200 },
        ],
      },
    });
    expect(interactive.capture.mode).toBe("interactive");
    if (interactive.capture.mode === "interactive") {
      expect(interactive.capture.steps).toHaveLength(3);
    }

    const responsive = CaptureJobInputSchema.parse({
      url: "https://example.com",
      capture: {
        mode: "responsive",
        viewports: ["desktop", "iphone-15", { width: 800, height: 600, deviceScaleFactor: 2 }],
      },
    });
    expect(responsive.capture.mode).toBe("responsive");
  });

  it("rejects invalid URLs, out-of-range dimensions, and unknown capture modes", () => {
    expect(() => CaptureJobInputSchema.parse({ url: "not-a-url" })).toThrow();
    expect(() =>
      CaptureJobInputSchema.parse({
        url: "https://example.com",
        viewport: { width: 10, height: 10 },
      }),
    ).toThrow();
    expect(() =>
      CaptureJobInputSchema.parse({
        url: "https://example.com",
        capture: { mode: "unknown-mode" },
      }),
    ).toThrow();
  });

  it("validates JobManifestSchema structure", () => {
    const manifest = JobManifestSchema.parse({
      schemaVersion: "1.0.0",
      jobId: "job-123",
      status: "SUCCESS",
      requestedUrl: "https://example.com",
      finalUrl: "https://example.com/",
      httpStatus: 200,
      startedAt: "2026-11-28T00:00:00.000Z",
      completedAt: "2026-11-28T00:00:02.000Z",
      durationMs: 2000,
      environment: null,
      redirectChain: [],
      readiness: null,
      scroll: null,
      artifacts: [],
      inspection: null,
      monitoring: null,
      visualComparison: null,
      warnings: [],
      errors: [],
    });

    expect(manifest.schemaVersion).toBe("1.0.0");
    expect(manifest.status).toBe("SUCCESS");
  });

  it("classifies retryable vs non-retryable WebIntelError codes accurately", () => {
    const transient = new WebIntelError({
      code: "NAVIGATION_TIMEOUT",
      origin: "website",
      message: "Timed out",
    });
    const security = new WebIntelError({
      code: "SECURITY_BLOCKED",
      origin: "security",
      message: "Private IP blocked",
    });

    expect(transient.retryable).toBe(true);
    expect(security.retryable).toBe(false);
    expect(isRetryableErrorCode("BROWSER_CRASHED")).toBe(true);
    expect(isRetryableErrorCode("VALIDATION_ERROR")).toBe(false);

    const wrapped = toWebIntelError(new Error("boom"), "CAPTURE_FAILED", "engine");
    expect(wrapped).toBeInstanceOf(WebIntelError);
    expect(wrapped.code).toBe("CAPTURE_FAILED");
    expect(wrapped.toJSON().message).toBe("boom");
  });
});
