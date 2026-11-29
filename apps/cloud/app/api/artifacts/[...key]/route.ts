import { env } from "cloudflare:workers";

export async function GET(
  _request: Request,
  context: { params: Promise<{ key: string[] }> }
): Promise<Response> {
  const { key: segments } = await context.params;
  if (!segments || segments.length < 2) {
    return Response.json({ ok: false, error: "Missing artifact key" }, { status: 400 });
  }

  const joined = segments.join("/");
  if (
    joined.includes("..") ||
    !/^jobs\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_.-]+$/.test(joined)
  ) {
    return Response.json({ ok: false, error: "Invalid artifact key" }, { status: 400 });
  }

  const runtimeEnv = env as unknown as { ARTIFACTS_R2?: R2Bucket };
  if (!runtimeEnv.ARTIFACTS_R2) {
    return Response.json(
      { ok: false, error: "ARTIFACTS_R2 binding unavailable" },
      { status: 503 }
    );
  }

  const object = await runtimeEnv.ARTIFACTS_R2.get(joined);
  if (!object) {
    return Response.json({ ok: false, error: "Artifact not found" }, { status: 404 });
  }

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("etag", object.httpEtag);
  headers.set("cache-control", "public, max-age=3600");

  if (!headers.get("content-type")) {
    if (joined.endsWith(".png")) headers.set("content-type", "image/png");
    else if (joined.endsWith(".html")) headers.set("content-type", "text/html; charset=utf-8");
    else if (joined.endsWith(".json")) headers.set("content-type", "application/json; charset=utf-8");
  }

  return new Response(object.body, { status: 200, headers });
}
