# Implementation Roadmap, Technical Risks & Acceptance Criteria

## 1. Phased Implementation Plan (12 Phases -> Milestones M1–M9)

Each phase ends with mandatory verification:
1. `npm run typecheck` (`tsc --noEmit`)
2. Unit tests (`vitest run tests/unit`)
3. Integration / real-browser / visual / security tests relevant to the phase
4. Documentation & status check before advancing

| Phase | Scope & Deliverables | Milestone | Acceptance Criteria |
| --- | --- | --- | --- |
| **Phase 1: Architecture, Setup, Schemas & Interfaces** | `git init`, `package.json` (ESM, strict TS, scripts), `tsconfig.json`, `vitest.config.ts`, `src/contracts/` (Zod schemas, types, error classes, Pino logger), folder scaffolding | Foundation | `tsc --noEmit` passes; schema validation tests pass for valid/invalid configs and defaults |
| **Phase 2: Browser Lifecycle & Navigation** | `src/browser/` (launcher, isolated contexts, device presets, crash recovery), `src/navigation/navigate.ts` & `redirects.ts` | **M1** | Chromium launches and closes cleanly with zero orphan processes; isolated contexts verified (cookies do not leak across jobs); redirect chains recorded; M1 test suite passes |
| **Phase 3: Readiness & Lazy-Loading Engine** | `src/navigation/readiness.ts` (all 6 strategies), `src/scroll/` (incremental scroll, height stabilization, timeout/iteration bounds) | **M3** (partial) | Tests against local fixtures (custom fonts, delayed images, lazy-loaded grid, infinite scroll cap, continuous polling endpoint) pass deterministically |
| **Phase 4: Full-Page, Viewport & Element Capture** | `src/capture/` (`full-page`, `tiled` fallback, `viewport`, `element`, `sections`, `responsive`, `interactive`) | **M2, M3, M4** | Long-page fixture captures exact expected dimensions; lazy images appear in final capture; mobile (`iphone-15`) & desktop captures produce distinct expected dimensions; element & section captures match bounding boxes; interactive clicks/hovers capture state transitions |
| **Phase 5: Image Processing & Validation** | `src/processing/` (`images.ts`, `optimization.ts`, `validation.ts`) using `sharp` | **M5** | PNG/JPEG/WebP conversion verified; metadata (format, width, height, channels, size) validated; blank/corrupt buffer detection catches synthetic blank/truncated images |
| **Phase 6: Website Inspection** | `src/inspection/` (`dom.ts`, `accessibility.ts`, `metadata.ts`, `resources.ts`) | **M5** | Extracts title, canonical, meta, headings, links, image load states, a11y snapshot; verified that password/secret inputs are never collected |
| **Phase 7: Network, Console & Performance Monitoring** | `src/monitoring/` (`console.ts`, `network.ts`, `performance.ts`) | **M6** | Captures console errors/warnings/uncaught exceptions, 4xx/5xx/failed requests, timings, and Navigation/Resource/CWV metrics; separates engine errors from page errors |
| **Phase 8: Visual Regression Engine** | `src/visual/` (`compare.ts`, `metrics.ts`, `diff.ts`, `masks.ts`) using `pixelmatch` + `ssim.js` | **M7** | Identical images yield `diffCount === 0` and `ssim === 1`; known pixel edits produce deterministic diff counts, diff PNGs, and region bounds; ignore masks exclude dynamic regions cleanly |
| **Phase 9: Storage & Reporting** | `src/storage/` (`filesystem.ts`, `naming.ts`, `manifest.ts`), `src/reporting/` (`json.ts`, `html.ts`, `summary.ts`) | **M5, M6, M7** | Deterministic job directories & manifests written atomically; path traversal rejected; HTML report renders gallery, diagnostics, and comparison views with no leaked secrets |
| **Phase 10: Core Orchestrator, CLI & Public API** | `src/core/` (`engine.ts`, `job-manager.ts`, `lifecycle.ts`), `src/index.ts` (`WebsiteCapture`, `createCaptureEngine`), `src/cli/index.ts` (`webintel`) | **M9** | End-to-end API and CLI (`capture`, `compare`, `report`) execute against local fixtures and produce `SUCCESS`/`PARTIAL`/`FAILED`/`CANCELLED` outcomes cleanly |
| **Phase 11: Security & Resource Controls** | `src/security/` (SSRF IPv4/IPv6 blocking, DNS rebinding guard, redirect & subresource route checks, allowlist, concurrency & timeout stress tests) | **M8** | Blocked loopback/private/link-local/metadata URLs and 302 redirects to internal IPs fail with `SECURITY_BLOCKED`; crash & timeout recovery leaves zero dangling contexts/browsers |
| **Phase 12: Integration, Benchmarks & Documentation** | Full fixture suite (sticky headers, animations, canvas, broken images, slow resources), benchmarks, `README.md`, `configs/` examples, package readiness check | **M1–M9** | All unit, integration, browser, visual, security, and failure-recovery suites pass cleanly; `npm pack --dry-run` succeeds |

---

## 2. Technical Risks & Mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| **Chromium tall-page texture / height limits** | Native `fullPage: true` can clip, OOM, or produce blank lower tiles above ~16,384 px | Detect height exceeding `maxNativeHeightPx` and automatically switch to viewport-tiled capture + `sharp` vertical stitch; validate bottom tiles with blank-region checks and flag truncation if height cap is reached |
| **Sticky/fixed elements repeating in tiled capture** | Duplicated navbars/banners across stitched tiles | Inject temporary CSS override (`position: static` or `visibility: hidden` after tile 0) during tiled capture only, then restore DOM styles |
| **DNS rebinding / TOCTOU SSRF bypass** | Hostname resolves to public IP at preflight, then private IP on browser connect | Validate resolved IPs pre-flight AND enforce Playwright `context.route` inspection on every redirect and subresource; keep explicit allowlist for local fixtures/dev |
| **Flaky `networkidle` on modern sites** | Analytics, beacons, or WebSockets cause hangs and false timeouts | Default to `hybrid` readiness strategy with bounded timeouts, ignoring streaming/WebSocket requests and returning structured diagnostics |
| **Non-deterministic animations & fonts** | False-positive visual regression diffs | Support `reducedMotion: "reduce"`, optional CSS animation-freeze helper, `document.fonts.ready` gate, and configurable pixel/SSIM tolerances + ignore masks |
| **ESM & major-version tooling friction** | `pixelmatch@8`, `typescript@7`, `zod@4` breaking changes | Standardize on `"type": "module"` + `"moduleResolution": "NodeNext"` from Phase 1; pin compatible versions and verify imports with `tsc` + `vitest` before adding downstream modules |
| **Orphan Chromium processes on crash/abort** | Memory leaks and hung CI runs | Track active `Browser` and `BrowserContext` instances in `LifecycleManager`, attach `disconnected` listeners and `SIGINT`/`SIGTERM` handlers, and enforce `finally` cleanup |

---

## 3. Milestone Acceptance Gate Summary

- **M1**: Browser launches, creates isolated contexts, navigates safely, and closes with zero leaked contexts/processes.
- **M2**: Full-page capture accurately captures long documents (including >16k px via tiled fallback) with verified image height.
- **M3**: Lazy-loaded images and deferred sections are triggered and present in the captured image.
- **M4**: Desktop (`1440x1000`) and mobile (`iphone-15`) captures match expected viewport/DPR dimensions.
- **M5**: Sharp validation and website inspection produce valid image metadata and structured DOM/a11y/resource reports.
- **M6**: Console errors, uncaught exceptions, failed requests, HTTP 4xx/5xx, and timing metrics are recorded separately from engine errors.
- **M7**: Pixelmatch + SSIM comparisons produce deterministic metrics, diff images, and respect ignore masks.
- **M8**: SSRF, protocol restriction, redirect-to-private-IP blocking, path traversal, and timeout/crash recovery tests pass.
- **M9**: Both `WebsiteCapture` / `createCaptureEngine` TypeScript API and `webintel` CLI pass end-to-end tests.
