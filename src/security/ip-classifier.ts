import net from "node:net";

export interface IpCheckResult {
  blocked: boolean;
  family: 4 | 6 | null;
  reason?: string | undefined;
}

interface CidrV4Rule {
  network: number;
  mask: number;
  label: string;
}

function makeV4Rule(cidr: string, label: string): CidrV4Rule {
  const [ipStr, prefixStr] = cidr.split("/");
  const prefix = Number(prefixStr);
  const ipInt = parseIpv4(ipStr ?? "");
  if (ipInt === null || Number.isNaN(prefix) || prefix < 0 || prefix > 32) {
    throw new Error(`Invalid IPv4 CIDR rule: ${cidr}`);
  }
  const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
  return {
    network: (ipInt & mask) >>> 0,
    mask,
    label,
  };
}

export function parseIpv4(ip: string): number | null {
  if (net.isIPv4(ip) === false) {
    return null;
  }
  const parts = ip.split(".");
  if (parts.length !== 4) {
    return null;
  }
  let result = 0;
  for (const part of parts) {
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) {
      return null;
    }
    result = ((result << 8) | n) >>> 0;
  }
  return result;
}

const BLOCKED_V4_RULES: CidrV4Rule[] = [
  makeV4Rule("0.0.0.0/8", "unspecified-network"),
  makeV4Rule("10.0.0.0/8", "rfc1918-private"),
  makeV4Rule("100.64.0.0/10", "cgnat-shared"),
  makeV4Rule("127.0.0.0/8", "loopback"),
  makeV4Rule("169.254.0.0/16", "link-local-metadata"),
  makeV4Rule("172.16.0.0/12", "rfc1918-private"),
  makeV4Rule("192.0.0.0/24", "ietf-protocol-assignments"),
  makeV4Rule("192.168.0.0/16", "rfc1918-private"),
  makeV4Rule("198.18.0.0/15", "benchmarking"),
  makeV4Rule("224.0.0.0/4", "multicast"),
  makeV4Rule("240.0.0.0/4", "reserved"),
];

export function parseIpv6(rawIp: string): bigint | null {
  const zoneIdx = rawIp.indexOf("%");
  const ip = zoneIdx >= 0 ? rawIp.slice(0, zoneIdx) : rawIp;
  if (net.isIPv6(ip) === false) {
    return null;
  }

  const doubleColonParts = ip.split("::");
  if (doubleColonParts.length > 2) {
    return null;
  }

  const expandSegment = (seg: string): number[] | null => {
    if (!seg) return [];
    const tokens = seg.split(":");
    const groups: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i]!;
      if (token.includes(".")) {
        if (i !== tokens.length - 1) return null;
        const v4 = parseIpv4(token);
        if (v4 === null) return null;
        groups.push((v4 >>> 16) & 0xffff, v4 & 0xffff);
      } else {
        const val = Number.parseInt(token, 16);
        if (Number.isNaN(val) || val < 0 || val > 0xffff) return null;
        groups.push(val);
      }
    }
    return groups;
  };

  const left = expandSegment(doubleColonParts[0] ?? "");
  if (left === null) return null;

  let fullGroups: number[];
  if (doubleColonParts.length === 2) {
    const right = expandSegment(doubleColonParts[1] ?? "");
    if (right === null) return null;
    const missing = 8 - (left.length + right.length);
    if (missing < 0) return null;
    fullGroups = [...left, ...new Array<number>(missing).fill(0), ...right];
  } else {
    if (left.length !== 8) return null;
    fullGroups = left;
  }

  let value = 0n;
  for (const g of fullGroups) {
    value = (value << 16n) | BigInt(g);
  }
  return value;
}

function intToIpv4(n: number): string {
  return `${(n >>> 24) & 0xff}.${(n >>> 16) & 0xff}.${(n >>> 8) & 0xff}.${n & 0xff}`;
}

export function checkIpv4Blocked(ipInt: number): IpCheckResult {
  for (const rule of BLOCKED_V4_RULES) {
    if (((ipInt & rule.mask) >>> 0) === rule.network) {
      return { blocked: true, family: 4, reason: rule.label };
    }
  }
  return { blocked: false, family: 4 };
}

export function isPrivateOrBlockedIp(rawIp: string): IpCheckResult {
  const cleaned = rawIp.startsWith("[") && rawIp.endsWith("]") ? rawIp.slice(1, -1) : rawIp;

  const v4 = parseIpv4(cleaned);
  if (v4 !== null) {
    return checkIpv4Blocked(v4);
  }

  const v6 = parseIpv6(cleaned);
  if (v6 === null) {
    return { blocked: true, family: null, reason: "invalid-ip-format" };
  }

  // Unspecified ::/128
  if (v6 === 0n) {
    return { blocked: true, family: 6, reason: "ipv6-unspecified" };
  }
  // Loopback ::1/128
  if (v6 === 1n) {
    return { blocked: true, family: 6, reason: "ipv6-loopback" };
  }
  // IPv4-mapped ::ffff:0:0/96 or IPv4-compatible ::/96
  const upper96 = v6 >> 32n;
  if (upper96 === 0xffffn || upper96 === 0n) {
    const embeddedV4 = Number(v6 & 0xffff_ffffn);
    const embeddedResult = checkIpv4Blocked(embeddedV4);
    if (embeddedResult.blocked) {
      return {
        blocked: true,
        family: 6,
        reason: `ipv4-mapped-${embeddedResult.reason ?? intToIpv4(embeddedV4)}`,
      };
    }
  }

  const top8 = Number(v6 >> 120n);
  // ULA fc00::/7 (covers fd00:ec2::254 AWS metadata as well)
  if ((top8 & 0xfe) === 0xfc) {
    return { blocked: true, family: 6, reason: "ipv6-ula-private" };
  }
  // Multicast ff00::/8
  if (top8 === 0xff) {
    return { blocked: true, family: 6, reason: "ipv6-multicast" };
  }
  // Link-local fe80::/10
  const top10 = Number(v6 >> 118n);
  if (top10 === 0x3fa) {
    return { blocked: true, family: 6, reason: "ipv6-link-local" };
  }

  return { blocked: false, family: 6 };
}
