# `@skillfullstack/webintel` & WebIntel Cloud ☁️

A high-performance, deterministic **Website Intelligence, Browser Automation & Visual Regression Platform** available in two editions:
1. **Cloud Edition (Zero Local Setup)** — Powered by Cloudflare Workers, `@cloudflare/playwright` (Chromium Browser Rendering), R2 bucket artifacts, D1 database storage, and a Remote Streamable-HTTP MCP endpoint. Live at [webintel-cloud.incpractical.workers.dev](https://webintel-cloud.incpractical.workers.dev).
2. **Local / CI Engine** — Built with **TypeScript, Node.js 24 LTS, Playwright, Sharp, Pixelmatch, SSIM.js, Zod, Pino, Vitest, and Commander**. Runs locally in your project, terminal, or CI/CD pipelines.

> **Core Principle:** Deterministic browser execution and pixel math decide truth; AI agents read structured evidence and explain findings without guessing.

---

## 🚀 Quick Navigation

- [🌟 Cloud vs Local: Which Should You Use?](#-cloud-vs-local-which-should-you-use)
- [☁️ Cloud Edition — Zero-Setup Platform](#️-cloud-edition--zero-setup-platform)
  - [Web UI](#1-web-ui)
  - [REST API Reference & cURL](#2-rest-api-reference--curl)
  - [Remote MCP Server (Claude Desktop & AI Agents)](#3-remote-mcp-server-claude-desktop--ai-agents)
- [💻 Local / CI Engine (`@skillfullstack/webintel`)](#-local--ci-engine-skillfullstackwebintel)
  - [Installation](#installation--setup)
  - [CLI (`webintel`) Guide](#using-it-via-cli-webintel)
  - [TypeScript / Node.js SDK](#using-it-in-your-project-typescript--nodejs)
  - [Local Warm MCP Server](#local-warm-mcp-server)
- [🤖 Ready-to-Copy AI Agent Prompts](#-ready-to-copy-ai-agent-prompts)
  - [Prompt 1: Cloud Inspection & Rapid Fix Loop](#prompt-1-cloud-inspection--rapid-fix-loop)
  - [Prompt 2: Deep UI/UX Polish with `/loop`](#prompt-2-deep-uiux-polish-with-loop)
  - [Prompt 3: End-to-End User Flow & Bearer Auth Testing](#prompt-3-end-to-end-user-flow--bearer-auth-testing)
  - [Prompt 4: Technical SEO & Core Web Vitals Audit](#prompt-4-technical-seo--core-web-vitals-audit)
  - [Prompt 5: Visual Regression CI Gate](#prompt-5-visual-regression-ci-gate)
- [🛡️ Security & Zero-Trust SSRF Protection](#-security--zero-trust-ssrf-protection)
- [📊 Scoring Matrix Explained](#-scoring-matrix-explained)
- [📁 Repository & Store Layout](#-repository--store-layout)

---

## 🌟 Cloud vs Local: Which Should You Use?

| Capability | Cloud Edition (`apps/cloud`) | Local Engine (`@skillfullstack/webintel`) |
|---|---|---|
| **Setup required** | **Zero.** Works in any browser or terminal | Node.js 24+ & Playwright installed locally |
| **Hosting** | Cloudflare Workers (Edge Isolate) | Local machine, Docker, or CI runner |
| **Browser Runtime** | Cloudflare Browser Rendering (Chromium) | Local Chromium, Firefox, WebKit via Playwright |
| **Artifact Storage** | Cloudflare R2 bucket (`webintel-store`) | Local `./store` directory |
| **History & Jobs** | Cloudflare D1 SQLite database | Manifest JSONs in `./store/metadata` |
| **MCP Integration** | Remote Streamable-HTTP (`/mcp`) | Stdio Warm Subprocess (`npx webintel mcp`) |
| **Localhost / Staging** | Public URLs only (SSRF protected) | Localhost, Docker, Staging, Intranet allowed |
| **Cost / Footprint** | Serverless / Scales to Zero | Zero cloud cost / Runs completely offline |

---

## ☁️ Cloud Edition — Zero-Setup Platform

**Live Production URL:** [https://webintel-cloud.incpractical.workers.dev](https://webintel-cloud.incpractical.workers.dev)

Anyone with an internet connection can inspect public URLs, run visual regressions, audit SEO, and retrieve screenshots without downloading anything.

### 1. Web UI
Open [webintel-cloud.incpractical.workers.dev](https://webintel-cloud.incpractical.workers.dev):
- Input target public URL (e.g., `https://example.com`)
- Choose Viewport: `responsive` (Desktop 1440px + iPhone 15 390px), `desktop`, or `iphone-15`
- Select Mode: `ui`, `seo`, or `compare`
- Review the live scorecard: **Design Score**, **SEO Score**, **Core Web Vitals**, actionable issues list, and full screenshot gallery.
- Click any entry in **Recent Jobs** to load previous runs stored in D1.

---

### 2. REST API Reference & cURL

All API routes return JSON and include rate limiting (10 requests/min per IP) and strict SSRF blocking.

#### `POST /api/check` — Full UI & SEO Inspection
```bash
curl -s -X POST https://webintel-cloud.incpractical.workers.dev/api/check \
  -H "content-type: application/json" \
  -d '{
    "url": "https://example.com",
    "viewport": "responsive",
    "mode": "ui",
    "fullPage": true
  }' | python3 -m json.tool
```

#### `POST /api/check` — Visual Comparison against Baseline Job
```bash
curl -s -X POST https://webintel-cloud.incpractical.workers.dev/api/check \
  -H "content-type: application/json" \
  -d '{
    "url": "https://example.com",
    "mode": "compare",
    "baselineJobId": "job-1795938715576-c402f809"
  }' | python3 -m json.tool
```

#### `GET /api/jobs` — Retrieve Recent Jobs
```bash
curl -s "https://webintel-cloud.incpractical.workers.dev/api/jobs?limit=5" | python3 -m json.tool
```

#### `GET /api/artifacts/*key` — Download Screenshots & HTML Reports
```bash
# Download desktop PNG
curl -L "https://webintel-cloud.incpractical.workers.dev/api/artifacts/jobs/<jobId>/desktop.png" -o desktop.png

# View self-contained HTML report in browser
open "https://webintel-cloud.incpractical.workers.dev/api/artifacts/jobs/<jobId>/report.html"
```

#### `GET /api/health` — Binding & Health Status
```bash
curl -s https://webintel-cloud.incpractical.workers.dev/api/health | python3 -m json.tool
```

---

### 3. Remote MCP Server (Claude Desktop & AI Agents)

WebIntel Cloud implements the **Model Context Protocol (MCP)** via Streamable HTTP at `/mcp`. AI agents can directly invoke all tools over the cloud without running local browser instances.

#### Setup for Claude Desktop (`claude_desktop_config.json`)
```json
{
  "mcpServers": {
    "webintel-cloud": {
      "url": "https://webintel-cloud.incpractical.workers.dev/mcp",
      "type": "http"
    }
  }
}
```

#### Available Remote MCP Tools
- `webintel_ui_check`: Runs Desktop + Mobile screenshots, calculates layout/contrast/asset scores (0–100), measures Core Web Vitals, and uploads artifacts.
- `webintel_seo_audit`: Evaluates `<title>`, meta description, `<h1>`, canonical links, OpenGraph, structured data, and performance.
- `webintel_compare`: Pixel-by-pixel diff against another URL or prior baseline job ID.
- `webintel_get_job`: Fetches previous inspection brief and metrics from D1.
- `webintel_list_jobs`: Lists recent cloud inspection runs.

---

## 💻 Local / CI Engine (`@skillfullstack/webintel`)

For internal environments, localhost development, staging tests behind VPNs, and GitHub Actions CI pipelines.

### Installation & Setup

#### Requirements
- **Node.js** `>= 24.0.0` (LTS)
- **Playwright Chromium** binary

```bash
# Clone and build
git clone https://github.com/prasangaramanpokharel/Azuta.git
cd Azuta
npm install
npx playwright install chromium
npm run build

# Verify installation & system dependencies
node dist/cli/index.js doctor
```

---

### Using It via CLI (`webintel`)

```bash
# 1. Full-page capture with HTML, JSON, and Markdown reports
npx webintel capture https://example.com --report json,html,markdown

# 2. Responsive mobile capture (iphone-15, pixel-8, tablet, desktop, laptop)
npx webintel capture https://example.com --device iphone-15

# 3. Local dev server inspection (--allow-private required for localhost/RFC1918)
npx webintel capture http://localhost:3000 --allow-private --report json,html

# 4. Authenticated inspection with Bearer token from env variable
STAGING_TOKEN="ey..." npx webintel capture https://staging.example.com --bearer-env STAGING_TOKEN

# 5. Clean dynamic UI before capture (popups, animations, sticky headers)
npx webintel capture https://example.com \
  --dismiss "#cookie-banner" \
  --hide ".intercom-launcher" \
  --freeze-animations \
  --pause-media

# 6. Deep SEO, Accessibility, Console, Network & Core Web Vitals audit
npx webintel audit https://example.com --report json,html,markdown,sarif

# 7. One-call deterministic UI audit
npx webintel ui-check http://localhost:3000 --allow-private

# 8. Visual comparison & baseline management
npx webintel compare ./baseline.png ./current.png --diff-out ./diff.png --max-diff-percent 0.1 --min-ssim 0.98
npx webintel baseline approve home-desktop ./store/images/<jobId>/pages/index/desktop/full-page.png
npx webintel baseline list
```

---

### Using It in Your Project (TypeScript / Node.js)

```ts
import { createCaptureEngine } from "@skillfullstack/webintel";

const engine = createCaptureEngine({
  outputDir: "./store",
  browser: "chromium",
  headless: true,
  concurrency: 2,
});

try {
  const result = await engine.run({
    url: "https://example.com",
    viewport: "desktop",
    capture: { mode: "full-page", format: "png", generateOptimizedCopy: true },
    readiness: {
      strategy: "hybrid",
      waitForFonts: true,
      waitForImages: true,
      freezeAnimations: true,
    },
    domControls: {
      dismissSelectors: ["#cookie-banner"],
      maskSelectors: [".dynamic-clock"],
    },
    visual: {
      enabled: true,
      baselineKey: "example-home",
      maxDiffPercent: 0.05,
      failOnMismatch: false,
    },
    reporting: { formats: ["json", "html", "markdown"] },
  });

  console.log("Design Score:", result.inspection?.layout);
  console.log("Reports generated:", result.reports.map((r) => r.path));
} finally {
  await engine.close();
}
```

---

### Local Warm MCP Server

Register `webintel` in your local AI agent configuration (`mcp_config.json`, Cursor, Claude Code, or Antigravity):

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

Provides instant, warm single-call tools: `webintel_ui_check`, `webintel_ui_loop_step`, `webintel_interactive_test`, and `webintel_seo_audit`.

---

## 🤖 Ready-to-Copy AI Agent Prompts

Copy and paste these battle-tested prompts directly into your AI coding assistant (Google Antigravity, Claude Code, Cursor, Codex, etc.).

### Prompt 1: Cloud Inspection & Rapid Fix Loop
```markdown
Please inspect our public page using WebIntel Cloud:
URL: https://my-site.com
Run a check using curl:
curl -s -X POST https://webintel-cloud.incpractical.workers.dev/api/check \
  -H "content-type: application/json" \
  -d '{"url":"https://my-site.com","viewport":"responsive","fullPage":true}'

Read the JSON output:
1. Examine `design.designScore` and any issues in `design.issues` (overflow, contrast, tiny fonts, broken images).
2. Examine `seo.seoScore` and missing SEO landmarks.
3. Review `cwv` Core Web Vitals metrics.
4. Download or inspect the desktop and mobile screenshots from the `artifacts` URLs.
5. Provide a prioritized list of code fixes with exact CSS/HTML changes to bring the scores to 95+.
```

---

### Prompt 2: Deep UI/UX Polish with `/loop`
```markdown
Load the skill `.agent/skills/uiUx-work/SKILL.md` and execute a UI/UX improvement loop:
Target: http://localhost:3000/landing
1. Run `npx webintel ui-check http://localhost:3000/landing --allow-private` to establish the baseline.
2. Read the generated manifest in `store/metadata/<jobId>/manifest.json` and review the screenshots.
3. Audit layout hierarchy, component consistency (reuse existing shadcn primitives), icon discipline (only use icons that add semantic clarity), and typography.
4. Apply code edits to fix layout overflow, increase tap target size to >=44px, and fix contrast issues.
5. Re-run `npx webintel ui-check http://localhost:3000/landing --allow-private --compare-with <prevJobId>`.
6. Confirm `designScoreDelta` is positive and `diffPercent` reflects clean visual refinements.
```

---

### Prompt 3: End-to-End User Flow & Bearer Auth Testing
```markdown
Load the skill `.agent/skills/e2e-testing/SKILL.md`:
Target: https://staging.example.com/checkout
Authentication: Bearer token from STAGING_BEARER_TOKEN
1. Execute an interactive flow with webintel:
   - Step 1: Navigate to /checkout and wait for "[data-testid='cart-ready']"
   - Step 2: Fill "#customer-email" with "qa-user@example.com"
   - Step 3: Click "#submit-order"
   - Step 4: Verify confirmation banner "[data-testid='order-success']"
2. Ensure bearer token is scoped strictly to allowedAuthOrigins.
3. Assert zero console errors, zero uncaught page exceptions, and zero 4xx/5xx network requests.
4. Export reports in HTML and JUnit formats for CI reporting.
```

---

### Prompt 4: Technical SEO & Core Web Vitals Audit
```markdown
Load the skill `.agent/skills/seo-master/SKILL.md`:
Target: https://example.com/blog/getting-started
1. Run `npx webintel audit https://example.com/blog/getting-started --report json,html,sarif`.
2. Inspect:
   - Heading hierarchy: verify exactly one <h1> and no skipped levels (e.g. h1 -> h3).
   - Meta tags: <title> length between 25-60 chars, meta description 110-160 chars, canonical URL, OpenGraph tags.
   - Core Web Vitals: LCP < 2.5s, FCP < 1.8s, CLS < 0.1, TTFB < 200ms.
   - Image optimization: all <img> tags have non-empty alt attributes and explicit width/height.
3. Output a SARIF report and generate an actionable remediation plan.
```

---

### Prompt 5: Visual Regression CI Gate
```markdown
Run visual regression verification for our pull request:
1. Approve baseline if not already set:
   npx webintel baseline approve landing-desktop ./store/images/baseline/desktop.png
2. Run visual comparison against baseline:
   npx webintel capture https://staging.example.com \
     --freeze-animations \
     --pause-media \
     --dismiss "#cookie-accept" \
     --mask ".dynamic-ticker" \
     --report json,html,markdown
3. Diff against baseline with threshold maxDiffPercent=0.05 and minSsim=0.98.
4. If mismatch is detected, inspect `./store/diffs/<jobId>/diff.png` and report whether the diff represents an intended feature change or an unintended visual regression.
```

---

## 🛡️ Security & Zero-Trust SSRF Protection

Both Cloud and Local editions strictly enforce zero-trust security:

- **SSRF Blocklist**: Hard-blocks loopback (`127.0.0.1`, `localhost`, `::1`), RFC 1918 private subnets (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), link-local metadata endpoints (`169.254.169.254`), and IPv4-mapped IPv6 ranges.
- **DNS-over-HTTPS Preflight**: Resolves all hostnames against Cloudflare DoH (`1.1.1.1/dns-query`) prior to browser connection, eliminating DNS rebinding attacks.
- **Strict Route Interception**: Playwright routes check every redirected destination. If a public site redirects to an internal IP, the request is aborted immediately.
- **Secret Scrubbing**: Bearer tokens, API keys, and authorization headers are sanitized and masked as `[REDACTED_SECRET]` before saving to disk or R2.

*(Note: In the Local CLI edition, inspecting `localhost` or private networks requires the explicit `--allow-private` flag).*

---

## 📊 Scoring Matrix Explained

### Design Score (0–100)
- **Layout Overflow**: −20 (up to 4px) / −30 (>5px horizontal overflow causing side-scroll)
- **Broken Assets**: −15 per broken image or 404/500 asset (max −30)
- **Contrast**: −12 per WCAG AA text failure (< 4.5:1 ratio) (max −24)
- **Typography**: −8 per tiny font (< 12px) (max −16)
- **Tap Targets**: −5 per interactive element < 44×44px (max −10)
- **Runtime Stability**: −10 to −20 for console errors / page crashes

### SEO Score (0–100)
- **Meta Description**: −20 if missing or empty
- **Primary Heading**: −15 if missing `<h1>` or multiple `<h1>` tags
- **Canonical URL**: −10 if missing `<link rel="canonical">`
- **Title Tag**: −5 if shorter than 25 chars or longer than 60 chars
- **Document Language**: −10 if `<html lang>` is missing
- **OpenGraph Tags**: −5 each if `og:title` or `og:image` missing
- **Structured Data**: −5 if schema.org JSON-LD is absent

---

## 📁 Repository & Store Layout

```text
Azuta/
├── apps/
│   └── cloud/                        # Cloudflare Workers vinext edition
│       ├── app/                      # Next.js App Router (UI, /api/check, /mcp)
│       ├── components/               # WebIntelStudio interactive dark-mode UI
│       ├── lib/                      # Edge engine, security SSRF guard, PNG codec
│       ├── tests/                    # Vitest suites for Workers isolate & edge engine
│       ├── cloudflare.config.ts      # Cloudflare bindings (MYBROWSER, R2, D1, ASSETS)
│       └── README.md                 # Dedicated Cloudflare documentation
│
├── src/                              # Core @skillfullstack/webintel engine (Local/CI)
│   ├── capture/                      # Playwright automation, scrolling, screenshotting
│   ├── inspection/                   # DOM audit, SEO parser, a11y, telemetry
│   ├── visual/                       # Pixelmatch, SSIM.js, baseline management
│   ├── security/                     # CIDR checks, DoH resolution, secret scrubbing
│   ├── reporting/                    # JSON, HTML, Markdown, JUnit, SARIF formats
│   ├── mcp/                          # Local Stdio MCP server
│   └── cli/                          # Commander CLI commands
│
├── .agent/skills/                    # AI Agent skills handbook
│   ├── webintel-master/SKILL.md      # Master orchestrator & workflow router
│   ├── uiUx-work/SKILL.md            # UI/UX visual inspection & /loop workflow
│   ├── e2e-testing/SKILL.md          # End-to-end interactive journey testing
│   └── seo-master/SKILL.md           # Technical SEO audit & CWV analysis
│
├── store/                            # Local capture artifacts (created when running locally)
│   ├── images/<jobId>/pages/         # Screenshots per viewport and section
│   ├── diffs/<jobId>/                # Visual regression diff PNGs
│   ├── metadata/<jobId>/             # Manifest JSON files
│   └── reports/<jobId>/              # HTML, SARIF, Markdown, JUnit reports
│
├── AGENT.md                          # Comprehensive AI agent operational handbook
└── README.md                         # This file
```

---

## 📜 License

MIT © [incpractical](https://github.com/prasangaramanpokharel)
