import type { JobManifest, ReportFormat, VisualComparisonResult } from "./schemas/manifest.schema.js";

export type ArtifactBucket = "images" | "diffs" | "metadata" | "reports" | "videos" | "traces" | "baselines";

/**
 * Abstraction for artifact persistence (LocalFS by default; S3/R2/GCS adapters implement this).
 */
export interface StoragePort {
  writeBuffer(bucket: ArtifactBucket, relativePath: string, data: Buffer): Promise<string>;
  writeText(bucket: ArtifactBucket, relativePath: string, content: string): Promise<string>;
  readBuffer(bucket: ArtifactBucket, relativePath: string): Promise<Buffer>;
  readText(bucket: ArtifactBucket, relativePath: string): Promise<string>;
  exists(bucket: ArtifactBucket, relativePath: string): Promise<boolean>;
  remove(bucket: ArtifactBucket, relativePath: string): Promise<void>;
  list(bucket: ArtifactBucket, prefix?: string): Promise<string[]>;
  resolvePath(bucket: ArtifactBucket, relativePath: string): string;
}

export interface ReportOutput {
  format: ReportFormat;
  filename: string;
  mimeType: string;
  content: string;
}

/**
 * Pluggable report generator consuming a normalized, secret-redacted JobManifest.
 */
export interface ReportExporter {
  readonly format: ReportFormat;
  export(manifest: JobManifest): Promise<ReportOutput>;
}

export interface AiAnalysisInput {
  manifest: JobManifest;
  visualComparison?: VisualComparisonResult | undefined;
  imagePaths: string[];
}

export interface AiAnalysisOutput {
  provider: string;
  model: string;
  summary: string;
  hypotheses: string[];
  generatedAt: string;
}

/**
 * Optional read-only multimodal analysis adapter.
 * Must NEVER override deterministic pixelmath/SSIM verdicts or receive raw secrets.
 */
export interface AiAnalysisPort {
  analyze(input: AiAnalysisInput): Promise<AiAnalysisOutput>;
}

export interface JobQueueItem<TInput, TResult> {
  id: string;
  priority: number;
  signal?: AbortSignal | undefined;
  run: (signal: AbortSignal) => Promise<TResult>;
  input: TInput;
}

/**
 * Pluggable bounded queue abstraction (InMemoryBoundedQueue by default; Redis/BullMQ compatible).
 */
export interface JobQueuePort<TInput, TResult> {
  enqueue(item: JobQueueItem<TInput, TResult>): Promise<TResult>;
  size(): number;
  activeCount(): number;
  drain(): Promise<void>;
}

export interface LighthouseAuditResult {
  categories: Record<string, number | null>;
  audits: Record<string, { score: number | null; displayValue?: string | undefined }>;
}

export interface LighthousePort {
  audit(url: string, port: number): Promise<LighthouseAuditResult>;
}
