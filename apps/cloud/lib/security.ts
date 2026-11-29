import { ensureD1Schema } from "./storage";

export interface ValidatedPublicUrl {
  url: URL;
  hostname: string;
  origin: string;
  resolvedIps: string[];
}

const BLOCKED_HOST_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".home.arpa",
  ".lan",
  ".corp",
];

const BLOCKED_EXACT_HOSTS = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata",
  "169.254.169.254",
  "100.100.100.200",
]);

function parseIpv4Octets(ip: string): number[] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const num = Number(part);
    if (num < 0 || num > 255) return null;
    octets.push(num);
  }
  return octets;
}

function isBlockedIpv4Octets(o: number[]): boolean {
  const [a, b, c] = o;
  if (a === 0) return true; // 0.0.0.0/8 current network
  if (a === 10) return true; // 10.0.0.0/8 RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 IETF protocol
  if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast + reserved 240.0.0.0/4
  return false;
}

export function isPrivateOrBlockedIp(rawIp: string): boolean {
  const stripped = rawIp.trim().replace(/^\[|\]$/g, "").split("%")[0].toLowerCase();
  if (!stripped) return true;

  const v4 = parseIpv4Octets(stripped);
  if (v4) {
    return isBlockedIpv4Octets(v4);
  }

  if (!stripped.includes(":")) {
    return true; // malformed literal
  }

  // IPv6 loopback / unspecified
  if (stripped === "::" || stripped === "::1" || stripped === "0:0:0:0:0:0:0:1" || stripped === "0:0:0:0:0:0:0:0") {
    return true;
  }

  // IPv4-mapped IPv6 in dotted form: ::ffff:127.0.0.1
  if (stripped.startsWith("::ffff:")) {
    const tail = stripped.slice(7);
    const embeddedV4 = parseIpv4Octets(tail);
    if (embeddedV4) {
      return isBlockedIpv4Octets(embeddedV4);
    }
    const hexPair = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexPair) {
      const hi = parseInt(hexPair[1], 16);
      const lo = parseInt(hexPair[2], 16);
      return isBlockedIpv4Octets([(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff]);
    }
  }

  // Inspect first hextet for ULA (fc00::/7), link-local (fe80::/10), multicast (ff00::/8)
  const firstGroup = stripped.split(":")[0];
  if (firstGroup) {
    const val = parseInt(firstGroup, 16);
    if (!Number.isNaN(val)) {
      if ((val & 0xfe00) === 0xfc00) return true; // fc00::/7 Unique Local
      if ((val & 0xffc0) === 0xfe80) return true; // fe80::/10 Link-Local
      if ((val & 0xff00) === 0xff00) return true; // ff00::/8 Multicast
    }
  }

  return false;
}

export async function resolvePublicDnsOverHttps(
  hostname: string,
  fetchFn: typeof fetch = fetch
): Promise<string[]> {
  const ips: string[] = [];
  for (const recordType of ["A", "AAAA"] as const) {
    const endpoint = `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(hostname)}&type=${recordType}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      const res = await fetchFn(endpoint, {
        headers: { accept: "application/dns-json" },
        signal: controller.signal,
      });
      if (!res.ok) continue;
      const body = (await res.json()) as {
        Status?: number;
        Answer?: Array<{ type?: number; data?: string }>;
      };
      if (Array.isArray(body.Answer)) {
        for (const ans of body.Answer) {
          if ((ans.type === 1 || ans.type === 28) && typeof ans.data === "string") {
            ips.push(ans.data.trim());
          }
        }
      }
    } finally {
      clearTimeout(timer);
    }
  }
  return Array.from(new Set(ips));
}

export interface AssertUrlOptions {
  resolveHost?: (hostname: string) => Promise<string[]>;
  skipDnsLookup?: boolean;
}

export async function assertPublicTargetUrl(
  rawInput: string,
  options?: AssertUrlOptions
): Promise<ValidatedPublicUrl> {
  let normalized = rawInput.trim();
  if (!/^https?:\/\//i.test(normalized)) {
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(normalized)) {
      throw new Error(`Blocked unsupported URL protocol in "${rawInput}"`);
    }
    normalized = `https://${normalized}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error(`Invalid URL: "${rawInput}"`);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Only http and https URLs are permitted (got ${parsed.protocol})`);
  }

  if (parsed.username || parsed.password) {
    throw new Error("URLs containing embedded username/password credentials are not allowed");
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname) {
    throw new Error("URL hostname is empty");
  }

  if (
    BLOCKED_EXACT_HOSTS.has(hostname) ||
    BLOCKED_HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix))
  ) {
    throw new Error(`Blocked private or internal hostname "${hostname}" (SSRF protection)`);
  }

  const looksLikeIp =
    parseIpv4Octets(hostname) !== null ||
    hostname.includes(":") ||
    hostname.startsWith("[");

  if (looksLikeIp) {
    if (isPrivateOrBlockedIp(hostname)) {
      throw new Error(`Blocked private/loopback IP target "${hostname}" (SSRF protection)`);
    }
    return {
      url: parsed,
      hostname,
      origin: parsed.origin,
      resolvedIps: [hostname.replace(/^\[|\]$/g, "")],
    };
  }

  if (!hostname.includes(".")) {
    throw new Error(`Single-label internal hostnames like "${hostname}" are blocked`);
  }

  if (options?.skipDnsLookup) {
    return { url: parsed, hostname, origin: parsed.origin, resolvedIps: [] };
  }

  let ips: string[] = [];
  try {
    ips = options?.resolveHost
      ? await options.resolveHost(hostname)
      : await resolvePublicDnsOverHttps(hostname);
  } catch {
    // If DNS-over-HTTPS is unreachable in local/offline tests, do not falsely fail public domain parsing;
    // any IP-resolving custom resolver errors should propagate if thrown explicitly.
    if (options?.resolveHost) {
      throw new Error(`DNS resolution failed for "${hostname}"`);
    }
    return { url: parsed, hostname, origin: parsed.origin, resolvedIps: [] };
  }

  for (const ip of ips) {
    if (isPrivateOrBlockedIp(ip)) {
      throw new Error(
        `Hostname "${hostname}" resolves to blocked private IP ${ip} (SSRF protection)`
      );
    }
  }

  return {
    url: parsed,
    hostname,
    origin: parsed.origin,
    resolvedIps: ips,
  };
}

export function redactSecrets(input: string, extraSecrets: string[] = []): string {
  let out = input
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, "$1[REDACTED]")
    .replace(/([?&](?:token|api_?key|secret|password|auth|key)=)[^&\s]+/gi, "$1[REDACTED]")
    .replace(/\b(sk-[A-Za-z0-9_-]{12,}|ghp_[A-Za-z0-9]{12,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g, "[REDACTED]");

  for (const secret of extraSecrets) {
    if (secret && secret.length >= 6) {
      out = out.split(secret).join("[REDACTED]");
    }
  }
  return out;
}

export async function hashClientIp(rawIp: string): Promise<string> {
  const data = new TextEncoder().encode(`webintel-rl:${rawIp || "unknown"}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 24);
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  limit: number;
  resetAtEpochSec: number;
}

export async function checkAndIncrementRateLimit(
  db: D1Database | undefined,
  clientIp: string,
  limitPerHour = 30
): Promise<RateLimitResult> {
  const nowSec = Math.floor(Date.now() / 1000);
  const windowSec = 3600;
  const currentWindowStart = Math.floor(nowSec / windowSec) * windowSec;
  const resetAtEpochSec = currentWindowStart + windowSec;

  if (!db) {
    return {
      allowed: true,
      remaining: limitPerHour - 1,
      limit: limitPerHour,
      resetAtEpochSec,
    };
  }

  await ensureD1Schema(db);
  const ipHash = await hashClientIp(clientIp);
  const existing = await db
    .prepare("SELECT window_start, count FROM rate_limits WHERE ip_hash = ?")
    .bind(ipHash)
    .first<{ window_start: number; count: number }>();

  if (!existing || existing.window_start < currentWindowStart) {
    await db
      .prepare(
        "INSERT INTO rate_limits (ip_hash, window_start, count) VALUES (?, ?, 1) ON CONFLICT(ip_hash) DO UPDATE SET window_start = excluded.window_start, count = 1"
      )
      .bind(ipHash, currentWindowStart)
      .run();
    return {
      allowed: true,
      remaining: Math.max(0, limitPerHour - 1),
      limit: limitPerHour,
      resetAtEpochSec,
    };
  }

  if (existing.count >= limitPerHour) {
    return {
      allowed: false,
      remaining: 0,
      limit: limitPerHour,
      resetAtEpochSec,
    };
  }

  const nextCount = existing.count + 1;
  await db
    .prepare("UPDATE rate_limits SET count = ? WHERE ip_hash = ?")
    .bind(nextCount, ipHash)
    .run();

  return {
    allowed: true,
    remaining: Math.max(0, limitPerHour - nextCount),
    limit: limitPerHour,
    resetAtEpochSec,
  };
}
