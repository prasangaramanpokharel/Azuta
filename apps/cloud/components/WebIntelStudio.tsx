"use client";

import { useEffect, useState } from "react";
import type { EdgeCheckBrief, JobListItem, ViewportPreset } from "../lib/types";

interface Props {
  initialJobs: JobListItem[];
}

export function WebIntelStudio({ initialJobs }: Props) {
  const [url, setUrl] = useState("https://example.com");
  const [viewport, setViewport] = useState<ViewportPreset>("responsive");
  const [compareUrl, setCompareUrl] = useState("");
  const [baselineJobId, setBaselineJobId] = useState("");
  const [authToken, setAuthToken] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [brief, setBrief] = useState<EdgeCheckBrief | null>(null);
  const [jobs, setJobs] = useState<JobListItem[]>(initialJobs);
  const [copiedMcp, setCopiedMcp] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [origin, setOrigin] = useState("https://webintel-cloud.incpractical.workers.dev");

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(window.location.origin);
    }
  }, []);

  async function refreshJobs() {
    try {
      const res = await fetch("/api/jobs?limit=12");
      const data = (await res.json()) as { ok?: boolean; jobs?: JobListItem[] };
      if (data.ok && Array.isArray(data.jobs)) {
        setJobs(data.jobs);
      }
    } catch {
      // ignore transient list refresh failure
    }
  }

  async function handleRunCheck(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const payload: Record<string, unknown> = {
        url: url.trim(),
        viewport,
        mode: compareUrl.trim() || baselineJobId.trim() ? "compare" : "ui",
        fullPage: true,
      };
      if (compareUrl.trim()) payload.compareUrl = compareUrl.trim();
      if (baselineJobId.trim()) payload.baselineJobId = baselineJobId.trim();
      if (authToken.trim()) payload.authToken = authToken.trim();

      const res = await fetch("/api/check", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        brief?: EdgeCheckBrief;
        error?: string;
      };

      if (!res.ok || !data.ok || !data.brief) {
        setError(data.error ?? `Request failed with HTTP ${res.status}`);
      } else {
        setBrief(data.brief);
        await refreshJobs();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  async function loadExistingJob(jobId: string) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`);
      const data = (await res.json()) as {
        ok?: boolean;
        brief?: EdgeCheckBrief;
        error?: string;
      };
      if (res.ok && data.ok && data.brief) {
        setBrief(data.brief);
      } else {
        setError(data.error ?? "Failed to load stored job");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  const mcpUrl = `${origin}/mcp`;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-8 sm:px-6 lg:px-8">
      {/* Header */}
      <header className="flex flex-col gap-4 border-b border-slate-800/80 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 rounded-full border border-orange-500/30 bg-orange-500/10 px-3 py-1 text-xs font-medium text-orange-300">
            <span className="h-2 w-2 rounded-full bg-orange-400" />
            Cloudflare Workers &bull; vinext + Browser Rendering + R2 + D1
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
            WebIntel Cloud
          </h1>
          <p className="max-w-2xl text-sm leading-6 text-slate-400">
            Zero-install edge UI, responsive layout, SEO, Core Web Vitals, and pixelmatch visual diff studio. Runs in Cloudflare Chromium isolates with SSRF protection.
          </p>
        </div>

        <div className="flex flex-col gap-1.5 rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-xs">
          <span className="font-semibold uppercase tracking-wider text-slate-400">
            Remote MCP Endpoint
          </span>
          <div className="flex items-center gap-2">
            <code className="max-w-[260px] truncate rounded bg-slate-950 px-2 py-1 text-sky-300">
              {mcpUrl}
            </code>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(mcpUrl);
                setCopiedMcp(true);
                setTimeout(() => setCopiedMcp(false), 1800);
              }}
              className="rounded-md bg-slate-800 px-2.5 py-1 font-medium text-slate-200 hover:bg-slate-700"
            >
              {copiedMcp ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      </header>

      {/* Main Inspection Form */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 shadow-xl sm:p-6">
        <form onSubmit={handleRunCheck} className="flex flex-col gap-4">
          <div className="grid gap-3 md:grid-cols-[1fr_200px_auto]">
            <div>
              <label htmlFor="target-url" className="mb-1.5 block text-xs font-medium text-slate-400">
                Public Target URL
              </label>
              <input
                id="target-url"
                type="url"
                required
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://your-site.com"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="viewport-select" className="mb-1.5 block text-xs font-medium text-slate-400">
                Viewport Preset
              </label>
              <select
                id="viewport-select"
                value={viewport}
                onChange={(e) => setViewport(e.target.value as ViewportPreset)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white focus:border-sky-500 focus:outline-none"
              >
                <option value="responsive">Responsive (Desktop + iPhone 15)</option>
                <option value="desktop">Desktop (1440px)</option>
                <option value="iphone-15">iPhone 15 (390px)</option>
              </select>
            </div>

            <div className="flex items-end">
              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-xl bg-sky-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-60 md:w-auto"
              >
                {loading ? "Inspecting..." : "Run Cloud Check"}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <div className="flex flex-wrap items-center gap-2">
              <span>Quick test:</span>
              {["https://example.com", "https://developers.cloudflare.com"].map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => setUrl(sample)}
                  className="rounded-md border border-slate-800 bg-slate-950/70 px-2 py-1 text-slate-300 hover:border-slate-700 hover:text-white"
                >
                  {sample.replace("https://", "")}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setShowAdvanced((prev) => !prev)}
              className="text-sky-400 hover:text-sky-300"
            >
              {showAdvanced ? "Hide Compare / Auth options" : "+ Visual Diff & Auth options"}
            </button>
          </div>

          {showAdvanced && (
            <div className="grid gap-3 border-t border-slate-800/80 pt-4 sm:grid-cols-3">
              <div>
                <label htmlFor="compare-url" className="mb-1 block text-xs text-slate-400">
                  Compare Against URL (optional)
                </label>
                <input
                  id="compare-url"
                  type="text"
                  value={compareUrl}
                  onChange={(e) => setCompareUrl(e.target.value)}
                  placeholder="https://baseline.example.com"
                  className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-600 focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="baseline-job" className="mb-1 block text-xs text-slate-400">
                  Or Baseline Job ID (from R2)
                </label>
                <input
                  id="baseline-job"
                  type="text"
                  value={baselineJobId}
                  onChange={(e) => setBaselineJobId(e.target.value)}
                  placeholder="job-17..."
                  className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-600 focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="auth-token" className="mb-1 block text-xs text-slate-400">
                  Origin-Scoped Bearer Token (never saved)
                </label>
                <input
                  id="auth-token"
                  type="password"
                  value={authToken}
                  onChange={(e) => setAuthToken(e.target.value)}
                  placeholder="Optional JWT / API token"
                  className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-600 focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>
          )}
        </form>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
            {error}
          </div>
        )}
      </section>

      {/* Active Result */}
      {brief && (
        <section className="space-y-6 rounded-2xl border border-slate-800 bg-slate-900/60 p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 pb-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-sky-300">
                  {brief.jobId}
                </span>
                <span>HTTP {brief.httpStatus ?? "N/A"}</span>
                <span>&bull; {brief.durationMs}ms</span>
              </div>
              <h2 className="break-all text-lg font-semibold text-white">{brief.finalUrl}</h2>
            </div>

            <div className="flex flex-wrap gap-2 text-xs">
              <a
                href={brief.artifacts.reportUrl}
                target="_blank"
                rel="noreferrer"
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-medium text-slate-200 hover:border-slate-500"
              >
                HTML Report
              </a>
              <a
                href={brief.artifacts.manifestUrl}
                target="_blank"
                rel="noreferrer"
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-medium text-slate-200 hover:border-slate-500"
              >
                JSON Brief
              </a>
              <button
                type="button"
                onClick={() => setBaselineJobId(brief.jobId)}
                className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 font-medium text-sky-300 hover:bg-sky-500/20"
              >
                Use as Diff Baseline
              </button>
            </div>
          </div>

          {/* Scorecards */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <MetricCard label="Design Score" value={`${brief.design.designScore}/100`} tone={brief.design.designScore >= 85 ? "emerald" : "amber"} />
            <MetricCard label="SEO Score" value={`${brief.seo.seoScore}/100`} tone={brief.seo.seoScore >= 85 ? "emerald" : "amber"} />
            <MetricCard label="Overflow" value={`${brief.design.overflowPx}px`} tone={brief.design.overflowPx === 0 ? "emerald" : "rose"} />
            <MetricCard label="LCP" value={brief.cwv.lcpMs !== null ? `${brief.cwv.lcpMs}ms` : "—"} />
            <MetricCard label="Console Errors" value={String(brief.design.consoleErrors)} tone={brief.design.consoleErrors === 0 ? "emerald" : "rose"} />
          </div>

          {brief.compare && (
            <div className="rounded-xl border border-indigo-500/30 bg-indigo-950/30 p-4 text-sm text-indigo-100">
              <strong>Visual Regression Diff:</strong> {brief.compare.mismatchPercent}% pixel mismatch (
              {brief.compare.mismatchPixels.toLocaleString()} / {brief.compare.totalPixels.toLocaleString()} px vs{" "}
              <code className="text-indigo-300">{brief.compare.baselineSource}</code>)
              {brief.compare.dimensionMismatch && " — normalized height difference cleanly."}
            </div>
          )}

          {/* Findings + AI Fix Prompt */}
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="space-y-3">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
                Prioritized Issues ({brief.topIssues.length})
              </h3>
              {brief.topIssues.length === 0 ? (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-4 text-sm text-emerald-200">
                  All layout, contrast, image, and runtime checks passed cleanly.
                </div>
              ) : (
                brief.topIssues.map((issue) => (
                  <div
                    key={issue.id}
                    className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 text-sm"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                          issue.severity === "high"
                            ? "bg-rose-500/20 text-rose-300"
                            : issue.severity === "medium"
                              ? "bg-amber-500/20 text-amber-300"
                              : "bg-sky-500/20 text-sky-300"
                        }`}
                      >
                        {issue.severity}
                      </span>
                      <span className="text-xs uppercase text-slate-500">{issue.category}</span>
                      <span className="font-semibold text-white">{issue.title}</span>
                    </div>
                    <p className="mt-1.5 text-xs text-slate-400">{issue.detail}</p>
                    <p className="mt-1.5 text-xs text-sky-300">Fix: {issue.fixHint}</p>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
                  AI Agent Fix Prompt
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(brief.aiPromptHint);
                    setCopiedPrompt(true);
                    setTimeout(() => setCopiedPrompt(false), 1800);
                  }}
                  className="rounded-md bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700"
                >
                  {copiedPrompt ? "Copied" : "Copy Prompt"}
                </button>
              </div>
              <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-xs leading-5 text-slate-300">
                {brief.aiPromptHint}
              </pre>
            </div>
          </div>

          {/* Screenshots Gallery */}
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {brief.artifacts.desktopUrl && (
              <ArtifactImageCard title="Desktop (1440px)" src={brief.artifacts.desktopUrl} />
            )}
            {brief.artifacts.mobileUrl && (
              <ArtifactImageCard title="iPhone 15 (390px)" src={brief.artifacts.mobileUrl} />
            )}
            {brief.artifacts.diffUrl && (
              <ArtifactImageCard
                title={`Pixel Diff (${brief.compare?.mismatchPercent ?? 0}%)`}
                src={brief.artifacts.diffUrl}
              />
            )}
          </div>
        </section>
      )}

      {/* Recent D1 Checks */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-5 sm:p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
            Recent Public Inspections (D1)
          </h2>
          <button
            type="button"
            onClick={refreshJobs}
            className="text-xs text-slate-400 hover:text-white"
          >
            Refresh
          </button>
        </div>

        {jobs.length === 0 ? (
          <p className="text-sm text-slate-500">
            No inspections stored yet. Run a check above to store screenshots in R2 and audit history in D1.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2 pr-4 font-medium">Target URL</th>
                  <th className="py-2 pr-4 font-medium">Design</th>
                  <th className="py-2 pr-4 font-medium">Overflow</th>
                  <th className="py-2 pr-4 font-medium">Errors</th>
                  <th className="py-2 pr-4 font-medium">Duration</th>
                  <th className="py-2 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {jobs.map((job) => (
                  <tr key={job.id} className="hover:bg-slate-800/30">
                    <td className="max-w-xs truncate py-2.5 pr-4 font-medium text-slate-200">
                      {job.url}
                    </td>
                    <td className="py-2.5 pr-4 text-sky-300">
                      {job.designScore !== null ? `${job.designScore}/100` : "—"}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-300">
                      {job.overflowPx !== null ? `${job.overflowPx}px` : "—"}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-300">{job.consoleErrors ?? 0}</td>
                    <td className="py-2.5 pr-4 text-slate-400">
                      {job.durationMs !== null ? `${job.durationMs}ms` : "—"}
                    </td>
                    <td className="py-2.5">
                      <button
                        type="button"
                        onClick={() => loadExistingJob(job.id)}
                        className="text-sky-400 hover:text-sky-300"
                      >
                        View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function MetricCard({
  label,
  value,
  tone = "sky",
}: {
  label: string;
  value: string;
  tone?: "sky" | "emerald" | "amber" | "rose";
}) {
  const toneClass =
    tone === "emerald"
      ? "text-emerald-300"
      : tone === "amber"
        ? "text-amber-300"
        : tone === "rose"
          ? "text-rose-300"
          : "text-sky-300";

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
      <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">{label}</div>
      <div className={`mt-1 text-2xl font-bold ${toneClass}`}>{value}</div>
    </div>
  );
}

function ArtifactImageCard({ title, src }: { title: string; src: string }) {
  return (
    <figure className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
      <figcaption className="flex items-center justify-between border-b border-slate-800 px-3 py-2 text-xs font-medium text-slate-300">
        <span>{title}</span>
        <a
          href={src}
          target="_blank"
          rel="noreferrer"
          className="text-sky-400 hover:text-sky-300"
        >
          Open
        </a>
      </figcaption>
      <div className="max-h-96 overflow-y-auto bg-slate-900">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={title} className="block h-auto w-full" loading="lazy" />
      </div>
    </figure>
  );
}
