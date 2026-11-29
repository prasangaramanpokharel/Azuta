/**
 * Workers-compatible PNG inspection and diff.
 *
 * We deliberately avoid pngjs's sync inflate path (uses `zlib.Inflate.call()`
 * which breaks inside the Workers `nodejs_compat` isolate because native-class
 * constructors can't be called without `new`).
 *
 * Instead we:
 * 1. Read IHDR width/height directly from the PNG binary (bytes 16–23) – zero deps.
 * 2. For pixel diffs we decode IDAT chunks with the Web-standard `DecompressionStream`
 *    ("deflate-raw"), reconstruct scanlines via PNG filter logic, then run pixelmatch.
 */

import pixelmatch from "pixelmatch";

export interface PngInspection {
  valid: boolean;
  width: number;
  height: number;
  byteLength: number;
}

export interface PngDiffOutput {
  width: number;
  height: number;
  totalPixels: number;
  mismatchPixels: number;
  mismatchPercent: number;
  dimensionMismatch: boolean;
  diffPng: Uint8Array;
}

const PNG_SIG = [137, 80, 78, 71, 13, 10, 26, 10];
const MAX_COMPARE_PIXELS = 16_000_000;

/** Read a 4-byte big-endian uint from a Uint8Array */
function readU32BE(buf: Uint8Array, offset: number): number {
  return (
    ((buf[offset] << 24) |
      (buf[offset + 1] << 16) |
      (buf[offset + 2] << 8) |
      buf[offset + 3]) >>>
    0
  );
}

/** Validate PNG signature and read IHDR width/height – no zlib needed. */
export function inspectPngBuffer(bytes: Uint8Array): PngInspection {
  const invalid: PngInspection = { valid: false, width: 0, height: 0, byteLength: bytes.byteLength };
  if (bytes.byteLength < 24) return invalid;

  // Check PNG signature
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_SIG[i]) return invalid;
  }

  // IHDR chunk: 8 bytes sig + 4 len + 4 "IHDR" + 4 width + 4 height = 24 bytes minimum
  const width = readU32BE(bytes, 16);
  const height = readU32BE(bytes, 20);
  if (width === 0 || height === 0) return invalid;

  return { valid: true, width, height, byteLength: bytes.byteLength };
}

// ─── Async PNG decoder (Workers-compatible via DecompressionStream) ───────────

/** Collect all IDAT chunk payloads into one buffer */
function collectIdat(bytes: Uint8Array): Uint8Array {
  const chunks: Uint8Array[] = [];
  let offset = 8; // skip signature
  while (offset + 12 <= bytes.byteLength) {
    const length = readU32BE(bytes, offset);
    const type = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7]
    );
    if (type === "IDAT") {
      chunks.push(bytes.slice(offset + 8, offset + 8 + length));
    }
    offset += 12 + length;
  }
  const total = chunks.reduce((s, c) => s + c.byteLength, 0);
  const combined = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) { combined.set(c, pos); pos += c.byteLength; }
  return combined;
}

/** Decompress zlib-deflate data using DecompressionStream (Web Streams, Workers-native) */
async function inflate(compressed: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate");
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();

  // Ensure ArrayBuffer (not SharedArrayBuffer) for Web Streams
  const buf = new Uint8Array(compressed.byteLength);
  buf.set(compressed);
  writer.write(buf);
  writer.close();

  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  const total = chunks.reduce((s, c) => s + c.byteLength, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) { out.set(c, pos); pos += c.byteLength; }
  return out;
}

/** PNG filter reconstruction for filter types 0–4 */
function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

function unfilterScanlines(raw: Uint8Array, width: number, height: number, bpp: number): Uint8Array {
  const stride = width * bpp;
  const rgba = new Uint8Array(width * height * 4);
  const prev = new Uint8Array(stride);

  for (let y = 0; y < height; y++) {
    const filterType = raw[y * (stride + 1)];
    const src = raw.subarray(y * (stride + 1) + 1, y * (stride + 1) + 1 + stride);
    const dest = new Uint8Array(stride);

    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? dest[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      const v = src[x];

      switch (filterType) {
        case 0: dest[x] = v; break;
        case 1: dest[x] = (v + a) & 0xff; break;
        case 2: dest[x] = (v + b) & 0xff; break;
        case 3: dest[x] = (v + ((a + b) >> 1)) & 0xff; break;
        case 4: dest[x] = (v + paethPredictor(a, b, c)) & 0xff; break;
        default: dest[x] = v;
      }
    }

    // copy to rgba output (bpp=4 → RGBA passthrough; bpp=3 → RGB→RGBA with alpha=255)
    for (let x = 0; x < width; x++) {
      rgba[(y * width + x) * 4 + 0] = dest[x * bpp];
      rgba[(y * width + x) * 4 + 1] = dest[x * bpp + 1];
      rgba[(y * width + x) * 4 + 2] = dest[x * bpp + 2];
      rgba[(y * width + x) * 4 + 3] = bpp === 4 ? dest[x * bpp + 3] : 255;
    }

    prev.set(dest);
  }

  return rgba;
}

interface DecodedPng {
  width: number;
  height: number;
  rgba: Uint8Array;
}

async function decodePng(bytes: Uint8Array): Promise<DecodedPng> {
  const width = readU32BE(bytes, 16);
  const height = readU32BE(bytes, 20);
  const bitDepth = bytes[24];
  const colorType = bytes[25]; // 2=RGB, 6=RGBA, 0=Gray, 4=GrayA

  const bpp =
    colorType === 6 ? 4 :
    colorType === 2 ? 3 :
    colorType === 4 ? 2 :
    1; // grayscale

  // PNG IDAT is zlib-wrapped deflate: pass full IDAT to "deflate" decompressor
  const idat = collectIdat(bytes);

  const raw = await inflate(idat);
  const rgba = unfilterScanlines(raw, width, height, bpp);

  return { width, height, rgba };
}

// ─── Minimal PNG encoder (Workers-compatible, no zlib.Deflate needed) ─────────

function crc32(data: Uint8Array, prev = 0xffffffff): number {
  const table = crc32Table;
  let crc = prev;
  for (let i = 0; i < data.byteLength; i++) {
    crc = table[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const crc32Table = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function writeU32BE(buf: Uint8Array, offset: number, value: number): void {
  buf[offset] = (value >>> 24) & 0xff;
  buf[offset + 1] = (value >>> 16) & 0xff;
  buf[offset + 2] = (value >>> 8) & 0xff;
  buf[offset + 3] = value & 0xff;
}

function makeChunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new TextEncoder().encode(type);
  const chunk = new Uint8Array(12 + data.byteLength);
  writeU32BE(chunk, 0, data.byteLength);
  chunk.set(typeBytes, 4);
  chunk.set(data, 8);
  const crc = crc32(chunk.subarray(4, 8 + data.byteLength));
  writeU32BE(chunk, 8 + data.byteLength, crc);
  return chunk;
}

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  // "deflate" = zlib-wrapped deflate (matches PNG IDAT format)
  const cs = new CompressionStream("deflate");
  const writer = cs.writable.getWriter();
  const reader = cs.readable.getReader();
  // Ensure ArrayBuffer (not SharedArrayBuffer) for Web Streams
  const buf = new Uint8Array(data.byteLength);
  buf.set(data);
  writer.write(buf);
  writer.close();
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  const total = chunks.reduce((s, c) => s + c.byteLength, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) { out.set(c, pos); pos += c.byteLength; }
  return out;
}

export async function encodePng(rgba: Uint8Array, width: number, height: number): Promise<Uint8Array> {
  // Build raw scanline data with filter type 0 (None) for simplicity
  const stride = width * 4;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter type None
    raw.set(rgba.subarray(y * stride, y * stride + stride), y * (stride + 1) + 1);
  }

  // "deflate" mode produces zlib-wrapped output — correct for PNG IDAT
  const idat = await deflate(raw);

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdrData = new Uint8Array(13);
  writeU32BE(ihdrData, 0, width);
  writeU32BE(ihdrData, 4, height);
  ihdrData[8] = 8;  // bit depth
  ihdrData[9] = 6;  // color type RGBA
  ihdrData[10] = 0; ihdrData[11] = 0; ihdrData[12] = 0;

  const ihdr = makeChunk("IHDR", ihdrData);
  const idatChunk = makeChunk("IDAT", idat);
  const iend = makeChunk("IEND", new Uint8Array(0));

  const totalLen = sig.byteLength + ihdr.byteLength + idatChunk.byteLength + iend.byteLength;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  out.set(sig, pos); pos += sig.byteLength;
  out.set(ihdr, pos); pos += ihdr.byteLength;
  out.set(idatChunk, pos); pos += idatChunk.byteLength;
  out.set(iend, pos);
  return out;
}

// ─── Public API ───────────────────────────────────────────────────────────────

export async function diffPngBuffers(
  baselineBytes: Uint8Array,
  currentBytes: Uint8Array,
  threshold = 0.12
): Promise<PngDiffOutput> {
  const [base, curr] = await Promise.all([decodePng(baselineBytes), decodePng(currentBytes)]);

  const dimensionMismatch = base.width !== curr.width || base.height !== curr.height;

  const targetWidth = Math.max(base.width, curr.width);
  let targetHeight = Math.max(base.height, curr.height);

  if (targetWidth * targetHeight > MAX_COMPARE_PIXELS) {
    targetHeight = Math.max(1, Math.floor(MAX_COMPARE_PIXELS / Math.max(1, targetWidth)));
  }

  // Pad canvases to match target size (fill with dark slate #0f172a)
  function padCanvas(src: DecodedPng): Uint8Array {
    if (src.width === targetWidth && src.height === targetHeight) return src.rgba;
    const out = new Uint8Array(targetWidth * targetHeight * 4);
    for (let i = 0; i < out.byteLength; i += 4) {
      out[i] = 15; out[i + 1] = 23; out[i + 2] = 42; out[i + 3] = 255;
    }
    const copyW = Math.min(src.width, targetWidth);
    const copyH = Math.min(src.height, targetHeight);
    for (let y = 0; y < copyH; y++) {
      out.set(src.rgba.subarray(y * src.width * 4, y * src.width * 4 + copyW * 4), y * targetWidth * 4);
    }
    return out;
  }

  const baseRgba = padCanvas(base);
  const currRgba = padCanvas(curr);
  const diffRgba = new Uint8Array(targetWidth * targetHeight * 4);

  const mismatchPixels = pixelmatch(baseRgba, currRgba, diffRgba, targetWidth, targetHeight, { threshold });

  const totalPixels = targetWidth * targetHeight;
  const mismatchPercent = totalPixels > 0 ? Number(((mismatchPixels / totalPixels) * 100).toFixed(2)) : 0;

  const diffPng = await encodePng(diffRgba, targetWidth, targetHeight);

  return { width: targetWidth, height: targetHeight, totalPixels, mismatchPixels, mismatchPercent, dimensionMismatch, diffPng };
}
