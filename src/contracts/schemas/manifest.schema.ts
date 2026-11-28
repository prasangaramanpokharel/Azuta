import { z } from "zod";
import {
  BrowserEngineSchema,
  ColorSchemeSchema,
  IgnoreMaskRectSchema,
  ImageFormatSchema,
  ReadinessStrategySchema,
  ReducedMotionSchema,
} from "./common.schema.js";

export const JobStatusSchema = z.enum(["SUCCESS", "PARTIAL", "FAILED", "CANCELLED"]);
export type JobStatus = z.infer<typeof JobStatusSchema>;

export const ReportFormatSchema = z.enum(["json", "html", "markdown", "junit", "sarif"]);
export type ReportFormat = z.infer<typeof ReportFormatSchema>;

export const MeasuredStatusSchema = z.enum(["measured", "estimated", "unavailable"]);
export type MeasuredStatus = z.infer<typeof MeasuredStatusSchema>;

export const MeasuredMetricSchema = z.object({
  value: z.number().nullable(),
  unit: z.string(),
  status: MeasuredStatusSchema,
  note: z.string().optional(),
});
export type MeasuredMetric = z.infer<typeof MeasuredMetricSchema>;

export const RedirectHopSchema = z.object({
  url: z.string(),
  status: z.number().int().nullable(),
  method: z.string(),
  durationMs: z.number().min(0),
});
export type RedirectHop = z.infer<typeof RedirectHopSchema>;

export const ReadinessPhaseResultSchema = z.object({
  phase: z.string(),
  satisfied: z.boolean(),
  timedOut: z.boolean(),
  elapsedMs: z.number().min(0),
  details: z.record(z.string(), z.unknown()).optional(),
});
export type ReadinessPhaseResult = z.infer<typeof ReadinessPhaseResultSchema>;

export const ReadinessReportSchema = z.object({
  strategy: ReadinessStrategySchema,
  satisfied: z.boolean(),
  timedOut: z.boolean(),
  totalElapsedMs: z.number().min(0),
  phases: z.array(ReadinessPhaseResultSchema),
  fontsLoaded: z.number().int().min(0),
  fontsFailed: z.number().int().min(0),
  imagesTotal: z.number().int().min(0),
  imagesDecoded: z.number().int().min(0),
  imagesBroken: z.number().int().min(0),
  pendingRequestsAtEnd: z.number().int().min(0),
});
export type ReadinessReport = z.infer<typeof ReadinessReportSchema>;

export const ScrollDiagnosticsSchema = z.object({
  enabled: z.boolean(),
  initialHeightPx: z.number().int().min(0),
  finalHeightPx: z.number().int().min(0),
  heightDeltaPx: z.number().int(),
  iterations: z.number().int().min(0),
  stabilized: z.boolean(),
  infiniteScrollDetected: z.boolean(),
  truncatedByMaxHeight: z.boolean(),
  elapsedMs: z.number().min(0),
});
export type ScrollDiagnostics = z.infer<typeof ScrollDiagnosticsSchema>;

export const ImageIntegritySchema = z.object({
  valid: z.boolean(),
  format: ImageFormatSchema,
  width: z.number().int().min(1),
  height: z.number().int().min(1),
  channels: z.number().int().min(1),
  byteSize: z.number().int().min(1),
  sha256: z.string().min(64).max(64),
  blankDetected: z.boolean(),
  bottomStripBlankDetected: z.boolean(),
  truncatedDetected: z.boolean(),
  maxChannelStdev: z.number().min(0),
  warnings: z.array(z.string()),
});
export type ImageIntegrity = z.infer<typeof ImageIntegritySchema>;

export const ArtifactRecordSchema = z.object({
  id: z.string(),
  kind: z.enum(["screenshot", "optimized-screenshot", "diff", "trace", "video", "report", "manifest"]),
  label: z.string(),
  path: z.string(),
  relativePath: z.string(),
  mimeType: z.string(),
  byteSize: z.number().int().min(0),
  captureMethod: z.enum(["native", "tiled", "element", "viewport"]).optional(),
  tileCount: z.number().int().min(1).optional(),
  integrity: ImageIntegritySchema.optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});
export type ArtifactRecord = z.infer<typeof ArtifactRecordSchema>;

export const HeadingNodeSchema = z.object({
  level: z.number().int().min(1).max(6),
  text: z.string(),
});
export type HeadingNode = z.infer<typeof HeadingNodeSchema>;

export const ImageAuditEntrySchema = z.object({
  src: z.string(),
  alt: z.string().nullable(),
  naturalWidth: z.number().int().min(0),
  naturalHeight: z.number().int().min(0),
  complete: z.boolean(),
  loading: z.string().nullable(),
  broken: z.boolean(),
});
export type ImageAuditEntry = z.infer<typeof ImageAuditEntrySchema>;

export const DesignIssueSeveritySchema = z.enum(["critical", "warning", "info"]);
export type DesignIssueSeverity = z.infer<typeof DesignIssueSeveritySchema>;

export const DesignIssueCategorySchema = z.enum([
  "contrast",
  "typography",
  "tap-target",
  "clipped-text",
  "stuck-invisible",
  "overflow",
  "spacing-rhythm",
  "icon-clutter",
]);
export type DesignIssueCategory = z.infer<typeof DesignIssueCategorySchema>;

export const DesignIssueSchema = z.object({
  severity: DesignIssueSeveritySchema,
  category: DesignIssueCategorySchema,
  selector: z.string(),
  message: z.string(),
  fixHint: z.string(),
  measured: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
});
export type DesignIssue = z.infer<typeof DesignIssueSchema>;

export const DesignAuditResultSchema = z.object({
  designScore: z.number().int().min(0).max(100),
  summary: z.object({
    contrastFailures: z.number().int().min(0),
    tapTargetFailures: z.number().int().min(0),
    clippedElements: z.number().int().min(0),
    stuckInvisibleElements: z.number().int().min(0),
    typographyWarnings: z.number().int().min(0),
    iconClutterWarnings: z.number().int().min(0),
    spacingWarnings: z.number().int().min(0),
  }),
  issues: z.array(DesignIssueSchema),
});
export type DesignAuditResult = z.infer<typeof DesignAuditResultSchema>;

export const InspectionResultSchema = z.object({
  title: z.string(),
  lang: z.string().nullable(),
  canonicalUrl: z.string().nullable(),
  metaDescription: z.string().nullable(),
  robots: z.string().nullable(),
  viewportMeta: z.string().nullable(),
  openGraph: z.record(z.string(), z.string()),
  documentDimensions: z.object({
    scrollWidth: z.number().int().min(0),
    scrollHeight: z.number().int().min(0),
    innerWidth: z.number().int().min(0),
    innerHeight: z.number().int().min(0),
    horizontalOverflowPx: z.number().int().min(0),
  }),
  headings: z.array(HeadingNodeSchema),
  headingWarnings: z.array(z.string()),
  linksSummary: z.object({
    total: z.number().int().min(0),
    internal: z.number().int().min(0),
    external: z.number().int().min(0),
    emptyOrInvalid: z.number().int().min(0),
  }),
  imagesSummary: z.object({
    total: z.number().int().min(0),
    broken: z.number().int().min(0),
    missingAlt: z.number().int().min(0),
    entries: z.array(ImageAuditEntrySchema),
  }),
  accessibilitySummary: z.object({
    ariaSnapshot: z.string().nullable(),
    missingLandmarks: z.array(z.string()),
    unlabeledInteractiveCount: z.number().int().min(0),
    duplicateIdCount: z.number().int().min(0),
  }),
  designAudit: DesignAuditResultSchema.nullable().default(null),
});
export type InspectionResult = z.infer<typeof InspectionResultSchema>;

export const ConsoleEntrySchema = z.object({
  type: z.enum(["log", "info", "warn", "error", "debug", "pageerror"]),
  origin: z.literal("website"),
  text: z.string(),
  timestamp: z.string(),
  location: z
    .object({
      url: z.string().optional(),
      lineNumber: z.number().int().optional(),
      columnNumber: z.number().int().optional(),
    })
    .optional(),
});
export type ConsoleEntry = z.infer<typeof ConsoleEntrySchema>;

export const NetworkRequestRecordSchema = z.object({
  url: z.string(),
  method: z.string(),
  resourceType: z.string(),
  status: z.number().int().nullable(),
  ok: z.boolean(),
  failed: z.boolean(),
  failureText: z.string().nullable(),
  durationMs: z.number().min(0).nullable(),
  encodedBodySize: z.number().int().min(0).nullable(),
  fromCache: z.boolean(),
  redirectedFrom: z.string().nullable(),
});
export type NetworkRequestRecord = z.infer<typeof NetworkRequestRecordSchema>;

export const PerformanceMetricsSchema = z.object({
  ttfbMs: MeasuredMetricSchema,
  domInteractiveMs: MeasuredMetricSchema,
  domContentLoadedMs: MeasuredMetricSchema,
  loadEventMs: MeasuredMetricSchema,
  firstPaintMs: MeasuredMetricSchema,
  firstContentfulPaintMs: MeasuredMetricSchema,
  largestContentfulPaintMs: MeasuredMetricSchema,
  cumulativeLayoutShift: MeasuredMetricSchema,
  totalTransferBytes: MeasuredMetricSchema,
  resourceCount: MeasuredMetricSchema,
});
export type PerformanceMetrics = z.infer<typeof PerformanceMetricsSchema>;

export const DiffRegionSchema = z.object({
  id: z.number().int().min(1),
  x: z.number().int().min(0),
  y: z.number().int().min(0),
  width: z.number().int().min(1),
  height: z.number().int().min(1),
  pixelCount: z.number().int().min(1),
  percentOfImage: z.number().min(0).max(100),
});
export type DiffRegion = z.infer<typeof DiffRegionSchema>;

export const VisualComparisonResultSchema = z.object({
  passed: z.boolean(),
  baselinePath: z.string(),
  currentPath: z.string(),
  diffImagePath: z.string().nullable(),
  dimensions: z.object({
    baselineWidth: z.number().int().min(1),
    baselineHeight: z.number().int().min(1),
    currentWidth: z.number().int().min(1),
    currentHeight: z.number().int().min(1),
    matched: z.boolean(),
  }),
  totalPixels: z.number().int().min(1),
  diffPixels: z.number().int().min(0),
  diffPercent: z.number().min(0).max(100),
  ssim: z.number().min(0).max(1),
  appliedMasks: z.array(IgnoreMaskRectSchema),
  regions: z.array(DiffRegionSchema),
  thresholds: z.object({
    maxDiffPercent: z.number(),
    minSsim: z.number(),
    maxDiffPixels: z.number().int().nullable(),
  }),
  reason: z.string().optional(),
});
export type VisualComparisonResult = z.infer<typeof VisualComparisonResultSchema>;

export const EnvironmentRecordSchema = z.object({
  osPlatform: z.string(),
  osRelease: z.string(),
  nodeVersion: z.string(),
  playwrightVersion: z.string(),
  browserEngine: BrowserEngineSchema,
  browserVersion: z.string(),
  viewport: z.object({
    width: z.number().int().min(1),
    height: z.number().int().min(1),
    deviceScaleFactor: z.number().min(0.5),
    isMobile: z.boolean(),
    hasTouch: z.boolean(),
    preset: z.string().optional(),
  }),
  locale: z.string(),
  timezoneId: z.string(),
  colorScheme: ColorSchemeSchema,
  reducedMotion: ReducedMotionSchema,
  userAgent: z.string().nullable(),
});
export type EnvironmentRecord = z.infer<typeof EnvironmentRecordSchema>;

export const ManifestErrorSchema = z.object({
  code: z.string(),
  origin: z.enum(["validation", "security", "engine", "website"]),
  message: z.string(),
  retryable: z.boolean(),
});
export type ManifestError = z.infer<typeof ManifestErrorSchema>;

export const JobManifestSchema = z.object({
  schemaVersion: z.literal("1.0.0"),
  jobId: z.string(),
  status: JobStatusSchema,
  requestedUrl: z.string(),
  finalUrl: z.string().nullable(),
  httpStatus: z.number().int().nullable(),
  startedAt: z.string(),
  completedAt: z.string(),
  durationMs: z.number().min(0),
  environment: EnvironmentRecordSchema.nullable(),
  redirectChain: z.array(RedirectHopSchema),
  readiness: ReadinessReportSchema.nullable(),
  scroll: ScrollDiagnosticsSchema.nullable(),
  artifacts: z.array(ArtifactRecordSchema),
  inspection: InspectionResultSchema.nullable(),
  monitoring: z
    .object({
      consoleEntries: z.array(ConsoleEntrySchema),
      consoleErrorCount: z.number().int().min(0),
      consoleWarningCount: z.number().int().min(0),
      pageErrorCount: z.number().int().min(0),
      networkRequests: z.array(NetworkRequestRecordSchema),
      failedRequestCount: z.number().int().min(0),
      httpErrorCount: z.number().int().min(0),
      slowRequestCount: z.number().int().min(0),
      performance: PerformanceMetricsSchema.nullable(),
    })
    .nullable(),
  visualComparison: VisualComparisonResultSchema.nullable(),
  warnings: z.array(z.string()),
  errors: z.array(ManifestErrorSchema),
});
export type JobManifest = z.infer<typeof JobManifestSchema>;
