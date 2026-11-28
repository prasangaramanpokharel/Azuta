import type { Page } from "playwright";
import type { InspectionResult } from "../contracts/schemas/manifest.schema.js";

export type AccessibilitySummary = InspectionResult["accessibilitySummary"];

/**
 * Evaluates landmark presence, unlabeled interactive controls (excluding secret values),
 * duplicate IDs, and Playwright's ARIA snapshot.
 */
export async function collectAccessibilitySummary(
  page: Page,
  includeAriaSnapshot: boolean,
): Promise<AccessibilitySummary> {
  const domAudit = await page.evaluate(() => {
    const missingLandmarks: string[] = [];
    if (!document.querySelector("main, [role='main']")) missingLandmarks.push("main");
    if (!document.querySelector("header, [role='banner']")) missingLandmarks.push("banner/header");
    if (!document.querySelector("nav, [role='navigation']")) missingLandmarks.push("navigation");

    let unlabeledInteractiveCount = 0;
    const interactive = document.querySelectorAll<HTMLElement>(
      "button, a[href], input:not([type='hidden']), select, textarea",
    );
    for (const el of interactive) {
      const ariaLabel = el.getAttribute("aria-label")?.trim();
      const ariaLabelledBy = el.getAttribute("aria-labelledby")?.trim();
      const title = el.getAttribute("title")?.trim();
      const text = el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT"
        ? (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent?.trim()) ||
          el.closest("label")?.textContent?.trim() ||
          el.getAttribute("placeholder")?.trim()
        : el.textContent?.trim();

      if (!ariaLabel && !ariaLabelledBy && !title && !text) {
        unlabeledInteractiveCount++;
      }
    }

    const seenIds = new Set<string>();
    let duplicateIdCount = 0;
    for (const el of document.querySelectorAll("[id]")) {
      const id = el.id;
      if (!id) continue;
      if (seenIds.has(id)) duplicateIdCount++;
      else seenIds.add(id);
    }

    return {
      missingLandmarks,
      unlabeledInteractiveCount,
      duplicateIdCount,
    };
  });

  let ariaSnapshot: string | null = null;
  if (includeAriaSnapshot) {
    try {
      ariaSnapshot = await page.locator("body").ariaSnapshot({ timeout: 3_000 });
    } catch {
      ariaSnapshot = null;
    }
  }

  return {
    ariaSnapshot,
    ...domAudit,
  };
}
