---
name: uiUx-work
description: Master UI/UX inspection, component selection, content clarity, icon discipline, and iterative /loop visual improvement workflow powered by @skillfullstack/webintel.
---

# UI/UX Work & Iterative Visual Engineering (`uiUx-work`)

Use this skill whenever designing, auditing, or improving a landing page, web app, or component library with `@skillfullstack/webintel`.

---

## 1. Fast Single-Call Loop (`/loop` or `/goal` Workflow)

Run UI improvements as a deterministic **Capture + Design Audit -> Edit -> Re-Capture + Compare** loop:

1. **Single-Call Baseline (`webintel_ui_check` MCP tool OR `webintel ui-check` CLI)**:
   ```bash
   npx webintel ui-check <URL> --allow-private
   ```
   *(If connected via MCP, call `webintel_ui_check` directly—Chromium stays warm in memory with `0ms` cold launch on every repeat step!)*
   - Automatically runs `desktop` + `iphone-15` **in parallel**, extracts all sections in `~25ms` via Sharp, runs deterministic WCAG contrast / tap-target / clipped-text / stuck-`opacity: 0` / icon-clutter Design Audit (`designScore` 0–100), and prints a compact `aiBrief`.

2. **Inspect Visuals + `aiBrief` Together**:
   - Review `aiBrief.topDesignIssues[]` (exact selector + `fixHint` + `designScore`) and open the desktop/mobile/section PNGs.

3. **Apply Focused Code Improvements** (following the 5 Audit Pillars below).

4. **Single-Call Re-Capture & Auto-Compare (`webintel_ui_loop_step` MCP tool OR CLI)**:
   ```bash
   npx webintel ui-check <URL> --allow-private --compare-with <beforeJobId>
   ```
   Returns `designScoreDelta`, `diffPercent`, `ssim`, and `diff.png` in one call!

5. **Repeat** until all acceptance gates pass:
   - `designScore >= 90` with zero `critical` design issues
   - `horizontalOverflowPx === 0` on `desktop`, `tablet`, and `iphone-15`
   - `consoleErrorCount === 0` and `pageErrorCount === 0`
   - `imagesSummary.broken === 0`
   - Clear hierarchy, readable copy, purposeful component choice, clean spacing.

---

## 2. Five Mandatory UI/UX Audit Pillars

### Pillar A: Component Inventory & Content Fit
Before writing custom markup, **inspect all existing UI components** in the target repository (e.g. `src/components/ui/`, `components/`, design tokens):
- Map content to the *best-fitting* existing component:
  - Short feature comparisons -> clean **Table** or **2-3 column comparison cards** (not walls of text)
  - Multi-step workflows -> numbered **Stepper / Timeline**
  - Questions/objections -> **Accordion**
  - Plans/tiers -> **Pricing Cards** with clear primary highlight
  - Dense metric highlights -> **Stat / KPI Strip**
- Reuse existing `Button`, `Card`, `Badge`, `Tabs`, `Accordion`, `Dialog` primitives instead of duplicating inline styles.

### Pillar B: Icon Discipline (Zero Icon Clutter)
- Use icons **only where they aid instant scanning** (navigation affordances, feature category markers, external links, status badges, primary action arrows).
- **Remove** decorative icons placed before every list item, word, or paragraph when text alone is cleaner.
- Enforce consistent size (`16px`/`20px`), stroke width, and vertical alignment with adjacent typography.

### Pillar C: Section Content Clarity & User Friendliness
For **every** section screenshot:
1. Can a first-time visitor understand *what this product does, who it's for, and what to click* within **5 seconds**?
2. Replace jargon or dense multi-sentence paragraphs with concise headlines (`6-10 words`), scannable subheads, and concrete outcomes.
3. Verify CTA labels are specific (`Start free audit`, `View live demo`) rather than vague (`Submit`, `Click here`).

### Pillar D: Section Positioning & Page Narrative Order
Verify each section belongs in its current vertical position:
1. **Above the Fold (Hero)**: Clear value proposition + primary CTA + secondary action + authentic product visual/preview.
2. **Trust / Social Proof**: Logos, metrics, or live proof right below hero.
3. **Core Capabilities / How It Works**: Problem -> solution flow before deep specs.
4. **Deep Dive / Interactive Demo / Comparison**: Concrete differentiation.
5. **Pricing / FAQ / Risk Reversal**: Answer objections before the final ask.
6. **Final CTA & Clean Footer**: Clear closing action + organized navigation.
If a section feels misplaced (e.g., FAQ before explaining the product, or pricing buried with no context), reorder it.

### Pillar E: Responsive Craft, Typography & Visual Rhythm
- Consistent container max-width (`max-w-6xl` / `max-w-7xl`) and horizontal padding across all sections.
- Intentional vertical spacing scale (`py-16 md:py-24`) with breathing room around cards and headings.
- Strong foreground/background contrast (`>= 4.5:1` body text, `>= 3:1` large headings/controls).
- Zero text truncation, overlapping sticky headers, or squeezed mobile buttons at `393px` width (`iphone-15`).
