import crypto from "node:crypto";
import { sanitizeSlug } from "../security/path-safety.js";

/**
 * Generates a deterministic, sortable, path-safe job ID from timestamp, URL slug, and random entropy.
 */
export function generateJobId(rawUrl: string): string {
  const ts = new Date().toISOString().replace(/[-:.]/g, "").slice(0, 15);
  const slug = sanitizeSlug(rawUrl, 36);
  const rand = crypto.randomBytes(3).toString("hex");
  return `${ts}-${slug}-${rand}`;
}

/**
 * Maps any URL pathname into a clean, hierarchical folder path for index & nested pages:
 * - "/" -> "index"
 * - "/iccron" -> "iccron"
 * - "/iccron/pricing" -> "iccron/pricing"
 * - "/search?q=a" -> "search-q<hash>"
 */
export function urlToRoutePath(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const segments = parsed.pathname
      .split("/")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 8)
      .map((s) => sanitizeSlug(s, 40));

    let base = segments.length > 0 ? segments.join("/") : "index";
    if (parsed.search) {
      const qHash = crypto.createHash("sha1").update(parsed.search).digest("hex").slice(0, 6);
      base = `${base}-q${qHash}`;
    }
    return base;
  } catch {
    return sanitizeSlug(rawUrl, 40);
  }
}

export interface ArtifactPathOptions {
  jobId: string;
  routePath: string;
  viewportLabel?: string | undefined;
  isSection?: boolean | undefined;
  filename: string;
}

/**
 * Builds clean nested storage paths:
 *   <jobId>/pages/<routePath>/<viewportLabel?>/<sections?>/<filename>
 */
export function buildCaptureRelativePath(opts: ArtifactPathOptions): string {
  const parts = [opts.jobId, "pages", opts.routePath];
  if (opts.viewportLabel) {
    parts.push(sanitizeSlug(opts.viewportLabel, 32));
  }
  if (opts.isSection) {
    parts.push("sections");
  }
  parts.push(opts.filename);
  return parts.join("/");
}
