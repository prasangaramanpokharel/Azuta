import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { WebIntelError } from "../../src/contracts/index.js";
import {
  encodeImageBuffer,
  generateOptimizedCopy,
  stitchVerticalTiles,
  validateImageIntegrity,
} from "../../src/processing/index.js";

async function makePatternedPng(width: number, height: number): Promise<Buffer> {
  return sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { r: 240, g: 245, b: 250, alpha: 1 },
    },
  })
    .composite([
      {
        input: await sharp({
          create: {
            width: Math.max(10, Math.floor(width / 2)),
            height: Math.max(10, Math.floor(height / 2)),
            channels: 4,
            background: { r: 30, g: 64, b: 175, alpha: 1 },
          },
        })
          .png()
          .toBuffer(),
        top: 10,
        left: 10,
      },
    ])
    .png()
    .toBuffer();
}

describe("processing: encoding, stitching & integrity validation", () => {
  it("validates healthy PNG/JPEG/WebP buffers and generates optimized WebP copy", async () => {
    const png = await makePatternedPng(400, 300);
    const integrity = await validateImageIntegrity(png, {
      format: "png",
      expectedWidth: 400,
      expectedHeight: 300,
    });

    expect(integrity.valid).toBe(true);
    expect(integrity.width).toBe(400);
    expect(integrity.height).toBe(300);
    expect(integrity.blankDetected).toBe(false);
    expect(integrity.truncatedDetected).toBe(false);
    expect(integrity.sha256).toHaveLength(64);

    const jpg = await encodeImageBuffer(png, { format: "jpeg", quality: 85 });
    expect(jpg.mimeType).toBe("image/jpeg");
    const jpgMeta = await sharp(jpg.buffer).metadata();
    expect(jpgMeta.format).toBe("jpeg");
    expect(jpgMeta.channels).toBe(3);

    const webp = await encodeImageBuffer(png, { format: "webp", quality: 90 });
    expect(webp.mimeType).toBe("image/webp");

    const opt = await generateOptimizedCopy(png, 200);
    expect(opt.ext).toBe("webp");
    expect(opt.mimeType).toBe("image/webp");
    const optMeta = await sharp(opt.buffer).metadata();
    expect(optMeta.width).toBe(200);
    expect(optMeta.format).toBe("webp");
  });

  it("falls back gracefully to JPEG preview when tall mobile capture exceeds WebP 16,383px limit", async () => {
    // Simulates a tall iphone-15 3x DPR PNG (1179 x 17500)
    const tallMobilePng = await makePatternedPng(1179, 17_500);
    const opt = await generateOptimizedCopy(tallMobilePng, 1440);
    expect(opt.ext).toBe("jpg");
    expect(opt.mimeType).toBe("image/jpeg");
    expect(opt.warning).toContain("16383");
    const optMeta = await sharp(opt.buffer).metadata();
    expect(optMeta.format).toBe("jpeg");
    expect(optMeta.height).toBe(17_500);

    // Explicit primary WebP format fails with clear actionable error rather than opaque Sharp crash
    await expect(
      encodeImageBuffer(tallMobilePng, { format: "webp", quality: 90 }),
    ).rejects.toThrow(/16383px/);
  });

  it("rejects blank frames and corrupt buffers, and flags blank bottom strips on tall pages", async () => {
    const blank = await sharp({
      create: {
        width: 200,
        height: 200,
        channels: 4,
        background: { r: 255, g: 255, b: 255, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    await expect(
      validateImageIntegrity(blank, { format: "png", allowBlankImage: false }),
    ).rejects.toThrow(WebIntelError);

    await expect(
      validateImageIntegrity(Buffer.from("not-an-image"), { format: "png" }),
    ).rejects.toThrow(WebIntelError);

    // Tall image whose top has content and bottom 1000px is solid white
    const topTile = await makePatternedPng(200, 1200);
    const bottomBlank = await sharp({
      create: {
        width: 200,
        height: 1200,
        channels: 4,
        background: { r: 255, g: 255, b: 255, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    const stitched = await stitchVerticalTiles(
      [
        { buffer: topTile, top: 0, left: 0 },
        { buffer: bottomBlank, top: 1200, left: 0 },
      ],
      200,
      2400,
    );

    const tallIntegrity = await validateImageIntegrity(stitched, {
      format: "png",
      expectedWidth: 200,
      expectedHeight: 2800, // intentionally taller expectation to test truncation flag
      checkBottomStrip: true,
    });
    expect(tallIntegrity.bottomStripBlankDetected).toBe(true);
    expect(tallIntegrity.truncatedDetected).toBe(true);
  });
});
