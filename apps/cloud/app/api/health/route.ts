import { env } from "cloudflare:workers";
import { ensureD1Schema } from "../../../lib/storage";

export async function GET(): Promise<Response> {
  const runtimeEnv = env as unknown as {
    MYBROWSER?: unknown;
    ARTIFACTS_R2?: unknown;
    DB?: D1Database;
  };

  let dbConnected = false;
  if (runtimeEnv.DB) {
    try {
      await ensureD1Schema(runtimeEnv.DB);
      const row = await runtimeEnv.DB.prepare("SELECT COUNT(*) AS count FROM jobs").first<{
        count: number;
      }>();
      dbConnected = typeof row?.count === "number";
    } catch {
      dbConnected = false;
    }
  }

  return Response.json({
    ok: true,
    service: "webintel-cloud",
    bindings: {
      browser: Boolean(runtimeEnv.MYBROWSER),
      r2: Boolean(runtimeEnv.ARTIFACTS_R2),
      d1: dbConnected,
    },
    mcpEndpoint: "/mcp",
    timestamp: new Date().toISOString(),
  });
}
