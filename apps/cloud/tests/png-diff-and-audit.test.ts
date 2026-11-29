import { describe, expect, it } from "vitest";
import { buildAuditsFromRaw } from "../lib/audit-script";
import { diffPngBuffers, encodePng, inspectPngBuffer } from "../lib/png-diff";

/** Create a solid-color RGBA PNG using our own Workers-compatible encoder */
async function makeSolidPng(
  width: number,
  height: number,
  rgb: [number, number, number]
): Promise<Uint8Array> {
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < rgba.byteLength; i += 4) {
    rgba[i] = rgb[0];
    rgba[i + 1] = rgb[1];
    rgba[i + 2] = rgb[2];
    rgba[i + 3] = 255;
  }
  return encodePng(rgba, width, height);
}

describe("Pure-JS Edge PNG Diff & Audit Scoring", () => {
  it("validates PNG headers and computes zero diff on identical screenshots", async () => {
    const img = await makeSolidPng(40, 20, [20, 30, 50]);
    const info = inspectPngBuffer(img);
    expect(info.valid).toBe(true);
    expect(info.width).toBe(40);
    expect(info.height).toBe(20);

    const diff = await diffPngBuffers(img, img);
    expect(diff.mismatchPixels).toBe(0);
    expect(diff.mismatchPercent).toBe(0);
    expect(diff.dimensionMismatch).toBe(false);
    expect(inspectPngBuffer(diff.diffPng).valid).toBe(true);
  });

  it("handles height mismatch cleanly without crashing and detects changed pixels", async () => {
    const base = await makeSolidPng(20, 20, [255, 255, 255]);
    const curr = await makeSolidPng(20, 30, [255, 255, 255]);
    const diff = await diffPngBuffers(base, curr);

    expect(diff.dimensionMismatch).toBe(true);
    expect(diff.width).toBe(20);
    expect(diff.height).toBe(30);
    expect(diff.mismatchPixels).toBeGreaterThan(0);
    expect(inspectPngBuffer(diff.diffPng).valid).toBe(true);
  });

  it("computes deterministic design & SEO scores and prioritized fix hints", () => {
    const { design, seo, topIssues } = buildAuditsFromRaw(
      {
        overflowPx: 36,
        horizontalOverflowElements: [{ selector: "section.hero", overflowPx: 36 }],
        brokenImages: [{ src: "https://cdn.example.com/missing.png", alt: "Hero" }],
        missingAltImages: 1,
        contrastFailures: [{ selector: "p.muted", ratio: 2.1, required: 4.5, text: "Low contrast" }],
        tinyFonts: [{ selector: "span.fine", sizePx: 10, text: "Fine print" }],
        smallTapTargets: [],
        headingLevels: [1, 3],
        title: "Demo Site",
        metaDescription: null,
        canonicalUrl: null,
        h1Count: 1,
        h1Text: "Welcome",
        lang: "en",
        viewportMeta: "width=device-width, initial-scale=1",
        ogTitle: null,
        ogImage: null,
        robotsMeta: null,
        structuredDataCount: 0,
        cwv: { ttfbMs: 90, fcpMs: 320, lcpMs: 850, cls: 0.01, domReadyMs: 280 },
      },
      1,
      1
    );

    expect(design.designScore).toBeLessThan(80);
    expect(seo.seoScore).toBeLessThan(90);
    expect(topIssues[0]?.severity).toBe("high");
    expect(topIssues.some((i) => i.id === "horizontal-overflow")).toBe(true);
  });
});
