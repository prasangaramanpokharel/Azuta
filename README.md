# `@skillfullstack/webintel`

A deterministic **Website Intelligence, Browser Automation & Visual Regression Engine** built with **TypeScript, Node.js 24 LTS, Playwright, Sharp, Pixelmatch, SSIM.js, Zod, Pino, Vitest, and Commander**.

> **Core Principle:** Deterministic browser execution and pixel math decide truth; AI agents read structured evidence and explain findings without guessing.

---

## Why Use This?

Instead of brittle screenshot scripts or letting an LLM guess whether a webpage rendered properly, `@skillfullstack/webintel` gives both **developers** and **AI coding/QA agents** a verifiable flight-recorder for any URL:

- **7 Capture Modes**: `full-page` (native + automatic Sharp vertical tiled stitch for pages >14,000px), `viewport` (with optional `clip`), `element`, `section` (explicit or auto-discovered landmarks), `responsive` multi-device matrix, `interactive` step flows (`click`, `fill`, `hover`, `select`, `press`, `scrollTo`, `waitForSelector`), and `multi-page` crawl.
- **Accuracy Engineering**:
  - 6 readiness strategies (`hybrid`, `domcontentloaded`, `load`, `networkidle`, `selector-visible`, `custom-condition`) with noise-filtered network quiet tracking (ignores WebSockets, SSE, and analytics beacons).
  - Bounded lazy-load scroll stabilization + infinite-scroll circuit breaker + sticky/fixed header neutralization during tiled captures.
  - Pre-capture DOM controls (`dismissSelectors`, `hideSelectors`, `removeSelectors`, `maskSelectors`, `freezeAnimations`, `pauseMedia`, `injectCss`/`injectJs`).
  - Sharp image integrity checks (decode verification, SHA-256, blank frame & tall-page bottom-strip blanking detection, truncation check).
- **Inspection & Telemetry**: DOM/SEO metadata, heading outline, link/image loading audits, ARIA accessibility snapshot, console/pageerror collection, network request ledger, and `measured` vs `unavailable` Core Web Vitals (`TTFB`, `FCP`, `LCP`, `CLS`).
- **Visual Regression**: `pixelmatch` + `ssim.js` dual scoring, rectangular & selector-derived ignore masks, connected-region diff clustering, highlighted diff PNGs, and `BaselineManager`.
- **5 Report Formats**: `json`, self-contained offline `html`, `markdown` PR summary, `junit` XML, and `sarif` 2.1.0.
- **Zero-Trust Security**: SSRF IPv4/IPv6 CIDR + DNS preflight & Playwright route interception, redirect-to-private-IP blocking, explicit allowlists, origin-scoped Bearer token injection (`bearerToken` / `bearerTokenEnv`), automatic `[REDACTED_SECRET]` scrubbing, and path-traversal guards.

---

## Installation & Setup

### Requirements
- **Node.js** `>= 24.0.0` (LTS)
- **Playwright Chromium** binary

### Option A: Clone & Use Locally
```bash
git clone https://github.com/prasangaramanpokharel/Azuta.git
cd Azuta
npm install
npx playwright install chromium
npm run build

# Verify runtime & native bindings
node dist/cli/index.js doctor
```

### Option B: Install into Your Project from GitHub
```bash
npm install github:prasangaramanpokharel/Azuta
npx playwright install chromium
npx webintel doctor
```

---

## Using It in Your Project (TypeScript / Node.js)

### 1. Basic Full-Page Capture & Reports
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
    capture: { mode: "full-page", format: "png", quality: 100, generateOptimizedCopy: true },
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

  console.log("Status:", result.manifest.status);
  console.log("Reports:", result.reports.map((r) => r.path));
} finally {
  await engine.close();
}
```

### 2. Protected URLs with Origin-Scoped Bearer Token
Credentials are injected **only** on `allowedAuthOrigins` (never forwarded to third-party scripts/CDNs) and are scrubbed (`[REDACTED_SECRET]`) from all logs, manifests, and HTML/JSON/Markdown/SARIF reports.

```ts
const result = await engine.run({
  url: "https://staging.example.com/dashboard",
  auth: {
    bearerTokenEnv: "STAGING_BEARER_TOKEN",
    allowedAuthOrigins: ["https://staging.example.com", "https://api.example.com"],
    headers: { "X-QA-Suite": "webintel" },
  },
  readiness: {
    strategy: "hybrid",
    selector: "[data-testid='dashboard-ready']",
  },
});
```

### 3. Visual Regression CI Gate (with Masking & Baselines)
```ts
// Approve a baseline once
const first = await engine.run({ url: "https://example.com" });
const shot = first.manifest.artifacts.find((a) => a.kind === "screenshot");
if (shot) {
  const fs = await import("node:fs/promises");
  await engine.baselines.approveBaseline("home-desktop", await fs.readFile(shot.path));
}

// Compare future builds against the baseline
const check = await engine.run({
  url: "https://example.com",
  domControls: {
    dismissSelectors: ["#cookie-accept"],
    maskSelectors: ["#live-clock", "[data-dynamic='ticker']"],
  },
  readiness: { freezeAnimations: true, pauseMedia: true },
  visual: {
    enabled: true,
    baselineKey: "home-desktop",
    maxDiffPercent: 0.1,
    minSsim: 0.98,
    failOnMismatch: true,
  },
  reporting: { formats: ["json", "html", "junit", "markdown"] },
});
```

### 4. Interactive Flow Capture (`click`, `fill`, `hover`, `waitForSelector`)
```ts
const flow = await engine.run({
  url: "https://example.com/login-demo",
  capture: {
    mode: "interactive",
    fullPage: false,
    steps: [
      { name: "initial", action: "waitForSelector", selector: "#email", capture: true },
      { name: "fill-email", action: "fill", selector: "#email", value: "qa@example.com", capture: true },
      { name: "submit", action: "click", selector: "#submit-btn", capture: true },
      { name: "result", action: "waitForSelector", selector: "#welcome", capture: true },
    ],
  },
  monitoring: { console: true, network: true, trace: "on-failure" },
});
```

---

## Using It via CLI (`webintel`)

```bash
# 1. Verify runtime dependencies
npx webintel doctor

# 2. Full-page capture with HTML, JSON, and Markdown reports
npx webintel capture https://example.com --report json,html,markdown

# 3. Mobile device capture (iphone-15, pixel-8, tablet, desktop, desktop-hd, laptop)
npx webintel capture https://example.com --device iphone-15

# 4. Capture a local dev server (requires explicit --allow-private)
npx webintel capture http://localhost:3000 --allow-private --report json,html

# 5. Capture a protected URL using a Bearer token from an environment variable
STAGING_TOKEN="your-token" npx webintel capture https://staging.example.com --bearer-env STAGING_TOKEN

# 6. Clean dynamic UI before capture
npx webintel capture https://example.com --dismiss "#cookie-accept" --hide ".live-chat" --freeze-animations --pause-media

# 7. Deep SEO, accessibility, console, network & Core Web Vitals audit (SARIF + HTML)
npx webintel audit https://example.com --report json,html,markdown,sarif

# 8. Visual comparison & baseline management
npx webintel compare ./baseline.png ./current.png --diff-out ./diff.png --max-diff-percent 0.1 --min-ssim 0.98
npx webintel baseline approve home-desktop ./store/images/<jobId>/full-page.png
npx webintel baseline list

# 9. Batch execution from JSON config
npx webintel batch ./configs/audit-ci.json --concurrency 3
```

---

## Using `@skillfullstack/webintel` Inside Your AI Agent

This repository includes [AGENT.md](AGENT.md), a structured operational manual specifically written for AI coding and QA agents (Google Antigravity, Claude Code, Codex, Cursor, etc.).

### 1. Connect via Warm MCP Server (Fastest for AI Agents — Zero Cold Start)
Register `webintel mcp` in your AI IDE/agent MCP config (`mcp_config.json`, `.mcp.json`, or Cursor/Claude config):

```json
{
  "mcpServers": {
    "webintel": {
      "command": "npx",
      "args": ["webintel", "mcp", "--output", "./webintel-store", "--allow-private"]
    }
  }
}
```

Available single-call MCP tools:
- `webintel_ui_check` — Parallel responsive + Sharp section crops + deterministic `designScore` (`0–100`, WCAG contrast, tap targets, clipped text, stuck `opacity: 0`) + compact `aiBrief`
- `webintel_ui_loop_step` — 1-call `/loop` iteration: re-captures, compares against `previousJobId`, and returns `designScoreDelta`, `diffPercent`, `ssim`, and diff regions
- `webintel_interactive_test`, `webintel_seo_audit`, `webintel_compare`, `webintel_approve_baseline`

Or run the single-call CLI directly:
```bash
npx webintel ui-check http://localhost:3000/iccron --allow-private
npx webintel ui-check http://localhost:3000/iccron --allow-private --compare-with <prevJobId>
```

### 2. Give Your AI Agent the Manual & Skills
- **In this repo**: Agents automatically discover [AGENT.md](AGENT.md) and modular skills under `.agent/skills/`:
  - [`.agent/skills/webintel-master/SKILL.md`](.agent/skills/webintel-master/SKILL.md) — Master orchestrator & large-page workflows
  - [`.agent/skills/uiUx-work/SKILL.md`](.agent/skills/uiUx-work/SKILL.md) — `/loop` UI/UX audit, component reuse, icon discipline, section content & layout positioning
  - [`.agent/skills/e2e-testing/SKILL.md`](.agent/skills/e2e-testing/SKILL.md) — Interactive user journeys, Bearer auth testing & CI visual gates
  - [`.agent/skills/seo-master/SKILL.md`](.agent/skills/seo-master/SKILL.md) — High-scale SEO, heading/meta/a11y, CWV & multi-page crawls
- **In another project**: Install `@skillfullstack/webintel` and copy or reference `AGENT.md` + `.agent/skills/` into your project so your agent knows every flag, error code, and manifest field.

### 3. Copy-Paste Prompt for Any AI Agent
Give your AI agent a prompt like this:

> Use `@skillfullstack/webintel` (`npx webintel` or `createCaptureEngine`) following `AGENT.md`.  
> Verify `http://localhost:3000/dashboard` (`--allow-private`) at both `desktop` and `iphone-15`, dismiss `#cookie-banner`, export `json,html,markdown`, and report any broken images, horizontal overflow, console errors, failed network requests, or Core Web Vitals from `store/metadata/<jobId>/manifest.json`. Do not guess any unmeasured values.

### 3. Recommended Agent Loop
1. **Run** `npx webintel capture <url> ... --report json,html,markdown` (or `webintel audit`).
2. **Read** `store/metadata/<jobId>/manifest.json` (and `summary.md`):
   - Check `status` (`SUCCESS | PARTIAL | FAILED | CANCELLED`) and `errors[]`.
   - Check `artifacts[].integrity` (`valid`, `blankDetected`, `bottomStripBlankDetected`, `truncatedDetected`).
   - Check `inspection` (`horizontalOverflowPx`, `imagesSummary.broken`, `accessibilitySummary`).
   - Check `monitoring` (`consoleErrorCount`, `pageErrorCount`, `httpErrorCount`, `performance` where `status === "measured"`).
   - Check `visualComparison` (`passed`, `diffPercent`, `ssim`, `regions[]`).
3. **Optionally Attach an LLM Explainer (`AiAnalysisPort`)**: Pass a read-only `aiAdapter` to `createCaptureEngine({ aiAdapter })` so your model summarizes `diffRegions` and diagnostics after deterministic pixel math finishes—without altering `passed` or seeing raw auth secrets.

---

## Output Directory Layout (`./store`)

```text
store/
├── images/<jobId>/pages/<route>/   # Hierarchical index/nested pages, viewports & sections/*.png
├── diffs/<jobId>/<route>/          # diff.png + comparison.json (and compare --out-dir bundles)
├── metadata/<jobId>/               # Canonical manifest.json (schemaVersion "1.0.0")
├── reports/<jobId>/                # report.json, report.html, summary.md, junit.xml, report.sarif
├── traces/<jobId>/                 # Playwright trace.zip (when trace is "on" or "on-failure")
├── videos/<jobId>/                 # Session video.webm (when video is "on" or "on-failure")
└── baselines/                      # Approved baseline snapshots & metadata
```

---

## Development & Verification

```bash
npm run typecheck      # Strict TypeScript check (tsc --noEmit)
npm run build          # Compile ESM JS + declarations to dist/
npm test               # Run all Vitest suites (unit, visual, browser, integration, security)
```

For architecture, roadmap, security policy, and contributor standards:
- [AGENT.md](AGENT.md) — AI agent operational handbook & recipes
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Layered DAG & module boundaries
- [docs/ROADMAP.md](docs/ROADMAP.md) — Phases, milestones & risks
- [CONTRIBUTING.md](CONTRIBUTING.md) & [SECURITY.md](SECURITY.md)
