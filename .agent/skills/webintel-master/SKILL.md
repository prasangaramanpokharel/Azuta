---
name: webintel-master
description: Master orchestrator skill for @skillfullstack/webintel—routing AI agents to the right capture mode, scalable folder layout, tall-page handling, and specialized sub-skills (uiUx-work, e2e-testing, seo-master).
---

# WebIntel Master Skill (`webintel-master`)

Use this skill as the unified entrypoint when operating `@skillfullstack/webintel` from any AI coding or QA agent.

---

## 1. Skill Routing Table

| Task Intent | Load Sub-Skill | Primary Mode |
| --- | --- | --- |
| Improve UI/UX, polish landing page, fix mobile layout, run `/loop` | `.agent/skills/uiUx-work/SKILL.md` | `responsive` + `--with-sections` + `compare` |
| Test interactive flows, auth Bearer tokens, visual CI regressions | `.agent/skills/e2e-testing/SKILL.md` | `interactive` / `full-page` + `visual` + `junit` |
| Audit SEO, metadata, headings, links, broken assets, CWV, crawl pages | `.agent/skills/seo-master/SKILL.md` | `audit` / `multi-page` + `sarif` |

---

## 2. Scalable Hierarchical Output Structure

Every capture job produces a predictable, route-aware directory layout under `outputDir` (default `./store`):

```text
store/
├── images/<jobId>/pages/<routePath>/              # "index" for "/", "iccron" for "/iccron", "iccron/pricing"
│   ├── full-page.png                              # Primary single-viewport capture
│   ├── desktop/
│   │   ├── full-page.png                          # Responsive desktop capture
│   │   └── sections/*.png                         # Optional --with-sections landmarks
│   └── iphone-15/
│       ├── full-page.png
│       └── sections/*.png
├── diffs/<jobId>/<routePath>/<viewport?>/
│   ├── diff.png                                   # Highlighted diff overlay
│   └── comparison.json                            # Exact diffPixels, diffPercent, SSIM, regions[]
├── metadata/<jobId>/manifest.json                 # Canonical JobManifest (schemaVersion 1.0.0)
├── reports/<jobId>/                               # report.html, report.json, summary.md, junit.xml, report.sarif
├── traces/<jobId>/                                # Playwright trace.zip (on / on-failure)
├── videos/<jobId>/                                # Session video.webm (on / on-failure)
└── baselines/<key>.png & <key>.json               # Approved visual regression baselines
```

Standalone comparisons (`webintel compare ... --out-dir ./compare-out`) write `baseline.png`, `current.png`, `diff.png`, and `comparison.json` into a clean self-contained folder.

---

## 3. Large & Tall Page Best Practices

1. **Automatic Tiled Stitching**: Pages exceeding `tiling.maxNativeHeightPx` (CSS height **or** DPR-scaled pixel height, e.g., `iphone-15` at 3x DPR) automatically switch to viewport-tiled Sharp stitching with `stickyHeaderMode: "hide-after-first"`.
2. **Optimized Preview Safety**: `generateOptimizedCopy: true` creates a WebP preview up to 16,383px height and automatically falls back to optimized JPEG (`quality: 82`) when tall 3x mobile canvases exceed WebP's 16,383px spec limit—never failing the primary PNG capture.
3. **Section Chunking (`--with-sections` / `includeSections: true`)**: On massive landing pages or dashboards, capture both the stitched full page AND individual semantic `<header>`, `<section>`, `<article>`, `<footer>` snapshots so UI reviews stay sharp and modular.
4. **Polling / Streaming SPAs**: Use `readiness.strategy: "hybrid"` and `ignoredNetworkPatterns` so analytics beacons, WebSockets, and SSE streams never hang capture readiness.
