import dns from "node:dns/promises";
import net from "node:net";
import { WebIntelError } from "../contracts/errors.js";
import type { SecurityPolicy } from "../contracts/schemas/common.schema.js";
import { isPrivateOrBlockedIp } from "./ip-classifier.js";

export type DnsLookupFn = (hostname: string) => Promise<Array<{ address: string; family: number }>>;

const defaultDnsLookup: DnsLookupFn = async (hostname) => {
  return dns.lookup(hostname, { all: true, verbatim: true });
};

const ALLOWED_PROTOCOLS = new Set(["http:", "https:"]);
const BLOCKED_HOSTNAMES = new Set(["localhost", "localhost.localdomain", "metadata.google.internal"]);

export function isHostnameAllowlisted(hostname: string, allowlist: string[]): boolean {
  const normalized = hostname.toLowerCase().replace(/\.$/, "");
  for (const pattern of allowlist) {
    const p = pattern.toLowerCase().trim();
    if (!p) continue;
    if (p === normalized) return true;
    if (p.startsWith("*.")) {
      const suffix = p.slice(1); // ".example.com"
      if (normalized.endsWith(suffix) && normalized.length > suffix.length) {
        return true;
      }
    }
  }
  return false;
}

export function validateUrlSyntaxAndProtocol(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new WebIntelError({
      code: "VALIDATION_ERROR",
      origin: "validation",
      message: `Invalid URL: ${rawUrl}`,
      details: { url: rawUrl },
    });
  }

  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    throw new WebIntelError({
      code: "SECURITY_BLOCKED",
      origin: "security",
      message: `Protocol "${parsed.protocol}" is blocked; only http: and https: are permitted`,
      details: { protocol: parsed.protocol },
    });
  }

  if (parsed.username || parsed.password) {
    throw new WebIntelError({
      code: "SECURITY_BLOCKED",
      origin: "security",
      message: "Embedded credentials in URLs are blocked; use auth configuration instead",
    });
  }

  if (!parsed.hostname) {
    throw new WebIntelError({
      code: "VALIDATION_ERROR",
      origin: "validation",
      message: `URL is missing a hostname: ${rawUrl}`,
    });
  }

  return parsed;
}

export interface UrlValidationResult {
  url: URL;
  resolvedIps: string[];
  allowlisted: boolean;
}

/**
 * Performs protocol, hostname, IP literal, and DNS preflight SSRF validation.
 */
export async function assertUrlAllowed(
  rawUrl: string,
  policy: SecurityPolicy,
  dnsLookup: DnsLookupFn = defaultDnsLookup,
): Promise<UrlValidationResult> {
  const parsed = validateUrlSyntaxAndProtocol(rawUrl);
  const rawHost = parsed.hostname.toLowerCase();
  const hostWithoutBrackets =
    rawHost.startsWith("[") && rawHost.endsWith("]") ? rawHost.slice(1, -1) : rawHost;

  const allowlisted = isHostnameAllowlisted(hostWithoutBrackets, policy.allowlist);
  if (policy.allowPrivateNetworks || allowlisted) {
    return { url: parsed, resolvedIps: [], allowlisted };
  }

  if (BLOCKED_HOSTNAMES.has(hostWithoutBrackets) || hostWithoutBrackets.endsWith(".localhost")) {
    throw new WebIntelError({
      code: "SECURITY_BLOCKED",
      origin: "security",
      message: `Hostname "${hostWithoutBrackets}" is blocked by SSRF policy`,
      details: { hostname: hostWithoutBrackets },
    });
  }

  if (net.isIP(hostWithoutBrackets) !== 0) {
    const check = isPrivateOrBlockedIp(hostWithoutBrackets);
    if (check.blocked) {
      throw new WebIntelError({
        code: "SECURITY_BLOCKED",
        origin: "security",
        message: `IP "${hostWithoutBrackets}" is blocked by SSRF policy (${check.reason ?? "private"})`,
        details: { ip: hostWithoutBrackets, reason: check.reason },
      });
    }
    return { url: parsed, resolvedIps: [hostWithoutBrackets], allowlisted: false };
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await dnsLookup(hostWithoutBrackets);
  } catch (err) {
    throw new WebIntelError({
      code: "DNS_RESOLUTION_FAILED",
      origin: "website",
      message: `DNS resolution failed for "${hostWithoutBrackets}"`,
      details: { hostname: hostWithoutBrackets },
      cause: err,
    });
  }

  if (records.length === 0) {
    throw new WebIntelError({
      code: "DNS_RESOLUTION_FAILED",
      origin: "website",
      message: `DNS resolution returned no records for "${hostWithoutBrackets}"`,
      details: { hostname: hostWithoutBrackets },
    });
  }

  const resolvedIps: string[] = [];
  for (const record of records) {
    const check = isPrivateOrBlockedIp(record.address);
    if (check.blocked) {
      throw new WebIntelError({
        code: "SECURITY_BLOCKED",
        origin: "security",
        message: `Hostname "${hostWithoutBrackets}" resolved to blocked IP "${record.address}" (${check.reason ?? "private"})`,
        details: { hostname: hostWithoutBrackets, ip: record.address, reason: check.reason },
      });
    }
    resolvedIps.push(record.address);
  }

  return { url: parsed, resolvedIps, allowlisted: false };
}
