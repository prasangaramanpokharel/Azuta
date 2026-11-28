---
name: seo-master
description: High-scale technical SEO, metadata, heading hierarchy, accessibility, broken-asset, and Core Web Vitals audit across index and nested pages using @skillfullstack/webintel.
---

# SEO & Technical Site Audit Master (`seo-master`)

Use this skill to perform deterministic, high-scale SEO, metadata, accessibility, and Core Web Vitals audits across landing pages and nested site routes.

---

## 1. Single-Page Deep SEO Audit

```bash
npx webintel audit https://example.com \
  --report json,html,markdown,sarif
```

For local Next.js / Vite / Astro apps:
```bash
npx webintel audit http://localhost:3000/iccron \
  --allow-private \
  --report json,html,markdown,sarif
```

---

## 2. Multi-Page Crawl Across Index + Nested Pages

Audit the root page plus nested pages cleanly (organized under `store/images/<jobId>/pages/<route>/`):

```ts
import { createCaptureEngine } from "@skillfullstack/webintel";

const engine = createCaptureEngine({ outputDir: "./store", concurrency: 3 });

try {
  const result = await engine.run({
    url: "https://example.com/",
    capture: {
      mode: "multi-page",
      crawlSameOrigin: true,
      maxPages: 20,
      fullPage: true,
      includeSections: false,
    },
    inspection: {
      enabled: true,
      depth: "deep",
      includeAccessibilityTree: true,
    },
    monitoring: {
      console: true,
      network: true,
      performance: true,
    },
    reporting: { formats: ["json", "html", "markdown", "sarif"] },
  });
} finally {
  await engine.close();
}
```

---

## 3. Complete SEO & CWV Checklist (Read from `manifest.json`)

| Category | Manifest Field | Pass Target |
| --- | --- | --- |
| **HTTP & Redirects** | `httpStatus`, `redirectChain` | `200`, `<= 1` clean canonical redirect |
| **Title & Meta** | `inspection.title`, `inspection.metaDescription` | Non-empty title (50–60 chars ideal) & meta description (120–160 chars) |
| **Canonical & Robots** | `inspection.canonicalUrl`, `inspection.robots` | Valid self/preferred canonical; no accidental `noindex` |
| **Social Cards** | `inspection.openGraph` | `og:title`, `og:description`, `og:image` present |
| **Mobile Viewport** | `inspection.viewportMeta`, `documentDimensions.horizontalOverflowPx` | `width=device-width` present; `0px` horizontal overflow |
| **Heading Tree** | `inspection.headings`, `inspection.headingWarnings` | Exactly one `<h1>`; zero skipped levels (`headingWarnings.length === 0`) |
| **Images & Alt** | `inspection.imagesSummary` | `broken === 0`, `missingAlt === 0` |
| **Links** | `inspection.linksSummary` | `emptyOrInvalid === 0` (no `#` or `javascript:` dead links) |
| **Accessibility** | `inspection.accessibilitySummary` | `unlabeledInteractiveCount === 0`, `duplicateIdCount === 0`, `missingLandmarks.length === 0` |
| **Core Web Vitals** | `monitoring.performance` | Check `status === "measured"` for `ttfbMs`, `firstContentfulPaintMs`, `largestContentfulPaintMs`, `cumulativeLayoutShift` (`<= 0.1` CLS, `<= 2500ms` LCP) |

> **Never fabricate unavailable metrics:** Always check `metric.status === "measured"` before citing any performance number.
