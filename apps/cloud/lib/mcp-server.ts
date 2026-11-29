import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import type { Browser } from "@cloudflare/playwright";
import { runEdgeCheck, type EdgeRuntimeEnv } from "./edge-engine";
import { checkAndIncrementRateLimit } from "./security";
import { getJobBriefById, listRecentJobs } from "./storage";

export interface McpHandlerDeps {
  baseOrigin: string;
  clientIp: string;
  env: EdgeRuntimeEnv;
  browserOverride?: Browser;
}

export function createWebIntelMcpServer(deps: McpHandlerDeps): McpServer {
  const server = new McpServer({
    name: "webintel-cloud",
    version: "1.0.0",
  });

  server.registerTool(
    "webintel_ui_check",
    {
      title: "Run Public UI & Visual Check",
      description:
        "Inspect any public URL in headless Chromium on Cloudflare Workers: captures Desktop + iPhone 15 screenshots, scores layout/contrast/overflow/assets (0-100), and persists artifacts to R2/D1.",
      inputSchema: {
        url: z.string().describe("Public http(s) URL to inspect"),
        viewport: z
          .enum(["responsive", "desktop", "iphone-15"])
          .optional()
          .describe("Viewport preset (default: responsive)"),
        fullPage: z.boolean().optional().describe("Capture full page (default: true)"),
        baselineJobId: z
          .string()
          .optional()
          .describe("Optional prior job ID to compute pixelmatch diff against"),
        compareUrl: z
          .string()
          .optional()
          .describe("Optional second public URL to visually diff against"),
        authToken: z
          .string()
          .optional()
          .describe("Optional Bearer token scoped strictly to the target origin"),
      },
    },
    async (args) => {
      const rate = await checkAndIncrementRateLimit(deps.env.DB, deps.clientIp, 30);
      if (!rate.allowed) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `Rate limit exceeded (${rate.limit} checks/hour).`,
            },
          ],
        };
      }

      const brief = await runEdgeCheck({
        baseOrigin: deps.baseOrigin,
        env: deps.env,
        browserOverride: deps.browserOverride,
        input: {
          url: args.url,
          mode: args.baselineJobId || args.compareUrl ? "compare" : "ui",
          viewport: args.viewport ?? "responsive",
          fullPage: args.fullPage ?? true,
          baselineJobId: args.baselineJobId,
          compareUrl: args.compareUrl,
          authToken: args.authToken,
          waitUntil: "load",
        },
      });

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                jobId: brief.jobId,
                url: brief.finalUrl,
                designScore: brief.design.designScore,
                seoScore: brief.seo.seoScore,
                overflowPx: brief.design.overflowPx,
                brokenImages: brief.design.brokenImages,
                consoleErrors: brief.design.consoleErrors,
                cwv: brief.cwv,
                compare: brief.compare,
                topIssues: brief.topIssues,
                artifacts: brief.artifacts,
                aiPromptHint: brief.aiPromptHint,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  server.registerTool(
    "webintel_seo_audit",
    {
      title: "Run Public SEO & Core Web Vitals Audit",
      description:
        "Audits title, meta description, canonical, heading hierarchy, OpenGraph tags, structured data, and runtime Web Vitals for a public URL.",
      inputSchema: {
        url: z.string().describe("Public http(s) URL to audit"),
      },
    },
    async (args) => {
      const rate = await checkAndIncrementRateLimit(deps.env.DB, deps.clientIp, 30);
      if (!rate.allowed) {
        return {
          isError: true,
          content: [{ type: "text", text: `Rate limit exceeded (${rate.limit}/hr).` }],
        };
      }

      const brief = await runEdgeCheck({
        baseOrigin: deps.baseOrigin,
        env: deps.env,
        browserOverride: deps.browserOverride,
        input: {
          url: args.url,
          mode: "seo",
          viewport: "desktop",
          fullPage: true,
          waitUntil: "load",
        },
      });

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                jobId: brief.jobId,
                url: brief.finalUrl,
                seo: brief.seo,
                cwv: brief.cwv,
                reportUrl: brief.artifacts.reportUrl,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  server.registerTool(
    "webintel_compare",
    {
      title: "Compare Two URLs or Against Baseline Job",
      description:
        "Runs pixelmatch visual regression comparison between a public URL and either another URL or a stored R2 baseline job ID.",
      inputSchema: {
        url: z.string().describe("Current public http(s) URL"),
        compareUrl: z.string().optional().describe("Baseline public URL to diff against"),
        baselineJobId: z.string().optional().describe("Prior WebIntel Cloud job ID to diff against"),
        viewport: z.enum(["desktop", "iphone-15"]).optional(),
      },
    },
    async (args) => {
      if (!args.compareUrl && !args.baselineJobId) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: "Provide either compareUrl or baselineJobId to run a visual comparison.",
            },
          ],
        };
      }

      const brief = await runEdgeCheck({
        baseOrigin: deps.baseOrigin,
        env: deps.env,
        browserOverride: deps.browserOverride,
        input: {
          url: args.url,
          mode: "compare",
          viewport: args.viewport ?? "desktop",
          fullPage: true,
          compareUrl: args.compareUrl,
          baselineJobId: args.baselineJobId,
          waitUntil: "load",
        },
      });

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                jobId: brief.jobId,
                compare: brief.compare,
                designScore: brief.design.designScore,
                artifacts: brief.artifacts,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  server.registerTool(
    "webintel_get_job",
    {
      title: "Get Stored Inspection Job",
      description: "Fetches a previously run inspection brief from D1 by jobId.",
      inputSchema: {
        jobId: z.string().describe("The job ID returned by a prior check"),
      },
    },
    async (args) => {
      const brief = await getJobBriefById(deps.env.DB, args.jobId);
      if (!brief) {
        return {
          isError: true,
          content: [{ type: "text", text: `Job ${args.jobId} not found.` }],
        };
      }
      return {
        content: [{ type: "text", text: JSON.stringify(brief, null, 2) }],
      };
    }
  );

  server.registerTool(
    "webintel_list_jobs",
    {
      title: "List Recent Cloud Inspections",
      description: "Lists recent public WebIntel Cloud inspections stored in D1.",
      inputSchema: {
        limit: z.number().int().min(1).max(30).optional(),
      },
    },
    async (args) => {
      const jobs = await listRecentJobs(deps.env.DB, args.limit ?? 10);
      return {
        content: [{ type: "text", text: JSON.stringify({ jobs }, null, 2) }],
      };
    }
  );

  return server;
}

export async function handleMcpHttpRequest(
  request: Request,
  deps: McpHandlerDeps
): Promise<Response> {
  const server = createWebIntelMcpServer(deps);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  await server.connect(transport);
  try {
    const response = await transport.handleRequest(request);
    const headers = new Headers(response.headers);
    headers.set("access-control-allow-origin", "*");
    headers.set("access-control-allow-methods", "GET, POST, DELETE, OPTIONS");
    headers.set(
      "access-control-allow-headers",
      "Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version"
    );
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  } finally {
    await transport.close().catch(() => undefined);
    await server.close().catch(() => undefined);
  }
}
