import type { ReportExporter, ReportOutput } from "../contracts/ports.js";
import type { JobManifest, MeasuredMetric } from "../contracts/schemas/manifest.schema.js";

function fmtMetric(m: MeasuredMetric | undefined): string {
  if (!m) return "unavailable";
  if (m.status !== "measured" || m.value === null) return `${m.status}${m.note ? ` (${m.note})` : ""}`;
  return `${m.value} ${m.unit}`;
}

export class MarkdownReportExporter implements ReportExporter {
  readonly format = "markdown" as const;

  async export(manifest: JobManifest): Promise<ReportOutput> {
    const lines: string[] = [];
    const badge =
      manifest.status === "SUCCESS"
        ? "PASS"
        : manifest.status === "PARTIAL"
          ? "PARTIAL"
          : manifest.status;

    lines.push(`# WebIntel Report — \`${badge}\``);
    lines.push("");
    lines.push(`- **Job ID**: \`${manifest.jobId}\``);
    lines.push(`- **Requested URL**: ${manifest.requestedUrl}`);
    if (manifest.finalUrl) lines.push(`- **Final URL**: ${manifest.finalUrl}`);
    lines.push(`- **HTTP Status**: ${manifest.httpStatus ?? "N/A"}`);
    lines.push(`- **Duration**: ${manifest.durationMs} ms`);

    if (manifest.environment) {
      const env = manifest.environment;
      lines.push(
        `- **Environment**: ${env.browserEngine} ${env.browserVersion} on ${env.osPlatform} | ${env.viewport.width}x${env.viewport.height} @ ${env.viewport.deviceScaleFactor}x (${env.colorScheme})`,
      );
    }

    if (manifest.readiness) {
      lines.push("");
      lines.push("## Readiness & Scroll");
      lines.push(
        `- **Strategy**: \`${manifest.readiness.strategy}\` | **Satisfied**: ${manifest.readiness.satisfied} | **Elapsed**: ${manifest.readiness.totalElapsedMs} ms`,
      );
      lines.push(
        `- **Fonts**: ${manifest.readiness.fontsLoaded} loaded, ${manifest.readiness.fontsFailed} failed | **Images**: ${manifest.readiness.imagesDecoded}/${manifest.readiness.imagesTotal} decoded (${manifest.readiness.imagesBroken} broken)`,
      );
    }

    if (manifest.scroll?.enabled) {
      lines.push(
        `- **Scroll**: ${manifest.scroll.initialHeightPx}px -> ${manifest.scroll.finalHeightPx}px (${manifest.scroll.iterations} steps, stabilized=${manifest.scroll.stabilized})`,
      );
    }

    if (manifest.visualComparison) {
      const v = manifest.visualComparison;
      lines.push("");
      lines.push("## Visual Comparison");
      lines.push(`- **Verdict**: ${v.passed ? "PASSED" : "FAILED"}`);
      lines.push(`- **Diff Pixels**: ${v.diffPixels} (${v.diffPercent}%) | **SSIM**: ${v.ssim}`);
      lines.push(`- **Diff Regions**: ${v.regions.length}`);
      if (v.reason) lines.push(`- **Reason**: ${v.reason}`);
    }

    if (manifest.monitoring) {
      const m = manifest.monitoring;
      lines.push("");
      lines.push("## Telemetry & Performance");
      lines.push(
        `- **Console**: ${m.consoleErrorCount} errors, ${m.consoleWarningCount} warnings, ${m.pageErrorCount} uncaught exceptions`,
      );
      lines.push(
        `- **Network**: ${m.networkRequests.length} requests, ${m.failedRequestCount} failed, ${m.httpErrorCount} HTTP 4xx/5xx, ${m.slowRequestCount} slow`,
      );
      if (m.performance) {
        lines.push(
          `- **CWV / Timing**: TTFB=${fmtMetric(m.performance.ttfbMs)}, FCP=${fmtMetric(m.performance.firstContentfulPaintMs)}, LCP=${fmtMetric(m.performance.largestContentfulPaintMs)}, CLS=${fmtMetric(m.performance.cumulativeLayoutShift)}`,
        );
      }
    }

    if (manifest.inspection) {
      const i = manifest.inspection;
      lines.push("");
      lines.push("## DOM & Accessibility Inspection");
      lines.push(`- **Title**: ${i.title || "(empty)"}`);
      lines.push(
        `- **Overflow**: ${i.documentDimensions.horizontalOverflowPx}px | **Broken Images**: ${i.imagesSummary.broken}/${i.imagesSummary.total} | **Missing Alt**: ${i.imagesSummary.missingAlt}`,
      );
      lines.push(
        `- **A11y**: unlabeled controls=${i.accessibilitySummary.unlabeledInteractiveCount}, duplicate IDs=${i.accessibilitySummary.duplicateIdCount}, missing landmarks=${i.accessibilitySummary.missingLandmarks.join(", ") || "none"}`,
      );
    }

    if (manifest.warnings.length > 0 || manifest.errors.length > 0) {
      lines.push("");
      lines.push("## Warnings & Errors");
      for (const w of manifest.warnings) lines.push(`- Warning: ${w}`);
      for (const e of manifest.errors) lines.push(`- Error [${e.code}/${e.origin}]: ${e.message}`);
    }

    lines.push("");
    return {
      format: "markdown",
      filename: "summary.md",
      mimeType: "text/markdown",
      content: lines.join("\n"),
    };
  }
}
