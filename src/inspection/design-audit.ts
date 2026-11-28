import type { Page } from "playwright";
import type { DesignAuditResult, DesignIssue } from "../contracts/schemas/manifest.schema.js";

export interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

export function parseCssRgba(css: string): RgbaColor | null {
  const m = css.match(/rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/i);
  if (!m) return null;
  return {
    r: Math.max(0, Math.min(255, Number(m[1]))),
    g: Math.max(0, Math.min(255, Number(m[2]))),
    b: Math.max(0, Math.min(255, Number(m[3]))),
    a: m[4] !== undefined ? Math.max(0, Math.min(1, Number(m[4]))) : 1,
  };
}

export function compositeRgbaOver(fg: RgbaColor, bg: RgbaColor): RgbaColor {
  const alpha = fg.a;
  return {
    r: fg.r * alpha + bg.r * (1 - alpha),
    g: fg.g * alpha + bg.g * (1 - alpha),
    b: fg.b * alpha + bg.b * (1 - alpha),
    a: 1,
  };
}

export function relativeLuminance(c: RgbaColor): number {
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
}

export function contrastRatio(fg: RgbaColor, bg: RgbaColor): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return Number(((bright + 0.05) / (dark + 0.05)).toFixed(2));
}

export function rgbaToHex(c: RgbaColor): string {
  const hex = (n: number) => Math.round(n).toString(16).padStart(2, "0");
  return `#${hex(c.r)}${hex(c.g)}${hex(c.b)}`;
}

/**
 * Computes deterministic WCAG contrast, typography, tap-target, clipped-text,
 * stuck-invisible element, spacing-rhythm, and icon-clutter diagnostics (~15ms).
 */
export async function runDesignAudit(page: Page): Promise<DesignAuditResult> {
  const raw = await page.evaluate(() => {
    const describeEl = (el: Element): string => {
      const tag = el.tagName.toLowerCase();
      if (el.id) return `${tag}#${el.id}`;
      const cls =
        typeof el.className === "string"
          ? el.className
              .trim()
              .split(/\s+/)
              .filter((c) => c && !c.includes(":"))
              .slice(0, 2)
              .join(".")
          : "";
      return cls ? `${tag}.${cls}` : tag;
    };

    const parseRgba = (css: string) => {
      const m = css.match(
        /rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/i,
      );
      if (!m) return null;
      return {
        r: Number(m[1]),
        g: Number(m[2]),
        b: Number(m[3]),
        a: m[4] !== undefined ? Number(m[4]) : 1,
      };
    };

    const compOver = (
      fg: { r: number; g: number; b: number; a: number },
      bg: { r: number; g: number; b: number; a: number },
    ) => ({
      r: fg.r * fg.a + bg.r * (1 - fg.a),
      g: fg.g * fg.a + bg.g * (1 - fg.a),
      b: fg.b * fg.a + bg.b * (1 - fg.a),
      a: 1,
    });

    const lum = (c: { r: number; g: number; b: number }) => {
      const ch = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b);
    };

    const ratioOf = (a: { r: number; g: number; b: number }, b: { r: number; g: number; b: number }) => {
      const l1 = lum(a);
      const l2 = lum(b);
      return Number(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2));
    };

    const toHex = (c: { r: number; g: number; b: number }) => {
      const h = (n: number) => Math.round(n).toString(16).padStart(2, "0");
      return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
    };

    const resolveEffectiveBg = (el: Element) => {
      const layers: Array<{ r: number; g: number; b: number; a: number }> = [];
      let cur: Element | null = el;
      while (cur) {
        const bg = parseRgba(getComputedStyle(cur).backgroundColor);
        if (bg && bg.a > 0) {
          layers.push(bg);
          if (bg.a >= 0.99) break;
        }
        cur = cur.parentElement;
      }
      let result = { r: 255, g: 255, b: 255, a: 1 };
      for (let i = layers.length - 1; i >= 0; i--) {
        result = compOver(layers[i]!, result);
      }
      return result;
    };

    const issues: Array<{
      severity: "critical" | "warning" | "info";
      category:
        | "contrast"
        | "typography"
        | "tap-target"
        | "clipped-text"
        | "stuck-invisible"
        | "overflow"
        | "spacing-rhythm"
        | "icon-clutter";
      selector: string;
      message: string;
      fixHint: string;
      measured?: Record<string, string | number | boolean>;
    }> = [];

    const isMobileViewport = window.innerWidth <= 768;
    const overflowPx = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
    if (overflowPx > 0) {
      issues.push({
        severity: "critical",
        category: "overflow",
        selector: "html",
        message: `Horizontal overflow of ${overflowPx}px exceeds viewport width (${window.innerWidth}px)`,
        fixHint: "Add max-w-full / overflow-x-hidden on overflowing containers or fix wide fixed-width elements",
        measured: { overflowPx, viewportWidth: window.innerWidth },
      });
    }

    // 1. Contrast & Typography audit on visible text nodes
    let contrastFailures = 0;
    let typographyWarnings = 0;
    let clippedElements = 0;
    const textNodes = Array.from(
      document.querySelectorAll("h1, h2, h3, h4, p, a, button, label, li, span"),
    ).slice(0, 220);

    let maxH1Size = 0;
    let maxH2Size = 0;

    for (const el of textNodes) {
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
        continue;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;

      const directText = Array.from(el.childNodes)
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent?.trim() ?? "")
        .join(" ")
        .trim();

      const fontSize = Number.parseFloat(style.fontSize) || 16;
      const fontWeight = Number.parseInt(style.fontWeight, 10) || 400;
      const tag = el.tagName.toLowerCase();

      if (tag === "h1") maxH1Size = Math.max(maxH1Size, fontSize);
      if (tag === "h2") maxH2Size = Math.max(maxH2Size, fontSize);

      if (directText.length > 0) {
        const fg = parseRgba(style.color);
        if (fg && fg.a > 0.1) {
          const bg = resolveEffectiveBg(el);
          const effectiveFg = fg.a < 0.99 ? compOver(fg, bg) : fg;
          const ratio = ratioOf(effectiveFg, bg);
          const isLarge = fontSize >= 24 || (fontWeight >= 700 && fontSize >= 18.66);
          const minRequired = isLarge ? 3.0 : 4.5;
          if (ratio < minRequired && contrastFailures < 12) {
            contrastFailures++;
            issues.push({
              severity: ratio < 3.0 ? "critical" : "warning",
              category: "contrast",
              selector: describeEl(el),
              message: `Contrast ratio ${ratio}:1 is below WCAG ${minRequired}:1 (${toHex(effectiveFg)} on ${toHex(bg)})`,
              fixHint: `Darken/lighten foreground color or adjust background to achieve >= ${minRequired}:1 contrast`,
              measured: { ratio, minRequired, fontSize },
            });
          }
        }

        if ((tag === "p" || tag === "li") && fontSize < 12 && typographyWarnings < 8) {
          typographyWarnings++;
          issues.push({
            severity: "warning",
            category: "typography",
            selector: describeEl(el),
            message: `Body text font-size (${fontSize}px) is smaller than 12px`,
            fixHint: "Increase body copy size to at least 14px–16px for readability",
            measured: { fontSize },
          });
        }

        if (tag === "p" && rect.width / (fontSize * 0.52) > 95 && typographyWarnings < 8) {
          typographyWarnings++;
          issues.push({
            severity: "info",
            category: "typography",
            selector: describeEl(el),
            message: "Paragraph line length exceeds ~95 characters",
            fixHint: "Constrain prose width with max-w-prose (~65ch) for comfortable reading",
          });
        }
      }

      if (
        (style.overflowX === "hidden" || style.overflowX === "clip") &&
        el.scrollWidth > el.clientWidth + 2 &&
        el.clientWidth > 0 &&
        (el.textContent?.trim().length ?? 0) > 0 &&
        clippedElements < 8
      ) {
        clippedElements++;
        issues.push({
          severity: "warning",
          category: "clipped-text",
          selector: describeEl(el),
          message: `Text/content clipped horizontally (scrollWidth ${el.scrollWidth}px > clientWidth ${el.clientWidth}px)`,
          fixHint: "Allow wrapping, shorten label, or increase container width",
          measured: { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth },
        });
      }
    }

    for (const el of document.querySelectorAll("div")) {
      if (clippedElements >= 8) break;
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
        continue;
      }
      if (
        (style.overflowX === "hidden" || style.overflowX === "clip") &&
        el.clientWidth > 0 &&
        el.scrollWidth > el.clientWidth + 2 &&
        (el.textContent?.trim().length ?? 0) > 0
      ) {
        clippedElements++;
        issues.push({
          severity: "warning",
          category: "clipped-text",
          selector: describeEl(el),
          message: `Container clipped horizontally (scrollWidth ${el.scrollWidth}px > clientWidth ${el.clientWidth}px)`,
          fixHint: "Allow wrapping, shorten label, or increase container width",
          measured: { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth },
        });
      }
    }

    if (maxH1Size > 0 && maxH2Size > maxH1Size) {
      typographyWarnings++;
      issues.push({
        severity: "warning",
        category: "typography",
        selector: "h1, h2",
        message: `Visual heading hierarchy inverted: h2 (${maxH2Size}px) is larger than h1 (${maxH1Size}px)`,
        fixHint: "Ensure h1 is visually larger than h2 to preserve clear hierarchy",
      });
    }

    // 2. Mobile Tap Targets (<44x44px for standalone controls)
    let tapTargetFailures = 0;
    if (isMobileViewport) {
      const controls = document.querySelectorAll<HTMLElement>(
        "button, [role='button'], input:not([type='hidden']), select, nav a[href]",
      );
      for (const el of controls) {
        const s = getComputedStyle(el);
        if (s.display === "none" || s.visibility === "hidden") continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        if ((r.width < 44 || r.height < 44) && tapTargetFailures < 10) {
          tapTargetFailures++;
          issues.push({
            severity: "warning",
            category: "tap-target",
            selector: describeEl(el),
            message: `Interactive tap target is ${Math.round(r.width)}x${Math.round(r.height)}px (below 44x44px mobile minimum)`,
            fixHint: "Increase min-height/min-width or padding to at least 44x44px on mobile",
            measured: { width: Math.round(r.width), height: Math.round(r.height) },
          });
        }
      }
    }

    // 3. Stuck-invisible sections/blocks (opacity: 0 after scroll & readiness)
    let stuckInvisibleElements = 0;
    for (const el of document.querySelectorAll("section, main, article, header, footer")) {
      const s = getComputedStyle(el);
      if (s.display === "none" || s.visibility === "hidden") continue;
      const r = el.getBoundingClientRect();
      if (r.width >= 100 && r.height >= 40 && Number(s.opacity) === 0 && stuckInvisibleElements < 6) {
        stuckInvisibleElements++;
        issues.push({
          severity: "critical",
          category: "stuck-invisible",
          selector: describeEl(el),
          message: `Section has non-zero layout box (${Math.round(r.width)}x${Math.round(r.height)}px) but remains opacity: 0`,
          fixHint: "Check scroll-reveal IntersectionObserver threshold or initial animation opacity state",
        });
      }
    }

    // 4. Section spacing rhythm & Icon clutter heuristic
    let spacingWarnings = 0;
    const sections = Array.from(document.querySelectorAll("section")).filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    for (let i = 1; i < sections.length; i++) {
      const prev = sections[i - 1]!.getBoundingClientRect();
      const curr = sections[i]!.getBoundingClientRect();
      const gap = Math.round(curr.top - prev.bottom);
      if (gap > 260 && spacingWarnings < 5) {
        spacingWarnings++;
        issues.push({
          severity: "info",
          category: "spacing-rhythm",
          selector: describeEl(sections[i]!),
          message: `Large vertical gap (${gap}px) before section`,
          fixHint: "Tighten vertical padding/margin between consecutive sections to preserve rhythm",
          measured: { gapPx: gap },
        });
      }
    }

    let iconClutterWarnings = 0;
    for (const sec of sections.slice(0, 12)) {
      const smallIcons = Array.from(sec.querySelectorAll("svg")).filter((svg) => {
        const r = svg.getBoundingClientRect();
        return r.width > 0 && r.width <= 32 && r.height <= 32;
      }).length;
      const wordCount = (sec.textContent ?? "").trim().split(/\s+/).filter(Boolean).length;
      if (smallIcons >= 10 && wordCount > 0 && smallIcons / Math.max(1, wordCount / 8) > 2 && iconClutterWarnings < 3) {
        iconClutterWarnings++;
        issues.push({
          severity: "info",
          category: "icon-clutter",
          selector: describeEl(sec),
          message: `High small-icon density (${smallIcons} icons for ${wordCount} words)`,
          fixHint: "Remove decorative icons from repetitive list items and keep only purposeful icons",
          measured: { smallIcons, wordCount },
        });
      }
    }

    let score = 100;
    score -= Math.min(30, contrastFailures * 6);
    score -= Math.min(20, tapTargetFailures * 4);
    score -= Math.min(15, clippedElements * 5);
    score -= Math.min(25, stuckInvisibleElements * 10);
    if (overflowPx > 0) score -= 15;
    score -= Math.min(15, (typographyWarnings + spacingWarnings + iconClutterWarnings) * 3);

    return {
      designScore: Math.max(0, Math.min(100, Math.round(score))),
      summary: {
        contrastFailures,
        tapTargetFailures,
        clippedElements,
        stuckInvisibleElements,
        typographyWarnings,
        iconClutterWarnings,
        spacingWarnings,
      },
      issues,
    };
  });

  return raw as DesignAuditResult;
}
