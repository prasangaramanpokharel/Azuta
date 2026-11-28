# `AGENT.md` — AI Agent Operational Guide for `@skillfullstack/webintel`

This repository implements **`@skillfullstack/webintel`** (`webintel` CLI), a deterministic **Website Intelligence, Browser Automation & Visual Regression Engine** built on Node.js 24 LTS, TypeScript (ESM), Playwright, Sharp, Pixelmatch, SSIM.js, Zod, and Pino.

Read this guide before using or modifying the engine. Every command, flag, schema field, and API symbol below matches the verified implementation in `src/`.

---

## 1. Core Principles for AI Agents

1. **Deterministic Evidence First, AI Second**
   - Never guess whether a webpage rendered cleanly, loaded its fonts/images, or matched a baseline. Run `webintel` and read the structured `manifest.json` (`JobManifest`), `imageIntegrity`, `readiness`, `monitoring`, `inspection`, and `visualComparison` fields.
   - `AiAnalysisPort` (`src/contracts/ports.ts`) is strictly read-only and explanatory—it **never** overrides `visualComparison.passed` and **never** receives raw auth tokens.
2. **Fail-Closed Security by Default**
   - `localhost`, `127.0.0.0/8`, RFC1918 private networks, link-local / cloud metadata (`169.254.169.254`, `fd00:ec2::254`), IPv6 ULA/loopback, and non-HTTP(S) schemes are **blocked** unless explicitly allowlisted (`security.allowlist` or CLI `--allow-private`).
   - Protected URLs requiring Bearer tokens must pass tokens via `bearerTokenEnv` (CLI `--bearer-env`) or `auth.bearerToken`, which are injected **only** on `allowedAuthOrigins` and scrubbed (`[REDACTED_SECRET]`) from all logs, manifests, and reports.
3. **Always Clean Up**
   - In programmatic usage, always wrap `engine.run(...)` in `try { ... } finally { await engine.close(); }` so Chromium shuts down cleanly with zero orphan processes.

---

## 2. Quick Decision Matrix: Which Mode & Command Should You Use?

| Goal | CLI Command | Programmatic Mode |
| --- | --- | --- |
| Full-page screenshot + diagnostics | `webintel capture <url> --report json,html,markdown` | `capture: { mode: "full-page" }` |
| Above-the-fold / exact viewport | `webintel capture <url> --mode viewport` | `capture: { mode: "viewport" }` |
| Specific component / CSS selector | `webintel capture <url> --mode element --selector "#hero"` | `capture: { mode: "element", selector: "#hero" }` |
| Page sections (auto or explicit) | `webintel capture <url> --mode section` | `capture: { mode: "section" }` |
| Desktop + tablet + mobile check | `webintel capture <url> --mode responsive` | `capture: { mode: "responsive", viewports: ["desktop", "tablet", "iphone-15"] }` |
| Click / fill / hover state flow | *(Use TS API or `batch` JSON)* | `capture: { mode: "interactive", steps: [...] }` |
| Multi-URL / shallow same-origin crawl | `webintel batch ./jobs.json` | `capture: { mode: "multi-page", crawlSameOrigin: true }` |
| Deep SEO, A11y, Console, Net, CWV audit | `webintel audit <url> --report json,html,sarif` | `inspection.depth: "deep"`, `monitoring: { console: true, network: true, performance: true }` |
| Protected URL with Bearer token | `TOKEN=... webintel capture <url> --bearer-env TOKEN` | `auth: { bearerTokenEnv: "TOKEN" }` |
| Compare two screenshots | `webintel compare base.png curr.png --diff-out diff.png` | `engine.compare(base, curr, opts)` |
| Approve / list visual baselines | `webintel baseline approve <key> <imgPath>` | `engine.baselines.approveBaseline(...)` |
| Regenerate reports from manifest | `webintel report --input ./store/metadata/<jobId>` | `engine.generateReport(path, formats)` |
| Verify runtime environment | `webintel doctor` | `getPlaywrightVersion()` + `sharp.versions` |

---

## 3. Complete CLI Reference (`webintel`)

Run via compiled binary (`node dist/cli/index.js <cmd>` or `npx webintel <cmd>`) or dev runner (`npx tsx src/cli/index.ts <cmd>`).

### `webintel capture <url>`
Power flags:
- `--mode <mode>`: `full-page` (default), `viewport`, `element`, `section`, `responsive`
- `--device <preset>`: `desktop` (`1440x1000@1`), `desktop-hd` (`1920x1080@1`), `laptop` (`1280x800@1`), `tablet` (`768x1024@2`), `tablet-landscape`, `iphone-15` (`393x852@3`), `iphone-se` (`375x667@2`), `pixel-8` (`412x915@2.625`)
- `--width <px> --height <px> --dpr <scale>`: custom viewport dimensions
- `--format <fmt>`: `png` (default), `jpeg`, `webp`; `--quality <1-100>`
- `--strategy <strategy>`: `hybrid` (default), `domcontentloaded`, `load`, `networkidle`, `selector-visible`, `custom-condition`
- `--selector <css>`: target element (in `element` mode) or readiness selector
- `--wait-for <ms>`: extra settle delay before capture
- `--bearer-env <VAR>`: environment variable containing Bearer token (origin-scoped)
- `--header <K:V...>`: origin-scoped custom HTTP header (repeatable)
- `--dismiss <css...>`: click/dismiss cookie banners or modals before scroll/capture
- `--hide <css...>`: set `visibility: hidden` on noisy dynamic elements
- `--freeze-animations`: disable CSS animations/transitions and caret blinking
- `--pause-media`: pause `<video>`/`<audio>` at `currentTime = 0`
- `--with-sections`: also capture auto-discovered semantic sections into `pages/<route>/sections/`
- `--fast`: enable `speedProfile: "fast"` (short network quiet + mutation-aware scroll)
- `--ai-brief`: print compact `aiBrief` JSON (`~1.5 KB` with `designScore` & `topDesignIssues`)
- `--trace <mode>`: `off`, `on-failure`, `on` (saves Playwright `trace.zip`)
- `--output <dir>`: artifact root directory (default `./store`)
- `--report <csv>`: comma-separated formats: `json`, `html`, `markdown`, `junit`, `sarif`
- `--allow-private`: permit localhost and private network targets (for local dev servers)

### Single-Call AI & MCP Subcommands
- `webintel ui-check <url> [--viewports desktop,iphone-15] [--compare-with <prevJobId>] [--allow-private]` — 1-call parallel responsive + Sharp sections + deterministic WCAG/typography/tap-target Design Audit + compact `aiBrief`
- `webintel mcp [--output ./store] [--concurrency 3] [--allow-private]` — Starts warm stdio MCP server (`webintel_ui_check`, `webintel_ui_loop_step`, `webintel_interactive_test`, `webintel_seo_audit`, `webintel_compare`, `webintel_approve_baseline`)

### Other Subcommands
- `webintel audit <url> [--output ./store] [--report json,html,markdown,sarif] [--allow-private]`
- `webintel batch <config.json> [--output ./store] [--concurrency 3]`
- `webintel compare <baseline> <current> [--diff-out ./diff.png] [--out-dir ./compare-dir] [--max-diff-percent 0.1] [--min-ssim 0.98]`
- `webintel baseline <list | approve <key> <imagePath> | prune <key>> [--output ./store]`
- `webintel report --input <manifestOrMetadataDir> [--output ./store] [--formats json,html,markdown]`
- `webintel doctor`

---

## 3.1 Modular Agent Skills Map (`.agent/skills/`)

Load the relevant skill before executing specialized workflows:

| Skill Path | Purpose |
| --- | --- |
| [webintel-master](.agent/skills/webintel-master/SKILL.md) | Unified router for capture modes, hierarchical `pages/<route>/` folder structure, and tall-page / section-chunked workflows |
| [uiUx-work](.agent/skills/uiUx-work/SKILL.md) | `/loop` iterative UI/UX improvement workflow, existing component reuse, icon discipline, section content clarity, and layout positioning checks |
| [e2e-testing](.agent/skills/e2e-testing/SKILL.md) | Interactive step flows, protected URLs with origin-scoped `bearerTokenEnv`, visual regression CI gates, and failure-only traces |
| [seo-master](.agent/skills/seo-master/SKILL.md) | High-scale technical SEO, heading/meta/canonical/OG audits, broken assets, Core Web Vitals, and same-origin multi-page crawls |

---

## 4. Programmatic TypeScript API (`src/index.ts`)

```ts
import { createCaptureEngine, WebsiteCapture } from "@skillfullstack/webintel";

const engine = createCaptureEngine({
  outputDir: "./store",
  browser: "chromium", // "chromium" | "firefox" | "webkit"
  headless: true,
  concurrency: 3,
  logLevel: "info",
  security: {
    allowPrivateNetworks: false,
    allowlist: ["staging.internal.example.com"],
  },
});

// Optional progress events
engine.on("job:started", ({ jobId, url }) => console.log("Started", jobId, url));
engine.on("job:retry", ({ jobId, attempt, code }) => console.warn("Retry", jobId, attempt, code));
engine.on("job:completed", ({ jobId, status, durationMs }) => console.log("Done", jobId, status, durationMs));
```

---

## 5. Power Use-Case Playbooks (Copy-Paste Recipes)

### Use Case A: Authenticated Protected URL with Bearer Token
Injects `Authorization: Bearer ...` **only** to `https://api.example.com` / `https://app.example.com` (never leaked to third-party scripts/CDNs) and scrubs the token from all manifests and reports.

```ts
const outcome = await engine.run({
  url: "https://app.example.com/dashboard",
  auth: {
    bearerTokenEnv: "TEST_BEARER_TOKEN",
    allowedAuthOrigins: ["https://app.example.com", "https://api.example.com"],
    headers: { "X-Test-Runner": "webintel" },
  },
  readiness: {
    strategy: "hybrid",
    selector: "[data-testid='dashboard-loaded']",
  },
  monitoring: { console: true, network: true, performance: true, trace: "on-failure" },
  reporting: { formats: ["json", "html", "markdown"] },
});
```

### Use Case B: CI Visual Regression Gate with Dynamic Masking
Freezes animations, pauses videos, dismisses cookie banners, auto-masks live selectors (`#live-clock`, `.ad-slot`), and compares against a stored baseline key.

```ts
const outcome = await engine.run({
  url: "https://example.com/pricing",
  capture: { mode: "full-page", format: "png", quality: 100, generateOptimizedCopy: true },
  viewport: "desktop",
  domControls: {
    dismissSelectors: ["#cookie-accept", ".consent-close"],
    maskSelectors: ["#live-clock", "[data-dynamic='timestamp']"],
    hideSelectors: [".intercom-launcher"],
  },
  readiness: {
    strategy: "hybrid",
    waitForFonts: true,
    waitForImages: true,
    freezeAnimations: true,
    pauseMedia: true,
  },
  visual: {
    enabled: true,
    baselineKey: "pricing-desktop",
    maxDiffPercent: 0.1,
    minSsim: 0.98,
    failOnMismatch: true,
  },
  reporting: { formats: ["json", "html", "markdown", "junit"] },
});
```

### Use Case C: Interactive Flow State-by-State Evidence
Executes deterministic interactions and captures a validated screenshot + console/network diagnostics after key transitions.

```ts
const outcome = await engine.run({
  url: "https://example.com/checkout",
  capture: {
    mode: "interactive",
    fullPage: false,
    steps: [
      { name: "initial", action: "waitForSelector", selector: "#email", capture: true },
      { name: "enter-email", action: "fill", selector: "#email", value: "qa@example.com", capture: true },
      { name: "enter-secret", action: "fill", selector: "#pin", value: "9999", sensitive: true, capture: false },
      { name: "submit", action: "click", selector: "#continue-btn", capture: true },
      { name: "confirm-visible", action: "waitForSelector", selector: "#confirmation", timeoutMs: 8000, capture: true },
    ],
  },
  monitoring: { console: true, network: true, trace: "on-failure" },
});
```

### Use Case D: Multi-Device Responsive & Overflow Audit
```ts
const outcome = await engine.run({
  url: "https://example.com",
  capture: {
    mode: "responsive",
    viewports: ["desktop", "tablet", "iphone-15", { width: 1024, height: 768, deviceScaleFactor: 1 }],
    fullPage: true,
  },
  inspection: { enabled: true, depth: "deep", includeAccessibilityTree: true },
  reporting: { formats: ["json", "html", "sarif"] },
});
```

### Use Case E: Ultra-Tall Page (>14,000px) & Analytics-Heavy SPA
- Pages taller than `tiling.maxNativeHeightPx` (default `14000`) automatically switch to **viewport-tiled Sharp stitching** with `stickyHeaderMode: "hide-after-first"` so fixed navbars don't repeat down the image.
- `validateImageIntegrity` inspects both full-image variance and the **bottom 20% strip** to catch Chromium GPU blank-bottom-tile failures.
- `readiness.ignoredNetworkPatterns` prevents analytics beacons, WebSockets, and SSE streams from hanging readiness.

### Use Case F: Optional AI Analysis Adapter (Read-Only Explainer)
```ts
const engine = createCaptureEngine({
  outputDir: "./store",
  aiAdapter: {
    async analyze({ manifest, visualComparison, imagePaths }) {
      // Call your multimodal LLM with redacted manifest + diff regions + imagePaths.
      // Never override visualComparison.passed here.
      return {
        provider: "custom",
        model: "vision-model",
        summary: `Inspected ${imagePaths.length} artifacts for ${manifest.jobId}`,
        hypotheses: visualComparison?.regions.map((r) => `Changed box at (${r.x},${r.y}) ${r.width}x${r.height}`) ?? [],
        generatedAt: new Date().toISOString(),
      };
    },
  },
});
```

---

## 6. How AI Agents Should Read Outputs & Diagnose Failures

### Output Directory Layout (`outputDir`, default `./store`)
- `store/images/<jobId>/pages/<routePath>/` — Hierarchical route folders (`index` for `/`, `iccron` for `/iccron`, `iccron/pricing` for `/iccron/pricing`) containing `full-page.png`, `<viewport>/full-page.png`, and `sections/*.png` (+ optional optimized WebP or JPEG fallback for >16,383px tall mobile canvases)
- `store/diffs/<jobId>/<routePath>/<viewport?>/` — Visual regression `diff.png` + `comparison.json` (and standalone `compare --out-dir` bundles: `baseline.png`, `current.png`, `diff.png`, `comparison.json`)
- `store/metadata/<jobId>/manifest.json` — Canonical `JobManifest` (`schemaVersion: "1.0.0"`)
- `store/reports/<jobId>/` — `report.json`, `report.html`, `summary.md`, `junit.xml`, `report.sarif`
- `store/traces/<jobId>/trace.zip` — Playwright trace (when `monitoring.trace` is `on` or `on-failure`)
- `store/videos/<jobId>/session.webm` — Session video (when `monitoring.video` is `on` or `on-failure`)
- `store/baselines/<key>.png` & `<key>.json` — Approved baselines

### Reading `manifest.json` Deterministically
1. Check `manifest.status`: `"SUCCESS" | "PARTIAL" | "FAILED" | "CANCELLED"`.
2. Check `manifest.errors[]` (`code`, `origin: "validation" | "security" | "engine" | "website"`, `retryable`).
3. Check `manifest.readiness` (`satisfied`, `fontsLoaded`, `imagesBroken`, `pendingRequestsAtEnd`).
4. Check `manifest.scroll` (`initialHeightPx`, `finalHeightPx`, `infiniteScrollDetected`, `truncatedByMaxHeight`).
5. Check `manifest.artifacts[].integrity` (`valid`, `blankDetected`, `bottomStripBlankDetected`, `truncatedDetected`).
6. Check `manifest.inspection` (`documentDimensions.horizontalOverflowPx`, `imagesSummary.broken`, `accessibilitySummary`).
7. Check `manifest.monitoring.performance`: trust values only when `metric.status === "measured"`; never invent values when `status === "unavailable"`.

### Error Code Recovery Table for Agents
| `ErrorCode` | Origin | Retryable? | Agent Action |
| --- | --- | --- | --- |
| `SECURITY_BLOCKED` | `security` | No | Target is private/loopback/metadata/disallowed scheme. Only add `--allow-private` or `security.allowlist` for trusted local/staging targets. |
| `VALIDATION_ERROR` | `validation` | No | Fix input schema or missing `bearerTokenEnv` environment variable. |
| `SELECTOR_NOT_FOUND` | `website` | No | Verify CSS selector on the page or wait for a parent state first. |
| `NAVIGATION_TIMEOUT` / `READINESS_TIMEOUT` | `website` | Yes | Increase `readiness.timeoutMs`, switch `strategy` to `"hybrid"`, or add noisy beacon URLs to `ignoredNetworkPatterns`. |
| `CAPTURE_BLANK_IMAGE` | `engine` | No | Page painted nothing before capture; add `readiness.selector` or `waitBeforeCaptureMs`, or set `allowBlankImage: true` only for intentionally blank fixtures. |
| `VISUAL_DIMENSION_MISMATCH` / `VISUAL_REGRESSION_FAILED` | `website` | No | Inspect `diffs/<jobId>/diff.png` and `regions[]`; update baseline via `webintel baseline approve` if intentional. |
| `BROWSER_CRASHED` | `engine` | Yes | Automatic retry triggers up to `execution.retries`; lower `concurrency` if memory-constrained. |

---

## 7. Architecture & Contributor Rules

- **Strict Acyclic Layers**: `contracts` -> `security` -> `browser` -> `navigation` -> `scroll` / `capture` / `inspection` / `monitoring` -> `processing` / `visual` -> `storage` / `reporting` -> `core` -> `cli`.
- **ESM + Strict TypeScript**: `"type": "module"`, `"moduleResolution": "NodeNext"`, `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax` (always use `.js` extensions in relative imports).
- **Mandatory Verification Commands** after any code change:
  ```bash
  npm run typecheck   # tsc --noEmit
  npm run build       # tsc -p tsconfig.build.json
  npm test            # vitest run (unit, visual, browser, integration, security)
  ```
- See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/ROADMAP.md](docs/ROADMAP.md) for full module contracts.
