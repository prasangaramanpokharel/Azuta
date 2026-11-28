import type { ReportExporter, ReportOutput } from "../contracts/ports.js";
import type { JobManifest } from "../contracts/schemas/manifest.schema.js";

interface SarifResult {
  ruleId: string;
  level: "error" | "warning" | "note";
  message: { text: string };
  locations: Array<{ physicalLocation: { artifactLocation: { uri: string } } }>;
}

export class SarifReportExporter implements ReportExporter {
  readonly format = "sarif" as const;

  async export(manifest: JobManifest): Promise<ReportOutput> {
    const results: SarifResult[] = [];
    const targetUri = manifest.finalUrl ?? manifest.requestedUrl;

    if (manifest.monitoring) {
      for (const entry of manifest.monitoring.consoleEntries) {
        if (entry.type === "error" || entry.type === "pageerror") {
          results.push({
            ruleId: entry.type === "pageerror" ? "webintel/uncaught-exception" : "webintel/console-error",
            level: "error",
            message: { text: entry.text },
            locations: [{ physicalLocation: { artifactLocation: { uri: entry.location?.url ?? targetUri } } }],
          });
        }
      }
      for (const req of manifest.monitoring.networkRequests) {
        if (req.failed || (req.status !== null && req.status >= 500)) {
          results.push({
            ruleId: "webintel/network-failure",
            level: "error",
            message: {
              text: req.failed
                ? `Failed request (${req.failureText ?? "network error"}): ${req.url}`
                : `HTTP ${req.status} response from ${req.url}`,
            },
            locations: [{ physicalLocation: { artifactLocation: { uri: req.url } } }],
          });
        }
      }
    }

    if (manifest.inspection) {
      if (manifest.inspection.imagesSummary.broken > 0) {
        results.push({
          ruleId: "webintel/broken-images",
          level: "warning",
          message: {
            text: `${manifest.inspection.imagesSummary.broken} broken image(s) detected with naturalWidth === 0`,
          },
          locations: [{ physicalLocation: { artifactLocation: { uri: targetUri } } }],
        });
      }
      if (manifest.inspection.imagesSummary.missingAlt > 0) {
        results.push({
          ruleId: "webintel/a11y-missing-alt",
          level: "warning",
          message: {
            text: `${manifest.inspection.imagesSummary.missingAlt} image(s) are missing alt attributes`,
          },
          locations: [{ physicalLocation: { artifactLocation: { uri: targetUri } } }],
        });
      }
      if (manifest.inspection.accessibilitySummary.unlabeledInteractiveCount > 0) {
        results.push({
          ruleId: "webintel/a11y-unlabeled-control",
          level: "warning",
          message: {
            text: `${manifest.inspection.accessibilitySummary.unlabeledInteractiveCount} interactive control(s) lack accessible labels`,
          },
          locations: [{ physicalLocation: { artifactLocation: { uri: targetUri } } }],
        });
      }
      if (manifest.inspection.documentDimensions.horizontalOverflowPx > 0) {
        results.push({
          ruleId: "webintel/layout-horizontal-overflow",
          level: "note",
          message: {
            text: `Horizontal overflow detected: ${manifest.inspection.documentDimensions.horizontalOverflowPx}px`,
          },
          locations: [{ physicalLocation: { artifactLocation: { uri: targetUri } } }],
        });
      }
    }

    const sarif = {
      $schema: "https://json.schemastore.org/sarif-2.1.0.json",
      version: "2.1.0",
      runs: [
        {
          tool: {
            driver: {
              name: "webintel",
              version: "0.1.0",
              rules: [
                { id: "webintel/uncaught-exception", shortDescription: { text: "Uncaught page exception" } },
                { id: "webintel/console-error", shortDescription: { text: "Browser console error" } },
                { id: "webintel/network-failure", shortDescription: { text: "Failed or 5xx network request" } },
                { id: "webintel/broken-images", shortDescription: { text: "Broken image asset" } },
                { id: "webintel/a11y-missing-alt", shortDescription: { text: "Image missing alt attribute" } },
                { id: "webintel/a11y-unlabeled-control", shortDescription: { text: "Unlabeled interactive element" } },
                { id: "webintel/layout-horizontal-overflow", shortDescription: { text: "Horizontal layout overflow" } },
              ],
            },
          },
          results,
        },
      ],
    };

    return {
      format: "sarif",
      filename: "report.sarif",
      mimeType: "application/sarif+json",
      content: JSON.stringify(sarif, null, 2),
    };
  }
}
