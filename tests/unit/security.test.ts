import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  AuthConfigSchema,
  SecurityPolicySchema,
  WebIntelError,
} from "../../src/contracts/index.js";
import {
  assertUrlAllowed,
  createSecretScrubber,
  isAuthAllowedForUrl,
  isHostnameAllowlisted,
  isPrivateOrBlockedIp,
  resolveAuthCredentials,
  resolveSafePath,
  sanitizeSlug,
} from "../../src/security/index.js";

describe("security: SSRF, auth scoping, redaction & path safety", () => {
  it("blocks private, loopback, link-local, metadata, and IPv4-mapped IPv6 addresses", () => {
    expect(isPrivateOrBlockedIp("127.0.0.1").blocked).toBe(true);
    expect(isPrivateOrBlockedIp("10.1.2.3").blocked).toBe(true);
    expect(isPrivateOrBlockedIp("172.16.0.5").blocked).toBe(true);
    expect(isPrivateOrBlockedIp("192.168.1.1").blocked).toBe(true);
    expect(isPrivateOrBlockedIp("169.254.169.254").blocked).toBe(true);
    expect(isPrivateOrBlockedIp("100.64.0.1").blocked).toBe(true);
    expect(isPrivateOrBlockedIp("::1").blocked).toBe(true);
    expect(isPrivateOrBlockedIp("fe80::1").blocked).toBe(true);
    expect(isPrivateOrBlockedIp("fc00::1").blocked).toBe(true);
    expect(isPrivateOrBlockedIp("fd00:ec2::254").blocked).toBe(true);
    expect(isPrivateOrBlockedIp("::ffff:127.0.0.1").blocked).toBe(true);
    expect(isPrivateOrBlockedIp("::ffff:169.254.169.254").blocked).toBe(true);

    // Public IPs pass
    expect(isPrivateOrBlockedIp("93.184.216.34").blocked).toBe(false);
    expect(isPrivateOrBlockedIp("2606:2800:220:1:248:1893:25c8:1946").blocked).toBe(false);
  });

  it("blocks non-HTTP(S) protocols, embedded creds, and private DNS resolutions", async () => {
    const policy = SecurityPolicySchema.parse({});

    await expect(assertUrlAllowed("file:///etc/passwd", policy)).rejects.toThrow(WebIntelError);
    await expect(assertUrlAllowed("javascript:alert(1)", policy)).rejects.toThrow(WebIntelError);
    await expect(assertUrlAllowed("https://user:pass@example.com", policy)).rejects.toThrow(WebIntelError);
    await expect(assertUrlAllowed("http://127.0.0.1:8080", policy)).rejects.toThrow(WebIntelError);

    // DNS rebinding / internal DNS resolution mock
    await expect(
      assertUrlAllowed("https://rebind.example.com", policy, async () => [
        { address: "10.0.0.42", family: 4 },
      ]),
    ).rejects.toThrow(/blocked IP/);

    // Public DNS resolution succeeds
    const ok = await assertUrlAllowed("https://example.com/page", policy, async () => [
      { address: "93.184.216.34", family: 4 },
    ]);
    expect(ok.resolvedIps).toEqual(["93.184.216.34"]);
  });

  it("supports explicit hostname and wildcard allowlists", async () => {
    expect(isHostnameAllowlisted("127.0.0.1", ["127.0.0.1"])).toBe(true);
    expect(isHostnameAllowlisted("app.staging.internal", ["*.staging.internal"])).toBe(true);
    expect(isHostnameAllowlisted("staging.internal", ["*.staging.internal"])).toBe(false);

    const policy = SecurityPolicySchema.parse({ allowlist: ["127.0.0.1"] });
    const res = await assertUrlAllowed("http://127.0.0.1:4321/fixture", policy);
    expect(res.allowlisted).toBe(true);
  });

  it("resolves Bearer tokens strictly for allowed origins and scrubs secrets", () => {
    const authCfg = AuthConfigSchema.parse({
      bearerTokenEnv: "MY_TEST_BEARER",
      headers: { "X-Custom-Tenant": "acme" },
    });

    expect(() =>
      resolveAuthCredentials(authCfg, "https://app.example.com/dashboard", {}),
    ).toThrow(WebIntelError);

    const resolved = resolveAuthCredentials(authCfg, "https://app.example.com/dashboard", {
      MY_TEST_BEARER: "super-secret-jwt-token-12345",
    });

    expect(resolved.headers["Authorization"]).toBe("Bearer super-secret-jwt-token-12345");
    expect(isAuthAllowedForUrl("https://app.example.com/api/me", resolved.allowedAuthOrigins)).toBe(true);
    expect(isAuthAllowedForUrl("https://cdn.thirdparty.com/lib.js", resolved.allowedAuthOrigins)).toBe(false);

    const scrubbed = resolved.scrubber.scrubText(
      "Failed fetching https://app.example.com with Bearer super-secret-jwt-token-12345",
    );
    expect(scrubbed).not.toContain("super-secret-jwt-token-12345");
    expect(scrubbed).toContain("[REDACTED_SECRET]");

    const redactedHeaders = resolved.scrubber.redactHeaders({
      Authorization: "Bearer super-secret-jwt-token-12345",
      "Content-Type": "application/json",
    });
    expect(redactedHeaders["Authorization"]).toBe("[REDACTED_SECRET]");
    expect(redactedHeaders["Content-Type"]).toBe("application/json");
  });

  it("sanitizes secret query params and blocks directory traversal", () => {
    const scrubber = createSecretScrubber(["my-secret-value"]);
    const cleanUrl = scrubber.sanitizeUrl(
      "https://example.com/cb?token=abc123&page=2&note=my-secret-value",
    );
    expect(cleanUrl).toContain("token=%5BREDACTED_SECRET%5D");
    expect(cleanUrl).toContain("page=2");
    expect(cleanUrl).not.toContain("my-secret-value");

    const base = path.resolve("/tmp/webintel-store");
    expect(resolveSafePath(base, "images", "job-1.png")).toBe(
      path.join(base, "images", "job-1.png"),
    );
    expect(() => resolveSafePath(base, "../etc/passwd")).toThrow(WebIntelError);
    expect(() => resolveSafePath(base, "images\0evil.png")).toThrow(WebIntelError);

    expect(sanitizeSlug("https://ICPay.app/Checkout?x=1")).toBe("icpay-app-checkout-x-1");
  });
});
