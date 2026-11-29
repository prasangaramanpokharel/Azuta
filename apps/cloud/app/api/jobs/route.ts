import { env } from "cloudflare:workers";
import { listRecentJobs } from "../../../lib/storage";

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const limitParam = Number(url.searchParams.get("limit") ?? "12");
  const limit = Number.isFinite(limitParam) ? limitParam : 12;

  const runtimeEnv = env as unknown as { DB?: D1Database };
  const jobs = await listRecentJobs(runtimeEnv.DB, limit);
  return Response.json({ ok: true, jobs });
}
