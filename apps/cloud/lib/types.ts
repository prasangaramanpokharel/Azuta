import { z } from "zod";

export const ViewportPresetSchema = z.enum(["desktop", "iphone-15", "responsive"]);
export type ViewportPreset = z.infer<typeof ViewportPresetSchema>;

export const CheckModeSchema = z.enum(["ui", "seo", "compare"]);
export type CheckMode = z.infer<typeof CheckModeSchema>;

export const CheckRequestSchema = z.object({
  url: z.string().trim().min(1, "URL is required").max(2048),
  mode: CheckModeSchema.default("ui"),
  viewport: ViewportPresetSchema.default("responsive"),
  fullPage: z.boolean().default(true),
  compareUrl: z.string().trim().max(2048).optional(),
  baselineJobId: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{4,80}$/)
    .optional(),
  authToken: z.string().max(4096).optional(),
  waitUntil: z.enum(["domcontentloaded", "load", "networkidle"]).default("load"),
});

export type CheckRequestInput = z.infer<typeof CheckRequestSchema>;

export interface EdgeIssue {
  id: string;
  severity: "high" | "medium" | "low";
  category: "layout" | "contrast" | "assets" | "typography" | "seo" | "a11y" | "runtime";
  title: string;
  detail: string;
  fixHint: string;
  selector?: string;
}

export interface DesignAuditSummary {
  designScore: number;
  overflowPx: number;
  brokenImages: number;
  missingAlt: number;
  contrastFailures: number;
  headingGaps: number;
  tinyFonts: number;
  smallTapTargets: number;
  horizontalOverflowElements: number;
  consoleErrors: number;
  failedRequests: number;
  passedChecks: string[];
  issues: EdgeIssue[];
}

export interface SeoAuditSummary {
  seoScore: number;
  title: string | null;
  titleLength: number;
  metaDescription: string | null;
  descriptionLength: number;
  canonicalUrl: string | null;
  h1Count: number;
  h1Text: string | null;
  lang: string | null;
  viewportMeta: string | null;
  ogTitle: string | null;
  ogImage: string | null;
  robotsMeta: string | null;
  structuredDataCount: number;
  issues: EdgeIssue[];
}

export interface WebVitalsSummary {
  ttfbMs: number | null;
  fcpMs: number | null;
  lcpMs: number | null;
  cls: number | null;
  domReadyMs: number | null;
}

export interface CompareResult {
  baselineSource: string;
  width: number;
  height: number;
  totalPixels: number;
  mismatchPixels: number;
  mismatchPercent: number;
  dimensionMismatch: boolean;
  diffArtifactKey: string;
  diffImageUrl: string;
}

export interface EdgeArtifacts {
  desktopPngKey?: string;
  mobilePngKey?: string;
  diffPngKey?: string;
  reportKey: string;
  manifestKey: string;
  desktopUrl?: string;
  mobileUrl?: string;
  diffUrl?: string;
  reportUrl: string;
  manifestUrl: string;
}

export interface EdgeCheckBrief {
  jobId: string;
  url: string;
  finalUrl: string;
  mode: CheckMode;
  viewport: ViewportPreset;
  status: "success" | "failed";
  httpStatus: number | null;
  durationMs: number;
  createdAt: string;
  design: DesignAuditSummary;
  seo: SeoAuditSummary;
  cwv: WebVitalsSummary;
  compare?: CompareResult;
  artifacts: EdgeArtifacts;
  topIssues: EdgeIssue[];
  consoleErrorSamples: string[];
  failedRequestSamples: string[];
  aiPromptHint: string;
  engineNotes?: string[];
}

export interface JobListItem {
  id: string;
  url: string;
  status: string;
  mode: string;
  designScore: number | null;
  overflowPx: number | null;
  brokenImages: number | null;
  consoleErrors: number | null;
  httpStatus: number | null;
  durationMs: number | null;
  createdAt: string;
}
