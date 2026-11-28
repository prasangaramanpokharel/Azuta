# Website Intelligence & Visual Automation Engine — Architecture

## 1. Repository & Environment Baseline

Inspected workspace: `/Users/prasangaramanpokharel/projects/Azuta`

| Item | Observed State |
| --- | --- |
| Workspace contents | Empty directory (no `package.json`, source files, or `.git` repository) |
| Node.js | `v24.22.0` (LTS) |
| npm | `11.19.1` |
| Git | `2.50.1` |
| Playwright browser cache | `~/Library/Caches/ms-playwright` exists with `.links` only; browser binaries need `npx playwright install chromium` during Phase 2 |

### Verified Target Dependency Versions (npm)

| Role | Package | Verified Version | Notes |
| --- | --- | --- | --- |
| Language & compiler | `typescript` | `7.0.2` | Strict mode, ESM (`NodeNext`) |
| Types | `@types/node` | `26.6.11` | Node 24 APIs |
| TS runner | `tsx` | `4.23.15` | Dev / scripts |
| Browser automation | `playwright` | `1.65.1` | Chromium primary; Firefox & WebKit optional |
| Image processing | `sharp` | `0.35.5` | Decode, metadata, format conversion, tiling |
| Pixel diff | `pixelmatch` | `8.0.0` | ESM-only; exact pixel diffs |
| Structural similarity | `ssim.js` | `3.5.0` | SSIM scoring alongside pixelmatch |
| Schema validation | `zod` | `4.6.7` | Runtime config & manifest validation |
| Logging | `pino` | `10.4.0` | Structured JSON logs |
| Testing | `vitest` | `5.1.2` | Unit, integration, browser & visual tests |
| CLI | `commander` | `15.1.0` | `webintel` CLI entrypoint |

---

## 2. Core Design Principles

1. **Deterministic browser automation first, AI-assisted analysis second.** Pass/fail assertions, pixel diffs, SSIM, image integrity, and readiness checks are purely deterministic. Optional multimodal AI adapters only explain or summarize measured discrepancies.
2. **Strict layered modularity (DAG dependency graph).** No circular dependencies, no global mutable browser singletons, no silent exception swallowing.
3. **Zero trust for URLs and page content.** Every URL, DNS resolution, redirect hop, and subresource request is validated before and during navigation.
4. **Reproducibility by default.** Every artifact manifest captures exact runtime versions, viewport, DPR, locale, timezone, color scheme, reduced motion, font readiness, and redirect chain.
5. **Failure transparency.** Partial captures, truncated tall pages, failed subresources, and timeouts are explicitly surfaced in diagnostics and job status (`SUCCESS | PARTIAL | FAILED | CANCELLED`).

---

## 3. Layered Architecture & Dependency Rules

```
+-------------------------------------------------------------------+
| Presentation & Entrypoints:  cli/  |  Public API (src/index.ts)   |
+-------------------------------------------------------------------+
| Orchestration:               core/ (engine, job-manager, config,  |
|                              lifecycle, retry)                    |
+-------------------------------------------------------------------+
| Security Guard:              security/ (url, dns-ip, redirect,    |
|                              path-safety, redaction)              |
+-------------------------------------------------------------------+
| Automation Pipeline:                                              |
|   browser/ (launcher, context, page, devices, engines)            |
|   navigation/ (navigate, redirects, readiness)                    |
|   scroll/ (lazy-load, stabilization)                              |
|   capture/ (full-page, tiled, viewport, element, sections,        |
|             responsive, interactive)                              |
|   inspection/ (dom, accessibility, metadata, resources)           |
|   monitoring/ (console, network, performance)                     |
+-------------------------------------------------------------------+
| Post-Processing & Artifacts:                                      |
|   processing/ (images, optimization, validation)                  |
|   visual/ (compare, metrics, diff, masks)                         |
|   storage/ (filesystem, naming, manifest)                         |
|   reporting/ (json, html, summary)                                |
+-------------------------------------------------------------------+
| Shared Foundation:           contracts/ (types, schemas, errors,  |
|                              logger)                              |
+-------------------------------------------------------------------+
```

### Dependency Rules
- `contracts/` imports only `zod` and `pino` (zero internal dependencies).
- `security/` depends only on `contracts/` and Node built-ins (`node:dns`, `node:net`, `node:path`).
- `browser/` depends on `contracts/` and `playwright`; it never imports `capture/`, `storage/`, or `reporting/`.
- `navigation/`, `scroll/`, `capture/`, `inspection/`, `monitoring/` depend on `contracts/`, `security/`, and typed Playwright `Page`/`BrowserContext` abstractions.
- `processing/` and `visual/` depend only on `contracts/`, `sharp`, `pixelmatch`, and `ssim.js` (no Playwright dependency).
- `storage/` and `reporting/` depend on `contracts/` and `security/` (path traversal & secret redaction).
- `core/` wires all layers together without leaking Playwright internals into `reporting/` or `visual/`.

---

## 4. Module Specification (12 Core Domains + Security & Core)

| Module | Directory | Primary Responsibilities |
| --- | --- | --- |
| **Contracts & Errors** | `src/contracts/` | Zod schemas, TypeScript types, structured `WebIntelError` hierarchy (`VALIDATION_ERROR`, `SECURITY_BLOCKED`, `NAVIGATION_TIMEOUT`, `READINESS_FAILED`, `CAPTURE_INVALID`, `BROWSER_CRASHED`, `CANCELLED`) |
| **Core Orchestration** | `src/core/` | `WebsiteCapture` / `createCaptureEngine`, `JobManager`, concurrency semaphore, selective retry policy, abort/cancellation, progress events |
| **Security** | `src/security/` | Protocol restriction (`http`/`https`), private/loopback/link-local/metadata IP blocking, DNS validation & rebinding guard, redirect hop validation, explicit allowlist, path-traversal guard, header/cookie redaction |
| **Browser** | `src/browser/` | Engine registry (`chromium`, `firefox`, `webkit`), browser launch/shutdown, isolated `BrowserContext` per job, device/viewport/DPR/locale/timezone/color-scheme/reduced-motion config, crash listener & forced cleanup |
| **Viewport** | `src/browser/devices.ts` | Preset device profiles (desktop, tablet, mobile e.g. `iphone-15`) and custom dimension normalization |
| **Navigation** | `src/navigation/` | Safe navigation with route-level redirect interception, redirect chain recording, HTTP status capture |
| **Readiness** | `src/navigation/readiness.ts` | Strategies: `domcontentloaded`, `load`, `networkidle`, `selector-visible`, `custom-condition`, `hybrid` (DOM + network quiet window + `document.fonts.ready` + `img.decode()`). Every wait emits `{ strategy, satisfied, elapsedMs, timedOut, details }` |
| **Scroll** | `src/scroll/` | Incremental scroll loop, height-delta detection, MutationObserver/network quiet check, max-iteration & total-timeout bounds, scroll-back-to-top reset |
| **Capture** | `src/capture/` | Full-page (native + tiled stitch fallback for tall pages), viewport, CSS selector/DOM element, section list, responsive multi-viewport matrix, interactive action sequence (click/hover/scroll/type + capture per state) |
| **Inspection** | `src/inspection/` | Title, canonical URL, meta tags, viewport meta, document & scroll dimensions, headings hierarchy, links, image loading audit, accessibility snapshot; excludes password/secret input values |
| **Monitoring** | `src/monitoring/` | **Console**: errors, warnings, pageerror exceptions. **Network**: failed requests, 4xx/5xx responses, timing, resource types, redirects. **Performance**: Navigation/Resource Timing, measurable CWV (LCP, CLS, INP/FCP where observable) |
| **Processing** | `src/processing/` | Sharp-based decode verification, format/dimension/bytes verification, blank/uniform-region variance check, truncation detection, PNG/JPEG/WebP output + optional optimized copy |
| **Visual** | `src/visual/` | Dimension alignment check, mask/ignore-region rasterization, `pixelmatch` diff count & percentage, `ssim.js` score, diff PNG generation, bounding-box diff regions |
| **Storage** | `src/storage/` | Deterministic directory layout (`store/images`, `store/metadata`, `store/reports`, `store/videos`), sanitized filenames, atomic manifest JSON writes |
| **Reporting** | `src/reporting/` | Structured JSON report, self-contained HTML report with screenshot gallery, diagnostics summary, visual comparison diff viewer, measured vs unavailable field labeling |
| **CLI** | `src/cli/` | `webintel capture`, `webintel compare`, `webintel report` built with `commander` |

---

## 5. End-to-End Execution Pipeline

```
Config + URL
  │
  ▼
[1. Zod Validation] ──(invalid)──▶ FAILED (VALIDATION_ERROR)
  │
  ▼
[2. Security Preflight] ──(blocked IP/proto)──▶ FAILED (SECURITY_BLOCKED)
  │  (resolve DNS, check IPv4/IPv6 ranges, allowlist)
  ▼
[3. Context Allocation] ──(acquire concurrency slot, isolated BrowserContext)
  │  (attach console, pageerror, network & security route interceptors)
  ▼
[4. Safe Navigation] ──(validate every redirect hop & subresource IP)
  │
  ▼
[5. Readiness Engine] ──(DOM + selector/custom + network quiet + fonts + images)
  │
  ▼
[6. Scroll & Lazy-Load Engine] (if full-page / sections)
  │  (record initial height -> scroll steps -> wait resources -> stabilize -> reset)
  ▼
[7. Capture Strategy]
  │  (full-page native OR tiled Sharp stitch; viewport; element; sections; responsive; interactive)
  ▼
[8. Image Validation & Processing]
  │  (decode, dimensions, size, blank-region check, format encoding)
  ▼
[9. Inspection & Monitoring Snapshot]
  │  (DOM/a11y/resources + console/network/perf summaries, secrets stripped)
  ▼
[10. Storage & Manifest + Optional Visual Compare + Optional Report]
  │
  ▼
[11. Guaranteed Context Cleanup & Slot Release]
  │
  ▼
JobResult (SUCCESS | PARTIAL | FAILED | CANCELLED)
```

---

## 6. Security Architecture

Because the engine accepts untrusted URLs and renders untrusted web pages:

1. **URL & Protocol Policy**: Only `http:` and `https:` are permitted. `file:`, `javascript:`, `data:`, `ftp:`, `chrome:`, and custom schemes are rejected at validation and route interception.
2. **SSRF & DNS Rebinding Defense**:
   - Pre-flight DNS lookup resolves all A/AAAA records and rejects loopback (`127.0.0.0/8`, `::1`), RFC1918 private (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), link-local/cloud metadata (`169.254.0.0/16`, `fe80::/10`, `fd00:ec2::254`), CGNAT (`100.64.0.0/10`), multicast, and IPv6 ULA (`fc00::/7`).
   - A Playwright `context.route("**/*", ...)` guard inspects every main-frame redirect and subresource URL before the browser fetches it, re-checking hostname/IP rules so HTTP 30x redirects or malicious `<img src="http://169.254.169.254/...">` subrequests cannot pivot into internal networks.
   - An explicit `security.allowlist` (e.g., `["localhost", "127.0.0.1"]`) enables safe testing against local fixture servers and internal dev environments.
3. **Context Isolation & Secret Hygiene**:
   - Every job uses a fresh `browser.newContext(...)` and closes it in a `finally` block.
   - Request/response logs strip `Authorization`, `Cookie`, `Set-Cookie`, `X-API-Key`, and token-like headers before writing manifests or reports.
   - DOM inspection excludes `<input type="password">` values and form field values.
4. **Filesystem & Resource Bounds**:
   - Playwright `acceptDownloads: false` by default.
   - Output paths are canonicalized with `path.resolve` and verified to stay within the configured base directory (preventing `../` traversal).
   - Hard caps on navigation timeout, total job timeout, max redirect hops, max scroll iterations, max capture height/pixels, and concurrent browser contexts.

---

## 7. Accuracy & Reproducibility Controls

1. **Hybrid Readiness**: `hybrid` runs in bounded phases: navigation response -> DOM state -> optional selector/custom predicate -> short network quiet window (ignoring long-lived WebSockets/SSE/configured analytics domains) -> `document.fonts.ready` -> visible image `.complete && .decode()`.
2. **Tiled Full-Page Fallback**: Chromium can fail or clip native `page.screenshot({ fullPage: true })` on very tall pages (e.g., >16,384 px depending on GPU/tile limits). When `scrollHeight` exceeds a configurable threshold (`maxNativeHeightPx`), the engine switches to deterministic viewport-tiled scrolling + `sharp` vertical compositing, temporarily neutralizing `position: fixed`/`sticky` elements after the first tile (if configured) to prevent repeated headers, and records `captureStrategy: "native" | "tiled"` plus any truncation warning.
3. **Image Integrity Gate**: Every captured buffer is passed through `sharp(buf).metadata()` and pixel statistics (`sharp(buf).stats()`) to assert:
   - Non-zero byte size and valid format header (`png`/`jpeg`/`webp`)
   - Exact expected width and non-zero height
   - Non-blank frame (channel standard deviation > threshold, preventing silent white/black frames)
4. **Visual Regression**:
   - Fails fast on dimension mismatch unless resize/pad mode is explicitly enabled.
   - Supports rectangular ignore masks (e.g. dynamic timestamps/ads) applied identically to baseline and current buffers before `pixelmatch` and `ssim.js` calculation.
   - Outputs `diffCount`, `diffPercent`, `ssim`, `passed`, bounding boxes of changed regions, and a highlighted diff PNG.

---

## 8. Repository Layout (Target)

```
Azuta/
├── docs/
│   ├── ARCHITECTURE.md
│   └── ROADMAP.md
├── src/
│   ├── contracts/
│   ├── core/
│   ├── security/
│   ├── browser/
│   ├── navigation/
│   ├── scroll/
│   ├── capture/
│   ├── inspection/
│   ├── monitoring/
│   ├── processing/
│   ├── visual/
│   ├── storage/
│   ├── reporting/
│   ├── cli/
│   └── index.ts
├── tests/
│   ├── unit/
│   ├── integration/
│   ├── browser/
│   ├── visual/
│   ├── security/
│   └── fixtures/
├── configs/
├── store/                  # gitignored runtime artifacts
├── package.json
├── tsconfig.json
└── README.md
```
