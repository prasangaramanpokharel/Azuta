import type { BrowserContext, CDPSession, Page } from "playwright";
import type { Logger } from "../contracts/logger.js";
import type {
  BrowserEngine,
  NetworkControlsConfig,
  NetworkThrottleProfile,
} from "../contracts/schemas/common.schema.js";

interface CdpNetworkProfile {
  offline: boolean;
  latency: number;
  downloadThroughput: number;
  uploadThroughput: number;
}

const THROTTLE_PRESETS: Record<Exclude<NetworkThrottleProfile, "none">, CdpNetworkProfile> = {
  offline: {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  },
  "slow-3g": {
    offline: false,
    latency: 400,
    downloadThroughput: (400 * 1024) / 8,
    uploadThroughput: (400 * 1024) / 8,
  },
  "fast-3g": {
    offline: false,
    latency: 150,
    downloadThroughput: (1.5 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8,
  },
};

export interface AppliedNetworkControls {
  cleanup: () => Promise<void>;
}

/**
 * Applies optional CDP network throttling and CPU slowdown on Chromium pages.
 */
export async function applyNetworkAndCpuControls(
  engine: BrowserEngine,
  context: BrowserContext,
  page: Page,
  controls: NetworkControlsConfig,
  logger: Logger,
): Promise<AppliedNetworkControls> {
  const needsNetwork = controls.throttle !== "none";
  const needsCpu = controls.cpuSlowdownRate > 1;

  if (!needsNetwork && !needsCpu) {
    return { cleanup: async () => {} };
  }

  if (engine !== "chromium") {
    if (controls.throttle === "offline") {
      await context.setOffline(true);
      return {
        cleanup: async () => {
          await context.setOffline(false).catch(() => {});
        },
      };
    }
    logger.warn(
      { engine, throttle: controls.throttle, cpuSlowdownRate: controls.cpuSlowdownRate },
      "CDP network/CPU throttling is only supported on Chromium; skipping",
    );
    return { cleanup: async () => {} };
  }

  let cdp: CDPSession | null = null;
  try {
    cdp = await context.newCDPSession(page);
    if (needsNetwork) {
      const preset = THROTTLE_PRESETS[controls.throttle as Exclude<NetworkThrottleProfile, "none">];
      await cdp.send("Network.enable");
      await cdp.send("Network.emulateNetworkConditions", preset);
    }
    if (needsCpu) {
      await cdp.send("Emulation.setCPUThrottlingRate", {
        rate: controls.cpuSlowdownRate,
      });
    }
  } catch (err) {
    logger.warn({ err: String(err) }, "Failed to apply CDP throttling controls");
  }

  return {
    cleanup: async () => {
      if (cdp) {
        await cdp.detach().catch(() => {});
      }
    },
  };
}
