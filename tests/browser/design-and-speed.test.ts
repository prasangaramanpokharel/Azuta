import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCaptureEngine } from "../../src/index.js";
import { startFixtureServer, type FixtureServer } from "../fixtures/server.js";

describe("browser: deterministic Design Audit, Sharp section cropping & fast loop", () => {
  let server: FixtureServer;
  let storeDir: string;

  beforeAll(async () => {
    server = await startFixtureServer();
    storeDir = await fs.mkdtemp(path.join(os.tmpdir(), "webintel-design-"));
  });

  afterAll(async () => {
    await fs.rm(storeDir, { recursive: true, force: true });
  });

  it("detects low contrast, tiny mobile tap targets, clipped text, and stuck opacity:0 sections", async () => {
    const engine = createCaptureEngine({
      outputDir: storeDir,
      concurrency: 2,
      logLevel: "silent",
      security: { allowlist: ["127.0.0.1"] },
    });

    try {
      const res = await engine.run({
        url: `${server.baseUrl}/design-flaws`,
        viewport: "iphone-15",
        capture: { mode: "full-page", includeSections: true },
        inspection: { enabled: true, designAudit: true },
        execution: { speedProfile: "fast" },
        reporting: { formats: ["json"] },
      });

      const audit = res.manifest.inspection?.designAudit;
      expect(audit).not.toBeNull();
      expect(audit!.designScore).toBeLessThan(90);
      expect(audit!.summary.contrastFailures).toBeGreaterThanOrEqual(1);
      expect(audit!.summary.tapTargetFailures).toBeGreaterThanOrEqual(1);
      expect(audit!.summary.clippedElements).toBeGreaterThanOrEqual(1);
      expect(audit!.summary.stuckInvisibleElements).toBeGreaterThanOrEqual(1);

      // Sharp section extraction produced sections cleanly in pages/design-flaws/sections/
      const sectionShots = res.manifest.artifacts.filter((a) =>
        a.relativePath.includes("/sections/"),
      );
      expect(sectionShots.length).toBeGreaterThanOrEqual(3);

      // Short-page scroll optimization skipped unnecessary scroll loops
      expect(res.manifest.scroll?.iterations).toBe(0);
      expect(res.manifest.scroll?.elapsedMs).toBeLessThan(100);
    } finally {
      await engine.close();
    }
  });

  it("runs parallel 3-viewport responsive capture + Sharp sections quickly", async () => {
    const engine = createCaptureEngine({
      outputDir: storeDir,
      concurrency: 3,
      logLevel: "silent",
      security: { allowlist: ["127.0.0.1"] },
    });

    try {
      const res = await engine.run({
        url: `${server.baseUrl}/basic`,
        capture: {
          mode: "responsive",
          viewports: ["desktop", "tablet", "iphone-15"],
          fullPage: true,
          includeSections: true,
        },
        execution: { speedProfile: "fast" },
        reporting: { formats: ["json"] },
      });

      expect(res.manifest.status).toBe("SUCCESS");
      expect(res.aiBrief.screenshots.length).toBeGreaterThanOrEqual(6);
      expect(res.aiBrief.designScore).toBeGreaterThanOrEqual(0);
    } finally {
      await engine.close();
    }
  });
});
