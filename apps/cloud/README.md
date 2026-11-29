# WebIntel Cloud ☁️

> **Zero local setup.** A fully public, serverless UI + SEO inspection platform running on Cloudflare Workers — real headless Chromium, R2 artifact storage, D1 job history, and a Remote MCP endpoint. Anyone with a URL and a browser (or `curl`) can use it instantly.

**Live URL → https://webintel-cloud.incpractical.workers.dev**

---

## Table of Contents

- [What It Does](#what-it-does)
- [Architecture](#architecture)
- [Web UI](#web-ui)
- [REST API](#rest-api)
  - [POST /api/check](#post-apicheck)
  - [GET /api/jobs](#get-apijobs)
  - [GET /api/jobs/:id](#get-apijobsid)
  - [GET /api/artifacts/\*key](#get-apiartifactskey)
  - [GET /api/health](#get-apihealth)
- [Remote MCP Endpoint](#remote-mcp-endpoint)
  - [Connect via Claude Desktop](#connect-via-claude-desktop)
  - [Connect via any MCP Client](#connect-via-any-mcp-client)
  - [MCP Tools Reference](#mcp-tools-reference)
- [Quick cURL Examples](#quick-curl-examples)
- [Security — SSRF Protection](#security--ssrf-protection)
- [Rate Limiting](#rate-limiting)
- [Scores Explained](#scores-explained)
  - [Design Score (0–100)](#design-score-0100)
  - [SEO Score (0–100)](#seo-score-0100)
  - [Core Web Vitals](#core-web-vitals)
- [AI Prompt Integration](#ai-prompt-integration)
- [Local Development](#local-development)
- [Deploy Your Own Fork](#deploy-your-own-fork)
- [Project Structure](#project-structure)
- [Tech Stack](#tech-stack)

---

## What It Does

WebIntel Cloud inspects any public URL in a real headless Chromium browser (via **Cloudflare Browser Rendering**) and returns:

| Feature | Detail |
|---|---|
| 📸 **Screenshots** | Desktop (1440 px) + iPhone 15 (390 px) captures stored in R2 |
| 🎨 **Design Score** | 0–100 score: layout overflow, broken images, contrast, font sizes, tap targets |
| 🔍 **SEO Score** | 0–100 score: title, meta description, h1, canonical, OG tags, structured data |
| ⚡ **Core Web Vitals** | Real TTFB, FCP, LCP, CLS measured in Chromium |
| 🔁 **Visual Diff** | pixelmatch regression between two jobs or two URLs — highlights changed pixels |
| 🗂️ **Job History** | Every run saved to D1 (SQLite) + R2 (screenshots, HTML report, JSON manifest) |
| 🤖 **MCP Endpoint** | Remote Streamable-HTTP MCP server so any AI agent (Claude, Cursor, etc.) can call it directly |
| 🛡️ **SSRF Protection** | Hard-blocks all RFC 1918 / loopback / metadata IPs; DoH preflight on all hostnames |

---

## Architecture

```
Browser / AI Agent / curl
        │
        ▼
┌───────────────────────────────┐
│  Cloudflare Workers (vinext)  │  ← Next.js App Router on Workers
│                               │
│  /            → Web UI (RSC)  │
│  /api/check   → Edge Engine   │
│  /api/jobs    → D1 Query      │
│  /api/artifacts → R2 Stream   │
│  /api/health  → Binding check │
│  /mcp         → MCP Server    │
│                               │
│  ┌──────────────────────────┐ │
│  │  Edge Engine             │ │
│  │  SSRF guard → Playwright │ │
│  │  → DOM audit → pixelmatch│ │
│  │  → R2 upload → D1 insert │ │
│  └──────────────────────────┘ │
└───────────────────────────────┘
        │                │
        ▼                ▼
  R2 (webintel-store)  D1 (webintel-db)
  PNG, HTML, JSON      jobs + rate_limits
```

**Bindings:**

| Binding | Resource | Purpose |
|---|---|---|
| `MYBROWSER` | Cloudflare Browser Rendering | Headless Chromium |
| `ARTIFACTS_R2` | R2 Bucket `webintel-store` | Screenshot / report storage |
| `DB` | D1 Database `webintel-db` | Job history + rate limits |
| `ASSETS` | Static assets | Next.js client JS/CSS |

---

## Web UI

Open **https://webintel-cloud.incpractical.workers.dev** in any browser.

1. Paste any public `https://` URL
2. Choose **viewport** (`responsive` / `desktop` / `iphone-15`) and **mode** (`ui` / `seo` / `compare`)
3. Click **Run Inspection** — results appear within ~8 seconds
4. See the **Design Score**, **SEO Score**, **Core Web Vitals**, full issues list, and screenshot gallery
5. Click any job in the **Recent Jobs** table to load its full brief
6. Copy the **AI Prompt** at the bottom to paste into Claude, ChatGPT, or any AI assistant for instant fix guidance

---

## REST API

All endpoints are `Content-Type: application/json` and require no authentication (they are publicly accessible with rate limiting).

### POST /api/check

Run a full inspection on any public URL.

**Request body:**

```json
{
  "url": "https://your-site.com",
  "viewport": "responsive",
  "mode": "ui",
  "fullPage": true,
  "waitUntil": "networkidle",
  "baselineJobId": null,
  "compareUrl": null,
  "authToken": null
}
```

| Field | Type | Default | Description |
|---|---|---|---|
| `url` | `string` | **required** | Public `https://` URL to inspect |
| `viewport` | `"responsive" \| "desktop" \| "iphone-15"` | `"responsive"` | `responsive` captures both desktop + mobile |
| `mode` | `"ui" \| "seo" \| "compare"` | `"ui"` | `compare` enables pixelmatch diff |
| `fullPage` | `boolean` | `true` | Full-page scroll capture |
| `waitUntil` | `"load" \| "networkidle" \| "domcontentloaded"` | `"networkidle"` | Playwright navigation wait condition |
| `baselineJobId` | `string \| null` | `null` | Prior job ID to diff against |
| `compareUrl` | `string \| null` | `null` | Second URL to visually diff against |
| `authToken` | `string \| null` | `null` | Bearer token (scoped strictly to target origin) |

**Success response `200`:**

```json
{
  "ok": true,
  "brief": {
    "jobId": "job-1795938715576-c402f809",
    "url": "https://example.com/",
    "finalUrl": "https://example.com/",
    "mode": "ui",
    "viewport": "desktop",
    "status": "success",
    "httpStatus": 200,
    "durationMs": 5784,
    "createdAt": "2026-11-29T07:52:01.360Z",
    "design": {
      "designScore": 100,
      "overflowPx": 0,
      "brokenImages": 0,
      "missingAlt": 0,
      "contrastFailures": 0,
      "headingGaps": 0,
      "tinyFonts": 0,
      "smallTapTargets": 0,
      "consoleErrors": 0,
      "failedRequests": 0,
      "passedChecks": ["Zero horizontal layout overflow", "..."],
      "issues": []
    },
    "seo": {
      "seoScore": 59,
      "title": "Example Domain",
      "titleLength": 14,
      "metaDescription": null,
      "canonicalUrl": null,
      "h1Count": 0,
      "lang": "en",
      "ogTitle": null,
      "ogImage": null,
      "structuredDataCount": 0,
      "issues": [{ "id": "seo-description", "severity": "medium", "fixHint": "..." }]
    },
    "cwv": {
      "ttfbMs": 248,
      "fcpMs": 288,
      "lcpMs": 528,
      "cls": 0,
      "domReadyMs": 511
    },
    "artifacts": {
      "desktopPngKey": "jobs/job-.../desktop.png",
      "mobilePngKey": "jobs/job-.../mobile.png",
      "reportKey": "jobs/job-.../report.html",
      "manifestKey": "jobs/job-.../manifest.json",
      "desktopUrl": "https://webintel-cloud.incpractical.workers.dev/api/artifacts/jobs/job-.../desktop.png",
      "reportUrl": "https://webintel-cloud.incpractical.workers.dev/api/artifacts/jobs/job-.../report.html"
    },
    "topIssues": [{ "id": "seo-description", "severity": "medium", "title": "...", "fixHint": "..." }],
    "aiPromptHint": "WebIntel Cloud Audit (...) Design Score: 100/100 | SEO Score: 59/100 ..."
  }
}
```

**Error responses:**

| Status | Reason |
|---|---|
| `400` | Invalid URL, SSRF-blocked private IP, malformed JSON |
| `429` | Rate limit exceeded (10 requests / 60s per IP) |
| `500` | Chromium launch or capture failure |

---

### GET /api/jobs

List the most recent inspection jobs from D1.

**Query params:**

| Param | Default | Description |
|---|---|---|
| `limit` | `10` | Number of jobs to return (max 50) |

**Response:**

```json
{
  "ok": true,
  "jobs": [
    {
      "id": "job-1795938715576-c402f809",
      "url": "https://example.com/",
      "status": "success",
      "mode": "ui",
      "designScore": 100,
      "overflowPx": 0,
      "brokenImages": 0,
      "consoleErrors": 0,
      "httpStatus": 200,
      "durationMs": 5784,
      "createdAt": "2026-11-29T07:52:01.360Z"
    }
  ]
}
```

---

### GET /api/jobs/:id

Fetch the full brief for a single job.

```
GET /api/jobs/job-1795938715576-c402f809
```

Returns the same `brief` object as `POST /api/check`.

---

### GET /api/artifacts/\*key

Stream any R2 artifact by its key path. Keys are returned in `artifacts` from `/api/check`.

```
GET /api/artifacts/jobs/job-1795938715576-c402f809/desktop.png
GET /api/artifacts/jobs/job-1795938715576-c402f809/mobile.png
GET /api/artifacts/jobs/job-1795938715576-c402f809/report.html
GET /api/artifacts/jobs/job-1795938715576-c402f809/manifest.json
GET /api/artifacts/jobs/job-1795938715576-c402f809/diff.png
```

Returns the raw binary with the correct `Content-Type` and `Cache-Control: public, max-age=3600`.

---

### GET /api/health

Quick liveness + binding check.

```json
{
  "ok": true,
  "service": "webintel-cloud",
  "bindings": { "browser": true, "r2": true, "d1": true },
  "mcpEndpoint": "/mcp",
  "timestamp": "2026-11-29T07:51:42.614Z"
}
```

---

## Remote MCP Endpoint

WebIntel Cloud exposes a **Remote Streamable-HTTP MCP server** at `/mcp`. Any MCP-compatible AI client can connect to it without installing anything locally — no Python, no Node, no Docker.

### Connect via Claude Desktop

Add this to your `claude_desktop_config.json`:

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

After restarting Claude Desktop, all 5 tools will appear in Claude's tool list automatically.

### Connect via any MCP Client

The endpoint follows the **MCP Streamable HTTP transport** specification. POST JSON-RPC 2.0 payloads with:

```
POST https://webintel-cloud.incpractical.workers.dev/mcp
Content-Type: application/json
Accept: application/json, text/event-stream
```

Initialize session:
```json
{ "jsonrpc": "2.0", "id": 0, "method": "initialize", "params": { "protocolVersion": "2024-11-05", "clientInfo": { "name": "my-client", "version": "1.0" }, "capabilities": {} } }
```

List tools:
```json
{ "jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {} }
```

Call a tool:
```json
{
  "jsonrpc": "2.0",
  "id": 2,
  "method": "tools/call",
  "params": {
    "name": "webintel_ui_check",
    "arguments": { "url": "https://your-site.com", "viewport": "responsive" }
  }
}
```

---

### MCP Tools Reference

#### `webintel_ui_check`

Inspect any public URL for UI / visual quality issues.

```json
{
  "url": "https://your-site.com",
  "viewport": "responsive",
  "fullPage": true,
  "baselineJobId": "job-...",
  "authToken": "Bearer eyJ..."
}
```

Returns: `designScore`, `seoScore`, `cwv`, `topIssues`, artifact URLs (desktop PNG, mobile PNG, HTML report), and an `aiPromptHint` ready to paste into any AI chat.

---

#### `webintel_seo_audit`

SEO-focused audit: title, meta description, h1, canonical, OG tags, structured data, and real Web Vitals.

```json
{ "url": "https://your-site.com" }
```

Returns: `seoScore`, all SEO fields, full issues list with `severity` + `fixHint`.

---

#### `webintel_compare`

Visual regression — pixelmatch diff between two URLs or against a stored baseline job.

```json
{
  "url": "https://staging.your-site.com",
  "compareUrl": "https://production.your-site.com",
  "viewport": "desktop"
}
```

or against a stored baseline:

```json
{
  "url": "https://your-site.com",
  "baselineJobId": "job-1795938715576-c402f809",
  "viewport": "desktop"
}
```

Returns: `mismatchPercent`, `mismatchPixels`, `diffUrl` (R2-hosted diff PNG with changed pixels highlighted in red).

---

#### `webintel_get_job`

Fetch a previously stored inspection brief from D1 by job ID.

```json
{ "jobId": "job-1795938715576-c402f809" }
```

---

#### `webintel_list_jobs`

List recent cloud inspection jobs.

```json
{ "limit": 10 }
```

---

## Quick cURL Examples

**Run a full inspection:**
```bash
curl -s -X POST https://webintel-cloud.incpractical.workers.dev/api/check \
  -H "content-type: application/json" \
  -d '{"url":"https://your-site.com","viewport":"responsive","fullPage":true}' \
  | python3 -m json.tool
```

**SEO audit only:**
```bash
curl -s -X POST https://webintel-cloud.incpractical.workers.dev/api/check \
  -H "content-type: application/json" \
  -d '{"url":"https://your-site.com","mode":"seo"}' \
  | python3 -m json.tool
```

**Visual diff — compare staging vs production:**
```bash
curl -s -X POST https://webintel-cloud.incpractical.workers.dev/api/check \
  -H "content-type: application/json" \
  -d '{
    "url":"https://staging.your-site.com",
    "compareUrl":"https://your-site.com",
    "mode":"compare",
    "viewport":"desktop"
  }' | python3 -m json.tool
```

**Compare against a previous baseline job:**
```bash
# Step 1: run baseline, grab jobId
BASELINE=$(curl -s -X POST https://webintel-cloud.incpractical.workers.dev/api/check \
  -H "content-type: application/json" \
  -d '{"url":"https://your-site.com","viewport":"desktop"}' \
  | python3 -c "import sys,json; print(json.load(sys.stdin)['brief']['jobId'])")

echo "Baseline job: $BASELINE"

# Step 2: run again later and diff
curl -s -X POST https://webintel-cloud.incpractical.workers.dev/api/check \
  -H "content-type: application/json" \
  -d "{\"url\":\"https://your-site.com\",\"mode\":\"compare\",\"baselineJobId\":\"$BASELINE\"}" \
  | python3 -m json.tool
```

**List recent jobs:**
```bash
curl -s "https://webintel-cloud.incpractical.workers.dev/api/jobs?limit=5" \
  | python3 -m json.tool
```

**Download desktop screenshot:**
```bash
# Replace JOB_ID with the id from /api/jobs
curl -L "https://webintel-cloud.incpractical.workers.dev/api/artifacts/jobs/JOB_ID/desktop.png" \
  -o screenshot.png && open screenshot.png
```

**Open HTML report in browser:**
```bash
open "https://webintel-cloud.incpractical.workers.dev/api/artifacts/jobs/JOB_ID/report.html"
```

**MCP tools/list:**
```bash
curl -s -X POST https://webintel-cloud.incpractical.workers.dev/mcp \
  -H "content-type: application/json" \
  -H "accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}' \
  | python3 -m json.tool
```

---

## Security — SSRF Protection

All URLs are validated against a strict allowlist **before** the browser ever makes a connection:

| Blocked | Example |
|---|---|
| Loopback | `127.0.0.1`, `::1`, `localhost` |
| RFC 1918 private | `10.x`, `172.16–31.x`, `192.168.x` |
| Link-local | `169.254.x.x` (AWS/GCP metadata) |
| IPv4-mapped IPv6 | `::ffff:10.0.0.1` |
| Non-HTTP(S) | `file://`, `ftp://`, `javascript:` |

Additionally, all hostnames are pre-resolved via **DNS-over-HTTPS** (Cloudflare `1.1.1.1/dns-query`) before the browser launch, so DNS rebinding attacks (where DNS resolves to a public IP at check-time but switches to private at connection-time) are blocked.

Bearer tokens and API keys in URLs / response bodies are **automatically redacted** in all stored artifacts.

---

## Rate Limiting

- **10 requests per 60-second window per client IP**
- Enforced server-side via D1 `rate_limits` table (sliding window)
- Returns `HTTP 429` with `{"ok":false,"error":"Rate limit exceeded"}` when exceeded
- Resets automatically — no manual unlock needed

---

## Scores Explained

### Design Score (0–100)

Starts at 100, points deducted for each issue found:

| Check | Deduction |
|---|---|
| Horizontal layout overflow | −20 (up to 4px) / −30 (5px+) |
| Broken / failed images | −15 per image (max −30) |
| Missing alt text | −10 per image (max −20) |
| WCAG AA contrast failures | −12 per element (max −24) |
| Font too small (< 12 px) | −8 per element (max −16) |
| Tap target too small (< 44 px) | −5 per target (max −10) |
| Skipped heading levels (h1→h3) | −8 |
| Console errors | −10 (1–2) / −20 (3+) |
| Failed network requests | −8 (1–2) / −15 (3+) |

### SEO Score (0–100)

Starts at 100, points deducted:

| Check | Deduction |
|---|---|
| Missing meta description | −20 |
| Missing `<h1>` | −15 |
| Missing canonical | −10 |
| Short title (< 25 chars) or long (> 60 chars) | −5 |
| Missing `lang` attribute | −10 |
| Missing OG title / image | −5 each |
| Missing structured data | −5 |
| Poor CWV (LCP > 2.5s, CLS > 0.1) | −5 each |
| Missing viewport meta | −10 |

### Core Web Vitals

Measured inside real Chromium at page-load time using the `PerformanceObserver` / `Navigation Timing` API:

| Metric | Good | Needs Improvement | Poor |
|---|---|---|---|
| **TTFB** | < 200ms | 200–600ms | > 600ms |
| **FCP** | < 1.8s | 1.8–3s | > 3s |
| **LCP** | < 2.5s | 2.5–4s | > 4s |
| **CLS** | < 0.1 | 0.1–0.25 | > 0.25 |

---

## AI Prompt Integration

Every inspection response includes an `aiPromptHint` field — a one-shot prompt you can paste directly into any AI assistant:

```
WebIntel Cloud Audit (https://example.com/)
Design Score: 100/100 | SEO Score: 59/100 | Overflow: 0px | Broken Images: 0 | Console Errors: 0
Top issues to fix next:
- [MEDIUM] Missing meta description: Provide a clear 110-160 character meta description summarizing page value.
- [MEDIUM] Missing <h1> heading: Use a single descriptive <h1> for the primary page headline.
- [LOW] Suboptimal <title> length (14 chars): Target 25-60 characters so search snippets do not truncate.
- [LOW] Missing canonical link: Add <link rel="canonical" href="https://..."> to prevent duplicate indexing.
```

Or use the **MCP endpoint** directly — connect Claude Desktop or any MCP-compatible agent and ask:

> *"Run a full UI and SEO audit on https://my-site.com, then give me a prioritized fix plan with code snippets."*

The agent will call `webintel_ui_check` automatically and return structured results with screenshots, scores, and actionable issue descriptions.

---

## Local Development

### Prerequisites

- Node.js 20+
- `npx cf auth login` (Cloudflare account with Browser Rendering enabled)

### Setup

```bash
# From the repo root
cd apps/cloud
npm install

# Type check
npm run typecheck

# Unit + integration tests
npm test

# Local dev server (Workers runtime via cf dev)
npx cf dev
```

The local dev server starts on `http://localhost:5173` with all bindings available via the `cf` local emulator.

> **Note:** `MYBROWSER` (Browser Rendering) requires a Cloudflare account with Browser Rendering enabled. The local emulator connects to the real Cloudflare Browser Rendering API, so an internet connection is required for screenshot captures during local development.

### Running Tests

```bash
npm test
# 3 test files, 9 tests — all pure JS, no network required

# With coverage
npm test -- --coverage
```

**Test files:**

| File | What it covers |
|---|---|
| `tests/security.test.ts` | SSRF guard, IP blocking, DNS rebinding, rate limiter, secrets scrubbing |
| `tests/png-diff-and-audit.test.ts` | PNG encode/decode (pure Workers-compatible), pixelmatch diff, audit scoring |
| `tests/mcp-and-edge-engine.test.ts` | Full edge engine with in-memory R2+D1 mocks, Streamable HTTP MCP tools/list |

---

## Deploy Your Own Fork

### 1. Clone & install

```bash
git clone https://github.com/prasangaramanpokharel/Azuta.git
cd Azuta/apps/cloud
npm install
```

### 2. Create Cloudflare resources

```bash
# Log in
npx cf auth login

# Create R2 bucket
npx cf r2 bucket create webintel-store

# Create D1 database (save the UUID it prints)
npx cf d1 create webintel-db
```

### 3. Update cloudflare.config.ts

Open [`cloudflare.config.ts`](./cloudflare.config.ts) and replace the `d1` binding ID with your database UUID:

```ts
bindings.d1({ id: "YOUR-D1-UUID-HERE", name: "webintel-db" })
```

### 4. Build & deploy

```bash
npx cf deploy
```

Your Worker will be live at `https://<your-worker-name>.<your-subdomain>.workers.dev` within ~20 seconds.

### 5. Add to Claude Desktop

```json
{
  "mcpServers": {
    "webintel-cloud": {
      "url": "https://<your-worker>.<subdomain>.workers.dev/mcp",
      "type": "http"
    }
  }
}
```

---

## Project Structure

```
apps/cloud/
├── app/
│   ├── layout.tsx              # Root RSC layout
│   ├── page.tsx                # Home page — RSC with D1 job list
│   ├── globals.css             # Dark-theme global styles
│   └── api/
│       ├── check/route.ts      # POST /api/check — rate limit → SSRF → edge engine
│       ├── jobs/
│       │   ├── route.ts        # GET /api/jobs — D1 list
│       │   └── [id]/route.ts   # GET /api/jobs/:id — D1 single job
│       ├── artifacts/
│       │   └── [...key]/route.ts  # GET /api/artifacts/* — R2 streaming
│       ├── health/route.ts     # GET /api/health
│       └── mcp/route.ts        # GET/POST/DELETE /mcp — MCP dispatch
│
├── components/
│   └── WebIntelStudio.tsx      # Dark-themed client UI (form, scorecard, gallery)
│
├── lib/
│   ├── types.ts                # Zod schemas and TypeScript types
│   ├── security.ts             # SSRF guard, IP blocking, DoH preflight, rate limiter
│   ├── edge-engine.ts          # Core: Playwright launch → audit → R2+D1 persist
│   ├── audit-script.ts         # DOM audit script injected into browser page
│   ├── png-diff.ts             # Workers-native PNG codec (DecompressionStream) + pixelmatch
│   ├── report-html.ts          # Dark-theme HTML report renderer
│   ├── storage.ts              # R2 upload helpers + D1 schema + job CRUD
│   └── mcp-server.ts           # McpServer with 5 tools, Streamable HTTP transport
│
├── tests/
│   ├── security.test.ts
│   ├── png-diff-and-audit.test.ts
│   └── mcp-and-edge-engine.test.ts
│
├── cloudflare.config.ts        # cf/config: bindings, accountId, observability
├── package.json
├── tsconfig.json
└── README.md
```

---

## Tech Stack

| Layer | Technology |
|---|---|
| Runtime | Cloudflare Workers (isolate) |
| Framework | [vinext](https://github.com/nicholasgasior/vinext) — Next.js App Router on Workers |
| Browser | `@cloudflare/playwright` — Playwright API over Cloudflare Browser Rendering |
| Storage | Cloudflare R2 (screenshots, reports) + D1 (jobs, rate limits) |
| PNG codec | `DecompressionStream` / `CompressionStream` (Web Streams, Workers-native) |
| Pixel diff | `pixelmatch@8` — pure JS, no native deps |
| MCP | `@modelcontextprotocol/sdk` — `WebStandardStreamableHTTPServerTransport` |
| Validation | `zod` v4 |
| Config | `@cloudflare/config` (`cf/config`) |
| Tests | `vitest` |
| Deploy | `npx cf deploy` |

> **Why no `sharp` / `pngjs`?** Both depend on Node's `zlib.Inflate` via `util.inherits`, which cannot run inside Workers isolates (native classes can't be called with `.call()`). We use `DecompressionStream("deflate")` / `CompressionStream("deflate")` from the Web Streams API instead — zero native deps, full Workers compatibility.

---

## License

MIT © [incpractical](https://github.com/prasangaramanpokharel)
