import os from "node:os";
import type { Browser, LaunchOptions } from "playwright";
import { WebIntelError } from "../contracts/errors.js";
import type { Logger } from "../contracts/logger.js";
import type { BrowserEngine } from "../contracts/schemas/common.schema.js";
import { getBrowserEngine, getPlaywrightVersion } from "./engines.js";

export interface BrowserLifecycleOptions {
  engine: BrowserEngine;
  headless: boolean;
  executablePath?: string | undefined;
  launchArgs?: string[] | undefined;
  logger: Logger;
  closeTimeoutMs?: number | undefined;
}

export interface BrowserRuntimeInfo {
  engine: BrowserEngine;
  browserVersion: string;
  playwrightVersion: string;
  osPlatform: string;
  osRelease: string;
  nodeVersion: string;
}

/**
 * Owns the lifecycle of a single Playwright Browser instance with crash detection
 * and guaranteed shutdown cleanup.
 */
export class BrowserLifecycleManager {
  private readonly options: BrowserLifecycleOptions;
  private browser: Browser | null = null;
  private launchingPromise: Promise<Browser> | null = null;
  private closing = false;
  private crashListeners = new Set<() => void>();

  constructor(options: BrowserLifecycleOptions) {
    this.options = options;
  }

  isConnected(): boolean {
    return this.browser !== null && this.browser.isConnected();
  }

  onCrash(listener: () => void): () => void {
    this.crashListeners.add(listener);
    return () => {
      this.crashListeners.delete(listener);
    };
  }

  async ensureLaunched(): Promise<Browser> {
    if (this.browser && this.browser.isConnected()) {
      return this.browser;
    }
    if (this.launchingPromise) {
      return this.launchingPromise;
    }
    this.launchingPromise = this.launchInternal();
    try {
      return await this.launchingPromise;
    } finally {
      this.launchingPromise = null;
    }
  }

  private async launchInternal(): Promise<Browser> {
    const descriptor = getBrowserEngine(this.options.engine);
    const launchOptions: LaunchOptions = {
      headless: this.options.headless,
      args: [...descriptor.defaultArgs, ...(this.options.launchArgs ?? [])],
    };
    if (this.options.executablePath) {
      launchOptions.executablePath = this.options.executablePath;
    }

    try {
      this.closing = false;
      const browser = await descriptor.browserType.launch(launchOptions);
      this.browser = browser;

      browser.on("disconnected", () => {
        const unexpected = !this.closing;
        this.browser = null;
        if (unexpected) {
          this.options.logger.error({ engine: this.options.engine }, "Browser disconnected unexpectedly");
          for (const listener of this.crashListeners) {
            listener();
          }
        }
      });

      this.options.logger.info(
        { engine: this.options.engine, version: browser.version() },
        "Browser launched",
      );
      return browser;
    } catch (err) {
      throw new WebIntelError({
        code: "BROWSER_LAUNCH_FAILED",
        origin: "engine",
        message: `Failed to launch ${this.options.engine} browser: ${err instanceof Error ? err.message : String(err)}`,
        cause: err,
      });
    }
  }

  getRuntimeInfo(): BrowserRuntimeInfo {
    return {
      engine: this.options.engine,
      browserVersion: this.browser?.version() ?? "not-launched",
      playwrightVersion: getPlaywrightVersion(),
      osPlatform: os.platform(),
      osRelease: os.release(),
      nodeVersion: process.version,
    };
  }

  async close(): Promise<void> {
    const current = this.browser;
    if (!current) return;
    this.closing = true;
    this.browser = null;
    const timeoutMs = this.options.closeTimeoutMs ?? 5_000;

    try {
      await Promise.race([
        current.close(),
        new Promise<void>((_, reject) =>
          setTimeout(() => reject(new Error("Browser close timed out")), timeoutMs),
        ),
      ]);
      this.options.logger.info({ engine: this.options.engine }, "Browser closed cleanly");
    } catch (err) {
      this.options.logger.warn(
        { engine: this.options.engine, err: String(err) },
        "Browser close exceeded timeout or failed",
      );
    } finally {
      this.closing = false;
    }
  }
}
