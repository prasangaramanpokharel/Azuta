import type {
  DesignAuditSummary,
  EdgeIssue,
  SeoAuditSummary,
  WebVitalsSummary,
} from "./types";

export interface RawDomAuditPayload {
  overflowPx: number;
  horizontalOverflowElements: Array<{ selector: string; overflowPx: number }>;
  brokenImages: Array<{ src: string; alt: string }>;
  missingAltImages: number;
  contrastFailures: Array<{ selector: string; ratio: number; required: number; text: string }>;
  tinyFonts: Array<{ selector: string; sizePx: number; text: string }>;
  smallTapTargets: Array<{ selector: string; width: number; height: number }>;
  headingLevels: number[];
  title: string | null;
  metaDescription: string | null;
  canonicalUrl: string | null;
  h1Count: number;
  h1Text: string | null;
  lang: string | null;
  viewportMeta: string | null;
  ogTitle: string | null;
  ogImage: string | null;
  robotsMeta: string | null;
  structuredDataCount: number;
  cwv: WebVitalsSummary;
}

export const BROWSER_AUDIT_INIT_SCRIPT = `
(() => {
  window.__webintelVitals = { lcpMs: null, cls: 0, fcpMs: null };
  try {
    new PerformanceObserver((list) => {
      const entries = list.getEntries();
      const last = entries[entries.length - 1];
      if (last) window.__webintelVitals.lcpMs = Math.round(last.startTime);
    }).observe({ type: "largest-contentful-paint", buffered: true });
  } catch {}
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!entry.hadRecentInput) {
          window.__webintelVitals.cls = Number((window.__webintelVitals.cls + entry.value).toFixed(4));
        }
      }
    }).observe({ type: "layout-shift", buffered: true });
  } catch {}
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.name === "first-contentful-paint") {
          window.__webintelVitals.fcpMs = Math.round(entry.startTime);
        }
      }
    }).observe({ type: "paint", buffered: true });
  } catch {}
})();
`;

export function buildBrowserAuditExpression(isMobileViewport: boolean): string {
  return `(${collectDomAuditInBrowser.toString()})(${JSON.stringify(isMobileViewport)})`;
}

export function collectDomAuditInBrowser(isMobileViewport: boolean): RawDomAuditPayload {
  const describeEl = (el: Element): string => {
    const tag = el.tagName.toLowerCase();
    const id = el.id ? `#${el.id}` : "";
    const cls =
      typeof el.className === "string" && el.className.trim()
        ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".")
        : "";
    return `${tag}${id}${cls}`.slice(0, 80);
  };

  const parseRgba = (color: string): [number, number, number, number] | null => {
    const m = color.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?\s*\)/i);
    if (!m) return null;
    return [
      Number(m[1]),
      Number(m[2]),
      Number(m[3]),
      m[4] !== undefined ? Number(m[4]) : 1,
    ];
  };

  const compositeOver = (fg: [number, number, number, number], bg: [number, number, number, number]): [number, number, number, number] => {
    const a = fg[3];
    return [
      fg[0] * a + bg[0] * (1 - a),
      fg[1] * a + bg[1] * (1 - a),
      fg[2] * a + bg[2] * (1 - a),
      Math.min(1, a + bg[3] * (1 - a)),
    ];
  };

  const relLuminance = ([r, g, b]: [number, number, number, number]): number => {
    const chan = [r, g, b].map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * chan[0] + 0.7152 * chan[1] + 0.0722 * chan[2];
  };

  const getEffectiveBg = (el: Element): [number, number, number, number] => {
    const stack: [number, number, number, number][] = [];
    let cur: Element | null = el;
    while (cur) {
      const bg = parseRgba(getComputedStyle(cur).backgroundColor);
      if (bg && bg[3] > 0.01) stack.push(bg);
      cur = cur.parentElement;
    }
    let result: [number, number, number, number] = [255, 255, 255, 1];
    for (let i = stack.length - 1; i >= 0; i--) {
      result = compositeOver(stack[i], result);
    }
    return result;
  };

  const vw = window.innerWidth;
  const docWidth = document.documentElement.scrollWidth;
  const overflowPx = Math.max(0, Math.round(docWidth - vw));

  const horizontalOverflowElements: Array<{ selector: string; overflowPx: number }> = [];
  if (overflowPx > 2) {
    const allEls = Array.from(document.querySelectorAll("body *")).slice(0, 600);
    for (const el of allEls) {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.right > vw + 2) {
        horizontalOverflowElements.push({
          selector: describeEl(el),
          overflowPx: Math.round(rect.right - vw),
        });
        if (horizontalOverflowElements.length >= 6) break;
      }
    }
  }

  const brokenImages: Array<{ src: string; alt: string }> = [];
  let missingAltImages = 0;
  for (const img of Array.from(document.querySelectorAll("img")).slice(0, 200)) {
    const src = img.currentSrc || img.getAttribute("src") || "";
    const alt = img.getAttribute("alt");
    if (alt === null) missingAltImages++;
    if (img.complete && img.naturalWidth === 0 && src) {
      brokenImages.push({ src: src.slice(0, 140), alt: alt ?? "" });
    }
  }

  const contrastFailures: Array<{ selector: string; ratio: number; required: number; text: string }> = [];
  const tinyFonts: Array<{ selector: string; sizePx: number; text: string }> = [];
  const textCandidates = Array.from(
    document.querySelectorAll("h1,h2,h3,p,a,button,label,span,li")
  ).slice(0, 220);

  for (const el of textCandidates) {
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
      continue;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width < 4 || rect.height < 4) continue;
    const text = (el.textContent || "").trim().replace(/\s+/g, " ");
    if (!text) continue;

    const fontSize = parseFloat(style.fontSize || "16");
    const fontWeight = parseInt(style.fontWeight || "400", 10);
    if (fontSize < 11.5 && text.length > 3 && tinyFonts.length < 6) {
      tinyFonts.push({
        selector: describeEl(el),
        sizePx: Number(fontSize.toFixed(1)),
        text: text.slice(0, 48),
      });
    }

    const fgRaw = parseRgba(style.color);
    if (!fgRaw || fgRaw[3] < 0.2) continue;
    const bg = getEffectiveBg(el);
    const fg = compositeOver(fgRaw, bg);
    const l1 = relLuminance(fg);
    const l2 = relLuminance(bg);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    const isLargeText = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
    const required = isLargeText ? 3.0 : 4.5;
    if (ratio < required && contrastFailures.length < 8) {
      contrastFailures.push({
        selector: describeEl(el),
        ratio: Number(ratio.toFixed(2)),
        required,
        text: text.slice(0, 48),
      });
    }
  }

  const smallTapTargets: Array<{ selector: string; width: number; height: number }> = [];
  if (isMobileViewport) {
    for (const el of Array.from(document.querySelectorAll("a,button,input,select,[role='button']")).slice(0, 120)) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.width < 32 || rect.height < 32) {
        smallTapTargets.push({
          selector: describeEl(el),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        });
        if (smallTapTargets.length >= 6) break;
      }
    }
  }

  const headingNodes = Array.from(document.querySelectorAll("h1,h2,h3,h4,h5,h6"));
  const headingLevels = headingNodes.map((h) => Number(h.tagName.slice(1)));
  const h1s = headingNodes.filter((h) => h.tagName === "H1");

  const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
  const vitals = (window as unknown as { __webintelVitals?: { lcpMs: number | null; cls: number | null; fcpMs: number | null } }).__webintelVitals;

  const ttfbMs = nav && nav.responseStart > 0 ? Math.round(nav.responseStart) : null;
  const domReadyMs =
    nav && nav.domContentLoadedEventEnd > 0 ? Math.round(nav.domContentLoadedEventEnd) : null;

  const fcpEntry = performance.getEntriesByName("first-contentful-paint")[0];
  const fcpMs =
    vitals?.fcpMs ?? (fcpEntry ? Math.round(fcpEntry.startTime) : null);

  return {
    overflowPx,
    horizontalOverflowElements,
    brokenImages,
    missingAltImages,
    contrastFailures,
    tinyFonts,
    smallTapTargets,
    headingLevels,
    title: document.title ? document.title.trim() : null,
    metaDescription:
      document.querySelector('meta[name="description"]')?.getAttribute("content")?.trim() || null,
    canonicalUrl:
      document.querySelector('link[rel="canonical"]')?.getAttribute("href")?.trim() || null,
    h1Count: h1s.length,
    h1Text: h1s[0]?.textContent?.trim().slice(0, 120) || null,
    lang: document.documentElement.getAttribute("lang")?.trim() || null,
    viewportMeta:
      document.querySelector('meta[name="viewport"]')?.getAttribute("content")?.trim() || null,
    ogTitle:
      document.querySelector('meta[property="og:title"]')?.getAttribute("content")?.trim() || null,
    ogImage:
      document.querySelector('meta[property="og:image"]')?.getAttribute("content")?.trim() || null,
    robotsMeta:
      document.querySelector('meta[name="robots"]')?.getAttribute("content")?.trim() || null,
    structuredDataCount: document.querySelectorAll('script[type="application/ld+json"]').length,
    cwv: {
      ttfbMs,
      fcpMs,
      lcpMs: vitals?.lcpMs ?? null,
      cls: vitals?.cls ?? null,
      domReadyMs,
    },
  };
}

export function buildAuditsFromRaw(
  raw: RawDomAuditPayload,
  consoleErrors: number,
  failedRequests: number
): { design: DesignAuditSummary; seo: SeoAuditSummary; topIssues: EdgeIssue[] } {
  const designIssues: EdgeIssue[] = [];
  const passedChecks: string[] = [];

  let designScore = 100;

  if (raw.overflowPx > 4) {
    const penalty = raw.overflowPx > 40 ? 18 : 10;
    designScore -= penalty;
    designIssues.push({
      id: "horizontal-overflow",
      severity: "high",
      category: "layout",
      title: `Horizontal overflow detected (${raw.overflowPx}px)`,
      detail:
        raw.horizontalOverflowElements.length > 0
          ? `Offending elements: ${raw.horizontalOverflowElements.map((e) => `${e.selector} (+${e.overflowPx}px)`).join(", ")}`
          : `Document scrollWidth exceeds viewport by ${raw.overflowPx}px.`,
      fixHint: "Constrain wide containers/images with max-w-full, overflow-x-clip, or responsive grid tracks.",
      selector: raw.horizontalOverflowElements[0]?.selector,
    });
  } else {
    passedChecks.push("Zero horizontal layout overflow");
  }

  if (raw.brokenImages.length > 0) {
    designScore -= Math.min(24, raw.brokenImages.length * 12);
    designIssues.push({
      id: "broken-images",
      severity: "high",
      category: "assets",
      title: `${raw.brokenImages.length} broken image(s)`,
      detail: raw.brokenImages.map((i) => i.src).slice(0, 3).join(", "),
      fixHint: "Verify image asset URLs/CDN paths return HTTP 200 with valid Content-Type.",
    });
  } else {
    passedChecks.push("All rendered images loaded cleanly");
  }

  if (raw.contrastFailures.length > 0) {
    designScore -= Math.min(18, raw.contrastFailures.length * 4);
    const sample = raw.contrastFailures[0];
    designIssues.push({
      id: "wcag-contrast",
      severity: "medium",
      category: "contrast",
      title: `${raw.contrastFailures.length} text element(s) below WCAG contrast`,
      detail: `Example "${sample.text}" on ${sample.selector} measured ${sample.ratio}:1 (needs ${sample.required}:1).`,
      fixHint: "Darken or lighten text/surface tokens until foreground-background contrast reaches >= 4.5:1 (>= 3.0:1 large text).",
      selector: sample.selector,
    });
  } else {
    passedChecks.push("Sampled visible text meets WCAG AA contrast");
  }

  let headingGaps = 0;
  for (let i = 1; i < raw.headingLevels.length; i++) {
    if (raw.headingLevels[i] - raw.headingLevels[i - 1] > 1) {
      headingGaps++;
    }
  }
  if (headingGaps > 0) {
    designScore -= Math.min(8, headingGaps * 4);
    designIssues.push({
      id: "heading-hierarchy",
      severity: "low",
      category: "a11y",
      title: `${headingGaps} skipped heading level(s)`,
      detail: `Heading sequence jumps >1 level (sequence: ${raw.headingLevels.slice(0, 8).map((n) => `h${n}`).join(" -> ")}).`,
      fixHint: "Maintain sequential heading levels (h1 -> h2 -> h3) and style visual scale with CSS classes.",
    });
  }

  if (raw.tinyFonts.length > 0) {
    designScore -= Math.min(8, raw.tinyFonts.length * 3);
    designIssues.push({
      id: "tiny-fonts",
      severity: "low",
      category: "typography",
      title: `${raw.tinyFonts.length} ultra-small text element(s) (<11.5px)`,
      detail: `Smallest sampled: "${raw.tinyFonts[0].text}" at ${raw.tinyFonts[0].sizePx}px on ${raw.tinyFonts[0].selector}.`,
      fixHint: "Raise readable body/caption copy to at least 12px-14px.",
      selector: raw.tinyFonts[0].selector,
    });
  }

  if (raw.smallTapTargets.length > 0) {
    designScore -= Math.min(10, raw.smallTapTargets.length * 3);
    designIssues.push({
      id: "small-tap-targets",
      severity: "medium",
      category: "a11y",
      title: `${raw.smallTapTargets.length} undersized mobile tap target(s)`,
      detail: `Example ${raw.smallTapTargets[0].selector} is ${raw.smallTapTargets[0].width}x${raw.smallTapTargets[0].height}px (<32px).`,
      fixHint: "Increase button/link touch padding so interactive controls reach at least 44x44px (minimum 36px).",
      selector: raw.smallTapTargets[0].selector,
    });
  }

  if (raw.missingAltImages > 0) {
    designScore -= Math.min(8, raw.missingAltImages * 2);
    designIssues.push({
      id: "missing-alt",
      severity: "medium",
      category: "a11y",
      title: `${raw.missingAltImages} image(s) missing alt attribute`,
      detail: "Screen readers cannot describe images lacking an alt attribute.",
      fixHint: 'Add descriptive alt="..." text or alt="" for decorative images.',
    });
  }

  if (consoleErrors > 0) {
    designScore -= Math.min(18, consoleErrors * 6);
    designIssues.push({
      id: "console-errors",
      severity: "high",
      category: "runtime",
      title: `${consoleErrors} runtime console/page error(s)`,
      detail: "Uncaught exceptions or console errors occurred during load.",
      fixHint: "Inspect runtime error samples and resolve uncaught client exceptions or hydration mismatches.",
    });
  } else {
    passedChecks.push("Zero runtime console or uncaught page errors");
  }

  if (failedRequests > 0) {
    designScore -= Math.min(12, failedRequests * 4);
    designIssues.push({
      id: "failed-requests",
      severity: "medium",
      category: "runtime",
      title: `${failedRequests} failed or HTTP >=400 subrequest(s)`,
      detail: "One or more scripts, stylesheets, APIs, or media requests failed.",
      fixHint: "Fix broken asset URLs or backend errors shown in failedRequestSamples.",
    });
  }

  designScore = Math.max(0, Math.min(100, Math.round(designScore)));

  // SEO audit
  const seoIssues: EdgeIssue[] = [];
  let seoScore = 100;
  const titleLen = raw.title?.length ?? 0;
  const descLen = raw.metaDescription?.length ?? 0;

  if (!raw.title) {
    seoScore -= 20;
    seoIssues.push({
      id: "seo-title",
      severity: "high",
      category: "seo",
      title: "Missing <title> tag",
      detail: "Search engines and link previews rely on a descriptive <title>.",
      fixHint: "Add a unique 30-60 character <title> in metadata.",
    });
  } else if (titleLen < 15 || titleLen > 70) {
    seoScore -= 6;
    seoIssues.push({
      id: "seo-title-length",
      severity: "low",
      category: "seo",
      title: `Suboptimal <title> length (${titleLen} chars)`,
      detail: `"${raw.title}"`,
      fixHint: "Target 25-60 characters so search snippets do not truncate.",
    });
  }

  if (!raw.metaDescription) {
    seoScore -= 15;
    seoIssues.push({
      id: "seo-description",
      severity: "medium",
      category: "seo",
      title: "Missing meta description",
      detail: 'No <meta name="description"> element found.',
      fixHint: "Provide a clear 110-160 character meta description summarizing page value.",
    });
  }

  if (raw.h1Count !== 1) {
    seoScore -= 12;
    seoIssues.push({
      id: "seo-h1-count",
      severity: "medium",
      category: "seo",
      title: raw.h1Count === 0 ? "Missing <h1> heading" : `Multiple <h1> headings (${raw.h1Count})`,
      detail: "Pages should have one primary semantic <h1> landmark.",
      fixHint: "Use a single descriptive <h1> for the primary page headline.",
    });
  }

  if (!raw.canonicalUrl) {
    seoScore -= 8;
    seoIssues.push({
      id: "seo-canonical",
      severity: "low",
      category: "seo",
      title: "Missing canonical link",
      detail: 'No <link rel="canonical"> tag found.',
      fixHint: 'Add <link rel="canonical" href="https://..."> to prevent duplicate indexing.',
    });
  }

  if (!raw.lang) {
    seoScore -= 6;
    seoIssues.push({
      id: "seo-lang",
      severity: "low",
      category: "seo",
      title: "Missing <html lang>",
      detail: "Document root lacks a language attribute.",
      fixHint: 'Set <html lang="en"> (or page locale).',
    });
  }

  if (!raw.viewportMeta) {
    seoScore -= 10;
    seoIssues.push({
      id: "seo-viewport",
      severity: "high",
      category: "seo",
      title: "Missing viewport meta tag",
      detail: "Mobile browsers need width=device-width, initial-scale=1.",
      fixHint: 'Add <meta name="viewport" content="width=device-width, initial-scale=1">.',
    });
  }

  seoScore = Math.max(0, Math.min(100, Math.round(seoScore)));

  const design: DesignAuditSummary = {
    designScore,
    overflowPx: raw.overflowPx,
    brokenImages: raw.brokenImages.length,
    missingAlt: raw.missingAltImages,
    contrastFailures: raw.contrastFailures.length,
    headingGaps,
    tinyFonts: raw.tinyFonts.length,
    smallTapTargets: raw.smallTapTargets.length,
    horizontalOverflowElements: raw.horizontalOverflowElements.length,
    consoleErrors,
    failedRequests,
    passedChecks,
    issues: designIssues,
  };

  const seo: SeoAuditSummary = {
    seoScore,
    title: raw.title,
    titleLength: titleLen,
    metaDescription: raw.metaDescription,
    descriptionLength: descLen,
    canonicalUrl: raw.canonicalUrl,
    h1Count: raw.h1Count,
    h1Text: raw.h1Text,
    lang: raw.lang,
    viewportMeta: raw.viewportMeta,
    ogTitle: raw.ogTitle,
    ogImage: raw.ogImage,
    robotsMeta: raw.robotsMeta,
    structuredDataCount: raw.structuredDataCount,
    issues: seoIssues,
  };

  const rank: Record<EdgeIssue["severity"], number> = { high: 0, medium: 1, low: 2 };
  const topIssues = [...designIssues, ...seoIssues]
    .sort((a, b) => rank[a.severity] - rank[b.severity])
    .slice(0, 8);

  return { design, seo, topIssues };
}
