import { describe, expect, it } from "vitest";
import {
  assertPublicTargetUrl,
  checkAndIncrementRateLimit,
  isPrivateOrBlockedIp,
  redactSecrets,
} from "../lib/security";

describe("Worker SSRF & IP Guard", () => {
  it("blocks loopback, RFC1918, cloud metadata, and IPv4-mapped IPv6 addresses", () => {
    expect(isPrivateOrBlockedIp("127.0.0.1")).toBe(true);
    expect(isPrivateOrBlockedIp("10.20.30.40")).toBe(true);
    expect(isPrivateOrBlockedIp("172.16.0.1")).toBe(true);
    expect(isPrivateOrBlockedIp("192.168.1.1")).toBe(true);
    expect(isPrivateOrBlockedIp("169.254.169.254")).toBe(true);
    expect(isPrivateOrBlockedIp("::1")).toBe(true);
    expect(isPrivateOrBlockedIp("[::ffff:127.0.0.1]")).toBe(true);
    expect(isPrivateOrBlockedIp("fd12:3456:789a::1")).toBe(true);
    expect(isPrivateOrBlockedIp("1.1.1.1")).toBe(false);
    expect(isPrivateOrBlockedIp("104.16.132.229")).toBe(false);
  });

  it("blocks unsafe URLs and DNS rebinding into private IPs", async () => {
    await expect(assertPublicTargetUrl("http://localhost:3000")).rejects.toThrow(/Blocked/i);
    await expect(assertPublicTargetUrl("http://169.254.169.254/latest/meta-data")).rejects.toThrow(/Blocked/i);
    await expect(assertPublicTargetUrl("file:///etc/passwd")).rejects.toThrow(/protocol/i);
    await expect(assertPublicTargetUrl("https://user:pass@example.com")).rejects.toThrow(/credentials/i);

    await expect(
      assertPublicTargetUrl("https://rebind.attacker.example", {
        resolveHost: async () => ["10.0.0.42"],
      })
    ).rejects.toThrow(/private IP/i);

    const ok = await assertPublicTargetUrl("https://example.com/pricing", {
      resolveHost: async () => ["93.184.216.34"],
    });
    expect(ok.hostname).toBe("example.com");
    expect(ok.resolvedIps).toEqual(["93.184.216.34"]);
  });

  it("scrubs bearer tokens and API secrets cleanly", () => {
    const cleaned = redactSecrets(
      "Header Authorization: Bearer super_secret_token_999 failed with ?api_key=abc123xyz",
      ["super_secret_token_999"]
    );
    expect(cleaned).not.toContain("super_secret_token_999");
    expect(cleaned).not.toContain("abc123xyz");
    expect(cleaned).toContain("[REDACTED]");
  });

  it("enforces D1 window rate limiting", async () => {
    const store = new Map<string, { window_start: number; count: number }>();
    const fakeDb = {
      prepare(sql: string) {
        return {
          bind(...args: any[]) {
            return {
              async first() {
                const ipHash = args[0] as string;
                return store.get(ipHash) ?? null;
              },
              async run() {
                if (sql.includes("INSERT INTO rate_limits")) {
                  store.set(args[0] as string, {
                    window_start: args[1] as number,
                    count: 1,
                  });
                } else if (sql.includes("UPDATE rate_limits")) {
                  const prev = store.get(args[1] as string)!;
                  store.set(args[1] as string, {
                    window_start: prev.window_start,
                    count: args[0] as number,
                  });
                }
                return { success: true };
              },
            };
          },
        };
      },
    } as unknown as D1Database;

    const r1 = await checkAndIncrementRateLimit(fakeDb, "203.0.113.1", 2);
    const r2 = await checkAndIncrementRateLimit(fakeDb, "203.0.113.1", 2);
    const r3 = await checkAndIncrementRateLimit(fakeDb, "203.0.113.1", 2);
    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(r3.remaining).toBe(0);
  });
});
