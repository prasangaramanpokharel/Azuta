import fs from "node:fs/promises";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { InteractiveStepSchema } from "../contracts/schemas/capture.schema.js";
import { DevicePresetNameSchema } from "../contracts/schemas/common.schema.js";
import { createCaptureEngine, type WebsiteCapture } from "../core/engine.js";
import { buildAiBrief } from "../reporting/ai-brief.js";
import { loadManifestFromPath } from "../storage/manifest.js";

export interface WebIntelMcpServerOptions {
  outputDir?: string | undefined;
  concurrency?: number | undefined;
  allowPrivateNetworks?: boolean | undefined;
  allowlist?: string[] | undefined;
}

function jsonTextResult(payload: unknown, isError = false) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }],
    ...(isError ? { isError: true } : {}),
  };
}

/**
 * Creates a warm MCP server wrapping a single persistent WebsiteCapture instance
 * (eliminating Chromium cold-launch overhead across AI /loop iterations).
 */
export function createWebIntelMcpServer(options: WebIntelMcpServerOptions = {}): {
  server: McpServer;
  engine: WebsiteCapture;
} {
  const outputDir = options.outputDir ?? "./store";
  const engine = createCaptureEngine({
    outputDir,
    concurrency: options.concurrency ?? 3,
    logLevel: "silent",
    security: {
      allowPrivateNetworks: options.allowPrivateNetworks ?? false,
      allowlist: options.allowlist ?? [],
    },
  });

  const server = new McpServer({
    name: "webintel",
    version: "0.1.0",
  });

  server.registerTool(
    "webintel_ui_check",
    {
      description:
        "Single-call UI/UX inspection: captures responsive desktop + mobile screenshots + Sharp section crops, runs deterministic WCAG contrast/typography/tap-target/stuck-element Design Audit, and returns compact aiBrief (~1.5KB).",
      inputSchema: {
        url: z.string().url(),
        viewports: z.array(DevicePresetNameSchema).default(["desktop", "iphone-15"]),
        withSections: z.boolean().default(true),
        allowPrivate: z.boolean().default(false),
        bearerTokenEnv: z.string().optional(),
        dismissSelectors: z.array(z.string()).default([]),
        hideSelectors: z.array(z.string()).default([]),
        maskSelectors: z.array(z.string()).default([]),
        freezeAnimations: z.boolean().default(true),
        fast: z.boolean().default(true),
      },
    },
    async (args) => {
      try {
        const outcome = await engine.run({
          url: args.url,
          capture: {
            mode: "responsive",
            viewports: args.viewports,
            fullPage: true,
            includeSections: args.withSections,
          },
          auth: args.bearerTokenEnv ? { bearerTokenEnv: args.bearerTokenEnv } : {},
          domControls: {
            dismissSelectors: args.dismissSelectors,
            hideSelectors: args.hideSelectors,
            maskSelectors: args.maskSelectors,
          },
          readiness: {
            strategy: "hybrid",
            freezeAnimations: args.freezeAnimations,
            pauseMedia: true,
          },
          inspection: { enabled: true, depth: "standard", designAudit: true },
          monitoring: { console: true, network: true, performance: true },
          security: { allowPrivateNetworks: args.allowPrivate },
          execution: { speedProfile: args.fast ? "fast" : "balanced" },
          reporting: { formats: ["json", "html", "markdown"] },
        });
        return jsonTextResult(outcome.aiBrief);
      } catch (err) {
        return jsonTextResult({ error: err instanceof Error ? err.message : String(err) }, true);
      }
    },
  );

  server.registerTool(
    "webintel_ui_loop_step",
    {
      description:
        "One-call /loop step: captures current UI, runs Design Audit, and compares against previousJobId or baselineKey, returning designScoreDelta, diffPercent, SSIM, and prioritized fixes.",
      inputSchema: {
        url: z.string().url(),
        previousJobId: z.string().optional(),
        baselineKey: z.string().optional(),
        viewports: z.array(DevicePresetNameSchema).default(["desktop", "iphone-15"]),
        withSections: z.boolean().default(true),
        allowPrivate: z.boolean().default(false),
        bearerTokenEnv: z.string().optional(),
        dismissSelectors: z.array(z.string()).default([]),
        maskSelectors: z.array(z.string()).default([]),
      },
    },
    async (args) => {
      try {
        const outcome = await engine.run({
          url: args.url,
          capture: {
            mode: "responsive",
            viewports: args.viewports,
            fullPage: true,
            includeSections: args.withSections,
          },
          auth: args.bearerTokenEnv ? { bearerTokenEnv: args.bearerTokenEnv } : {},
          domControls: {
            dismissSelectors: args.dismissSelectors,
            maskSelectors: args.maskSelectors,
          },
          readiness: {
            strategy: "hybrid",
            freezeAnimations: true,
            pauseMedia: true,
          },
          inspection: { enabled: true, depth: "standard", designAudit: true },
          monitoring: { console: true, network: true, performance: true },
          security: { allowPrivateNetworks: args.allowPrivate },
          execution: { speedProfile: "fast" },
          reporting: { formats: ["json", "html"] },
        });

        let brief = outcome.aiBrief;
        const comparisons: Array<Record<string, unknown>> = [];

        if (args.previousJobId) {
          const prevManifest = await loadManifestFromPath(
            path.join(outputDir, "metadata", args.previousJobId, "manifest.json"),
          );
          brief = buildAiBrief(outcome.manifest, prevManifest);

          for (const vp of args.viewports) {
            const prevShot = prevManifest.artifacts.find(
              (a) => a.kind === "screenshot" && a.id === `${vp}-full-page`,
            );
            const currShot = outcome.manifest.artifacts.find(
              (a) => a.kind === "screenshot" && a.id === `${vp}-full-page`,
            );
            if (prevShot && currShot) {
              const cmpOutDir = path.join(
                outputDir,
                "diffs",
                outcome.manifest.jobId,
                `loop-vs-${args.previousJobId}`,
                vp,
              );
              const cmp = await engine.compare(prevShot.path, currShot.path, {
                outDir: cmpOutDir,
              });
              comparisons.push({ viewport: vp, ...cmp.result });
            }
          }
        } else if (args.baselineKey && (await engine.baselines.exists(args.baselineKey))) {
          const currShot = outcome.manifest.artifacts.find((a) => a.kind === "screenshot");
          if (currShot) {
            const cmp = await engine.compare(
              engine.baselines.resolveImagePath(args.baselineKey),
              currShot.path,
              {
                outDir: path.join(outputDir, "diffs", outcome.manifest.jobId, "baseline"),
              },
            );
            comparisons.push({ baselineKey: args.baselineKey, ...cmp.result });
          }
        }

        return jsonTextResult({ aiBrief: brief, comparisons });
      } catch (err) {
        return jsonTextResult({ error: err instanceof Error ? err.message : String(err) }, true);
      }
    },
  );

  server.registerTool(
    "webintel_interactive_test",
    {
      description:
        "Runs a deterministic interactive user flow (click, fill, hover, select, waitForSelector) with optional origin-scoped Bearer token and returns step screenshots + console/network error counts.",
      inputSchema: {
        url: z.string().url(),
        steps: z.array(InteractiveStepSchema).min(1),
        allowPrivate: z.boolean().default(false),
        bearerTokenEnv: z.string().optional(),
        traceOnFailure: z.boolean().default(true),
      },
    },
    async (args) => {
      try {
        const outcome = await engine.run({
          url: args.url,
          capture: { mode: "interactive", steps: args.steps, fullPage: false },
          auth: args.bearerTokenEnv ? { bearerTokenEnv: args.bearerTokenEnv } : {},
          monitoring: {
            console: true,
            network: true,
            performance: true,
            trace: args.traceOnFailure ? "on-failure" : "off",
          },
          security: { allowPrivateNetworks: args.allowPrivate },
          execution: { speedProfile: "fast" },
          reporting: { formats: ["json", "html", "junit"] },
        });
        return jsonTextResult(outcome.aiBrief);
      } catch (err) {
        return jsonTextResult({ error: err instanceof Error ? err.message : String(err) }, true);
      }
    },
  );

  server.registerTool(
    "webintel_seo_audit",
    {
      description:
        "Audits SEO metadata, canonical, OpenGraph, heading tree, broken images, accessibility, and Core Web Vitals (single page or same-origin multi-page crawl).",
      inputSchema: {
        url: z.string().url(),
        crawlSameOrigin: z.boolean().default(false),
        maxPages: z.number().int().min(1).max(30).default(5),
        allowPrivate: z.boolean().default(false),
      },
    },
    async (args) => {
      try {
        const outcome = await engine.run({
          url: args.url,
          capture: args.crawlSameOrigin
            ? { mode: "multi-page", crawlSameOrigin: true, maxPages: args.maxPages, fullPage: true }
            : { mode: "full-page" },
          inspection: { enabled: true, depth: "deep", includeAccessibilityTree: true, designAudit: true },
          monitoring: { console: true, network: true, performance: true },
          security: { allowPrivateNetworks: args.allowPrivate },
          reporting: { formats: ["json", "html", "markdown", "sarif"] },
        });
        return jsonTextResult({
          aiBrief: outcome.aiBrief,
          seo: {
            title: outcome.manifest.inspection?.title,
            metaDescription: outcome.manifest.inspection?.metaDescription,
            canonicalUrl: outcome.manifest.inspection?.canonicalUrl,
            headingWarnings: outcome.manifest.inspection?.headingWarnings,
            linksSummary: outcome.manifest.inspection?.linksSummary,
            accessibilitySummary: outcome.manifest.inspection?.accessibilitySummary,
          },
        });
      } catch (err) {
        return jsonTextResult({ error: err instanceof Error ? err.message : String(err) }, true);
      }
    },
  );

  server.registerTool(
    "webintel_compare",
    {
      description: "Deterministically compares two PNG/JPEG images using pixelmatch + SSIM.",
      inputSchema: {
        baselinePath: z.string(),
        currentPath: z.string(),
        outDir: z.string().optional(),
        maxDiffPercent: z.number().default(0.1),
        minSsim: z.number().default(0.98),
      },
    },
    async (args) => {
      try {
        const cmp = await engine.compare(args.baselinePath, args.currentPath, {
          ...(args.outDir ? { outDir: args.outDir } : {}),
          maxDiffPercent: args.maxDiffPercent,
          minSsim: args.minSsim,
        });
        return jsonTextResult(cmp.result);
      } catch (err) {
        return jsonTextResult({ error: err instanceof Error ? err.message : String(err) }, true);
      }
    },
  );

  server.registerTool(
    "webintel_approve_baseline",
    {
      description: "Approves a captured screenshot as a named baseline in store/baselines/.",
      inputSchema: {
        baselineKey: z.string().min(1),
        imagePath: z.string().min(1),
      },
    },
    async (args) => {
      try {
        const buf = await fs.readFile(path.resolve(args.imagePath));
        const entry = await engine.baselines.approveBaseline(args.baselineKey, buf);
        return jsonTextResult(entry);
      } catch (err) {
        return jsonTextResult({ error: err instanceof Error ? err.message : String(err) }, true);
      }
    },
  );

  return { server, engine };
}

/**
 * Starts the WebIntel MCP server over stdio and ensures clean Chromium shutdown on exit.
 */
export async function startWebIntelMcpServer(options: WebIntelMcpServerOptions = {}): Promise<void> {
  const { server, engine } = createWebIntelMcpServer(options);
  const transport = new StdioServerTransport();

  const shutdown = async () => {
    await engine.close().catch(() => {});
  };

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);

  await server.connect(transport);
}
