const SENSITIVE_HEADER_NAMES = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
  "x-api-key",
  "x-auth-token",
  "x-csrf-token",
  "x-xsrf-token",
]);

const SENSITIVE_QUERY_KEYS = new Set([
  "token",
  "access_token",
  "refresh_token",
  "id_token",
  "api_key",
  "apikey",
  "secret",
  "password",
  "passwd",
  "sig",
  "signature",
  "auth",
  "key",
]);

const REDACTED_MARKER = "[REDACTED_SECRET]";
const BEARER_REGEX = /\bBearer\s+[A-Za-z0-9._~+/=-]{6,}/gi;

/**
 * Collects per-job secret strings and scrubs them from arbitrary text, headers, and URLs
 * before persistence in logs, manifests, HTML reports, or AI prompts.
 */
export class SecretScrubber {
  private readonly secrets = new Set<string>();

  addSecret(secret: string | undefined | null): void {
    if (!secret || secret.length < 4) return;
    this.secrets.add(secret);
    try {
      const encoded = encodeURIComponent(secret);
      if (encoded !== secret) {
        this.secrets.add(encoded);
      }
    } catch {
      // Ignore malformed URI characters
    }
  }

  scrubText(input: string): string {
    if (!input) return input;
    let output = input.replace(BEARER_REGEX, `Bearer ${REDACTED_MARKER}`);
    for (const secret of this.secrets) {
      if (output.includes(secret)) {
        output = output.split(secret).join(REDACTED_MARKER);
      }
    }
    return output;
  }

  redactHeaders(headers: Record<string, string>): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(headers)) {
      if (SENSITIVE_HEADER_NAMES.has(key.toLowerCase())) {
        out[key] = REDACTED_MARKER;
      } else {
        out[key] = this.scrubText(value);
      }
    }
    return out;
  }

  sanitizeUrl(rawUrl: string): string {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.username) parsed.username = REDACTED_MARKER;
      if (parsed.password) parsed.password = REDACTED_MARKER;
      for (const [key] of parsed.searchParams.entries()) {
        if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
          parsed.searchParams.set(key, REDACTED_MARKER);
        }
      }
      return this.scrubText(parsed.toString());
    } catch {
      return this.scrubText(rawUrl);
    }
  }
}

export function createSecretScrubber(secrets: Array<string | undefined | null> = []): SecretScrubber {
  const scrubber = new SecretScrubber();
  for (const s of secrets) {
    scrubber.addSecret(s);
  }
  return scrubber;
}
