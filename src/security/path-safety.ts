import path from "node:path";
import { WebIntelError } from "../contracts/errors.js";

/**
 * Resolves relative segments under baseDir and rejects any directory traversal or null-byte escape.
 */
export function resolveSafePath(baseDir: string, ...segments: string[]): string {
  const resolvedBase = path.resolve(baseDir);
  for (const seg of segments) {
    if (seg.includes("\0")) {
      throw new WebIntelError({
        code: "STORAGE_PATH_UNSAFE",
        origin: "security",
        message: "Path segment contains null byte",
      });
    }
  }

  const candidate = path.resolve(resolvedBase, ...segments);
  const baseWithSep = resolvedBase.endsWith(path.sep) ? resolvedBase : `${resolvedBase}${path.sep}`;
  if (candidate !== resolvedBase && !candidate.startsWith(baseWithSep)) {
    throw new WebIntelError({
      code: "STORAGE_PATH_UNSAFE",
      origin: "security",
      message: `Unsafe storage path traversal detected outside "${resolvedBase}"`,
      details: { candidate },
    });
  }
  return candidate;
}

/**
 * Converts arbitrary strings (e.g. URLs or labels) into deterministic, filesystem-safe slugs.
 */
export function sanitizeSlug(input: string, maxLength = 64): string {
  const cleaned = input
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const sliced = cleaned.slice(0, maxLength).replace(/-+$/g, "");
  return sliced || "capture";
}
