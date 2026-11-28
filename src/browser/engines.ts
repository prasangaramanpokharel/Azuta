import { createRequire } from "node:module";
import { chromium, firefox, webkit, type BrowserType } from "playwright";
import type { BrowserEngine } from "../contracts/schemas/common.schema.js";

const require = createRequire(import.meta.url);

export interface EngineDescriptor {
  name: BrowserEngine;
  browserType: BrowserType;
  defaultArgs: string[];
}

const CHROMIUM_DETERMINISTIC_ARGS = [
  "--disable-dev-shm-usage",
  "--font-render-hinting=none",
  "--disable-background-timer-throttling",
  "--disable-renderer-backgrounding",
  "--disable-backgrounding-occluded-windows",
  "--disable-ipc-flooding-protection",
];

const ENGINE_MAP: Record<BrowserEngine, EngineDescriptor> = {
  chromium: {
    name: "chromium",
    browserType: chromium,
    defaultArgs: CHROMIUM_DETERMINISTIC_ARGS,
  },
  firefox: {
    name: "firefox",
    browserType: firefox,
    defaultArgs: [],
  },
  webkit: {
    name: "webkit",
    browserType: webkit,
    defaultArgs: [],
  },
};

export function getBrowserEngine(name: BrowserEngine): EngineDescriptor {
  return ENGINE_MAP[name];
}

let cachedPlaywrightVersion: string | null = null;

export function getPlaywrightVersion(): string {
  if (cachedPlaywrightVersion) return cachedPlaywrightVersion;
  try {
    const pkg = require("playwright/package.json") as { version?: string };
    cachedPlaywrightVersion = pkg.version ?? "unknown";
  } catch {
    cachedPlaywrightVersion = "unknown";
  }
  return cachedPlaywrightVersion;
}
