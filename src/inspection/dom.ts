import type { Page } from "playwright";
import type { InspectionConfig } from "../contracts/schemas/common.schema.js";
import type {
  HeadingNode,
  ImageAuditEntry,
  InspectionResult,
} from "../contracts/schemas/manifest.schema.js";
import type { SecretScrubber } from "../security/redactor.js";
import { collectAccessibilitySummary } from "./accessibility.js";
import { runDesignAudit } from "./design-audit.js";

/**
 * Extracts structured DOM, SEO metadata, headings, link summary, and image audit
 * without ever reading password fields, form values, or cookies.
 */
export async function inspectWebsite(
  page: Page,
  config: InspectionConfig,
  scrubber: SecretScrubber,
): Promise<InspectionResult> {
  const domData = await page.evaluate(
    ({ maxLinks, maxImages, depth }) => {
      const getMeta = (selector: string): string | null => {
        const el = document.querySelector<HTMLMetaElement>(selector);
        return el?.content?.trim() || null;
      };

      const canonicalEl = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
      const canonicalUrl = canonicalEl?.href || null;

      const openGraph: Record<string, string> = {};
      if (depth !== "shallow") {
        for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[property^="og:"]')) {
          const prop = meta.getAttribute("property");
          if (prop && meta.content) {
            openGraph[prop] = meta.content;
          }
        }
      }

      const scrollWidth = document.documentElement.scrollWidth;
      const scrollHeight = document.documentElement.scrollHeight;
      const innerWidth = window.innerWidth;
      const innerHeight = window.innerHeight;

      const headingNodes = Array.from(
        document.querySelectorAll("h1, h2, h3, h4, h5, h6"),
      ).slice(0, 200);
      const headings: HeadingNode[] = headingNodes.map((el) => ({
        level: Number(el.tagName.slice(1)),
        text: (el.textContent ?? "").trim().slice(0, 200),
      }));

      const headingWarnings: string[] = [];
      const h1Count = headings.filter((h) => h.level === 1).length;
      if (h1Count === 0) headingWarnings.push("Missing <h1> heading");
      if (h1Count > 1) headingWarnings.push(`Multiple <h1> headings found (${h1Count})`);
      for (let i = 1; i < headings.length; i++) {
        const prev = headings[i - 1]!.level;
        const curr = headings[i]!.level;
        if (curr - prev > 1) {
          headingWarnings.push(`Skipped heading level: h${prev} -> h${curr}`);
        }
      }

      const anchors = Array.from(document.querySelectorAll<HTMLAnchorElement>("a")).slice(
        0,
        maxLinks,
      );
      let internal = 0;
      let external = 0;
      let emptyOrInvalid = 0;
      for (const a of anchors) {
        const rawHref = (a.getAttribute("href") ?? "").trim();
        if (!rawHref || rawHref === "#" || rawHref.toLowerCase().startsWith("javascript:")) {
          emptyOrInvalid++;
          continue;
        }
        try {
          const resolved = new URL(a.href, location.href);
          if (resolved.origin === location.origin) internal++;
          else external++;
        } catch {
          emptyOrInvalid++;
        }
      }

      const imgs = Array.from(document.querySelectorAll<HTMLImageElement>("img"));
      let broken = 0;
      let missingAlt = 0;
      const entries: ImageAuditEntry[] = [];

      for (let i = 0; i < imgs.length; i++) {
        const img = imgs[i]!;
        const isBroken = img.complete && img.naturalWidth === 0;
        if (isBroken) broken++;
        const altAttr = img.getAttribute("alt");
        if (altAttr === null) missingAlt++;

        if (i < maxImages) {
          entries.push({
            src: img.currentSrc || img.getAttribute("src") || "",
            alt: altAttr,
            naturalWidth: img.naturalWidth,
            naturalHeight: img.naturalHeight,
            complete: img.complete,
            loading: img.getAttribute("loading"),
            broken: isBroken,
          });
        }
      }

      return {
        title: document.title ?? "",
        lang: document.documentElement.getAttribute("lang"),
        canonicalUrl,
        metaDescription: getMeta('meta[name="description"]'),
        robots: getMeta('meta[name="robots"]'),
        viewportMeta: getMeta('meta[name="viewport"]'),
        openGraph,
        documentDimensions: {
          scrollWidth,
          scrollHeight,
          innerWidth,
          innerHeight,
          horizontalOverflowPx: Math.max(0, scrollWidth - innerWidth),
        },
        headings,
        headingWarnings,
        linksSummary: {
          total: document.querySelectorAll("a").length,
          internal,
          external,
          emptyOrInvalid,
        },
        imagesSummary: {
          total: imgs.length,
          broken,
          missingAlt,
          entries,
        },
      };
    },
    {
      maxLinks: config.maxLinks,
      maxImages: config.maxImages,
      depth: config.depth,
    },
  );

  const sanitizedEntries = domData.imagesSummary.entries.map((entry) => ({
    ...entry,
    src: scrubber.sanitizeUrl(entry.src),
  }));

  const accessibilitySummary = await collectAccessibilitySummary(
    page,
    config.includeAccessibilityTree && config.depth !== "shallow",
  );

  const designAudit = config.designAudit ? await runDesignAudit(page) : null;

  return {
    ...domData,
    canonicalUrl: domData.canonicalUrl ? scrubber.sanitizeUrl(domData.canonicalUrl) : null,
    imagesSummary: {
      ...domData.imagesSummary,
      entries: sanitizedEntries,
    },
    accessibilitySummary,
    designAudit,
  };
}
