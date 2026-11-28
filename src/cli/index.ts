#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import { Command } from "commander";
import sharp from "sharp";
import { getPlaywrightVersion } from "../browser/engines.js";
import {
  CaptureJobInputSchema,
  type CaptureJobInput,
  type DevicePresetName,
  type ReportFormat,
} from "../contracts/index.js";
import { createCaptureEngine } from "../core/engine.js";
import { startWebIntelMcpServer } from "../mcp/server.js";
import { buildAiBrief } from "../reporting/ai-brief.js";
import { LocalFilesystemStorage } from "../storage/filesystem.js";
import { loadManifestFromPath } from "../storage/manifest.js";
import { BaselineManager } from "../visual/baseline.js";

const program = new Command();

function parseHeaderPairs(pairs: string[] = []): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const item of pairs) {
    const idx = item.indexOf(":");
    if (idx > 0) {
      headers[item.slice(0, idx).trim()] = item.slice(idx + 1).trim();
    }
  }
  return headers;
}

function parseReportFormats(csv: string): ReportFormat[] {
  return csv
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean) as ReportFormat[];
}

program
  .name("webintel")
  .description("Deterministic Website Intelligence, Screenshot & Visual Regression Engine")
  .version("0.1.0");

program
  .command("capture")
  .description("Capture and inspect a URL")
  .argument("<url>", "Target http/https URL")
  .option("--mode <mode>", "Capture mode (full-page, viewport, element, section, responsive)", "full-page")
  .option("--device <preset>", "Device preset (desktop, laptop, tablet, iphone-15, pixel-8)", "desktop")
  .option("--width <px>", "Custom viewport width", (v) => Number(v))
  .option("--height <px>", "Custom viewport height", (v) => Number(v))
  .option("--dpr <scale>", "Custom device scale factor", (v) => Number(v))
  .option("--format <fmt>", "Image format (png, jpeg, webp)", "png")
  .option("--quality <n>", "Image quality (1-100)", (v) => Number(v), 100)
  .option("--strategy <strategy>", "Readiness strategy", "hybrid")
  .option("--selector <css>", "CSS selector for element or readiness")
  .option("--wait-for <ms>", "Extra settle delay in ms before capture", (v) => Number(v), 0)
  .option("--bearer-env <var>", "Environment variable holding Bearer token")
  .option("--header <k:v...>", "Origin-scoped custom HTTP header")
  .option("--hide <css...>", "Selectors to hide (visibility: hidden)")
  .option("--dismiss <css...>", "Selectors to click/dismiss before capture")
  .option("--freeze-animations", "Disable CSS animations & transitions", false)
  .option("--pause-media", "Pause video/audio elements before capture", false)
  .option("--with-sections", "Also capture discovered page sections into pages/<route>/sections/", false)
  .option("--fast", "Use fast speed profile for rapid iterations", false)
  .option("--ai-brief", "Print compact aiBrief JSON instead of verbose paths", false)
  .option("--trace <mode>", "Playwright trace mode (off, on-failure, on)", "off")
  .option("--output <dir>", "Output directory", "./store")
  .option("--report <formats>", "Comma-separated report formats (json,html,markdown,junit,sarif)", "json,html")
  .option("--allow-private", "Allow localhost and private IP ranges", false)
  .action(async (url: string, opts) => {
    const engine = createCaptureEngine({
      outputDir: opts.output,
      logLevel: "warn",
      security: { allowPrivateNetworks: Boolean(opts.allowPrivate) },
    });

    try {
      const viewport =
        opts.width && opts.height
          ? {
              width: opts.width,
              height: opts.height,
              deviceScaleFactor: opts.dpr ?? 1,
            }
          : opts.device;

      const withSections = Boolean(opts.withSections);
      const captureMode =
        opts.mode === "element"
          ? { mode: "element" as const, selector: opts.selector ?? "body", format: opts.format, quality: opts.quality }
          : opts.mode === "viewport"
            ? { mode: "viewport" as const, format: opts.format, quality: opts.quality }
            : opts.mode === "section"
              ? { mode: "section" as const, format: opts.format, quality: opts.quality }
              : opts.mode === "responsive"
                ? { mode: "responsive" as const, format: opts.format, quality: opts.quality, includeSections: withSections }
                : { mode: "full-page" as const, format: opts.format, quality: opts.quality, includeSections: withSections };

      const outcome = await engine.run({
        url,
        viewport,
        capture: captureMode,
        auth: {
          ...(opts.bearerEnv ? { bearerTokenEnv: opts.bearerEnv } : {}),
          headers: parseHeaderPairs(opts.header),
        },
        domControls: {
          hideSelectors: opts.hide ?? [],
          dismissSelectors: opts.dismiss ?? [],
        },
        readiness: {
          strategy: opts.strategy,
          ...(opts.selector ? { selector: opts.selector } : {}),
          waitBeforeCaptureMs: opts.waitFor,
          freezeAnimations: Boolean(opts.freezeAnimations),
          pauseMedia: Boolean(opts.pauseMedia),
        },
        monitoring: {
          trace: opts.trace,
        },
        execution: {
          speedProfile: opts.fast ? "fast" : "balanced",
        },
        reporting: {
          formats: parseReportFormats(opts.report),
        },
      });

      if (opts.aiBrief) {
        console.log(JSON.stringify(outcome.aiBrief, null, 2));
      } else {
        console.log(
          JSON.stringify(
            {
              jobId: outcome.manifest.jobId,
              status: outcome.manifest.status,
              httpStatus: outcome.manifest.httpStatus,
              durationMs: outcome.manifest.durationMs,
              designScore: outcome.aiBrief.designScore,
              artifacts: outcome.manifest.artifacts.map((a) => a.path),
              reports: outcome.reports.map((r) => r.path),
              warnings: outcome.manifest.warnings,
              errors: outcome.manifest.errors,
            },
            null,
            2,
          ),
        );
      }
      if (outcome.manifest.status === "FAILED") process.exitCode = 1;
    } finally {
      await engine.close();
    }
  });

program
  .command("audit")
  .description("Run capture + deep DOM, accessibility, console, network, and CWV audit")
  .argument("<url>", "Target http/https URL")
  .option("--output <dir>", "Output directory", "./store")
  .option("--report <formats>", "Report formats", "json,html,markdown,sarif")
  .option("--allow-private", "Allow localhost/private IPs", false)
  .action(async (url: string, opts) => {
    const engine = createCaptureEngine({
      outputDir: opts.output,
      logLevel: "warn",
      security: { allowPrivateNetworks: Boolean(opts.allowPrivate) },
    });
    try {
      const outcome = await engine.run({
        url,
        inspection: { enabled: true, depth: "deep", includeAccessibilityTree: true },
        monitoring: { console: true, network: true, performance: true },
        reporting: { formats: parseReportFormats(opts.report) },
      });
      console.log(
        JSON.stringify(
          {
            jobId: outcome.manifest.jobId,
            status: outcome.manifest.status,
            reports: outcome.reports.map((r) => r.path),
          },
          null,
          2,
        ),
      );
      if (outcome.manifest.status === "FAILED") process.exitCode = 1;
    } finally {
      await engine.close();
    }
  });

program
  .command("batch")
  .description("Execute a JSON array of capture jobs")
  .argument("<configFile>", "Path to JSON config file")
  .option("--output <dir>", "Output directory", "./store")
  .option("--concurrency <n>", "Concurrent contexts", (v) => Number(v), 3)
  .action(async (configFile: string, opts) => {
    const raw = await fs.readFile(path.resolve(configFile), "utf-8");
    const items = (JSON.parse(raw) as unknown[]).map((item) => CaptureJobInputSchema.parse(item));
    const engine = createCaptureEngine({
      outputDir: opts.output,
      concurrency: opts.concurrency,
      logLevel: "warn",
    });
    try {
      const res = await engine.runBatch(items as CaptureJobInput[]);
      console.log(JSON.stringify(res.summary, null, 2));
      if (res.summary.failed > 0 || res.summary.visualFailures > 0) process.exitCode = 1;
    } finally {
      await engine.close();
    }
  });

program
  .command("compare")
  .description("Compare baseline and current images using pixelmatch + SSIM")
  .argument("<baseline>", "Baseline image path")
  .argument("<current>", "Current image path")
  .option("--diff-out <path>", "Output path for diff PNG")
  .option("--out-dir <dir>", "Write structured folder (baseline.png, current.png, diff.png, comparison.json)")
  .option("--max-diff-percent <n>", "Max allowed changed percent", (v) => Number(v), 0.1)
  .option("--min-ssim <n>", "Minimum allowed SSIM", (v) => Number(v), 0.98)
  .action(async (baseline: string, current: string, opts) => {
    const engine = createCaptureEngine({ logLevel: "silent" });
    try {
      const cmp = await engine.compare(baseline, current, {
        diffOutputPath: opts.diffOut,
        outDir: opts.outDir,
        maxDiffPercent: opts.maxDiffPercent,
        minSsim: opts.minSsim,
      });
      console.log(JSON.stringify(cmp.result, null, 2));
      if (!cmp.result.passed) process.exitCode = 1;
    } finally {
      await engine.close();
    }
  });

program
  .command("baseline")
  .description("Manage approved visual regression baselines")
  .argument("<action>", "approve | list | prune")
  .argument("[key]", "Baseline key")
  .argument("[imagePath]", "Image path (for approve)")
  .option("--output <dir>", "Store directory", "./store")
  .action(async (action: string, key: string | undefined, imagePath: string | undefined, opts) => {
    const storage = new LocalFilesystemStorage(opts.output);
    const baselines = new BaselineManager(storage);
    if (action === "list") {
      console.log(JSON.stringify(await baselines.listBaselines(), null, 2));
      return;
    }
    if (action === "approve" && key && imagePath) {
      const buf = await fs.readFile(path.resolve(imagePath));
      const entry = await baselines.approveBaseline(key, buf);
      console.log(JSON.stringify(entry, null, 2));
      return;
    }
    if (action === "prune" && key) {
      await baselines.pruneBaseline(key);
      console.log(JSON.stringify({ pruned: key }));
      return;
    }
    console.error("Usage: webintel baseline <list | approve <key> <imagePath> | prune <key>>");
    process.exitCode = 1;
  });

program
  .command("report")
  .description("Generate reports from an existing job manifest")
  .requiredOption("--input <path>", "Path to manifest.json or job metadata directory")
  .option("--output <dir>", "Output directory", "./store")
  .option("--formats <csv>", "Comma-separated formats", "json,html,markdown")
  .action(async (opts) => {
    const engine = createCaptureEngine({ outputDir: opts.output, logLevel: "silent" });
    try {
      const files = await engine.generateReport(opts.input, parseReportFormats(opts.formats));
      console.log(JSON.stringify(files, null, 2));
    } finally {
      await engine.close();
    }
  });

program
  .command("ui-check")
  .description("Single-call UI/UX inspection: parallel responsive + Sharp sections + Design Audit + optional compare")
  .argument("<url>", "Target http/https URL")
  .option("--viewports <csv>", "Comma-separated presets", "desktop,iphone-15")
  .option("--compare-with <jobId>", "Previous jobId to diff against")
  .option("--bearer-env <var>", "Environment variable holding Bearer token")
  .option("--dismiss <css...>", "Selectors to dismiss before capture")
  .option("--mask <css...>", "Selectors to mask in diff comparisons")
  .option("--output <dir>", "Output directory", "./store")
  .option("--allow-private", "Allow localhost and private IP ranges", false)
  .action(async (url: string, opts) => {
    const viewports = String(opts.viewports)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean) as DevicePresetName[];

    const engine = createCaptureEngine({
      outputDir: opts.output,
      concurrency: Math.max(2, viewports.length),
      logLevel: "silent",
      security: { allowPrivateNetworks: Boolean(opts.allowPrivate) },
    });

    try {
      const outcome = await engine.run({
        url,
        capture: {
          mode: "responsive",
          viewports,
          fullPage: true,
          includeSections: true,
        },
        auth: opts.bearerEnv ? { bearerTokenEnv: opts.bearerEnv } : {},
        domControls: {
          dismissSelectors: opts.dismiss ?? [],
          maskSelectors: opts.mask ?? [],
        },
        readiness: {
          strategy: "hybrid",
          freezeAnimations: true,
          pauseMedia: true,
        },
        inspection: { enabled: true, depth: "standard", designAudit: true },
        execution: { speedProfile: "fast" },
        reporting: { formats: ["json", "html", "markdown"] },
      });

      let aiBrief = outcome.aiBrief;
      const comparisons: Array<Record<string, unknown>> = [];

      if (opts.compareWith) {
        const prevManifest = await loadManifestFromPath(
          path.join(opts.output, "metadata", opts.compareWith, "manifest.json"),
        );
        aiBrief = buildAiBrief(outcome.manifest, prevManifest);
        for (const vp of viewports) {
          const prevShot = prevManifest.artifacts.find(
            (a) => a.kind === "screenshot" && a.id === `${vp}-full-page`,
          );
          const currShot = outcome.manifest.artifacts.find(
            (a) => a.kind === "screenshot" && a.id === `${vp}-full-page`,
          );
          if (prevShot && currShot) {
            const cmpOutDir = path.join(
              opts.output,
              "diffs",
              outcome.manifest.jobId,
              `vs-${opts.compareWith}`,
              vp,
            );
            const cmp = await engine.compare(prevShot.path, currShot.path, { outDir: cmpOutDir });
            comparisons.push({ viewport: vp, ...cmp.result });
          }
        }
      }

      console.log(JSON.stringify({ aiBrief, comparisons }, null, 2));
      if (outcome.manifest.status === "FAILED") process.exitCode = 1;
    } finally {
      await engine.close();
    }
  });

program
  .command("mcp")
  .description("Start warm persistent MCP stdio server for AI agents")
  .option("--output <dir>", "Output directory", "./store")
  .option("--concurrency <n>", "Concurrent contexts", (v) => Number(v), 3)
  .option("--allow-private", "Allow localhost/private IPs by default", false)
  .action(async (opts) => {
    await startWebIntelMcpServer({
      outputDir: opts.output,
      concurrency: opts.concurrency,
      allowPrivateNetworks: Boolean(opts.allowPrivate),
    });
  });

program
  .command("doctor")
  .description("Verify Node, Playwright, Sharp, and environment readiness")
  .action(async () => {
    const sharpVer = sharp.versions;
    console.log(
      JSON.stringify(
        {
          node: process.version,
          platform: process.platform,
          arch: process.arch,
          playwright: getPlaywrightVersion(),
          sharp: sharpVer,
          status: "ok",
        },
        null,
        2,
      ),
    );
  });

program.parseAsync(process.argv).catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
