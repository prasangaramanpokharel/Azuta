import { EventEmitter } from "node:events";
import { BrowserLifecycleManager, ContextPool } from "../browser/index.js";
import { WebIntelError } from "../contracts/errors.js";
import { createLogger, type Logger } from "../contracts/logger.js";
import type { AiAnalysisPort, ReportExporter, StoragePort } from "../contracts/ports.js";
import {
  CaptureJobInputSchema,
  EngineConfigSchema,
  type CaptureJobInput,
  type EngineConfig,
  type ResolvedCaptureJobInput,
  type ResolvedEngineConfig,
} from "../contracts/schemas/capture.schema.js";
import { VisualCompareConfigSchema, type VisualCompareConfig } from "../contracts/schemas/common.schema.js";
import type { JobManifest, ReportFormat } from "../contracts/schemas/manifest.schema.js";
import {
  buildExecutiveBatchSummary,
  exportReportsForManifest,
  type BatchExecutiveSummary,
  type WrittenReportFile,
} from "../reporting/index.js";
import type { DnsLookupFn } from "../security/url-guard.js";
import { LocalFilesystemStorage } from "../storage/filesystem.js";
import { loadManifestFromPath } from "../storage/manifest.js";
import { BaselineManager, compareImages, type CompareVisualOutput } from "../visual/index.js";
import { executeCaptureJob, type JobRunOutcome } from "./job-runner.js";
import { InMemoryBoundedQueue } from "./queue.js";
import { executeWithRetry } from "./retry.js";

export interface WebsiteCaptureOptions extends EngineConfig {
  /** Shorthand alias matching `outputDir` */
  output?: string | undefined;
  storage?: StoragePort | undefined;
  aiAdapter?: AiAnalysisPort | undefined;
  dnsLookup?: DnsLookupFn | undefined;
}

export interface EngineEventMap {
  "job:queued": [{ jobId: string; url: string }];
  "job:started": [{ jobId: string; url: string }];
  "job:retry": [{ jobId: string; attempt: number; code: string }];
  "job:completed": [{ jobId: string; status: JobManifest["status"]; durationMs: number }];
  "job:failed": [{ jobId: string; code: string; message: string }];
}

/**
 * Primary programmable Website Intelligence & Visual Automation Engine.
 */
export class WebsiteCapture extends EventEmitter<EngineEventMap> {
  readonly config: ResolvedEngineConfig;
  readonly storage: StoragePort;
  readonly baselines: BaselineManager;
  readonly logger: Logger;
  private readonly lifecycle: BrowserLifecycleManager;
  private readonly pool: ContextPool;
  private readonly queue: InMemoryBoundedQueue<ResolvedCaptureJobInput, JobRunOutcome>;
  private readonly aiAdapter?: AiAnalysisPort | undefined;
  private readonly dnsLookup?: DnsLookupFn | undefined;
  private readonly activeControllers = new Map<string, AbortController>();

  constructor(options: WebsiteCaptureOptions = {}) {
    super();
    const normalizedInput: EngineConfig = {
      ...options,
      outputDir: options.outputDir ?? options.output ?? "./store",
    };
    this.config = EngineConfigSchema.parse(normalizedInput);
    this.logger = createLogger({ level: this.config.logLevel });
    this.storage = options.storage ?? new LocalFilesystemStorage(this.config.outputDir);
    this.baselines = new BaselineManager(this.storage);
    this.aiAdapter = options.aiAdapter;
    this.dnsLookup = options.dnsLookup;

    this.lifecycle = new BrowserLifecycleManager({
      engine: this.config.browser,
      headless: this.config.headless,
      executablePath: this.config.executablePath,
      launchArgs: this.config.launchArgs,
      logger: this.logger,
    });

    this.pool = new ContextPool(this.lifecycle, this.config.concurrency, this.logger);
    this.queue = new InMemoryBoundedQueue(this.config.concurrency);
  }

  /**
   * Executes a single validated capture job with concurrency pooling, timeout enforcement,
   * and selective retry for transient errors.
   */
  async run(rawInput: CaptureJobInput, externalSignal?: AbortSignal): Promise<JobRunOutcome> {
    const parsed = CaptureJobInputSchema.parse({
      ...rawInput,
      security: {
        ...this.config.security,
        ...(rawInput.security ?? {}),
        allowlist: Array.from(
          new Set([
            ...this.config.security.allowlist,
            ...(rawInput.security?.allowlist ?? []),
          ]),
        ),
      },
    });

    const jobId = parsed.jobId ?? `job-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const job: ResolvedCaptureJobInput = { ...parsed, jobId };

    const controller = new AbortController();
    this.activeControllers.set(jobId, controller);

    const onExternalAbort = () => controller.abort();
    if (externalSignal?.aborted) {
      controller.abort();
    } else {
      externalSignal?.addEventListener("abort", onExternalAbort, { once: true });
    }

    const timeoutTimer = setTimeout(() => {
      controller.abort();
    }, job.execution.timeoutMs);

    this.emit("job:queued", { jobId, url: job.url });

    try {
      return await this.queue.enqueue({
        id: jobId,
        priority: 0,
        input: job,
        signal: controller.signal,
        run: async (jobSignal) => {
          this.emit("job:started", { jobId, url: job.url });
          const outcome = await executeWithRetry(
            async () =>
              executeCaptureJob(
                {
                  lifecycle: this.lifecycle,
                  pool: this.pool,
                  storage: this.storage,
                  logger: this.logger.child({ jobId }),
                  aiAdapter: this.aiAdapter,
                  dnsLookup: this.dnsLookup,
                },
                job,
                jobSignal,
              ),
            {
              retries: job.execution.retries,
              baseDelayMs: job.execution.retryDelayMs,
              signal: jobSignal,
              onRetry: (attempt, err) => {
                this.emit("job:retry", { jobId, attempt, code: err.code });
              },
            },
          );

          if (outcome.manifest.status === "FAILED") {
            const firstErr = outcome.manifest.errors[0];
            this.emit("job:failed", {
              jobId,
              code: firstErr?.code ?? "CAPTURE_FAILED",
              message: firstErr?.message ?? "Job failed",
            });
          } else {
            this.emit("job:completed", {
              jobId,
              status: outcome.manifest.status,
              durationMs: outcome.manifest.durationMs,
            });
          }
          return outcome;
        },
      });
    } catch (err) {
      if (controller.signal.aborted && !externalSignal?.aborted) {
        throw new WebIntelError({
          code: "JOB_TIMEOUT",
          origin: "engine",
          message: `Job "${jobId}" exceeded total timeout (${job.execution.timeoutMs}ms)`,
          cause: err,
        });
      }
      throw err;
    } finally {
      clearTimeout(timeoutTimer);
      externalSignal?.removeEventListener("abort", onExternalAbort);
      this.activeControllers.delete(jobId);
    }
  }

  /**
   * Alias matching `engine.capture(...)` API style.
   */
  async capture(input: CaptureJobInput, signal?: AbortSignal): Promise<JobRunOutcome> {
    return this.run(input, signal);
  }

  /**
   * Executes multiple jobs in parallel bounded by engine concurrency and returns an executive summary.
   */
  async runBatch(inputs: CaptureJobInput[]): Promise<{
    outcomes: JobRunOutcome[];
    summary: BatchExecutiveSummary;
  }> {
    const settled = await Promise.all(inputs.map((inp) => this.run(inp)));
    return {
      outcomes: settled,
      summary: buildExecutiveBatchSummary(settled.map((o) => o.manifest)),
    };
  }

  cancel(jobId: string): boolean {
    const controller = this.activeControllers.get(jobId);
    if (!controller) return false;
    controller.abort();
    return true;
  }

  async compare(
    baselinePath: string,
    currentPath: string,
    options: Partial<VisualCompareConfig> & { diffOutputPath?: string; outDir?: string } = {},
  ): Promise<CompareVisualOutput> {
    const fs = await import("node:fs/promises");
    const path = await import("node:path");
    const cfg = VisualCompareConfigSchema.parse({ enabled: true, ...options });
    const diffImagePath =
      options.diffOutputPath ??
      (options.outDir ? path.join(path.resolve(options.outDir), "diff.png") : null);

    const out = await compareImages(baselinePath, currentPath, cfg, {
      baselinePath,
      currentPath,
      diffImagePath,
    });

    if (diffImagePath && out.diffPngBuffer) {
      await fs.mkdir(path.dirname(diffImagePath), { recursive: true });
      await fs.writeFile(diffImagePath, out.diffPngBuffer);
    }

    if (options.outDir) {
      const dir = path.resolve(options.outDir);
      await fs.mkdir(dir, { recursive: true });
      await Promise.all([
        fs.copyFile(path.resolve(baselinePath), path.join(dir, "baseline.png")),
        fs.copyFile(path.resolve(currentPath), path.join(dir, "current.png")),
        fs.writeFile(path.join(dir, "comparison.json"), JSON.stringify(out.result, null, 2)),
      ]);
    }

    return out;
  }

  async generateReport(
    manifestPathOrDir: string,
    formats: ReportFormat[] = ["json", "html", "markdown"],
    customExporters: Partial<Record<ReportFormat, ReportExporter>> = {},
  ): Promise<WrittenReportFile[]> {
    const manifest = await loadManifestFromPath(manifestPathOrDir);
    return exportReportsForManifest(manifest, formats, this.storage, customExporters);
  }

  async close(): Promise<void> {
    for (const controller of this.activeControllers.values()) {
      controller.abort();
    }
    await this.queue.drain();
    await this.lifecycle.close();
  }
}

export function createCaptureEngine(options: WebsiteCaptureOptions = {}): WebsiteCapture {
  return new WebsiteCapture(options);
}
