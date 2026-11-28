import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startFixtureServer, type FixtureServer } from "../fixtures/server.js";

describe("integration: warm MCP server (webintel mcp)", () => {
  let server: FixtureServer;
  let storeDir: string;

  beforeAll(async () => {
    server = await startFixtureServer();
    storeDir = await fs.mkdtemp(path.join(os.tmpdir(), "webintel-mcp-"));
  });

  afterAll(async () => {
    await fs.rm(storeDir, { recursive: true, force: true });
  });

  it("exposes all 6 tools and executes single-call webintel_ui_check + warm webintel_ui_loop_step", async () => {
    const transport = new StdioClientTransport({
      command: "node",
      args: [
        path.resolve("dist/cli/index.js"),
        "mcp",
        "--output",
        storeDir,
        "--allow-private",
      ],
    });

    const client = new Client({ name: "webintel-test-client", version: "0.1.0" });
    await client.connect(transport);

    try {
      const toolsRes = await client.listTools();
      const toolNames = toolsRes.tools.map((t) => t.name);
      expect(toolNames).toEqual(
        expect.arrayContaining([
          "webintel_ui_check",
          "webintel_ui_loop_step",
          "webintel_interactive_test",
          "webintel_seo_audit",
          "webintel_compare",
          "webintel_approve_baseline",
        ]),
      );

      // Call 1: webintel_ui_check (cold browser launch + responsive + sections + design audit)
      const checkRes = await client.callTool({
        name: "webintel_ui_check",
        arguments: {
          url: `${server.baseUrl}/design-flaws`,
          viewports: ["desktop", "iphone-15"],
          withSections: true,
          allowPrivate: true,
          fast: true,
        },
      });
      const checkText = (checkRes.content as Array<{ type: string; text: string }>)[0]!.text;
      const brief1 = JSON.parse(checkText);
      expect(brief1.jobId).toBeDefined();
      expect(brief1.designScore).toBeLessThan(90);
      expect(brief1.topDesignIssues.length).toBeGreaterThanOrEqual(3);

      // Call 2: warm webintel_ui_loop_step comparing against Call 1 jobId (0ms cold browser launch)
      const loopRes = await client.callTool({
        name: "webintel_ui_loop_step",
        arguments: {
          url: `${server.baseUrl}/design-flaws`,
          previousJobId: brief1.jobId,
          viewports: ["desktop", "iphone-15"],
          withSections: true,
          allowPrivate: true,
        },
      });
      const loopText = (loopRes.content as Array<{ type: string; text: string }>)[0]!.text;
      const loopJson = JSON.parse(loopText);
      expect(loopJson.aiBrief.designScoreDelta).toBe(0);
      expect(loopJson.comparisons).toHaveLength(2);
      expect(loopJson.comparisons[0].passed).toBe(true);
      expect(loopJson.comparisons[0].diffPixels).toBe(0);
    } finally {
      await client.close();
    }
  }, 45_000);
});
