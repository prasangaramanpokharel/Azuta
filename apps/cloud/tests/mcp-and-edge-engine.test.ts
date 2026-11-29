import { describe, expect, it, vi } from "vitest";

vi.mock("cloudflare:workers", () => ({
  env: {},
}));

import { runEdgeCheck } from "../lib/edge-engine";
import { handleMcpHttpRequest } from "../lib/mcp-server";
import { encodePng } from "../lib/png-diff";

async function createTestPngBuffer(r: number, g: number, b: number): Promise<Buffer> {
  const rgba = new Uint8Array(32 * 24 * 4);
  for (let i = 0; i < rgba.byteLength; i += 4) {
    rgba[i] = r;
    rgba[i + 1] = g;
    rgba[i + 2] = b;
    rgba[i + 3] = 255;
  }
  const png = await encodePng(rgba, 32, 24);
  return Buffer.from(png.buffer, png.byteOffset, png.byteLength);
}

async function createFakeBrowser(pngColor: [number, number, number]) {
  const pngBytes = await createTestPngBuffer(pngColor[0], pngColor[1], pngColor[2]);
  return {
    async newContext() {
      const listeners = new Map<string, Array<(arg: any) => void>>();
      const page = {
        url: () => "https://example.com/",
        route: vi.fn(async () => undefined),
        on: vi.fn((event: string, fn: (arg: any) => void) => {
          const list = listeners.get(event) ?? [];
          list.push(fn);
          listeners.set(event, list);
        }),
        goto: vi.fn(async () => ({ status: () => 200 })),
        waitForTimeout: vi.fn(async () => undefined),
        screenshot: vi.fn(async () => pngBytes),
        evaluate: vi.fn(async (arg: unknown) => {
          if (typeof arg === "string" && arg.includes("overflowPx")) {
            return {
              overflowPx: 0,
              horizontalOverflowElements: [],
              brokenImages: [],
              missingAltImages: 0,
              contrastFailures: [],
              tinyFonts: [],
              smallTapTargets: [],
              headingLevels: [1, 2],
              title: "Example Cloud Domain Title",
              metaDescription: "Clean responsive site verified on edge.",
              canonicalUrl: "https://example.com/",
              h1Count: 1,
              h1Text: "Example Domain",
              lang: "en",
              viewportMeta: "width=device-width, initial-scale=1",
              ogTitle: "Example",
              ogImage: null,
              robotsMeta: null,
              structuredDataCount: 0,
              cwv: { ttfbMs: 45, fcpMs: 180, lcpMs: 420, cls: 0, domReadyMs: 160 },
            };
          }
          return undefined;
        }),
      };
      return {
        addInitScript: vi.fn(async () => undefined),
        newPage: vi.fn(async () => page),
        close: vi.fn(async () => undefined),
      };
    },
    async close() {
      return undefined;
    },
  } as any;
}

function createInMemoryEnv() {
  const r2Objects = new Map<string, { body: Uint8Array; contentType: string }>();
  const jobRows = new Map<string, any>();

  const ARTIFACTS_R2 = {
    async put(key: string, value: Uint8Array | string, opts?: any) {
      const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
      r2Objects.set(key, {
        body: bytes,
        contentType: opts?.httpMetadata?.contentType ?? "application/octet-stream",
      });
    },
    async get(key: string) {
      const item = r2Objects.get(key);
      if (!item) return null;
      return {
        httpEtag: '"test-etag"',
        body: item.body,
        async arrayBuffer() {
          return item.body.buffer.slice(item.body.byteOffset, item.body.byteOffset + item.body.byteLength);
        },
        writeHttpMetadata(h: Headers) {
          h.set("content-type", item.contentType);
        },
      };
    },
  } as unknown as R2Bucket;

  const DB = {
    prepare(sql: string) {
      return {
        bind(...args: any[]) {
          return {
            async run() {
              if (sql.includes("INSERT INTO jobs")) {
                jobRows.set(args[0], {
                  id: args[0],
                  url: args[1],
                  status: args[2],
                  mode: args[3],
                  design_score: args[4],
                  overflow_px: args[5],
                  broken_images: args[6],
                  console_errors: args[7],
                  http_status: args[8],
                  duration_ms: args[9],
                  brief_json: args[10],
                  created_at: args[11],
                });
              }
              return { success: true };
            },
            async first() {
              if (sql.includes("FROM jobs WHERE id = ?")) {
                return jobRows.get(args[0]) ?? null;
              }
              return null;
            },
            async all() {
              return { results: Array.from(jobRows.values()) };
            },
          };
        },
      };
    },
  } as unknown as D1Database;

  return { r2Objects, jobRows, env: { ARTIFACTS_R2, DB } };
}

describe("Edge Check Engine + Remote MCP Streamable HTTP", () => {
  it("persists R2 screenshots/HTML/JSON, inserts D1 row, and diffs against baselineJobId", async () => {
    const store = createInMemoryEnv();

    const first = await runEdgeCheck({
      baseOrigin: "https://webintel-cloud.incpractical.workers.dev",
      env: store.env,
      browserOverride: await createFakeBrowser([240, 240, 240]),
      input: {
        url: "https://example.com",
        mode: "ui",
        viewport: "responsive",
        fullPage: true,
        waitUntil: "load",
      },
    });

    expect(first.status).toBe("success");
    expect(first.design.designScore).toBe(100);
    expect(first.artifacts.desktopPngKey).toBeTruthy();
    expect(first.artifacts.mobilePngKey).toBeTruthy();
    expect(store.r2Objects.has(first.artifacts.reportKey)).toBe(true);
    expect(store.jobRows.has(first.jobId)).toBe(true);

    // Run second check with changed screenshot pixels against baselineJobId
    const second = await runEdgeCheck({
      baseOrigin: "https://webintel-cloud.incpractical.workers.dev",
      env: store.env,
      browserOverride: await createFakeBrowser([10, 120, 250]),
      input: {
        url: "https://example.com",
        mode: "compare",
        viewport: "desktop",
        fullPage: true,
        baselineJobId: first.jobId,
        waitUntil: "load",
      },
    });

    expect(second.compare).toBeDefined();
    expect(second.compare!.mismatchPercent).toBe(100);
    expect(store.r2Objects.has(second.artifacts.diffPngKey!)).toBe(true);
  });

  it("handles Streamable HTTP MCP tools/list and webintel_ui_check", async () => {
    const store = createInMemoryEnv();
    const listReq = new Request("https://webintel-cloud.incpractical.workers.dev/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
        params: {},
      }),
    });

    const listRes = await handleMcpHttpRequest(listReq, {
      baseOrigin: "https://webintel-cloud.incpractical.workers.dev",
      clientIp: "203.0.113.10",
      env: store.env,
      browserOverride: await createFakeBrowser([255, 255, 255]),
    });

    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      result?: { tools?: Array<{ name: string }> };
    };
    const names = listJson.result?.tools?.map((t) => t.name) ?? [];
    expect(names).toContain("webintel_ui_check");
    expect(names).toContain("webintel_seo_audit");
    expect(names).toContain("webintel_compare");
  });
});
