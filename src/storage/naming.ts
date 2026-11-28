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
