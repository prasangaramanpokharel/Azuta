import type { ReportExporter, ReportOutput } from "../contracts/ports.js";
import type { JobManifest } from "../contracts/schemas/manifest.schema.js";

export class JsonReportExporter implements ReportExporter {
  readonly format = "json" as const;

  async export(manifest: JobManifest): Promise<ReportOutput> {
    return {
      format: "json",
      filename: "report.json",
      mimeType: "application/json",
      content: JSON.stringify(manifest, null, 2),
    };
  }
}
