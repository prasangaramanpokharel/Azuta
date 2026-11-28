import { z } from "zod";
import {
  AuthConfigSchema,
  BrowserEngineSchema,
  DomControlsConfigSchema,
  EnvironmentConfigSchema,
  ExecutionConfigSchema,
  ImageFormatSchema,
  InspectionConfigSchema,
  MonitoringConfigSchema,
  NetworkControlsConfigSchema,
  ReadinessConfigSchema,
  ScrollConfigSchema,
  SecurityPolicySchema,
  TilingConfigSchema,
  ViewportInputSchema,
  VisualCompareConfigSchema,
} from "./common.schema.js";
import { ReportFormatSchema } from "./manifest.schema.js";

export const ClipRectSchema = z.object({
  x: z.number().min(0),
  y: z.number().min(0),
  width: z.number().positive(),
  height: z.number().positive(),
});
export type ClipRect = z.infer<typeof ClipRectSchema>;

export const InteractiveStepSchema = z.discriminatedUnion("action", [
  z.object({
    name: z.string().min(1).optional(),
    action: z.literal("goto"),
    url: z.string().url(),
    capture: z.boolean().default(true),
  }),
  z.object({
    name: z.string().min(1).optional(),
    action: z.literal("click"),
    selector: z.string().min(1),
    capture: z.boolean().default(true),
  }),
  z.object({
    name: z.string().min(1).optional(),
    action: z.literal("hover"),
    selector: z.string().min(1),
    capture: z.boolean().default(true),
  }),
  z.object({
    name: z.string().min(1).optional(),
    action: z.literal("fill"),
    selector: z.string().min(1),
    value: z.string(),
    sensitive: z.boolean().default(false),
    capture: z.boolean().default(true),
  }),
  z.object({
    name: z.string().min(1).optional(),
    action: z.literal("select"),
    selector: z.string().min(1),
    value: z.string(),
    capture: z.boolean().default(true),
  }),
  z.object({
    name: z.string().min(1).optional(),
    action: z.literal("press"),
    selector: z.string().min(1).optional(),
    key: z.string().min(1),
    capture: z.boolean().default(true),
  }),
  z.object({
    name: z.string().min(1).optional(),
    action: z.literal("scrollTo"),
    y: z.number().int().min(0),
    capture: z.boolean().default(true),
  }),
  z.object({
    name: z.string().min(1).optional(),
    action: z.literal("waitForSelector"),
    selector: z.string().min(1),
    timeoutMs: z.number().int().min(100).max(60_000).default(10_000),
    capture: z.boolean().default(false),
  }),
  z.object({
    name: z.string().min(1).optional(),
    action: z.literal("waitForMs"),
    ms: z.number().int().min(50).max(30_000),
    capture: z.boolean().default(false),
  }),
]);
export type InteractiveStep = z.infer<typeof InteractiveStepSchema>;

export const CaptureModeConfigSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("full-page"),
    format: ImageFormatSchema.default("png"),
    quality: z.number().int().min(1).max(100).default(100),
    omitBackground: z.boolean().default(false),
    generateOptimizedCopy: z.boolean().default(false),
    includeSections: z.boolean().default(false),
  }),
  z.object({
    mode: z.literal("viewport"),
    format: ImageFormatSchema.default("png"),
    quality: z.number().int().min(1).max(100).default(100),
    omitBackground: z.boolean().default(false),
    clip: ClipRectSchema.optional(),
    generateOptimizedCopy: z.boolean().default(false),
  }),
  z.object({
    mode: z.literal("element"),
    selector: z.string().min(1),
    paddingPx: z.number().int().min(0).max(200).default(0),
    format: ImageFormatSchema.default("png"),
    quality: z.number().int().min(1).max(100).default(100),
    omitBackground: z.boolean().default(false),
    generateOptimizedCopy: z.boolean().default(false),
  }),
  z.object({
    mode: z.literal("section"),
    selectors: z.array(z.string().min(1)).default([]),
    autoDiscoverLandmarks: z.boolean().default(true),
    format: ImageFormatSchema.default("png"),
    quality: z.number().int().min(1).max(100).default(100),
    omitBackground: z.boolean().default(false),
    generateOptimizedCopy: z.boolean().default(false),
  }),
  z.object({
    mode: z.literal("responsive"),
    viewports: z.array(ViewportInputSchema).min(1).default(["desktop", "tablet", "iphone-15"]),
    fullPage: z.boolean().default(true),
    format: ImageFormatSchema.default("png"),
    quality: z.number().int().min(1).max(100).default(100),
    omitBackground: z.boolean().default(false),
    generateOptimizedCopy: z.boolean().default(false),
    includeSections: z.boolean().default(false),
  }),
  z.object({
    mode: z.literal("interactive"),
    steps: z.array(InteractiveStepSchema).min(1),
    fullPage: z.boolean().default(false),
    format: ImageFormatSchema.default("png"),
    quality: z.number().int().min(1).max(100).default(100),
    omitBackground: z.boolean().default(false),
    generateOptimizedCopy: z.boolean().default(false),
  }),
  z.object({
    mode: z.literal("multi-page"),
    additionalUrls: z.array(z.string().url()).default([]),
    crawlSameOrigin: z.boolean().default(false),
    maxPages: z.number().int().min(1).max(50).default(5),
    fullPage: z.boolean().default(true),
    format: ImageFormatSchema.default("png"),
    quality: z.number().int().min(1).max(100).default(100),
    omitBackground: z.boolean().default(false),
    generateOptimizedCopy: z.boolean().default(false),
    includeSections: z.boolean().default(false),
  }),
]);
export type CaptureModeConfig = z.infer<typeof CaptureModeConfigSchema>;

export const ReportingOptionsSchema = z
  .object({
    formats: z.array(ReportFormatSchema).default(["json", "html"]),
  })
  .default({
    formats: ["json", "html"],
  });
export type ReportingOptions = z.infer<typeof ReportingOptionsSchema>;

export const CaptureJobInputSchema = z.object({
  jobId: z.string().min(1).max(120).optional(),
  url: z.string().url(),
  capture: CaptureModeConfigSchema.default({
    mode: "full-page",
    format: "png",
    quality: 100,
    omitBackground: false,
    generateOptimizedCopy: false,
    includeSections: false,
  }),
  viewport: ViewportInputSchema.default("desktop"),
  auth: AuthConfigSchema,
  environment: EnvironmentConfigSchema,
  domControls: DomControlsConfigSchema,
  networkControls: NetworkControlsConfigSchema,
  readiness: ReadinessConfigSchema,
  scroll: ScrollConfigSchema,
  tiling: TilingConfigSchema,
  inspection: InspectionConfigSchema,
  monitoring: MonitoringConfigSchema,
  visual: VisualCompareConfigSchema,
  reporting: ReportingOptionsSchema,
  security: SecurityPolicySchema,
  execution: ExecutionConfigSchema,
});
export type CaptureJobInput = z.input<typeof CaptureJobInputSchema>;
export type ResolvedCaptureJobInput = z.output<typeof CaptureJobInputSchema>;

export const EngineConfigSchema = z.object({
  outputDir: z.string().min(1).default("./store"),
  browser: BrowserEngineSchema.default("chromium"),
  headless: z.boolean().default(true),
  concurrency: z.number().int().min(1).max(16).default(3),
  logLevel: z.enum(["trace", "debug", "info", "warn", "error", "fatal", "silent"]).default("info"),
  executablePath: z.string().min(1).optional(),
  launchArgs: z.array(z.string()).default([]),
  security: SecurityPolicySchema,
});
export type EngineConfig = z.input<typeof EngineConfigSchema>;
export type ResolvedEngineConfig = z.output<typeof EngineConfigSchema>;
