import { env } from "cloudflare:workers";
import type { EdgeRuntimeEnv } from "../../lib/edge-engine";
import { handleMcpHttpRequest } from "../../lib/mcp-server";

function getClientIp(request: Request): string {
  return (
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "127.0.0.1"
  );
}

async function dispatch(request: Request): Promise<Response> {
  const runtimeEnv = env as unknown as EdgeRuntimeEnv;
  const baseOrigin = new URL(request.url).origin;
  return handleMcpHttpRequest(request, {
    baseOrigin,
    clientIp: getClientIp(request),
    env: runtimeEnv,
  });
}

export async function POST(request: Request): Promise<Response> {
  return dispatch(request);
}

export async function GET(request: Request): Promise<Response> {
  return dispatch(request);
}

export async function DELETE(request: Request): Promise<Response> {
  return dispatch(request);
}

export function OPTIONS(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
      "access-control-allow-headers":
        "Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version",
    },
  });
}
