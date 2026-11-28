# `@skillfullstack/webintel`

Deterministic **Website Intelligence, Browser Automation & Visual Regression Engine** built with TypeScript, Node.js 24 LTS, Playwright, Sharp, Pixelmatch, SSIM.js, Zod, Pino, Vitest, and Commander.

> **Core Principle:** Deterministic browser automation and pixel math decide truth; optional AI adapters only explain measured evidence.

---

## Key Capabilities

- **7 Capture Modes**: `full-page` (native + automatic Sharp vertical tiled stitch fallback for pages >14,000px), `viewport` (with optional `clip`), `element`, `section` (explicit or auto-discovered semantic landmarks), `responsive` multi-device matrix, `interactive` action flows (`click`, `fill`, `hover`, `select`, `press`, `scrollTo`, `waitForSelector`), and `multi-page` crawl.
- **Accuracy Engineering**:
  - 6 readiness strategies (`domcontentloaded`, `load`, `networkidle`, `selector-visible`, `custom-condition`, `hybrid`) with noise-filtered network quiet tracking (ignores WebSockets, SSE, and analytics beacons).
  - Bounded lazy-load scroll stabilization with infinite-scroll circuit breaking and sticky/fixed header neutralization during tiled captures.
  - Pre-capture DOM controls (`dismissSelectors`, `hideSelectors`, `removeSelectors`, CSS `maskSelectors`, `freezeAnimations`, `pauseMedia`, `injectCss`/`injectJs`).
  - Sharp integrity verification (decode check, SHA-256, blank frame & bottom-strip blanking detection, truncation check).
- **Inspection & Telemetry**: DOM/SEO metadata, heading hierarchy, link & image loading audits, ARIA accessibility snapshot, console/pageerror collection, network request ledger, and `measured` vs `unavailable` Core Web Vitals (`TTFB`, `FCP`, `LCP`, `CLS`).
- **Visual Regression**: `pixelmatch` + `ssim.js` dual scoring, rectangular & selector-derived ignore masks, connected-region diff clustering, highlighted diff PNGs, and `BaselineManager`.
- **5 Report Formats**: `json`, self-contained offline `html`, `markdown` PR summaries, `junit` XML, and `sarif` 2.1.0.
- **Zero-Trust Security**: SSRF IPv4/IPv6 CIDR & DNS preflight + Playwright route interception, redirect-to-private-IP blocking, explicit allowlists, origin-scoped Bearer token injection (`bearerToken` / `bearerTokenEnv`), automatic secret scrubbing in logs/manifests/reports, and path-traversal guards.

---

## Programmatic Usage

```ts
import { createCaptureEngine } from "@skillfullstack/webintel";

const engine = createCaptureEngine({
  outputDir: "./store",
  browser: "chromium",
  headless: true,
  concurrency: 3,
});

try {
  const result = await engine.capture({
    url: "https://example.com",
    capture: { mode: "full-page", format: "png", quality: 100 },
    viewport: "desktop",
    readiness: {
      strategy: "hybrid",
      waitForFonts: true,
      waitForImages: true,
      freezeAnimations: true,
    },
    monitoring: { console: true, network: true, performance: true },
    reporting: { formats: ["json", "html", "markdown"] },
  });

  console.log(result.manifest.status, result.reports.map((r) => r.path));
} finally {
  await engine.close();
}
```

### Protected URL with Origin-Scoped Bearer Token

```ts
const result = await engine.run({
  url: "https://staging.example.com/dashboard",
  auth: {
    bearerTokenEnv: "STAGING_BEARER_TOKEN",
    allowedAuthOrigins: ["https://staging.example.com"],
  },
});
```

Tokens are injected **only** on `allowedAuthOrigins` (never forwarded to third-party scripts/CDNs) and are scrubbed (`[REDACTED_SECRET]`) from all logs, manifests, and reports.

---

## CLI Usage

```bash
# Verify runtime dependencies
npx webintel doctor

# Full-page capture with HTML + JSON + Markdown reports
npx webintel capture https://example.com --report json,html,markdown

# Mobile device capture
npx webintel capture https://example.com --device iphone-15

# Protected URL using env Bearer token
STAGING_TOKEN=... npx webintel capture https://staging.example.com --bearer-env STAGING_TOKEN

# Visual regression comparison
npx webintel compare ./baseline.png ./current.png --diff-out ./diff.png

# Manage baselines
npx webintel baseline approve home-desktop ./store/images/<jobId>/full-page.png
npx webintel baseline list

# Deep SEO, accessibility, console, network & CWV audit
npx webintel audit https://example.com --report json,html,sarif
```

---

## Development & Testing

```bash
npm run typecheck      # Strict TypeScript check
npm run build          # Compile ESM + declarations to dist/
npm test               # Run all Vitest suites (unit, browser, visual, integration, security)
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/ROADMAP.md](docs/ROADMAP.md) for module boundaries and milestone specifications.
