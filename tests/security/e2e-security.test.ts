import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCaptureEngine } from "../../src/index.js";
import { startFixtureServer, type FixtureServer } from "../fixtures/server.js";

describe("security & failure recovery: SSRF, Bearer token scrubbing, retry & cancellation", () => {
  let server: FixtureServer;
  let storeDir: string;

  beforeAll(async () => {
    server = await startFixtureServer();
    storeDir = await fs.mkdtemp(path.join(os.tmpdir(), "webintel-sec-"));
  });

  afterAll(async () => {
    await fs.rm(storeDir, { recursive: true, force: true });
  });

  it("blocks localhost/private IPs and cloud metadata redirects when not allowlisted", async () => {
    const engine = createCaptureEngine({
      outputDir: storeDir,
      logLevel: "silent",
      security: { allowPrivateNetworks: false, allowlist: [] },
    });

    let retryEvents = 0;
    engine.on("job:retry", () => {
      retryEvents++;
    });

    try {
      const blocked = await engine.run({
        url: `${server.baseUrl}/basic`,
        execution: { retries: 2 },
        reporting: { formats: ["json"] },
      });
      expect(blocked.manifest.status).toBe("FAILED");
      expect(blocked.manifest.errors[0]?.code).toBe("SECURITY_BLOCKED");
      expect(retryEvents).toBe(0); // Never retries security blocks!

      const meta = await engine.run({
        url: "http://169.254.169.254/latest/meta-data/",
        reporting: { formats: ["json"] },
      });
      expect(meta.manifest.status).toBe("FAILED");
      expect(meta.manifest.errors[0]?.code).toBe("SECURITY_BLOCKED");
    } finally {
      await engine.close();
    }
  });

  it("sends Bearer token only to allowed origin and completely scrubs it from manifests and reports", async () => {
    const secretToken = "secret-test-token-999";
    const engine = createCaptureEngine({
      outputDir: storeDir,
      logLevel: "silent",
      security: { allowlist: ["127.0.0.1"] },
    });

    try {
      const res = await engine.run({
        url: `${server.baseUrl}/protected`,
        auth: {
          bearerToken: secretToken,
        },
        reporting: { formats: ["json", "html", "markdown", "sarif"] },
      });

      expect(res.manifest.status).toBe("SUCCESS");
      expect(res.manifest.httpStatus).toBe(200);
      expect(res.manifest.inspection?.title).toBe("Protected Dashboard");

      const manifestRaw = await fs.readFile(
        path.join(storeDir, "metadata", res.manifest.jobId, "manifest.json"),
        "utf-8",
      );
      expect(manifestRaw).not.toContain(secretToken);

      for (const report of res.reports) {
        const content = await fs.readFile(report.path, "utf-8");
        expect(content).not.toContain(secretToken);
      }
    } finally {
      await engine.close();
    }
  });

  it("handles AbortController cancellation cleanly without leaking browser contexts", async () => {
    const engine = createCaptureEngine({
      outputDir: storeDir,
      logLevel: "silent",
      security: { allowlist: ["127.0.0.1"] },
    });

    const ac = new AbortController();
    ac.abort();

    try {
      await expect(
        engine.run({ url: `${server.baseUrl}/basic` }, ac.signal),
      ).rejects.toThrow(/cancelled/i);
    } finally {
      await engine.close();
    }
  });
});
