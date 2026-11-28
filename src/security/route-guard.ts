import type { BrowserContext, Route } from "playwright";
import type { NetworkControlsConfig, SecurityPolicy } from "../contracts/schemas/common.schema.js";
import { isAuthAllowedForUrl, type ResolvedAuthCredentials } from "./auth-guard.js";
import { assertUrlAllowed, type DnsLookupFn } from "./url-guard.js";

export interface RouteGuardOptions {
  security: SecurityPolicy;
  networkControls: NetworkControlsConfig;
  auth: ResolvedAuthCredentials;
  dnsLookup?: DnsLookupFn | undefined;
  onBlocked?: ((url: string, reason: string) => void) | undefined;
}

const NON_NETWORK_SUBRESOURCE_SCHEMES = new Set(["data:", "blob:", "about:"]);

function matchesAnyPattern(url: string, patterns: string[]): boolean {
  for (const raw of patterns) {
    try {
      const regex = new RegExp(raw, "i");
      if (regex.test(url)) return true;
    } catch {
      if (url.toLowerCase().includes(raw.toLowerCase())) return true;
    }
  }
  return false;
}

/**
 * Installs a Playwright context-wide route interceptor enforcing:
 * 1. SSRF protocol + IP + DNS rebinding protection on every redirect and subresource
 * 2. Resource-type and URL-pattern blocking
 * 3. Origin-scoped injection of Bearer tokens / auth headers
 */
export async function attachContextSecurityRoute(
  context: BrowserContext,
  options: RouteGuardOptions,
): Promise<void> {
  const blockedTypes = new Set<string>(options.networkControls.blockResourceTypes);
  const authHeaderEntries = Object.entries(options.auth.headers);

  await context.route("**/*", async (route: Route) => {
    const request = route.request();
    const reqUrl = request.url();
    const resourceType = request.resourceType();

    // Allow harmless inline data/blob URLs only for non-navigation subresources
    let protocol = "";
    try {
      protocol = new URL(reqUrl).protocol;
    } catch {
      options.onBlocked?.(reqUrl, "invalid-url");
      await route.abort("blockedbyclient");
      return;
    }

    if (!request.isNavigationRequest() && NON_NETWORK_SUBRESOURCE_SCHEMES.has(protocol)) {
      await route.continue();
      return;
    }

    if (blockedTypes.has(resourceType) || matchesAnyPattern(reqUrl, options.networkControls.blockUrlPatterns)) {
      options.onBlocked?.(reqUrl, `blocked-by-network-controls:${resourceType}`);
      await route.abort("blockedbyclient");
      return;
    }

    try {
      await assertUrlAllowed(reqUrl, options.security, options.dnsLookup);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      options.onBlocked?.(reqUrl, reason);
      await route.abort("accessdenied");
      return;
    }

    if (authHeaderEntries.length > 0 && isAuthAllowedForUrl(reqUrl, options.auth.allowedAuthOrigins)) {
      const mergedHeaders = {
        ...request.headers(),
        ...options.auth.headers,
      };
      await route.continue({ headers: mergedHeaders });
      return;
    }

    await route.continue();
  });
}
