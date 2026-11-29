import { launch, type Browser, type BrowserContext, type BrowserWorker, type Page } from "@cloudflare/playwright";
import {
  BROWSER_AUDIT_INIT_SCRIPT,
  buildAuditsFromRaw,
  buildBrowserAuditExpression,
  type RawDomAuditPayload,
} from "./audit-script";
import { diffPngBuffers, inspectPngBuffer } from "./png-diff";
import { renderCloudHtmlReport } from "./report-html";
import { assertPublicTargetUrl, redactSecrets } from "./security";
import {
  getJobBriefById,
  loadBaselinePngFromR2,
  saveJobArtifactsAndRecord,
  type ArtifactBinaryInput,
} from "./storage";
import type { CheckRequestInput, CompareResult, EdgeCheckBrief } from "./types";

export interface EdgeRuntimeEnv {
  MYBROWSER?: BrowserWorker;
  ARTIFACTS_R2?: R2Bucket;
  DB?: D1Database;
  CLOUDFLARE_ACCOUNT_ID?: string;
  CLOUDFLARE_API_TOKEN?: string;
}

export interface RunEdgeCheckOptions {
  baseOrigin: string;
  env: EdgeRuntimeEnv;
  input: CheckRequestInput;
  browserOverride?: Browser;
}

function generateJobId(): string {
  const rand = crypto.randomUUID().replace(/-/g, "").slice(0, 8);
  return `job-${Date.now()}-${rand}`;
}

function buildAiPromptHint(brief: Omit<EdgeCheckBrief, "aiPromptHint">): string {
  const lines = [
    `WebIntel Cloud Audit (${brief.url})`,
    `Design Score: ${brief.design.designScore}/100 | SEO Score: ${brief.seo.seoScore}/100 | Overflow: ${brief.design.overflowPx}px | Broken Images: ${brief.design.brokenImages} | Console Errors: ${brief.design.consoleErrors}`,
  ];
  if (brief.compare) {
    lines.push(
      `Visual Diff vs ${brief.compare.baselineSource}: ${brief.compare.mismatchPercent}% changed (${brief.compare.mismatchPixels}/${brief.compare.totalPixels} px).`
    );
  }
  if (brief.topIssues.length === 0) {
    lines.push("No prioritized layout, contrast, asset, or SEO issues found.");
  } else {
    lines.push("Top issues to fix next:");
    for (const issue of brief.topIssues.slice(0, 5)) {
      lines.push(`- [${issue.severity.toUpperCase()}] ${issue.title}: ${issue.fixHint}`);
    }
  }
  return lines.join("\n");
}

async function attachGuardsAndCapture(params: {
  browser: Browser;
  targetUrl: URL;
  targetOrigin: string;
  viewport: { width: number; height: number };
  isMobile: boolean;
  fullPage: boolean;
  waitUntil: "domcontentloaded" | "load" | "networkidle";
  authToken?: string;
  skipAudit?: boolean;
}): Promise<{
  finalUrl: string;
  httpStatus: number | null;
  png: Uint8Array;
  rawAudit: RawDomAuditPayload | null;
  consoleErrors: string[];
  failedRequests: string[];
}> {
  const secretsToScrub = params.authToken ? [params.authToken] : [];
  const context: BrowserContext = await params.browser.newContext({
    viewport: params.viewport,
    isMobile: params.isMobile,
    hasTouch: params.isMobile,
    deviceScaleFactor: 1,
    ignoreHTTPSErrors: false,
  });

  const consoleErrors: string[] = [];
  const failedRequests: string[] = [];

  try {
    await context.addInitScript(BROWSER_AUDIT_INIT_SCRIPT);
    const page: Page = await context.newPage();

    // Strict SSRF + origin-scoped auth route interception on every subrequest/redirect
    await page.route("**/*", async (route) => {
      const req = route.request();
      const reqUrlStr = req.url();

      if (
        reqUrlStr.startsWith("data:") ||
        reqUrlStr.startsWith("blob:") ||
        reqUrlStr.startsWith("about:")
      ) {
        await route.continue();
        return;
      }

      try {
        const checked = await assertPublicTargetUrl(reqUrlStr, { skipDnsLookup: true });
        if (params.authToken && checked.origin === params.targetOrigin) {
          const headers = {
            ...req.headers(),
            authorization: `Bearer ${params.authToken}`,
          };
          await route.continue({ headers });
          return;
        }
        await route.continue();
      } catch {
        await route.abort("blockedbyclient");
      }
    });

    page.on("pageerror", (err) => {
      if (consoleErrors.length < 15) {
        consoleErrors.push(redactSecrets(err.message || String(err), secretsToScrub));
      }
    });

    page.on("console", (msg) => {
      if (msg.type() === "error" && consoleErrors.length < 15) {
        consoleErrors.push(redactSecrets(msg.text(), secretsToScrub));
      }
    });

    page.on("response", (res) => {
      if (res.status() >= 400 && failedRequests.length < 15) {
        failedRequests.push(
          redactSecrets(`${res.status()} ${res.request().resourceType()} ${res.url()}`, secretsToScrub)
        );
      }
    });

    page.on("requestfailed", (req) => {
      if (failedRequests.length < 15) {
        failedRequests.push(
          redactSecrets(
            `FAILED ${req.resourceType()} ${req.url()} (${req.failure()?.errorText ?? "network"})`,
            secretsToScrub
          )
        );
      }
    });

    const response = await page.goto(params.targetUrl.toString(), {
      waitUntil: params.waitUntil,
      timeout: 22_000,
    });

    // Hybrid SPA hydration & font readiness settle
    await page.evaluate(async () => {
      if (document.fonts?.ready) {
        await Promise.race([
          document.fonts.ready,
          new Promise((resolve) => setTimeout(resolve, 1500)),
        ]);
      }
    });
    await page.waitForTimeout(350);

    // Lightweight smart scroll to reveal lazy images/animations cleanly
    if (params.fullPage) {
      await page.evaluate(async () => {
        const docHeight = Math.min(document.body.scrollHeight, 10_000);
        const step = Math.max(400, window.innerHeight);
        for (let y = 0; y < docHeight; y += step) {
          window.scrollTo(0, y);
          await new Promise((r) => setTimeout(r, 80));
        }
        window.scrollTo(0, 0);
      });
      await page.waitForTimeout(250);
    }

    const screenshotBuf = await page.screenshot({
      type: "png",
      fullPage: params.fullPage,
      animations: "disabled",
    });

    const png = new Uint8Array(screenshotBuf);
    const pngCheck = inspectPngBuffer(png);
    if (!pngCheck.valid) {
      throw new Error("Captured screenshot failed PNG integrity check");
    }

    const rawAudit = params.skipAudit
      ? null
      : await page.evaluate<RawDomAuditPayload>(buildBrowserAuditExpression(params.isMobile));

    return {
      finalUrl: redactSecrets(page.url(), secretsToScrub),
      httpStatus: response ? response.status() : null,
      png,
      rawAudit,
      consoleErrors,
      failedRequests,
    };
  } finally {
    await context.close().catch(() => undefined);
  }
}

export async function runEdgeCheck(options: RunEdgeCheckOptions): Promise<EdgeCheckBrief> {
  const startedAt = Date.now();
  const jobId = generateJobId();
  const engineNotes: string[] = [];

  const target = await assertPublicTargetUrl(options.input.url);
  const compareTarget = options.input.compareUrl
    ? await assertPublicTargetUrl(options.input.compareUrl)
    : null;

  let browser: Browser | null = options.browserOverride ?? null;
  let shouldCloseBrowser = false;

  if (!browser) {
    if (!options.env.MYBROWSER) {
      throw new Error(
        "MYBROWSER Browser Rendering binding is not configured in this Worker environment."
      );
    }
    browser = await launch(options.env.MYBROWSER, { keep_alive: 60_000 });
    shouldCloseBrowser = true;
  }

  try {
    const wantsDesktop =
      options.input.viewport === "desktop" || options.input.viewport === "responsive";
    const wantsMobile =
      options.input.viewport === "iphone-15" || options.input.viewport === "responsive";

    let desktopCapture: Awaited<ReturnType<typeof attachGuardsAndCapture>> | null = null;
    let mobileCapture: Awaited<ReturnType<typeof attachGuardsAndCapture>> | null = null;

    if (wantsDesktop) {
      desktopCapture = await attachGuardsAndCapture({
        browser,
        targetUrl: target.url,
        targetOrigin: target.origin,
        viewport: { width: 1440, height: 900 },
        isMobile: false,
        fullPage: options.input.fullPage,
        waitUntil: options.input.waitUntil,
        authToken: options.input.authToken,
      });
    }

    if (wantsMobile) {
      mobileCapture = await attachGuardsAndCapture({
        browser,
        targetUrl: target.url,
        targetOrigin: target.origin,
        viewport: { width: 390, height: 844 },
        isMobile: true,
        fullPage: options.input.fullPage,
        waitUntil: options.input.waitUntil,
        authToken: options.input.authToken,
        skipAudit: Boolean(desktopCapture),
      });
    }

    const primaryCapture = desktopCapture ?? mobileCapture;
    if (!primaryCapture || !primaryCapture.rawAudit) {
      throw new Error("Edge browser run completed without DOM telemetry.");
    }

    const allConsoleErrors = [
      ...(desktopCapture?.consoleErrors ?? []),
      ...(mobileCapture?.consoleErrors ?? []),
    ].slice(0, 15);
    const allFailedRequests = [
      ...(desktopCapture?.failedRequests ?? []),
      ...(mobileCapture?.failedRequests ?? []),
    ].slice(0, 15);

    const { design, seo, topIssues } = buildAuditsFromRaw(
      primaryCapture.rawAudit,
      allConsoleErrors.length,
      allFailedRequests.length
    );

    const basePrefix = `jobs/${jobId}`;
    const files: ArtifactBinaryInput[] = [];
    const desktopPngKey = desktopCapture ? `${basePrefix}/desktop.png` : undefined;
    const mobilePngKey = mobileCapture ? `${basePrefix}/mobile.png` : undefined;
    const reportKey = `${basePrefix}/report.html`;
    const manifestKey = `${basePrefix}/manifest.json`;

    if (desktopCapture && desktopPngKey) {
      files.push({ key: desktopPngKey, body: desktopCapture.png, contentType: "image/png" });
    }
    if (mobileCapture && mobilePngKey) {
      files.push({ key: mobilePngKey, body: mobileCapture.png, contentType: "image/png" });
    }

    let compare: CompareResult | undefined;
    let diffPngKey: string | undefined;

    if (options.input.baselineJobId || compareTarget) {
      let baselineBytes: Uint8Array | null = null;
      let baselineSource = "";

      if (compareTarget) {
        const baselineCapture = await attachGuardsAndCapture({
          browser,
          targetUrl: compareTarget.url,
          targetOrigin: compareTarget.origin,
          viewport: desktopCapture
            ? { width: 1440, height: 900 }
            : { width: 390, height: 844 },
          isMobile: !desktopCapture,
          fullPage: options.input.fullPage,
          waitUntil: options.input.waitUntil,
          authToken: options.input.authToken,
          skipAudit: true,
        });
        baselineBytes = baselineCapture.png;
        baselineSource = compareTarget.url.toString();
      } else if (options.input.baselineJobId) {
        const baselineJob = await getJobBriefById(options.env.DB, options.input.baselineJobId);
        baselineBytes = await loadBaselinePngFromR2(options.env.ARTIFACTS_R2, baselineJob);
        baselineSource = baselineJob
          ? `job:${baselineJob.jobId}`
          : `job:${options.input.baselineJobId} (not found)`;
      }

      if (baselineBytes) {
        const diff = await diffPngBuffers(baselineBytes, primaryCapture.png);
        diffPngKey = `${basePrefix}/diff.png`;
        files.push({ key: diffPngKey, body: diff.diffPng, contentType: "image/png" });
        compare = {
          baselineSource,
          width: diff.width,
          height: diff.height,
          totalPixels: diff.totalPixels,
          mismatchPixels: diff.mismatchPixels,
          mismatchPercent: diff.mismatchPercent,
          dimensionMismatch: diff.dimensionMismatch,
          diffArtifactKey: diffPngKey,
          diffImageUrl: `${options.baseOrigin}/api/artifacts/${diffPngKey}`,
        };
      } else {
        engineNotes.push(`Baseline image for "${baselineSource}" could not be loaded.`);
      }
    }

    const artifacts = {
      desktopPngKey,
      mobilePngKey,
      diffPngKey,
      reportKey,
      manifestKey,
      desktopUrl: desktopPngKey ? `${options.baseOrigin}/api/artifacts/${desktopPngKey}` : undefined,
      mobileUrl: mobilePngKey ? `${options.baseOrigin}/api/artifacts/${mobilePngKey}` : undefined,
      diffUrl: diffPngKey ? `${options.baseOrigin}/api/artifacts/${diffPngKey}` : undefined,
      reportUrl: `${options.baseOrigin}/api/artifacts/${reportKey}`,
      manifestUrl: `${options.baseOrigin}/api/artifacts/${manifestKey}`,
    };

    const partialBrief: Omit<EdgeCheckBrief, "aiPromptHint"> = {
      jobId,
      url: target.url.toString(),
      finalUrl: primaryCapture.finalUrl,
      mode: options.input.mode,
      viewport: options.input.viewport,
      status: "success",
      httpStatus: primaryCapture.httpStatus,
      durationMs: Date.now() - startedAt,
      createdAt: new Date().toISOString(),
      design,
      seo,
      cwv: primaryCapture.rawAudit.cwv,
      compare,
      artifacts,
      topIssues,
      consoleErrorSamples: allConsoleErrors,
      failedRequestSamples: allFailedRequests,
      engineNotes: engineNotes.length > 0 ? engineNotes : undefined,
    };

    const brief: EdgeCheckBrief = {
      ...partialBrief,
      aiPromptHint: buildAiPromptHint(partialBrief),
    };

    files.push({
      key: manifestKey,
      body: JSON.stringify(brief, null, 2),
      contentType: "application/json; charset=utf-8",
    });
    files.push({
      key: reportKey,
      body: renderCloudHtmlReport(brief),
      contentType: "text/html; charset=utf-8",
    });

    await saveJobArtifactsAndRecord(options.env, brief, files);
    return brief;
  } finally {
    if (shouldCloseBrowser && browser) {
      await browser.close().catch(() => undefined);
    }
  }
}
