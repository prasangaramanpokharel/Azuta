import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { VisualCompareConfigSchema, WebIntelError } from "../../src/contracts/index.js";
import { LocalFilesystemStorage } from "../../src/storage/index.js";
import { BaselineManager, compareImages } from "../../src/visual/index.js";

async function drawBoxImage(
  width: number,
  height: number,
  box?: { x: number; y: number; w: number; h: number; r: number; g: number; b: number },
): Promise<Buffer> {
  const base = sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { r: 245, g: 247, b: 250, alpha: 1 },
    },
  });

  if (!box) return base.png().toBuffer();

  const overlay = await sharp({
    create: {
      width: box.w,
      height: box.h,
      channels: 4,
      background: { r: box.r, g: box.g, b: box.b, alpha: 1 },
    },
  })
    .png()
    .toBuffer();

  return base.composite([{ input: overlay, left: box.x, top: box.y }]).png().toBuffer();
}

describe("visual & storage: pixelmatch, SSIM, masks, regions, baselines & atomic FS", () => {
  let tmpDir: string;

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "webintel-vis-"));
  });

  afterAll(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it("produces deterministic metrics for identical, modified, and masked images", async () => {
    const imgA = await drawBoxImage(300, 200, { x: 20, y: 20, w: 60, h: 40, r: 30, g: 58, b: 138 });
    const cfg = VisualCompareConfigSchema.parse({ enabled: true });

    const identical = await compareImages(imgA, imgA, cfg, {
      baselinePath: "a.png",
      currentPath: "a.png",
    });
    expect(identical.result.passed).toBe(true);
    expect(identical.result.diffPixels).toBe(0);
    expect(identical.result.diffPercent).toBe(0);
    expect(identical.result.ssim).toBe(1);
    expect(identical.result.regions).toHaveLength(0);

    // Add a 20x20 red block at (120, 80) -> 400 changed pixels
    const redOverlay = await sharp({
      create: { width: 20, height: 20, channels: 4, background: { r: 220, g: 38, b: 38, alpha: 1 } },
    })
      .png()
      .toBuffer();
    const imgB = await sharp(imgA)
      .composite([{ input: redOverlay, left: 120, top: 80 }])
      .png()
      .toBuffer();

    const diffRes = await compareImages(imgA, imgB, cfg, {
      baselinePath: "a.png",
      currentPath: "b.png",
      diffImagePath: "diff.png",
    });
    expect(diffRes.result.passed).toBe(false);
    expect(diffRes.result.diffPixels).toBe(400);
    expect(diffRes.result.ssim).toBeLessThan(1);
    expect(diffRes.result.regions).toHaveLength(1);
    expect(diffRes.result.regions[0]!.x).toBe(120);
    expect(diffRes.result.regions[0]!.y).toBe(80);
    expect(diffRes.result.regions[0]!.width).toBe(20);
    expect(diffRes.result.regions[0]!.height).toBe(20);
    expect(diffRes.diffPngBuffer).not.toBeNull();

    // Apply ignore mask covering the dynamic 20x20 region
    const maskedCfg = VisualCompareConfigSchema.parse({
      enabled: true,
      masks: [{ x: 118, y: 78, width: 24, height: 24, label: "dynamic-clock" }],
    });
    const maskedRes = await compareImages(imgA, imgB, maskedCfg, {
      baselinePath: "a.png",
      currentPath: "b.png",
    });
    expect(maskedRes.result.passed).toBe(true);
    expect(maskedRes.result.diffPixels).toBe(0);
    expect(maskedRes.result.ssim).toBe(1);
    expect(maskedRes.result.appliedMasks).toHaveLength(1);
  });

  it("handles strict vs padded dimension mismatches", async () => {
    const small = await drawBoxImage(200, 100);
    const large = await drawBoxImage(200, 150);

    const strictRes = await compareImages(
      small,
      large,
      VisualCompareConfigSchema.parse({ dimensionMismatchPolicy: "strict" }),
      { baselinePath: "s.png", currentPath: "l.png" },
    );
    expect(strictRes.result.passed).toBe(false);
    expect(strictRes.result.dimensions.matched).toBe(false);

    const paddedRes = await compareImages(
      small,
      large,
      VisualCompareConfigSchema.parse({ dimensionMismatchPolicy: "pad" }),
      { baselinePath: "s.png", currentPath: "l.png" },
    );
    expect(paddedRes.result.dimensions.matched).toBe(false);
    expect(paddedRes.diffPngBuffer).not.toBeNull();
  });

  it("stores baselines safely and blocks traversal in LocalFilesystemStorage", async () => {
    const storage = new LocalFilesystemStorage(tmpDir);
    const baselines = new BaselineManager(storage);
    const img = await drawBoxImage(100, 100);

    await baselines.approveBaseline("home-desktop", img, { url: "https://example.com" });
    expect(await baselines.exists("home-desktop")).toBe(true);
    expect(await baselines.listBaselines()).toContain("home-desktop");

    await expect(storage.writeText("images", "../../escape.txt", "nope")).rejects.toThrow(
      WebIntelError,
    );

    await baselines.pruneBaseline("home-desktop");
    expect(await baselines.exists("home-desktop")).toBe(false);
  });
});
