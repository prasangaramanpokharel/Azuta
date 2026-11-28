import type { ReportExporter, ReportOutput, StoragePort } from "../contracts/ports.js";
import type { JobManifest, ReportFormat } from "../contracts/schemas/manifest.schema.js";
import { HtmlReportExporter } from "./html.js";
import { JsonReportExporter } from "./json.js";
import { JunitReportExporter } from "./junit.js";
import { MarkdownReportExporter } from "./markdown.js";
import { SarifReportExporter } from "./sarif.js";

const DEFAULT_EXPORTERS: Record<ReportFormat, ReportExporter> = {
  json: new JsonReportExporter(),
  html: new HtmlReportExporter(),
  markdown: new MarkdownReportExporter(),
  junit: new JunitReportExporter(),
  sarif: new SarifReportExporter(),
};

export interface WrittenReportFile {
  format: ReportFormat;
  path: string;
  relativePath: string;
  mimeType: string;
  byteSize: number;
}

export async function exportReportsForManifest(
  manifest: JobManifest,
  formats: ReportFormat[],
  storage: StoragePort,
  customExporters: Partial<Record<ReportFormat, ReportExporter>> = {},
): Promise<WrittenReportFile[]> {
  const uniqueFormats = Array.from(new Set(formats));
  const written: WrittenReportFile[] = [];

  for (const format of uniqueFormats) {
    const exporter = customExporters[format] ?? DEFAULT_EXPORTERS[format];
    const output: ReportOutput = await exporter.export(manifest);
    const relativePath = `${manifest.jobId}/${output.filename}`;
    const savedPath = await storage.writeText("reports", relativePath, output.content);

    written.push({
      format,
      path: savedPath,
      relativePath,
      mimeType: output.mimeType,
      byteSize: Buffer.byteLength(output.content, "utf-8"),
    });
  }

  return written;
}

export interface BatchExecutiveSummary {
  totalJobs: number;
  succeeded: number;
  partial: number;
  failed: number;
  cancelled: number;
  totalDurationMs: number;
  totalConsoleErrors: number;
  totalBrokenImages: number;
  visualFailures: number;
  jobs: Array<{
    jobId: string;
    url: string;
    status: JobManifest["status"];
    durationMs: number;
    httpStatus: number | null;
  }>;
}

export function buildExecutiveBatchSummary(manifests: JobManifest[]): BatchExecutiveSummary {
  let succeeded = 0;
  let partial = 0;
  let failed = 0;
  let cancelled = 0;
  let totalDurationMs = 0;
  let totalConsoleErrors = 0;
  let totalBrokenImages = 0;
  let visualFailures = 0;

  for (const m of manifests) {
    if (m.status === "SUCCESS") succeeded++;
    else if (m.status === "PARTIAL") partial++;
    else if (m.status === "FAILED") failed++;
    else cancelled++;

    totalDurationMs += m.durationMs;
    totalConsoleErrors += (m.monitoring?.consoleErrorCount ?? 0) + (m.monitoring?.pageErrorCount ?? 0);
    totalBrokenImages += m.inspection?.imagesSummary.broken ?? 0;
    if (m.visualComparison && !m.visualComparison.passed) visualFailures++;
  }

  return {
    totalJobs: manifests.length,
    succeeded,
    partial,
    failed,
    cancelled,
    totalDurationMs,
    totalConsoleErrors,
    totalBrokenImages,
    visualFailures,
    jobs: manifests.map((m) => ({
      jobId: m.jobId,
      url: m.requestedUrl,
      status: m.status,
      durationMs: m.durationMs,
      httpStatus: m.httpStatus,
    })),
  };
}
