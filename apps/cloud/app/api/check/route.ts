import { env } from "cloudflare:workers";
import { runEdgeCheck } from "../../../lib/edge-engine";
import { checkAndIncrementRateLimit } from "../../../lib/security";
import { CheckRequestSchema } from "../../../lib/types";

function getClientIp(request: Request): string {
  return (
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "127.0.0.1"
  );
}

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { ok: false, error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const parsed = CheckRequestSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      {
        ok: false,
        error: "Invalid request parameters.",
        details: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const runtimeEnv = env as unknown as {
    MYBROWSER?: any;
    ARTIFACTS_R2?: R2Bucket;
    DB?: D1Database;
  };

  const clientIp = getClientIp(request);
  const rate = await checkAndIncrementRateLimit(runtimeEnv.DB, clientIp, 30);
  if (!rate.allowed) {
    return Response.json(
      {
        ok: false,
        error: `Rate limit exceeded (${rate.limit} checks/hour). Try again later.`,
        resetAtEpochSec: rate.resetAtEpochSec,
      },
      {
        status: 429,
        headers: {
          "x-ratelimit-limit": String(rate.limit),
          "x-ratelimit-remaining": "0",
        },
      }
    );
  }

  const baseOrigin = new URL(request.url).origin;

  try {
    const brief = await runEdgeCheck({
      baseOrigin,
      env: runtimeEnv,
      input: parsed.data,
    });

    return Response.json(
      { ok: true, brief },
      {
        status: 200,
        headers: {
          "x-ratelimit-limit": String(rate.limit),
          "x-ratelimit-remaining": String(rate.remaining),
        },
      }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const isClientBlocked =
      /SSRF|Blocked|Invalid URL|private|Only http/i.test(message);
    return Response.json(
      { ok: false, error: message },
      { status: isClientBlocked ? 400 : 500 }
    );
  }
}
