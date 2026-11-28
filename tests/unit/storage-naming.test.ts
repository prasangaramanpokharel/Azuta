import { describe, expect, it } from "vitest";
import { buildCaptureRelativePath, urlToRoutePath } from "../../src/storage/naming.js";

describe("storage naming: hierarchical route & section paths", () => {
  it("maps index and nested URLs cleanly", () => {
    expect(urlToRoutePath("https://example.com/")).toBe("index");
    expect(urlToRoutePath("https://example.com")).toBe("index");
    expect(urlToRoutePath("http://localhost:3000/iccron")).toBe("iccron");
    expect(urlToRoutePath("http://localhost:3000/iccron/pricing")).toBe("iccron/pricing");
    expect(urlToRoutePath("https://example.com/search?q=test")).toMatch(/^search-q[a-f0-9]{6}$/);
  });

  it("builds scalable nested artifact paths for pages, viewports, and sections", () => {
    expect(
      buildCaptureRelativePath({
        jobId: "job-1",
        routePath: "index",
        filename: "full-page.png",
      }),
    ).toBe("job-1/pages/index/full-page.png");

    expect(
      buildCaptureRelativePath({
        jobId: "job-1",
        routePath: "iccron/pricing",
        viewportLabel: "iphone-15",
        isSection: true,
        filename: "01-hero.png",
      }),
    ).toBe("job-1/pages/iccron/pricing/iphone-15/sections/01-hero.png");
  });
});
