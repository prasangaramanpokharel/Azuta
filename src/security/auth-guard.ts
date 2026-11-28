import { WebIntelError } from "../contracts/errors.js";
import type { AuthConfig, CookieInput } from "../contracts/schemas/common.schema.js";
import { SecretScrubber } from "./redactor.js";

export interface ResolvedAuthCredentials {
  headers: Record<string, string>;
  cookies: CookieInput[];
  basicAuth?: { username: string; password: string } | undefined;
  allowedAuthOrigins: Set<string>;
  storageStatePath?: string | undefined;
  scrubber: SecretScrubber;
}

/**
 * Resolves Bearer tokens (literal or from env), custom headers, cookies, and allowed origins,
 * registering every sensitive credential in the job's SecretScrubber.
 */
export function resolveAuthCredentials(
  auth: AuthConfig,
  targetUrl: string,
  env: Record<string, string | undefined> = process.env,
): ResolvedAuthCredentials {
  const scrubber = new SecretScrubber();
  const headers: Record<string, string> = { ...auth.headers };

  let resolvedToken = auth.bearerToken;
  if (!resolvedToken && auth.bearerTokenEnv) {
    const envVal = env[auth.bearerTokenEnv];
    if (!envVal) {
      throw new WebIntelError({
        code: "VALIDATION_ERROR",
        origin: "validation",
        message: `Environment variable "${auth.bearerTokenEnv}" for bearerTokenEnv is not set or empty`,
        details: { bearerTokenEnv: auth.bearerTokenEnv },
      });
    }
    resolvedToken = envVal;
  }

  if (resolvedToken) {
    scrubber.addSecret(resolvedToken);
    headers["Authorization"] = `Bearer ${resolvedToken}`;
  }

  for (const [name, value] of Object.entries(headers)) {
    const lower = name.toLowerCase();
    if (
      lower === "authorization" ||
      lower === "proxy-authorization" ||
      lower === "cookie" ||
      lower === "x-api-key" ||
      lower === "x-auth-token"
    ) {
      scrubber.addSecret(value);
    }
  }

  for (const cookie of auth.cookies) {
    scrubber.addSecret(cookie.value);
  }

  if (auth.basicAuth) {
    scrubber.addSecret(auth.basicAuth.password);
  }

  const targetOrigin = new URL(targetUrl).origin;
  const allowedAuthOrigins = new Set<string>(
    auth.allowedAuthOrigins.length > 0
      ? auth.allowedAuthOrigins.map((o) => new URL(o).origin)
      : [targetOrigin],
  );

  return {
    headers,
    cookies: auth.cookies,
    basicAuth: auth.basicAuth,
    allowedAuthOrigins,
    storageStatePath: auth.storageStatePath,
    scrubber,
  };
}

/**
 * Ensures Authorization / Bearer tokens are ONLY injected for explicitly allowed origins,
 * preventing token leakage to third-party scripts, analytics, or cross-origin redirects.
 */
export function isAuthAllowedForUrl(
  requestUrl: string,
  allowedOrigins: ReadonlySet<string>,
): boolean {
  try {
    const origin = new URL(requestUrl).origin;
    return allowedOrigins.has(origin);
  } catch {
    return false;
  }
}
