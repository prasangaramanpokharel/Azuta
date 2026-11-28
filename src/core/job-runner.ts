import fs from "node:fs/promises";
import path from "node:path";
import {
  applyNetworkAndCpuControls,
  resolveViewport,
  type BrowserLifecycleManager,
  type ContextPool,
} from "../browser/index.js";
import {
  captureElement,
  captureFullPage,
  captureInteractiveFlow,
  captureSections,
  captureViewport,
  extractSectionsFromFullPageBuffer,
  type RawCaptureItem,
} from "../capture/index.js";
import { toWebIntelError, WebIntelError } from "../contracts/errors.js";
import type { Logger } from "../contracts/logger.js";
import type { AiAnalysisOutput, AiAnalysisPort, StoragePort } from "../contracts/ports.js";
import type { ResolvedCaptureJobInput } from "../contracts/schemas/capture.schema.js";
import type { ViewportInput } from "../contracts/schemas/common.schema.js";
import type {
  ArtifactRecord,
  EnvironmentRecord,
  InspectionResult,
  JobManifest,
  JobStatus,
  ManifestError,
  PerformanceMetrics,
  ReadinessReport,
  ScrollDiagnostics,
  VisualComparisonResult,
} from "../contracts/schemas/manifest.schema.js";
import { inspectWebsite } from "../inspection/index.js";
import {
  attachConsoleMonitor,
  attachNetworkMonitor,
  collectPerformanceMetrics,
  installPerformanceObservers,
} from "../monitoring/index.js";
import {
  applyPreCaptureDomControls,
  attachNetworkQuietTracker,
  safeNavigate,
  waitForPageReadiness,
} from "../navigation/index.js";
import {
  encodeImageBuffer,
  generateOptimizedCopy,
  validateImageIntegrity,
} from "../processing/index.js";
import {
  buildAiBrief,
  exportReportsForManifest,
  type AiBrief,
  type WrittenReportFile,
} from "../reporting/index.js";
import { runLazyLoadScroll } from "../scroll/index.js";
import {
  resolveAuthCredentials,
  sanitizeSlug,
  type DnsLookupFn,
} from "../security/index.js";
import { saveJobManifest } from "../storage/manifest.js";
import {
  buildCaptureRelativePath,
  generateJobId,
  urlToRoutePath,
} from "../storage/naming.js";
import { BaselineManager, compareImages } from "../visual/index.js";

export interface JobRunContext {
  lifecycle: BrowserLifecycleManager;
  pool: ContextPool;
  storage: StoragePort;
  logger: Logger;
  aiAdapter?: AiAnalysisPort | undefined;
  dnsLookup?: DnsLookupFn | undefined;
}

export interface JobRunOutcome {
  manifest: JobManifest;
  reports: WrittenReportFile[];
  aiBrief: AiBrief;
  aiAnalysis?: AiAnalysisOutput | undefined;
}

async function runSinglePageCapture(
  ctx: JobRunContext,
  job: ResolvedCaptureJobInput,
  jobId: string,
  targetUrl: string,
  viewportInput: ViewportInput,
  artifactPrefix: string,
  signal: AbortSignal,
): Promise<{
  finalUrl: string | null;
  httpStatus: number | null;
  environment: EnvironmentRecord | null;
  redirectChain: JobManifest["redirectChain"];
  readiness: ReadinessReport | null;
  scroll: ScrollDiagnostics | null;
  artifacts: ArtifactRecord[];
  inspection: InspectionResult | null;
  monitoring: JobManifest["monitoring"];
  visualComparison: VisualComparisonResult | null;
  warnings: string[];
  errors: ManifestError[];
  discoveredLinks: string[];
}> {
  const auth = resolveAuthCredentials(job.auth, targetUrl);
  const resolvedViewport = resolveViewport(viewportInput);
  const warnings: string[] = [];
  const errors: ManifestError[] = [];
  const artifacts: ArtifactRecord[] = [];
  const blockedRoutes: string[] = [];

  const needTempVideo = job.monitoring.video !== "off";
  const videoTempDir = needTempVideo ? ctx.storage.resolvePath("videos", `${jobId}/tmp`) : undefined;
  if (videoTempDir) {
    await fs.mkdir(videoTempDir, { recursive: true });
  }

  let finalUrl: string | null = null;
  let httpStatus: number | null = null;
  let redirectChain: JobManifest["redirectChain"] = [];
  let readiness: ReadinessReport | null = null;
  let scroll: ScrollDiagnostics | null = null;
  let inspection: InspectionResult | null = null;
  let performanceMetrics: PerformanceMetrics | null = null;
  let visualComparison: VisualComparisonResult | null = null;
  let environment: EnvironmentRecord | null = null;
  let consoleEntries: NonNullable<JobManifest["monitoring"]>["consoleEntries"] = [];
  let consoleErrorCount = 0;
  let consoleWarningCount = 0;
  let pageErrorCount = 0;
  let networkRequests: NonNullable<JobManifest["monitoring"]>["networkRequests"] = [];
  let failedRequestCount = 0;
  let httpErrorCount = 0;
  let slowRequestCount = 0;
  let discoveredLinks: string[] = [];
  let tempVideoPath: string | null = null;

  await ctx.pool.withIsolatedSession(
    {
      jobId,
      viewport: resolvedViewport,
      environment: job.environment,
      security: job.security,
      networkControls: job.networkControls,
      auth,
      trace: job.monitoring.trace,
      videoDir: videoTempDir,
      dnsLookup: ctx.dnsLookup,
      onRouteBlocked: (url, reason) => {
        blockedRoutes.push(`${auth.scrubber.sanitizeUrl(url)} (${reason})`);
      },
    },
    async ({ context, page, stopTrace, getVideoPath }) => {
      const runtime = ctx.lifecycle.getRuntimeInfo();
      const userAgent = await page.evaluate(() => navigator.userAgent).catch(() => null);
      environment = {
        osPlatform: runtime.osPlatform,
        osRelease: runtime.osRelease,
        nodeVersion: runtime.nodeVersion,
        playwrightVersion: runtime.playwrightVersion,
        browserEngine: runtime.engine,
        browserVersion: runtime.browserVersion,
        viewport: {
          width: resolvedViewport.width,
          height: resolvedViewport.height,
          deviceScaleFactor: resolvedViewport.deviceScaleFactor,
          isMobile: resolvedViewport.isMobile,
          hasTouch: resolvedViewport.hasTouch,
          ...(resolvedViewport.preset ? { preset: resolvedViewport.preset } : {}),
        },
        locale: job.environment.locale,
        timezoneId: job.environment.timezoneId,
        colorScheme: job.environment.colorScheme,
        reducedMotion: job.environment.reducedMotion,
        userAgent,
      };

      const netControls = await applyNetworkAndCpuControls(
        runtime.engine,
        context,
        page,
        job.networkControls,
        ctx.logger,
      );

      if (job.monitoring.performance) {
        await installPerformanceObservers(page);
      }

      const consoleMon = job.monitoring.console ? attachConsoleMonitor(page, auth.scrubber) : null;
      const netMon = job.monitoring.network
        ? attachNetworkMonitor(page, auth.scrubber, job.monitoring.slowRequestThresholdMs)
        : null;
      const quietTracker = attachNetworkQuietTracker(page, job.readiness.ignoredNetworkPatterns);

      let hadFailure = false;
      try {
        if (signal.aborted) {
          throw new WebIntelError({
            code: "JOB_CANCELLED",
            origin: "engine",
            message: "Job cancelled before navigation",
          });
        }

        const nav = await safeNavigate(page, targetUrl, {
          timeoutMs: job.readiness.timeoutMs,
          security: job.security,
          failOnHttpError: job.execution.failOnHttpError,
          scrubber: auth.scrubber,
          dnsLookup: ctx.dnsLookup,
        });
        finalUrl = nav.finalUrl;
        httpStatus = nav.httpStatus;
        redirectChain = nav.redirectChain;

        readiness = await waitForPageReadiness(page, job.readiness, quietTracker);
        if (!readiness.satisfied) {
          warnings.push(`Readiness strategy "${job.readiness.strategy}" did not fully satisfy`);
        }

        const domCtrl = await applyPreCaptureDomControls(page, job.domControls, job.readiness);

        const shouldScroll =
          job.scroll.enabled &&
          (job.capture.mode === "full-page" ||
            job.capture.mode === "section" ||
            (job.capture.mode === "responsive" && job.capture.fullPage) ||
            (job.capture.mode === "multi-page" && job.capture.fullPage));

        if (shouldScroll) {
          scroll = await runLazyLoadScroll(page, job.scroll);
          if (scroll.truncatedByMaxHeight) {
            warnings.push(`Scroll truncated at maxHeightPx (${job.scroll.maxHeightPx}px)`);
          }
        }

        // Capture phase
        const routePath = urlToRoutePath(targetUrl);
        const viewportLabel =
          job.capture.mode === "responsive"
            ? artifactPrefix || resolvedViewport.preset || `${resolvedViewport.width}x${resolvedViewport.height}`
            : undefined;
        const rawItems: Array<RawCaptureItem & { isSection?: boolean | undefined }> = [];

        const appendSectionsIfRequested = async (includeSections: boolean) => {
          if (!includeSections) return;
          const sectionOpts = {
            selectors: [],
            autoDiscoverLandmarks: true,
            format: job.capture.format,
            quality: job.capture.quality,
            omitBackground: job.capture.omitBackground,
            generateOptimizedCopy: job.capture.generateOptimizedCopy,
          };
          const masterFullPage = rawItems[0]?.pngBuffer;
          const sections = masterFullPage
            ? await extractSectionsFromFullPageBuffer(page, masterFullPage, sectionOpts)
            : await captureSections(page, sectionOpts);
          rawItems.push(...sections.map((s) => ({ ...s, isSection: true })));
        };

        switch (job.capture.mode) {
          case "full-page": {
            rawItems.push(
              await captureFullPage(page, {
                format: job.capture.format,
                quality: job.capture.quality,
                omitBackground: job.capture.omitBackground,
                generateOptimizedCopy: job.capture.generateOptimizedCopy,
                scroll: job.scroll,
                tiling: job.tiling,
              }),
            );
            await appendSectionsIfRequested(job.capture.includeSections);
            break;
          }
          case "viewport": {
            rawItems.push(
              await captureViewport(page, {
                format: job.capture.format,
                quality: job.capture.quality,
                omitBackground: job.capture.omitBackground,
                generateOptimizedCopy: job.capture.generateOptimizedCopy,
                clip: job.capture.clip,
              }),
            );
            break;
          }
          case "element": {
            rawItems.push(
              await captureElement(page, {
                selector: job.capture.selector,
                paddingPx: job.capture.paddingPx,
                format: job.capture.format,
                quality: job.capture.quality,
                omitBackground: job.capture.omitBackground,
                generateOptimizedCopy: job.capture.generateOptimizedCopy,
              }),
            );
            break;
          }
          case "section": {
            const sections = await captureSections(page, {
              selectors: job.capture.selectors,
              autoDiscoverLandmarks: job.capture.autoDiscoverLandmarks,
              format: job.capture.format,
              quality: job.capture.quality,
              omitBackground: job.capture.omitBackground,
              generateOptimizedCopy: job.capture.generateOptimizedCopy,
            });
            rawItems.push(...sections.map((s) => ({ ...s, isSection: true })));
            break;
          }
          case "responsive":
          case "multi-page": {
            if (job.capture.fullPage) {
              rawItems.push(
                await captureFullPage(page, {
                  format: job.capture.format,
                  quality: job.capture.quality,
                  omitBackground: job.capture.omitBackground,
                  generateOptimizedCopy: job.capture.generateOptimizedCopy,
                  scroll: job.scroll,
                  tiling: job.tiling,
                }),
              );
            } else {
              rawItems.push(
                await captureViewport(page, {
                  format: job.capture.format,
                  quality: job.capture.quality,
                  omitBackground: job.capture.omitBackground,
                  generateOptimizedCopy: job.capture.generateOptimizedCopy,
                }),
              );
            }
            await appendSectionsIfRequested(job.capture.includeSections);
            break;
          }
          case "interactive": {
            rawItems.push(
              ...(await captureInteractiveFlow(page, {
                steps: job.capture.steps,
                fullPage: job.capture.fullPage,
                format: job.capture.format,
                quality: job.capture.quality,
                omitBackground: job.capture.omitBackground,
                generateOptimizedCopy: job.capture.generateOptimizedCopy,
                security: job.security,
                scrubber: auth.scrubber,
                dnsLookup: ctx.dnsLookup,
              })),
            );
            break;
          }
        }

        // Encode, validate, and persist captures into hierarchical pages/<routePath>/<viewport?>/<sections?>/
        for (const item of rawItems) {
          const encoded = await encodeImageBuffer(item.pngBuffer, {
            format: item.format,
            quality: item.quality,
            omitBackground: item.omitBackground,
          });
          const integrity = await validateImageIntegrity(encoded.buffer, {
            format: item.format,
            expectedWidth: item.expectedWidth,
            expectedHeight: item.expectedHeight,
            allowBlankImage: job.execution.allowBlankImage || Boolean(item.isSection),
            checkBottomStrip: item.checkBottomStrip,
          });

          for (const w of integrity.warnings) {
            warnings.push(`${item.id}: ${w}`);
          }

          const filename = `${item.id}.${item.format}`;
          const relPath = buildCaptureRelativePath({
            jobId,
            routePath,
            viewportLabel,
            isSection: item.isSection,
            filename,
          });
          const savedPath = await ctx.storage.writeBuffer("images", relPath, encoded.buffer);

          artifacts.push({
            id: artifactPrefix ? `${artifactPrefix}-${item.id}` : item.id,
            kind: "screenshot",
            label: artifactPrefix ? `${item.label} (${artifactPrefix})` : item.label,
            path: savedPath,
            relativePath: relPath,
            mimeType: encoded.mimeType,
            byteSize: encoded.buffer.byteLength,
            captureMethod: item.captureMethod,
            ...(item.tileCount ? { tileCount: item.tileCount } : {}),
            integrity,
            ...(item.metadata ? { metadata: item.metadata } : {}),
          });

          if (item.generateOptimizedCopy) {
            try {
              const opt = await generateOptimizedCopy(item.pngBuffer);
              if (opt.warning) {
                warnings.push(`${item.id}: ${opt.warning}`);
              }
              const optName = `${item.id}-optimized.${opt.ext}`;
              const optRel = buildCaptureRelativePath({
                jobId,
                routePath,
                viewportLabel,
                isSection: item.isSection,
                filename: optName,
              });
              const optPath = await ctx.storage.writeBuffer("images", optRel, opt.buffer);
              artifacts.push({
                id: `${artifactPrefix ? `${artifactPrefix}-` : ""}${item.id}-optimized`,
                kind: "optimized-screenshot",
                label: `${item.label} (Optimized ${opt.ext.toUpperCase()})`,
                path: optPath,
                relativePath: optRel,
                mimeType: opt.mimeType,
                byteSize: opt.buffer.byteLength,
              });
            } catch (optErr) {
              warnings.push(
                `${item.id}: Optimized preview generation failed (${optErr instanceof Error ? optErr.message : String(optErr)})`,
              );
            }
          }
        }

        if (job.inspection.enabled) {
          inspection = await inspectWebsite(page, job.inspection, auth.scrubber);
          if (inspection.imagesSummary.broken > 0) {
            warnings.push(`${inspection.imagesSummary.broken} broken image(s) detected on page`);
          }
        }

        if (job.capture.mode === "multi-page" && job.capture.crawlSameOrigin) {
          discoveredLinks = await page.evaluate(() => {
            const out: string[] = [];
            const origin = location.origin;
            for (const a of document.querySelectorAll<HTMLAnchorElement>("a[href]")) {
              try {
                const u = new URL(a.href, location.href);
                if (u.origin === origin && (u.protocol === "http:" || u.protocol === "https:")) {
                  u.hash = "";
                  out.push(u.toString());
                }
              } catch {
                // Skip invalid URLs
              }
            }
            return Array.from(new Set(out));
          });
        }

        if (job.monitoring.performance) {
          performanceMetrics = await collectPerformanceMetrics(page);
        }

        // Visual comparison (when enabled and baseline provided)
        if (job.visual.enabled && rawItems[0]) {
          const baselines = new BaselineManager(ctx.storage);
          let baselinePath = job.visual.baselinePath;
          if (!baselinePath && job.visual.baselineKey && (await baselines.exists(job.visual.baselineKey))) {
            baselinePath = baselines.resolveImagePath(job.visual.baselineKey);
          }

          if (baselinePath) {
            const combinedMasks = [...job.visual.masks, ...domCtrl.resolvedMaskRects];
            const diffPrefix = [jobId, routePath, viewportLabel].filter(Boolean).join("/");
            const diffRel = `${diffPrefix}/diff.png`;
            const diffTargetPath = ctx.storage.resolvePath("diffs", diffRel);

            const cmp = await compareImages(
              baselinePath,
              rawItems[0].pngBuffer,
              { ...job.visual, masks: combinedMasks },
              {
                baselinePath,
                currentPath: artifacts[0]?.path ?? targetUrl,
                diffImagePath: diffTargetPath,
              },
            );
            visualComparison = cmp.result;

            await ctx.storage.writeText(
              "diffs",
              `${diffPrefix}/comparison.json`,
              JSON.stringify(cmp.result, null, 2),
            );

            if (cmp.diffPngBuffer) {
              const savedDiffPath = await ctx.storage.writeBuffer("diffs", diffRel, cmp.diffPngBuffer);
              artifacts.push({
                id: `${artifactPrefix ? `${artifactPrefix}-` : ""}diff`,
                kind: "diff",
                label: "Visual Diff",
                path: savedDiffPath,
                relativePath: diffRel,
                mimeType: "image/png",
                byteSize: cmp.diffPngBuffer.byteLength,
              });
            }

            if (!visualComparison.passed) {
              if (job.visual.failOnMismatch) {
                throw new WebIntelError({
                  code: "VISUAL_REGRESSION_FAILED",
                  origin: "website",
                  retryable: false,
                  message: visualComparison.reason ?? "Visual regression failed",
                });
              }
              warnings.push(visualComparison.reason ?? "Visual regression threshold exceeded");
            }
          } else {
            warnings.push("Visual comparison enabled, but no baselinePath or existing baselineKey was found");
          }
        }
      } catch (err) {
        hadFailure = true;
        const wErr = toWebIntelError(err);
        errors.push({
          code: wErr.code,
          origin: wErr.origin,
          message: auth.scrubber.scrubText(wErr.message),
          retryable: wErr.retryable,
        });
        throw wErr;
      } finally {
        consoleEntries = consoleMon?.entries ?? [];
        consoleErrorCount = consoleMon?.errorCount() ?? 0;
        consoleWarningCount = consoleMon?.warningCount() ?? 0;
        pageErrorCount = consoleMon?.pageErrorCount() ?? 0;
        networkRequests = netMon?.records() ?? [];
        failedRequestCount = netMon?.failedCount() ?? 0;
        httpErrorCount = netMon?.httpErrorCount() ?? 0;
        slowRequestCount = netMon?.slowCount() ?? 0;

        consoleMon?.dispose();
        netMon?.dispose();
        quietTracker.dispose();
        await netControls.cleanup();

        const shouldSaveTrace =
          job.monitoring.trace === "on" ||
          (job.monitoring.trace === "on-failure" && (hadFailure || warnings.length > 0));
        const traceRel = `${jobId}/${artifactPrefix ? `${artifactPrefix}-` : ""}trace.zip`;
        const traceOut = shouldSaveTrace ? ctx.storage.resolvePath("traces", traceRel) : null;
        if (traceOut) {
          await fs.mkdir(path.dirname(traceOut), { recursive: true });
        }
        await stopTrace(traceOut);
        if (traceOut) {
          try {
            const st = await fs.stat(traceOut);
            artifacts.push({
              id: `${artifactPrefix ? `${artifactPrefix}-` : ""}trace`,
              kind: "trace",
              label: "Playwright Trace",
              path: traceOut,
              relativePath: traceRel,
              mimeType: "application/zip",
              byteSize: st.size,
            });
          } catch {
            // Trace missing
          }
        }

        tempVideoPath = await getVideoPath();
      }
    },
    signal,
  );

  // Persist or clean up temporary video after context closes
  if (tempVideoPath) {
    const keepVideo =
      job.monitoring.video === "on" ||
      (job.monitoring.video === "on-failure" && (errors.length > 0 || warnings.length > 0));
    if (keepVideo) {
      try {
        const videoData = await fs.readFile(tempVideoPath);
        const videoName = `${artifactPrefix ? `${artifactPrefix}-` : ""}session.webm`;
        const videoRel = `${jobId}/${videoName}`;
        const savedVideoPath = await ctx.storage.writeBuffer("videos", videoRel, videoData);
        artifacts.push({
          id: `${artifactPrefix ? `${artifactPrefix}-` : ""}video`,
          kind: "video",
          label: "Session Video",
          path: savedVideoPath,
          relativePath: videoRel,
          mimeType: "video/webm",
          byteSize: videoData.byteLength,
        });
      } catch {
        // Ignore missing temp video
      }
    }
    if (videoTempDir) {
      await fs.rm(videoTempDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  if (blockedRoutes.length > 0) {
    warnings.push(`Blocked ${blockedRoutes.length} subresource/route request(s)`);
  }

  return {
    finalUrl,
    httpStatus,
    environment,
    redirectChain,
    readiness,
    scroll,
    artifacts,
    inspection,
    monitoring:
      job.monitoring.console || job.monitoring.network || job.monitoring.performance
        ? {
            consoleEntries,
            consoleErrorCount,
            consoleWarningCount,
            pageErrorCount,
            networkRequests,
            failedRequestCount,
            httpErrorCount,
            slowRequestCount,
            performance: performanceMetrics,
          }
        : null,
    visualComparison,
    warnings,
    errors,
    discoveredLinks,
  };
}

function applySpeedProfile(job: ResolvedCaptureJobInput): ResolvedCaptureJobInput {
  const profile = job.execution.speedProfile;
  if (profile === "fast") {
    return {
      ...job,
      readiness: {
        ...job.readiness,
        networkQuietMs: Math.min(job.readiness.networkQuietMs, 200),
        networkQuietTimeoutMs: Math.min(job.readiness.networkQuietTimeoutMs, 3_000),
      },
      scroll: {
        ...job.scroll,
        intervalMs: Math.min(job.scroll.intervalMs, 50),
        stabilizeMs: Math.min(job.scroll.stabilizeMs, 120),
        smartSkipShortPages: true,
        useMutationObserver: true,
      },
    };
  }
  if (profile === "strict") {
    return {
      ...job,
      scroll: {
        ...job.scroll,
        smartSkipShortPages: false,
        useMutationObserver: false,
      },
    };
  }
  return job;
}

/**
 * Orchestrates a complete capture job (including parallel responsive matrices & multi-page runs),
 * builds the validated JobManifest, persists it atomically, and generates requested reports + ai-brief.json.
 */
export async function executeCaptureJob(
  ctx: JobRunContext,
  rawJob: ResolvedCaptureJobInput,
  signal: AbortSignal,
): Promise<JobRunOutcome> {
  const job = applySpeedProfile(rawJob);
  const jobId = job.jobId ?? generateJobId(job.url);
  const startedAt = new Date().toISOString();
  const t0 = performance.now();

  const allArtifacts: ArtifactRecord[] = [];
  const allWarnings: string[] = [];
  const allErrors: ManifestError[] = [];
  let primaryOutcome: Awaited<ReturnType<typeof runSinglePageCapture>> | null = null;
  let status: JobStatus = "SUCCESS";

  try {
    if (job.capture.mode === "responsive") {
      // Execute viewports concurrently through ContextPool's bounded semaphore
      const outcomes = await Promise.all(
        job.capture.viewports.map(async (vp) => {
          const prefix = typeof vp === "string" ? vp : `${vp.width}x${vp.height}`;
          const outcome = await runSinglePageCapture(ctx, job, jobId, job.url, vp, prefix, signal);
          return { prefix, outcome };
        }),
      );
      for (const { prefix, outcome } of outcomes) {
        if (!primaryOutcome) primaryOutcome = outcome;
        allArtifacts.push(...outcome.artifacts);
        allWarnings.push(...outcome.warnings.map((w) => `[${prefix}] ${w}`));
        allErrors.push(...outcome.errors);
      }
    } else if (job.capture.mode === "multi-page") {
      const queueUrls = [job.url, ...job.capture.additionalUrls];
      const visited = new Set<string>();
      const batchWidth = 3;

      while (queueUrls.length > 0 && visited.size < job.capture.maxPages) {
        const batch: string[] = [];
        while (
          queueUrls.length > 0 &&
          batch.length < batchWidth &&
          visited.size + batch.length < job.capture.maxPages
        ) {
          const candidate = queueUrls.shift()!;
          if (!visited.has(candidate)) {
            visited.add(candidate);
            batch.push(candidate);
          }
        }
        if (batch.length === 0) break;

        const batchOutcomes = await Promise.all(
          batch.map(async (nextUrl, idx) => {
            const prefix = `page-${visited.size - batch.length + idx + 1}-${sanitizeSlug(nextUrl, 20)}`;
            const outcome = await runSinglePageCapture(
              ctx,
              job,
              jobId,
              nextUrl,
              job.viewport,
              prefix,
              signal,
            );
            return { nextUrl, outcome };
          }),
        );

        for (const { nextUrl, outcome } of batchOutcomes) {
          if (!primaryOutcome) primaryOutcome = outcome;
          allArtifacts.push(...outcome.artifacts);
          allWarnings.push(...outcome.warnings.map((w) => `[${nextUrl}] ${w}`));
          allErrors.push(...outcome.errors);

          if (job.capture.crawlSameOrigin) {
            for (const link of outcome.discoveredLinks) {
              if (!visited.has(link) && queueUrls.length + visited.size < job.capture.maxPages * 2) {
                queueUrls.push(link);
              }
            }
          }
        }
      }
    } else {
      primaryOutcome = await runSinglePageCapture(ctx, job, jobId, job.url, job.viewport, "", signal);
      allArtifacts.push(...primaryOutcome.artifacts);
      allWarnings.push(...primaryOutcome.warnings);
      allErrors.push(...primaryOutcome.errors);
    }

    if (allErrors.length > 0) {
      status = allArtifacts.some((a) => a.kind === "screenshot") ? "PARTIAL" : "FAILED";
    } else if (allWarnings.length > 0) {
      status = "PARTIAL";
    }
  } catch (err) {
    const wErr = toWebIntelError(err);
    if (wErr.code === "JOB_CANCELLED") {
      status = "CANCELLED";
    } else {
      status = "FAILED";
    }
    if (!allErrors.some((e) => e.message === wErr.message)) {
      allErrors.push({
        code: wErr.code,
        origin: wErr.origin,
        message: wErr.message,
        retryable: wErr.retryable,
      });
    }
  }

  const completedAt = new Date().toISOString();
  const durationMs = Math.max(0, Math.round(performance.now() - t0));

  const manifest: JobManifest = {
    schemaVersion: "1.0.0",
    jobId,
    status,
    requestedUrl: job.url,
    finalUrl: primaryOutcome?.finalUrl ?? null,
    httpStatus: primaryOutcome?.httpStatus ?? null,
    startedAt,
    completedAt,
    durationMs,
    environment: primaryOutcome?.environment ?? null,
    redirectChain: primaryOutcome?.redirectChain ?? [],
    readiness: primaryOutcome?.readiness ?? null,
    scroll: primaryOutcome?.scroll ?? null,
    artifacts: allArtifacts,
    inspection: primaryOutcome?.inspection ?? null,
    monitoring: primaryOutcome?.monitoring ?? null,
    visualComparison: primaryOutcome?.visualComparison ?? null,
    warnings: allWarnings,
    errors: allErrors,
  };

  await saveJobManifest(ctx.storage, manifest);
  const reports = await exportReportsForManifest(manifest, job.reporting.formats, ctx.storage);
  const aiBrief = buildAiBrief(manifest);
  await ctx.storage.writeText("reports", `${jobId}/ai-brief.json`, JSON.stringify(aiBrief, null, 2));

  let aiAnalysis: AiAnalysisOutput | undefined;
  if (ctx.aiAdapter && status !== "CANCELLED") {
    try {
      const imagePaths = allArtifacts
        .filter((a) => a.kind === "screenshot" || a.kind === "diff")
        .map((a) => a.path);
      aiAnalysis = await ctx.aiAdapter.analyze({
        manifest,
        visualComparison: manifest.visualComparison ?? undefined,
        imagePaths,
      });
    } catch (err) {
      ctx.logger.warn({ jobId, err: String(err) }, "Optional AI analysis adapter failed");
    }
  }

  return { manifest, reports, aiBrief, aiAnalysis };
}
