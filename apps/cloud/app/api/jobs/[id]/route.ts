import { env } from "cloudflare:workers";
import { getJobBriefById } from "../../../../lib/storage";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  if (!/^[a-zA-Z0-9_-]{4,80}$/.test(id)) {
    return Response.json({ ok: false, error: "Invalid job id" }, { status: 400 });
  }

  const runtimeEnv = env as unknown as { DB?: D1Database };
  const brief = await getJobBriefById(runtimeEnv.DB, id);
  if (!brief) {
    return Response.json({ ok: false, error: "Job not found" }, { status: 404 });
  }

  return Response.json({ ok: true, brief });
}
