import { describe, expect, it } from "vitest";
import { JobManifestSchema, type JobManifest } from "../../src/contracts/index.js";
import {
  compositeRgbaOver,
  contrastRatio,
  parseCssRgba,
  rgbaToHex,
} from "../../src/inspection/index.js";
import { buildAiBrief } from "../../src/reporting/index.js";

describe("design-audit & ai-brief: WCAG contrast math and compact brief", () => {
  it("computes accurate CSS RGBA parsing, alpha compositing, and WCAG contrast ratios", () => {
    const black = parseCssRgba("rgb(0, 0, 0)")!;
    const white = parseCssRgba("rgb(255, 255, 255)")!;
    expect(contrastRatio(black, white)).toBe(21);
    expect(rgbaToHex(black)).toBe("#000000");

    const mutedGray = parseCssRgba("rgb(203, 213, 225)")!;
    expect(contrastRatio(mutedGray, white)).toBeLessThan(2.0);

    const semiOverlay = parseCssRgba("rgba(0, 0, 0, 0.5)")!;
    const composited = compositeRgbaOver(semiOverlay, white);
    expect(Math.round(composited.r)).toBe(128);
  });

  it("produces compact aiBrief (< 2KB) with designScoreDelta and measured-only CWV", () => {
    const prev: JobManifest = JobManifestSchema.parse({
      schemaVersion: "1.0.0",
      jobId: "prev-1",
      status: "SUCCESS",
      requestedUrl: "https://example.com",
      finalUrl: "https://example.com/",
      httpStatus: 200,
      startedAt: "2026-11-28T00:00:00Z",
      completedAt: "2026-11-28T00:00:01Z",
      durationMs: 1000,
      environment: null,
      redirectChain: [],
      readiness: null,
      scroll: null,
      artifacts: [],
      inspection: {
        title: "Demo",
        lang: "en",
        canonicalUrl: null,
        metaDescription: null,
        robots: null,
        viewportMeta: null,
        openGraph: {},
        documentDimensions: {
          scrollWidth: 1440,
          scrollHeight: 1000,
          innerWidth: 1440,
          innerHeight: 1000,
          horizontalOverflowPx: 0,
        },
        headings: [],
        headingWarnings: [],
        linksSummary: { total: 0, internal: 0, external: 0, emptyOrInvalid: 0 },
        imagesSummary: { total: 0, broken: 0, missingAlt: 0, entries: [] },
        accessibilitySummary: {
          ariaSnapshot: null,
          missingLandmarks: [],
          unlabeledInteractiveCount: 0,
          duplicateIdCount: 0,
        },
        designAudit: {
          designScore: 72,
          summary: {
            contrastFailures: 2,
            tapTargetFailures: 1,
            clippedElements: 0,
            stuckInvisibleElements: 0,
            typographyWarnings: 0,
            iconClutterWarnings: 0,
            spacingWarnings: 0,
          },
          issues: [],
        },
      },
      monitoring: null,
      visualComparison: null,
      warnings: [],
      errors: [],
    });

    const curr: JobManifest = {
      ...prev,
      jobId: "curr-2",
      inspection: {
        ...prev.inspection!,
        designAudit: {
          designScore: 96,
          summary: {
            contrastFailures: 0,
            tapTargetFailures: 0,
            clippedElements: 0,
            stuckInvisibleElements: 0,
            typographyWarnings: 1,
            iconClutterWarnings: 0,
            spacingWarnings: 0,
          },
          issues: [],
        },
      },
    };

    const brief = buildAiBrief(curr, prev);
    expect(brief.designScore).toBe(96);
    expect(brief.designScoreDelta).toBe(24);
    expect(brief.cwv.lcpMs).toBe("unavailable");
    expect(Buffer.byteLength(JSON.stringify(brief))).toBeLessThan(2048);
  });
});
