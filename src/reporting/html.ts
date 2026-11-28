import type { ReportExporter, ReportOutput } from "../contracts/ports.js";
import type { JobManifest, MeasuredMetric } from "../contracts/schemas/manifest.schema.js";

function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderMetricCard(label: string, m: MeasuredMetric | undefined): string {
  const val =
    !m || m.status !== "measured" || m.value === null
      ? `<span class="badge muted">${esc(m?.status ?? "unavailable")}</span>`
      : `<strong>${esc(m.value)} <small>${esc(m.unit)}</small></strong>`;
  const note = m?.note ? `<div class="muted small">${esc(m.note)}</div>` : "";
  return `<div class="card"><div class="label">${esc(label)}</div><div class="value">${val}</div>${note}</div>`;
}

/**
 * Generates a self-contained, zero-CDN interactive HTML report with screenshot gallery,
 * visual diff inspector, readiness phases, CWV metrics, console/network filters, and DOM audit.
 */
export class HtmlReportExporter implements ReportExporter {
  readonly format = "html" as const;

  async export(manifest: JobManifest): Promise<ReportOutput> {
    const screenshots = manifest.artifacts.filter(
      (a) => a.kind === "screenshot" || a.kind === "diff",
    );
    const statusClass =
      manifest.status === "SUCCESS"
        ? "ok"
        : manifest.status === "PARTIAL"
          ? "warn"
          : "err";

    const galleryHtml = screenshots
      .map((a) => {
        const rel = a.kind === "diff" ? `../../diffs/${a.relativePath}` : `../../images/${a.relativePath}`;
        const dims = a.integrity ? `${a.integrity.width}x${a.integrity.height}px` : "";
        const sizeKb = `${(a.byteSize / 1024).toFixed(1)} KB`;
        return `<figure class="shot">
          <img src="${esc(rel)}" alt="${esc(a.label)}" loading="lazy" />
          <figcaption><strong>${esc(a.label)}</strong> <span>${esc(dims)} · ${esc(sizeKb)} · ${esc(a.captureMethod ?? a.kind)}</span></figcaption>
        </figure>`;
      })
      .join("\n");

    const diffArtifact = manifest.artifacts.find((a) => a.kind === "diff");
    const visualHtml = manifest.visualComparison
      ? `<section class="panel">
          <h2>Visual Comparison <span class="badge ${manifest.visualComparison.passed ? "ok" : "err"}">${manifest.visualComparison.passed ? "PASSED" : "FAILED"}</span></h2>
          <div class="grid">
            <div class="card"><div class="label">Diff Pixels</div><div class="value">${manifest.visualComparison.diffPixels} (${manifest.visualComparison.diffPercent}%)</div></div>
            <div class="card"><div class="label">SSIM Score</div><div class="value">${manifest.visualComparison.ssim}</div></div>
            <div class="card"><div class="label">Diff Regions</div><div class="value">${manifest.visualComparison.regions.length}</div></div>
            <div class="card"><div class="label">Applied Masks</div><div class="value">${manifest.visualComparison.appliedMasks.length}</div></div>
          </div>
          ${diffArtifact ? `<div class="diff-wrap"><img src="../../diffs/${esc(diffArtifact.relativePath)}" alt="Visual Diff" /></div>` : ""}
        </section>`
      : "";

    const perf = manifest.monitoring?.performance;
    const perfHtml = perf
      ? `<section class="panel">
          <h2>Performance & Core Web Vitals</h2>
          <div class="grid">
            ${renderMetricCard("TTFB", perf.ttfbMs)}
            ${renderMetricCard("FCP", perf.firstContentfulPaintMs)}
            ${renderMetricCard("LCP", perf.largestContentfulPaintMs)}
            ${renderMetricCard("CLS", perf.cumulativeLayoutShift)}
            ${renderMetricCard("DOM Interactive", perf.domInteractiveMs)}
            ${renderMetricCard("Load Event", perf.loadEventMs)}
            ${renderMetricCard("Transfer Size", perf.totalTransferBytes)}
            ${renderMetricCard("Resources", perf.resourceCount)}
          </div>
        </section>`
      : "";

    const consoleRows = (manifest.monitoring?.consoleEntries ?? [])
      .slice(0, 200)
      .map(
        (c) =>
          `<tr class="c-${esc(c.type)}"><td>${esc(c.type)}</td><td>${esc(c.text)}</td><td>${esc(c.location?.url ?? "")}</td></tr>`,
      )
      .join("\n");

    const networkRows = (manifest.monitoring?.networkRequests ?? [])
      .slice(0, 300)
      .map(
        (n) =>
          `<tr class="${n.failed || (n.status ?? 0) >= 400 ? "row-err" : ""}"><td>${esc(n.method)}</td><td>${esc(n.status ?? "FAIL")}</td><td>${esc(n.resourceType)}</td><td>${esc(n.durationMs ?? "-")} ms</td><td class="mono">${esc(n.url)}</td></tr>`,
      )
      .join("\n");

    const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>WebIntel Report — ${esc(manifest.jobId)}</title>
<style>
  :root { --bg:#0b1120; --panel:#111827; --card:#1f2937; --fg:#f1f5f9; --muted:#94a3b8; --ok:#10b981; --warn:#f59e0b; --err:#ef4444; --border:#334155; }
  * { box-sizing:border-box; }
  body { margin:0; font-family:system-ui,-apple-system,sans-serif; background:var(--bg); color:var(--fg); line-height:1.5; padding:24px; }
  .wrap { max-width:1280px; margin:0 auto; }
  header.hero { display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:16px; background:var(--panel); border:1px solid var(--border); border-radius:12px; padding:20px 24px; margin-bottom:20px; }
  .badge { display:inline-block; padding:3px 10px; border-radius:999px; font-size:12px; font-weight:700; text-transform:uppercase; }
  .badge.ok { background:rgba(16,185,129,.18); color:var(--ok); }
  .badge.warn { background:rgba(245,158,11,.18); color:var(--warn); }
  .badge.err { background:rgba(239,68,68,.18); color:var(--err); }
  .badge.muted { background:rgba(148,163,184,.16); color:var(--muted); }
  .panel { background:var(--panel); border:1px solid var(--border); border-radius:12px; padding:20px 24px; margin-bottom:20px; }
  h1,h2 { margin:0 0 12px; }
  .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(190px,1fr)); gap:12px; }
  .card { background:var(--card); border-radius:8px; padding:12px 14px; }
  .card .label { font-size:12px; color:var(--muted); }
  .card .value { font-size:18px; margin-top:4px; }
  .gallery { display:grid; grid-template-columns:repeat(auto-fit,minmax(320px,1fr)); gap:16px; }
  figure.shot { margin:0; background:var(--card); border-radius:8px; overflow:hidden; border:1px solid var(--border); }
  figure.shot img, .diff-wrap img { width:100%; height:auto; display:block; max-height:680px; object-fit:contain; background:#020617; }
  figcaption { padding:10px 12px; font-size:13px; display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px; }
  table { width:100%; border-collapse:collapse; font-size:13px; }
  th,td { text-align:left; padding:8px 10px; border-bottom:1px solid var(--border); vertical-align:top; }
  th { color:var(--muted); font-weight:600; }
  .mono { font-family:ui-monospace,SFMono-Regular,monospace; word-break:break-all; }
  .row-err td { color:#fca5a5; }
  .small { font-size:12px; }
  .muted { color:var(--muted); }
  input.filter { width:100%; max-width:360px; padding:8px 12px; border-radius:8px; border:1px solid var(--border); background:var(--card); color:var(--fg); margin-bottom:12px; }
</style>
</head>
<body>
<div class="wrap">
  <header class="hero">
    <div>
      <h1>WebIntel Capture Report <span class="badge ${statusClass}">${esc(manifest.status)}</span></h1>
      <div class="mono small">${esc(manifest.requestedUrl)} ${manifest.finalUrl && manifest.finalUrl !== manifest.requestedUrl ? `→ ${esc(manifest.finalUrl)}` : ""}</div>
      <div class="muted small">Job ${esc(manifest.jobId)} · HTTP ${esc(manifest.httpStatus ?? "N/A")} · ${manifest.durationMs} ms</div>
    </div>
    ${manifest.environment ? `<div class="small muted">${esc(manifest.environment.browserEngine)} ${esc(manifest.environment.browserVersion)} · ${manifest.environment.viewport.width}x${manifest.environment.viewport.height}@${manifest.environment.viewport.deviceScaleFactor}x · ${esc(manifest.environment.osPlatform)}</div>` : ""}
  </header>

  ${screenshots.length > 0 ? `<section class="panel"><h2>Artifacts (${screenshots.length})</h2><div class="gallery">${galleryHtml}</div></section>` : ""}
  ${visualHtml}
  ${perfHtml}

  ${manifest.inspection ? `<section class="panel">
    <h2>DOM & Accessibility Audit</h2>
    <div class="grid">
      <div class="card"><div class="label">Title</div><div class="value small">${esc(manifest.inspection.title || "(empty)")}</div></div>
      <div class="card"><div class="label">Horizontal Overflow</div><div class="value">${manifest.inspection.documentDimensions.horizontalOverflowPx} px</div></div>
      <div class="card"><div class="label">Broken Images</div><div class="value">${manifest.inspection.imagesSummary.broken} / ${manifest.inspection.imagesSummary.total}</div></div>
      <div class="card"><div class="label">Unlabeled Controls</div><div class="value">${manifest.inspection.accessibilitySummary.unlabeledInteractiveCount}</div></div>
    </div>
  </section>` : ""}

  ${manifest.monitoring ? `<section class="panel">
    <h2>Console (${manifest.monitoring.consoleEntries.length})</h2>
    <table><thead><tr><th>Type</th><th>Message</th><th>Location</th></tr></thead><tbody>${consoleRows || "<tr><td colspan='3' class='muted'>No console entries</td></tr>"}</tbody></table>
  </section>
  <section class="panel">
    <h2>Network (${manifest.monitoring.networkRequests.length})</h2>
    <input class="filter" placeholder="Filter requests by URL or status..." oninput="for(const r of this.nextElementSibling.tBodies[0].rows){r.style.display=r.textContent.toLowerCase().includes(this.value.toLowerCase())?'':'none';}" />
    <table><thead><tr><th>Method</th><th>Status</th><th>Type</th><th>Duration</th><th>URL</th></tr></thead><tbody>${networkRows}</tbody></table>
  </section>` : ""}
</div>
</body>
</html>`;

    return {
      format: "html",
      filename: "report.html",
      mimeType: "text/html",
      content: html,
    };
  }
}
