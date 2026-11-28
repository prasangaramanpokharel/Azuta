import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCaptureEngine, WebsiteCapture } from "../../src/index.js";
import { startFixtureServer, type FixtureServer } from "../fixtures/server.js";

const execFileAsync = promisify(execFile);

describe("integration: end-to-end engine, baselines, reports, AI hook & CLI", () => {
  let server: FixtureServer;
  let storeDir: string;

  beforeAll(async () => {
    server = await startFixtureServer();
    storeDir = await fs.mkdtemp(path.join(os.tmpdir(), "webintel-e2e-"));
  });

  afterAll(async () => {
    await fs.rm(storeDir, { recursive: true, force: true });
  });

  it("runs full pipeline: capture, optimized copy, DOM/CWV inspection, all 5 reports & baseline visual match", async () => {
    let aiInvoked = false;
    const engine = new WebsiteCapture({
      output: storeDir,
      browser: "chromium",
      headless: true,
      concurrency: 2,
      logLevel: "silent",
      security: { allowlist: ["127.0.0.1"] },
      aiAdapter: {
        analyze: async ({ manifest, imagePaths }) => {
          aiInvoked = true;
          return {
            provider: "mock",
            model: "mock-v1",
            summary: `Analyzed ${manifest.jobId} (${imagePaths.length} images)`,
            hypotheses: ["Deterministic checks passed"],
            generatedAt: new Date().toISOString(),
          };
        },
      },
    });

    const events: string[] = [];
    engine.on("job:queued", () => events.push("queued"));
    engine.on("job:started", () => events.push("started"));
    engine.on("job:completed", () => events.push("completed"));

    try {
      // First run: capture and approve baseline
      const first = await engine.run({
        url: `${server.baseUrl}/basic`,
        capture: { mode: "full-page", format: "png", quality: 100, generateOptimizedCopy: true },
        viewport: "desktop",
        domControls: {
          dismissSelectors: ["#accept-cookies"],
          maskSelectors: ["#dynamic-clock"],
        },
        readiness: { strategy: "hybrid", freezeAnimations: true },
        reporting: { formats: ["json", "html", "markdown", "junit", "sarif"] },
      });

      expect(first.manifest.status).toBe("SUCCESS");
      expect(first.reports).toHaveLength(5);
      expect(first.manifest.artifacts.some((a) => a.kind === "optimized-screenshot")).toBe(true);
      expect(aiInvoked).toBe(true);
      expect(first.aiAnalysis?.provider).toBe("mock");
      expect(events).toEqual(["queued", "started", "completed"]);

      const masterShot = first.manifest.artifacts.find((a) => a.kind === "screenshot");
      expect(masterShot).toBeDefined();
      const masterBuf = await fs.readFile(masterShot!.path);
      await engine.baselines.approveBaseline("basic-desktop", masterBuf);

      // Second run: compare against approved baseline with selector masking
      const second = await engine.run({
        url: `${server.baseUrl}/basic`,
        capture: { mode: "full-page", format: "png" },
        domControls: {
          dismissSelectors: ["#accept-cookies"],
          maskSelectors: ["#dynamic-clock"],
        },
        readiness: { strategy: "hybrid", freezeAnimations: true },
        visual: {
          enabled: true,
          baselineKey: "basic-desktop",
          failOnMismatch: true,
        },
        reporting: { formats: ["json", "html"] },
      });

      expect(second.manifest.visualComparison).not.toBeNull();
      expect(second.manifest.visualComparison?.passed).toBe(true);
      expect(second.manifest.visualComparison?.diffPixels).toBe(0);
      expect(second.manifest.visualComparison?.ssim).toBe(1);
    } finally {
      await engine.close();
    }
  });

  it("supports responsive matrix, multi-page batching, and failure-only traces", async () => {
    const engine = createCaptureEngine({
      outputDir: storeDir,
      concurrency: 2,
      logLevel: "silent",
      security: { allowlist: ["127.0.0.1"] },
    });

    try {
      const responsive = await engine.capture({
        url: `${server.baseUrl}/basic`,
        capture: {
          mode: "responsive",
          viewports: ["desktop", "iphone-15"],
          fullPage: true,
        },
        reporting: { formats: ["json", "html"] },
      });

      const shots = responsive.manifest.artifacts.filter((a) => a.kind === "screenshot");
      expect(shots).toHaveLength(2);
      expect(shots[0]!.integrity?.width).toBe(1440);
      expect(shots[1]!.integrity?.width).toBe(393 * 3);

      const batch = await engine.runBatch([
        {
          url: `${server.baseUrl}/errors-and-broken`,
          monitoring: { console: true, network: true, performance: true, trace: "on-failure" },
          reporting: { formats: ["json"] },
        },
        {
          url: `${server.baseUrl}/basic`,
          reporting: { formats: ["json"] },
        },
      ]);

      expect(batch.summary.totalJobs).toBe(2);
      expect(batch.summary.totalConsoleErrors).toBeGreaterThanOrEqual(1);
      expect(batch.summary.totalBrokenImages).toBeGreaterThanOrEqual(1);
      const errArtifacts = batch.outcomes[0]!.manifest.artifacts;
      expect(errArtifacts.some((a) => a.kind === "trace")).toBe(true);
    } finally {
      await engine.close();
    }
  });

  it("runs compiled CLI commands (doctor, capture, report, baseline)", async () => {
    const cliPath = path.resolve("dist/cli/index.js");

    const doctor = await execFileAsync("node", [cliPath, "doctor"]);
    const doctorJson = JSON.parse(doctor.stdout);
    expect(doctorJson.status).toBe("ok");

    const cliOutDir = path.join(storeDir, "cli-test");
    const cap = await execFileAsync("node", [
      cliPath,
      "capture",
      `${server.baseUrl}/basic`,
      "--allow-private",
      "--output",
      cliOutDir,
      "--report",
      "json,html,markdown",
      "--dismiss",
      "#accept-cookies",
    ]);
    const capJson = JSON.parse(cap.stdout);
    expect(capJson.status).toBe("SUCCESS");
    expect(capJson.artifacts.length).toBeGreaterThanOrEqual(1);
    expect(capJson.reports).toHaveLength(3);

    const rep = await execFileAsync("node", [
      cliPath,
      "report",
      "--input",
      path.join(cliOutDir, "metadata", capJson.jobId),
      "--output",
      cliOutDir,
      "--formats",
      "junit,sarif",
    ]);
    const repFiles = JSON.parse(rep.stdout);
    expect(repFiles).toHaveLength(2);
  });

  it("handles tall iphone-15 with generateOptimizedCopy, nested route/section folders & compare outDir", async () => {
    const engine = createCaptureEngine({
      outputDir: storeDir,
      logLevel: "silent",
      security: { allowlist: ["127.0.0.1"] },
    });

    try {
      const tallMobile = await engine.run({
        url: `${server.baseUrl}/long-page`,
        viewport: "iphone-15",
        capture: {
          mode: "full-page",
          format: "png",
          quality: 100,
          generateOptimizedCopy: true,
          includeSections: true,
        },
        scroll: { enabled: true, intervalMs: 15, stabilizeMs: 50 },
        tiling: { maxNativeHeightPx: 4000, maxTiles: 45 },
        reporting: { formats: ["json", "html"] },
      });

      // Succeeds without crashing even when 3x DPR height exceeds WebP 16,383px limit
      expect(["SUCCESS", "PARTIAL"]).toContain(tallMobile.manifest.status);
      const fullShot = tallMobile.manifest.artifacts.find((a) => a.id === "full-page");
      expect(fullShot?.relativePath).toContain("/pages/long-page/full-page.png");
      const optShot = tallMobile.manifest.artifacts.find((a) => a.kind === "optimized-screenshot");
      expect(optShot).toBeDefined();

      // Verify structured compare outDir
      const cmpDir = path.join(storeDir, "compare-bundle");
      const cmp = await engine.compare(fullShot!.path, fullShot!.path, { outDir: cmpDir });
      expect(cmp.result.passed).toBe(true);
      const files = await fs.readdir(cmpDir);
      expect(files).toEqual(
        expect.arrayContaining(["baseline.png", "current.png", "diff.png", "comparison.json"]),
      );
    } finally {
      await engine.close();
    }
  }, 60_000);
});
