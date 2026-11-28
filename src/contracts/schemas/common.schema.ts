import { z } from "zod";

export const BrowserEngineSchema = z.enum(["chromium", "firefox", "webkit"]);
export type BrowserEngine = z.infer<typeof BrowserEngineSchema>;

export const ImageFormatSchema = z.enum(["png", "jpeg", "webp"]);
export type ImageFormat = z.infer<typeof ImageFormatSchema>;

export const DevicePresetNameSchema = z.enum([
  "desktop",
  "desktop-hd",
  "laptop",
  "tablet",
  "tablet-landscape",
  "iphone-15",
  "iphone-se",
  "pixel-8",
]);
export type DevicePresetName = z.infer<typeof DevicePresetNameSchema>;

export const CustomViewportSchema = z.object({
  width: z.number().int().min(100).max(7680),
  height: z.number().int().min(100).max(7680),
  deviceScaleFactor: z.number().min(0.5).max(4).default(1),
  isMobile: z.boolean().default(false),
  hasTouch: z.boolean().default(false),
});
export type CustomViewport = z.infer<typeof CustomViewportSchema>;

export const ViewportInputSchema = z.union([DevicePresetNameSchema, CustomViewportSchema]);
export type ViewportInput = z.infer<typeof ViewportInputSchema>;

export const ColorSchemeSchema = z.enum(["light", "dark", "no-preference"]);
export type ColorScheme = z.infer<typeof ColorSchemeSchema>;

export const ReducedMotionSchema = z.enum(["reduce", "no-preference"]);
export type ReducedMotion = z.infer<typeof ReducedMotionSchema>;

export const CookieInputSchema = z.object({
  name: z.string().min(1),
  value: z.string(),
  domain: z.string().min(1).optional(),
  path: z.string().default("/"),
  url: z.string().url().optional(),
  httpOnly: z.boolean().default(false),
  secure: z.boolean().default(true),
  sameSite: z.enum(["Strict", "Lax", "None"]).default("Lax"),
});
export type CookieInput = z.infer<typeof CookieInputSchema>;

export const AuthConfigSchema = z
  .object({
    bearerToken: z.string().min(1).optional(),
    bearerTokenEnv: z.string().min(1).optional(),
    headers: z.record(z.string(), z.string()).default({}),
    cookies: z.array(CookieInputSchema).default([]),
    basicAuth: z
      .object({
        username: z.string(),
        password: z.string(),
      })
      .optional(),
    allowedAuthOrigins: z.array(z.string().min(1)).default([]),
    storageStatePath: z.string().min(1).optional(),
  })
  .default({
    headers: {},
    cookies: [],
    allowedAuthOrigins: [],
  });
export type AuthConfig = z.infer<typeof AuthConfigSchema>;

export const EnvironmentConfigSchema = z
  .object({
    locale: z.string().default("en-US"),
    timezoneId: z.string().default("UTC"),
    colorScheme: ColorSchemeSchema.default("light"),
    reducedMotion: ReducedMotionSchema.default("no-preference"),
    userAgent: z.string().min(1).optional(),
    geolocation: z
      .object({
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        accuracy: z.number().min(0).optional(),
      })
      .optional(),
    permissions: z.array(z.string()).default([]),
    ignoreHTTPSErrors: z.boolean().default(false),
  })
  .default({
    locale: "en-US",
    timezoneId: "UTC",
    colorScheme: "light",
    reducedMotion: "no-preference",
    permissions: [],
    ignoreHTTPSErrors: false,
  });
export type EnvironmentConfig = z.infer<typeof EnvironmentConfigSchema>;

export const DomControlsConfigSchema = z
  .object({
    dismissSelectors: z.array(z.string().min(1)).default([]),
    hideSelectors: z.array(z.string().min(1)).default([]),
    removeSelectors: z.array(z.string().min(1)).default([]),
    maskSelectors: z.array(z.string().min(1)).default([]),
    injectCss: z.string().optional(),
    injectJs: z.string().optional(),
  })
  .default({
    dismissSelectors: [],
    hideSelectors: [],
    removeSelectors: [],
    maskSelectors: [],
  });
export type DomControlsConfig = z.infer<typeof DomControlsConfigSchema>;

export const ResourceTypeSchema = z.enum([
  "document",
  "stylesheet",
  "image",
  "media",
  "font",
  "script",
  "texttrack",
  "xhr",
  "fetch",
  "eventsource",
  "websocket",
  "manifest",
  "other",
]);
export type ResourceType = z.infer<typeof ResourceTypeSchema>;

export const NetworkThrottleProfileSchema = z.enum(["none", "slow-3g", "fast-3g", "offline"]);
export type NetworkThrottleProfile = z.infer<typeof NetworkThrottleProfileSchema>;

export const NetworkControlsConfigSchema = z
  .object({
    blockResourceTypes: z.array(ResourceTypeSchema).default([]),
    blockUrlPatterns: z.array(z.string().min(1)).default([]),
    throttle: NetworkThrottleProfileSchema.default("none"),
    cpuSlowdownRate: z.number().min(1).max(20).default(1),
  })
  .default({
    blockResourceTypes: [],
    blockUrlPatterns: [],
    throttle: "none",
    cpuSlowdownRate: 1,
  });
export type NetworkControlsConfig = z.infer<typeof NetworkControlsConfigSchema>;

export const ReadinessStrategySchema = z.enum([
  "domcontentloaded",
  "load",
  "networkidle",
  "selector-visible",
  "custom-condition",
  "hybrid",
]);
export type ReadinessStrategy = z.infer<typeof ReadinessStrategySchema>;

export const ReadinessConfigSchema = z
  .object({
    strategy: ReadinessStrategySchema.default("hybrid"),
    timeoutMs: z.number().int().min(500).max(180_000).default(30_000),
    selector: z.string().min(1).optional(),
    customExpression: z.string().min(1).optional(),
    waitForFonts: z.boolean().default(true),
    waitForImages: z.boolean().default(true),
    waitBeforeCaptureMs: z.number().int().min(0).max(30_000).default(0),
    networkQuietMs: z.number().int().min(100).max(15_000).default(500),
    networkQuietTimeoutMs: z.number().int().min(500).max(60_000).default(8_000),
    ignoredNetworkPatterns: z
      .array(z.string())
      .default(["google-analytics", "googletagmanager", "doubleclick", "segment", "sentry", "hotjar"]),
    freezeAnimations: z.boolean().default(false),
    pauseMedia: z.boolean().default(false),
  })
  .default({
    strategy: "hybrid",
    timeoutMs: 30_000,
    waitForFonts: true,
    waitForImages: true,
    waitBeforeCaptureMs: 0,
    networkQuietMs: 500,
    networkQuietTimeoutMs: 8_000,
    ignoredNetworkPatterns: [
      "google-analytics",
      "googletagmanager",
      "doubleclick",
      "segment",
      "sentry",
      "hotjar",
    ],
    freezeAnimations: false,
    pauseMedia: false,
  });
export type ReadinessConfig = z.infer<typeof ReadinessConfigSchema>;

export const StickyHeaderModeSchema = z.enum(["preserve", "hide-after-first", "static"]);
export type StickyHeaderMode = z.infer<typeof StickyHeaderModeSchema>;

export const ScrollConfigSchema = z
  .object({
    enabled: z.boolean().default(true),
    stepPx: z.number().int().min(100).max(5000).optional(),
    intervalMs: z.number().int().min(0).max(10_000).default(150),
    stabilizeMs: z.number().int().min(50).max(10_000).default(350),
    maxIterations: z.number().int().min(1).max(200).default(60),
    maxHeightPx: z.number().int().min(500).max(120_000).default(50_000),
    timeoutMs: z.number().int().min(1000).max(180_000).default(45_000),
    stickyHeaderMode: StickyHeaderModeSchema.default("hide-after-first"),
    resetToTop: z.boolean().default(true),
    smartSkipShortPages: z.boolean().default(true),
    useMutationObserver: z.boolean().default(true),
  })
  .default({
    enabled: true,
    intervalMs: 150,
    stabilizeMs: 350,
    maxIterations: 60,
    maxHeightPx: 50_000,
    timeoutMs: 45_000,
    stickyHeaderMode: "hide-after-first",
    resetToTop: true,
    smartSkipShortPages: true,
    useMutationObserver: true,
  });
export type ScrollConfig = z.infer<typeof ScrollConfigSchema>;

export const TilingConfigSchema = z
  .object({
    maxNativeHeightPx: z.number().int().min(2000).max(32_000).default(14_000),
    maxTiles: z.number().int().min(1).max(120).default(50),
  })
  .default({
    maxNativeHeightPx: 14_000,
    maxTiles: 50,
  });
export type TilingConfig = z.infer<typeof TilingConfigSchema>;

export const InspectionConfigSchema = z
  .object({
    enabled: z.boolean().default(true),
    depth: z.enum(["shallow", "standard", "deep"]).default("standard"),
    includeAccessibilityTree: z.boolean().default(true),
    designAudit: z.boolean().default(true),
    maxLinks: z.number().int().min(10).max(5000).default(500),
    maxImages: z.number().int().min(10).max(5000).default(500),
  })
  .default({
    enabled: true,
    depth: "standard",
    includeAccessibilityTree: true,
    designAudit: true,
    maxLinks: 500,
    maxImages: 500,
  });
export type InspectionConfig = z.infer<typeof InspectionConfigSchema>;

export const RecordingTriggerSchema = z.enum(["off", "on-failure", "on"]);
export type RecordingTrigger = z.infer<typeof RecordingTriggerSchema>;

export const MonitoringConfigSchema = z
  .object({
    console: z.boolean().default(true),
    network: z.boolean().default(true),
    performance: z.boolean().default(true),
    captureResponseBodies: z.boolean().default(false),
    slowRequestThresholdMs: z.number().int().min(100).max(60_000).default(2000),
    trace: RecordingTriggerSchema.default("off"),
    video: RecordingTriggerSchema.default("off"),
  })
  .default({
    console: true,
    network: true,
    performance: true,
    captureResponseBodies: false,
    slowRequestThresholdMs: 2000,
    trace: "off",
    video: "off",
  });
export type MonitoringConfig = z.infer<typeof MonitoringConfigSchema>;

export const IgnoreMaskRectSchema = z.object({
  x: z.number().int().min(0),
  y: z.number().int().min(0),
  width: z.number().int().min(1),
  height: z.number().int().min(1),
  label: z.string().optional(),
});
export type IgnoreMaskRect = z.infer<typeof IgnoreMaskRectSchema>;

export const VisualCompareConfigSchema = z
  .object({
    enabled: z.boolean().default(false),
    baselinePath: z.string().min(1).optional(),
    baselineKey: z.string().min(1).optional(),
    masks: z.array(IgnoreMaskRectSchema).default([]),
    dimensionMismatchPolicy: z.enum(["strict", "pad"]).default("strict"),
    pixelmatchThreshold: z.number().min(0).max(1).default(0.1),
    maxDiffPercent: z.number().min(0).max(100).default(0.1),
    maxDiffPixels: z.number().int().min(0).optional(),
    minSsim: z.number().min(0).max(1).default(0.98),
    failOnMismatch: z.boolean().default(false),
  })
  .default({
    enabled: false,
    masks: [],
    dimensionMismatchPolicy: "strict",
    pixelmatchThreshold: 0.1,
    maxDiffPercent: 0.1,
    minSsim: 0.98,
    failOnMismatch: false,
  });
export type VisualCompareConfig = z.infer<typeof VisualCompareConfigSchema>;

export const SecurityPolicySchema = z
  .object({
    allowPrivateNetworks: z.boolean().default(false),
    allowlist: z.array(z.string().min(1)).default([]),
    maxRedirects: z.number().int().min(0).max(30).default(10),
    maxPageSizeBytes: z.number().int().min(1024).max(500_000_000).default(100_000_000),
    blockDownloads: z.boolean().default(true),
  })
  .default({
    allowPrivateNetworks: false,
    allowlist: [],
    maxRedirects: 10,
    maxPageSizeBytes: 100_000_000,
    blockDownloads: true,
  });
export type SecurityPolicy = z.infer<typeof SecurityPolicySchema>;

export const SpeedProfileSchema = z.enum(["fast", "balanced", "strict"]);
export type SpeedProfile = z.infer<typeof SpeedProfileSchema>;

export const ExecutionConfigSchema = z
  .object({
    speedProfile: SpeedProfileSchema.default("balanced"),
    timeoutMs: z.number().int().min(1000).max(600_000).default(90_000),
    retries: z.number().int().min(0).max(5).default(1),
    retryDelayMs: z.number().int().min(100).max(30_000).default(1000),
    failOnHttpError: z.boolean().default(false),
    allowBlankImage: z.boolean().default(false),
  })
  .default({
    speedProfile: "balanced",
    timeoutMs: 90_000,
    retries: 1,
    retryDelayMs: 1000,
    failOnHttpError: false,
    allowBlankImage: false,
  });
export type ExecutionConfig = z.infer<typeof ExecutionConfigSchema>;
