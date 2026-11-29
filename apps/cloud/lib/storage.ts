import type { EdgeCheckBrief, JobListItem } from "./types";

export interface ArtifactBinaryInput {
  key: string;
  body: Uint8Array | string;
  contentType: string;
}

const schemaInitialized = new WeakSet<object>();

export async function ensureD1Schema(db: D1Database | undefined): Promise<void> {
  if (!db || typeof db.batch !== "function" || schemaInitialized.has(db)) return;
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY,
        url TEXT NOT NULL,
        status TEXT NOT NULL,
        mode TEXT NOT NULL,
        design_score INTEGER,
        overflow_px INTEGER,
        broken_images INTEGER,
        console_errors INTEGER,
        http_status INTEGER,
        duration_ms INTEGER,
        brief_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`
    ),
    db.prepare(
      `CREATE INDEX IF NOT EXISTS idx_jobs_created ON jobs(created_at DESC)`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS rate_limits (
        ip_hash TEXT PRIMARY KEY,
        window_start INTEGER NOT NULL,
        count INTEGER NOT NULL
      )`
    ),
  ]);
  schemaInitialized.add(db);
}

export async function saveJobArtifactsAndRecord(
  env: { ARTIFACTS_R2?: R2Bucket; DB?: D1Database },
  brief: EdgeCheckBrief,
  files: ArtifactBinaryInput[]
): Promise<void> {
  if (env.ARTIFACTS_R2) {
    await Promise.all(
      files.map((file) =>
        env.ARTIFACTS_R2!.put(file.key, file.body, {
          httpMetadata: {
            contentType: file.contentType,
          },
        })
      )
    );
  }

  if (env.DB) {
    await ensureD1Schema(env.DB);
    await env.DB.prepare(
      `INSERT INTO jobs (
        id, url, status, mode, design_score, overflow_px,
        broken_images, console_errors, http_status, duration_ms,
        brief_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        status = excluded.status,
        design_score = excluded.design_score,
        overflow_px = excluded.overflow_px,
        broken_images = excluded.broken_images,
        console_errors = excluded.console_errors,
        http_status = excluded.http_status,
        duration_ms = excluded.duration_ms,
        brief_json = excluded.brief_json`
    )
      .bind(
        brief.jobId,
        brief.url,
        brief.status,
        brief.mode,
        brief.design.designScore,
        brief.design.overflowPx,
        brief.design.brokenImages,
        brief.design.consoleErrors,
        brief.httpStatus,
        brief.durationMs,
        JSON.stringify(brief),
        brief.createdAt
      )
      .run();
  }
}

export async function listRecentJobs(
  db: D1Database | undefined,
  limit = 12
): Promise<JobListItem[]> {
  if (!db) return [];
  await ensureD1Schema(db);
  const safeLimit = Math.max(1, Math.min(50, Math.trunc(limit)));
  const res = await db
    .prepare(
      `SELECT id, url, status, mode, design_score, overflow_px, broken_images, console_errors, http_status, duration_ms, created_at
       FROM jobs ORDER BY created_at DESC LIMIT ?`
    )
    .bind(safeLimit)
    .all<{
      id: string;
      url: string;
      status: string;
      mode: string;
      design_score: number | null;
      overflow_px: number | null;
      broken_images: number | null;
      console_errors: number | null;
      http_status: number | null;
      duration_ms: number | null;
      created_at: string;
    }>();

  return (res.results ?? []).map((row) => ({
    id: row.id,
    url: row.url,
    status: row.status,
    mode: row.mode,
    designScore: row.design_score,
    overflowPx: row.overflow_px,
    brokenImages: row.broken_images,
    consoleErrors: row.console_errors,
    httpStatus: row.http_status,
    durationMs: row.duration_ms,
    createdAt: row.created_at,
  }));
}

export async function getJobBriefById(
  db: D1Database | undefined,
  jobId: string
): Promise<EdgeCheckBrief | null> {
  if (!db) return null;
  await ensureD1Schema(db);
  const row = await db
    .prepare("SELECT brief_json FROM jobs WHERE id = ?")
    .bind(jobId)
    .first<{ brief_json: string }>();

  if (!row?.brief_json) return null;
  try {
    return JSON.parse(row.brief_json) as EdgeCheckBrief;
  } catch {
    return null;
  }
}

export async function loadBaselinePngFromR2(
  r2: R2Bucket | undefined,
  baselineJob: EdgeCheckBrief | null
): Promise<Uint8Array | null> {
  if (!r2 || !baselineJob) return null;
  const preferredKey =
    baselineJob.artifacts.desktopPngKey || baselineJob.artifacts.mobilePngKey;
  if (!preferredKey) return null;
  const obj = await r2.get(preferredKey);
  if (!obj) return null;
  const ab = await obj.arrayBuffer();
  return new Uint8Array(ab);
}
