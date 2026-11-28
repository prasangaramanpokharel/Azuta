import type { ReportExporter, ReportOutput } from "../contracts/ports.js";
import type { JobManifest } from "../contracts/schemas/manifest.schema.js";

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

interface TestCaseSpec {
  name: string;
  failureMessage?: string | undefined;
}

export class JunitReportExporter implements ReportExporter {
  readonly format = "junit" as const;

  async export(manifest: JobManifest): Promise<ReportOutput> {
    const cases: TestCaseSpec[] = [];

    // 1. Job execution & navigation
    cases.push({
      name: `navigation:${manifest.requestedUrl}`,
      failureMessage:
        manifest.status === "FAILED" || manifest.status === "CANCELLED"
          ? manifest.errors.map((e) => `[${e.code}] ${e.message}`).join("; ") || `Job ${manifest.status}`
          : undefined,
    });

    // 2. Readiness
    if (manifest.readiness) {
      cases.push({
        name: `readiness:${manifest.readiness.strategy}`,
        failureMessage: manifest.readiness.satisfied
          ? undefined
          : `Readiness "${manifest.readiness.strategy}" did not satisfy (timedOut=${manifest.readiness.timedOut})`,
      });
    }

    // 3. Image integrity
    const screenshots = manifest.artifacts.filter((a) => a.kind === "screenshot");
    for (const shot of screenshots) {
      const invalid = shot.integrity && (!shot.integrity.valid || shot.integrity.truncatedDetected);
      cases.push({
        name: `image-integrity:${shot.id}`,
        failureMessage: invalid ? shot.integrity?.warnings.join("; ") || "Invalid screenshot" : undefined,
      });
    }

    // 4. Visual regression
    if (manifest.visualComparison) {
      cases.push({
        name: `visual-regression:${manifest.jobId}`,
        failureMessage: manifest.visualComparison.passed
          ? undefined
          : manifest.visualComparison.reason ?? "Visual regression threshold exceeded",
      });
    }

    // 5. Website console errors
    if (manifest.monitoring) {
      const totalSevere =
        manifest.monitoring.consoleErrorCount + manifest.monitoring.pageErrorCount;
      cases.push({
        name: `console-errors:${manifest.jobId}`,
        failureMessage:
          totalSevere > 0
            ? `${manifest.monitoring.consoleErrorCount} console.error and ${manifest.monitoring.pageErrorCount} uncaught pageerror(s)`
            : undefined,
      });
    }

    const failures = cases.filter((c) => c.failureMessage !== undefined).length;
    const durationSec = (manifest.durationMs / 1000).toFixed(3);

    const xmlLines: string[] = [
      `<?xml version="1.0" encoding="UTF-8"?>`,
      `<testsuite name="${escapeXml(`webintel:${manifest.jobId}`)}" tests="${cases.length}" failures="${failures}" time="${durationSec}">`,
    ];

    for (const tc of cases) {
      xmlLines.push(`  <testcase classname="webintel" name="${escapeXml(tc.name)}" time="${durationSec}">`);
      if (tc.failureMessage) {
        xmlLines.push(`    <failure message="${escapeXml(tc.failureMessage)}" />`);
      }
      xmlLines.push(`  </testcase>`);
    }

    xmlLines.push(`</testsuite>`);
    xmlLines.push("");

    return {
      format: "junit",
      filename: "junit.xml",
      mimeType: "application/xml",
      content: xmlLines.join("\n"),
    };
  }
}
