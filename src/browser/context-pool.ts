import type { BrowserContext, BrowserContextOptions, Page } from "playwright";
import { WebIntelError } from "../contracts/errors.js";
import type { Logger } from "../contracts/logger.js";
import type {
  EnvironmentConfig,
  NetworkControlsConfig,
  RecordingTrigger,
  SecurityPolicy,
} from "../contracts/schemas/common.schema.js";
import type { ResolvedAuthCredentials } from "../security/auth-guard.js";
import { attachContextSecurityRoute } from "../security/route-guard.js";
import type { DnsLookupFn } from "../security/url-guard.js";
import type { ResolvedViewport } from "./devices.js";
import type { BrowserLifecycleManager } from "./launcher.js";

export interface IsolatedContextSpec {
  jobId: string;
  viewport: ResolvedViewport;
  environment: EnvironmentConfig;
  security: SecurityPolicy;
  networkControls: NetworkControlsConfig;
  auth: ResolvedAuthCredentials;
  trace?: RecordingTrigger | undefined;
  videoDir?: string | undefined;
  dnsLookup?: DnsLookupFn | undefined;
  onRouteBlocked?: ((url: string, reason: string) => void) | undefined;
}

export interface IsolatedSession {
  context: BrowserContext;
  page: Page;
  stopTrace: (traceOutPath: string | null) => Promise<void>;
  getVideoPath: () => Promise<string | null>;
}

/**
 * Manages bounded concurrency and strictly isolated per-job BrowserContexts.
 * Authentication state, cookies, and storage never leak across jobs.
 */
export class ContextPool {
  private readonly lifecycle: BrowserLifecycleManager;
  private readonly maxConcurrency: number;
  private readonly logger: Logger;
  private active = 0;
  private waiters: Array<() => void> = [];

  constructor(lifecycle: BrowserLifecycleManager, maxConcurrency: number, logger: Logger) {
    this.lifecycle = lifecycle;
    this.maxConcurrency = Math.max(1, maxConcurrency);
    this.logger = logger;
  }

  activeCount(): number {
    return this.active;
  }

  pendingCount(): number {
    return this.waiters.length;
  }

  private async acquireSlot(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) {
      throw new WebIntelError({
        code: "JOB_CANCELLED",
        origin: "engine",
        message: "Job cancelled while waiting for browser context slot",
      });
    }

    if (this.active < this.maxConcurrency) {
      this.active++;
      return;
    }

    await new Promise<void>((resolve, reject) => {
      const onWaiterReady = () => {
        signal?.removeEventListener("abort", onAbort);
        this.active++;
        resolve();
      };
      const onAbort = () => {
        const idx = this.waiters.indexOf(onWaiterReady);
        if (idx >= 0) this.waiters.splice(idx, 1);
        reject(
          new WebIntelError({
            code: "JOB_CANCELLED",
            origin: "engine",
            message: "Job cancelled while queued for browser context",
          }),
        );
      };

      this.waiters.push(onWaiterReady);
      signal?.addEventListener("abort", onAbort, { once: true });
    });
  }

  private releaseSlot(): void {
    this.active = Math.max(0, this.active - 1);
    const next = this.waiters.shift();
    if (next) {
      next();
    }
  }

  async withIsolatedSession<T>(
    spec: IsolatedContextSpec,
    fn: (session: IsolatedSession) => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    await this.acquireSlot(signal);
    let context: BrowserContext | null = null;
    let page: Page | null = null;
    let crashed = false;

    const unsubscribeCrash = this.lifecycle.onCrash(() => {
      crashed = true;
    });

    try {
      const browser = await this.lifecycle.ensureLaunched();

      const contextOpts: BrowserContextOptions = {
        viewport: {
          width: spec.viewport.width,
          height: spec.viewport.height,
        },
        deviceScaleFactor: spec.viewport.deviceScaleFactor,
        isMobile: spec.viewport.isMobile,
        hasTouch: spec.viewport.hasTouch,
        locale: spec.environment.locale,
        timezoneId: spec.environment.timezoneId,
        colorScheme: spec.environment.colorScheme,
        reducedMotion: spec.environment.reducedMotion,
        acceptDownloads: !spec.security.blockDownloads,
        ignoreHTTPSErrors: spec.environment.ignoreHTTPSErrors,
      };

      const ua = spec.environment.userAgent ?? spec.viewport.userAgent;
      if (ua) contextOpts.userAgent = ua;
      if (spec.environment.geolocation) {
        contextOpts.geolocation = {
          latitude: spec.environment.geolocation.latitude,
          longitude: spec.environment.geolocation.longitude,
          ...(spec.environment.geolocation.accuracy !== undefined
            ? { accuracy: spec.environment.geolocation.accuracy }
            : {}),
        };
      }
      if (spec.environment.permissions.length > 0) {
        contextOpts.permissions = spec.environment.permissions;
      }
      if (spec.auth.basicAuth) contextOpts.httpCredentials = spec.auth.basicAuth;
      if (spec.auth.storageStatePath) contextOpts.storageState = spec.auth.storageStatePath;
      if (spec.videoDir) {
        contextOpts.recordVideo = {
          dir: spec.videoDir,
          size: { width: spec.viewport.width, height: spec.viewport.height },
        };
      }

      context = await browser.newContext(contextOpts);

      if (spec.auth.cookies.length > 0) {
        await context.addCookies(
          spec.auth.cookies.map((c) => ({
            name: c.name,
            value: c.value,
            path: c.path,
            httpOnly: c.httpOnly,
            secure: c.secure,
            sameSite: c.sameSite,
            ...(c.domain ? { domain: c.domain } : {}),
            ...(c.url ? { url: c.url } : {}),
          })),
        );
      }

      await attachContextSecurityRoute(context, {
        security: spec.security,
        networkControls: spec.networkControls,
        auth: spec.auth,
        dnsLookup: spec.dnsLookup,
        onBlocked: spec.onRouteBlocked,
      });

      const traceActive = spec.trace !== undefined && spec.trace !== "off";
      if (traceActive) {
        await context.tracing.start({ screenshots: true, snapshots: true, sources: false });
      }

      page = await context.newPage();

      let traceStopped = false;
      const stopTrace = async (traceOutPath: string | null) => {
        if (!traceActive || traceStopped || !context) return;
        traceStopped = true;
        if (traceOutPath) {
          await context.tracing.stop({ path: traceOutPath }).catch((err) => {
            this.logger.warn({ err: String(err) }, "Failed saving Playwright trace");
          });
        } else {
          await context.tracing.stop().catch(() => {});
        }
      };

      const getVideoPath = async (): Promise<string | null> => {
        const video = page?.video();
        if (!video) return null;
        try {
          return await video.path();
        } catch {
          return null;
        }
      };

      return await fn({ context, page, stopTrace, getVideoPath });
    } catch (err) {
      if (crashed) {
        throw new WebIntelError({
          code: "BROWSER_CRASHED",
          origin: "engine",
          message: "Browser crashed while executing isolated session",
          cause: err,
        });
      }
      throw err;
    } finally {
      unsubscribeCrash();
      if (context) {
        await Promise.race([
          context.close().catch(() => {}),
          new Promise<void>((resolve) => setTimeout(resolve, 4_000)),
        ]);
      }
      this.releaseSlot();
    }
  }
}
