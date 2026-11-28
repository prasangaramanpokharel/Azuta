import fs from "node:fs/promises";
import path from "node:path";
import type { StoragePort } from "../contracts/ports.js";
import { JobManifestSchema, type JobManifest } from "../contracts/schemas/manifest.schema.js";

export async function saveJobManifest(
  storage: StoragePort,
  manifest: JobManifest,
): Promise<string> {
  const validated = JobManifestSchema.parse(manifest);
  return storage.writeText(
    "metadata",
    `${validated.jobId}/manifest.json`,
    JSON.stringify(validated, null, 2),
  );
}

export async function loadManifestFromPath(fileOrDirPath: string): Promise<JobManifest> {
  const resolved = path.resolve(fileOrDirPath);
  const stat = await fs.stat(resolved);
  const target = stat.isDirectory() ? path.join(resolved, "manifest.json") : resolved;
  const raw = await fs.readFile(target, "utf-8");
  return JobManifestSchema.parse(JSON.parse(raw));
}
