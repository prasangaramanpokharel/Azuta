import type { EdgeCheckBrief } from "./types";

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function renderCloudHtmlReport(brief: EdgeCheckBrief): string {
  const issuesHtml =
    brief.topIssues.length === 0
      ? `<p class="ok">No high-priority UI or SEO defects detected.</p>`
      : brief.topIssues
          .map(
            (issue) => `
          <div class="issue severity-${escapeHtml(issue.severity)}">
            <div class="issue-head">
              <span class="badge">${escapeHtml(issue.severity.toUpperCase())}</span>
              <span class="cat">${escapeHtml(issue.category)}</span>
              <strong>${escapeHtml(issue.title)}</strong>
            </div>
            <p class="detail">${escapeHtml(issue.detail)}</p>
            <p class="hint"><strong>Fix:</strong> ${escapeHtml(issue.fixHint)}</p>
          </div>`
          )
          .join("\n");

  const gallery = [
    brief.artifacts.desktopUrl
      ? `<figure><figcaption>Desktop (1440px)</figcaption><img src="${escapeHtml(brief.artifacts.desktopUrl)}" alt="Desktop screenshot"/></figure>`
      : "",
    brief.artifacts.mobileUrl
      ? `<figure><figcaption>Mobile (iPhone 15 - 390px)</figcaption><img src="${escapeHtml(brief.artifacts.mobileUrl)}" alt="Mobile screenshot"/></figure>`
      : "",
    brief.artifacts.diffUrl
      ? `<figure><figcaption>Visual Diff (${brief.compare?.mismatchPercent ?? 0}% mismatch)</figcaption><img src="${escapeHtml(brief.artifacts.diffUrl)}" alt="Diff image"/></figure>`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>WebIntel Cloud Report — ${escapeHtml(brief.url)}</title>
  <style>
    :root { color-scheme: dark; }
    body { margin: 0; padding: 32px 20px; background: #090d16; color: #e2e8f0; font-family: ui-sans-serif, system-ui, sans-serif; }
    .wrap { max-width: 1120px; margin: 0 auto; }
    header { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 16px; border-bottom: 1px solid #1e293b; padding-bottom: 20px; margin-bottom: 24px; }
    h1 { margin: 0; font-size: 22px; }
    .meta { color: #94a3b8; font-size: 13px; }
    .scores { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 24px; }
    .card { background: #111827; border: 1px solid #1f2937; border-radius: 10px; padding: 14px; }
    .card span { display: block; font-size: 12px; color: #94a3b8; }
    .card strong { display: block; font-size: 24px; margin-top: 4px; color: #38bdf8; }
    .issue { background: #111827; border: 1px solid #1f2937; border-left: 4px solid #38bdf8; border-radius: 8px; padding: 14px; margin-bottom: 12px; }
    .severity-high { border-left-color: #f43f5e; }
    .severity-medium { border-left-color: #f59e0b; }
    .severity-low { border-left-color: #38bdf8; }
    .issue-head { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    .badge { font-size: 11px; padding: 2px 6px; border-radius: 4px; background: #1e293b; font-weight: 700; }
    .cat { font-size: 11px; color: #94a3b8; text-transform: uppercase; }
    .detail, .hint { margin: 8px 0 0; font-size: 13px; color: #cbd5e1; }
    .gallery { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px; margin-top: 24px; }
    figure { margin: 0; background: #111827; border: 1px solid #1f2937; border-radius: 10px; overflow: hidden; }
    figcaption { padding: 10px 14px; font-size: 13px; font-weight: 600; border-bottom: 1px solid #1f2937; }
    img { display: block; width: 100%; height: auto; }
    .ok { color: #34d399; font-weight: 600; }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div>
        <h1>WebIntel Cloud Inspection</h1>
        <div class="meta">${escapeHtml(brief.finalUrl)} &bull; Job ${escapeHtml(brief.jobId)} &bull; ${escapeHtml(brief.createdAt)}</div>
      </div>
      <div class="meta">HTTP ${brief.httpStatus ?? "N/A"} &bull; ${brief.durationMs}ms</div>
    </header>
    <section class="scores">
      <div class="card"><span>Design Score</span><strong>${brief.design.designScore}/100</strong></div>
      <div class="card"><span>SEO Score</span><strong>${brief.seo.seoScore}/100</strong></div>
      <div class="card"><span>Overflow</span><strong>${brief.design.overflowPx}px</strong></div>
      <div class="card"><span>LCP</span><strong>${brief.cwv.lcpMs !== null ? `${brief.cwv.lcpMs}ms` : "—"}</strong></div>
      <div class="card"><span>CLS</span><strong>${brief.cwv.cls !== null ? brief.cwv.cls : "—"}</strong></div>
    </section>
    <h2>Prioritized Findings</h2>
    ${issuesHtml}
    <h2>Captured Artifacts</h2>
    <div class="gallery">${gallery}</div>
  </div>
</body>
</html>`;
}
