---
name: uiUx-work
description: Master UI/UX inspection, component selection, content clarity, icon discipline, and iterative /loop visual improvement workflow powered by @skillfullstack/webintel.
---

# UI/UX Work & Iterative Visual Engineering (`uiUx-work`)

Use this skill whenever designing, auditing, or improving a landing page, web app, or component library with `@skillfullstack/webintel`.

---

## 1. Core Loop (`/loop` or `/goal` Workflow)

Run UI improvements as a deterministic **Capture -> Audit -> Edit -> Re-Capture -> Compare** loop:

1. **Baseline Capture (Desktop + Tablet + Mobile + Sections)**:
   ```bash
   npx webintel capture <URL> \
     --allow-private \
     --mode responsive \
     --with-sections \
     --freeze-animations \
     --pause-media \
     --output ./webintel-store \
     --report json,html,markdown,sarif
   ```
   > For very tall pages (>14,000px or 3x DPR mobile), `--with-sections` writes clean section screenshots under `./webintel-store/images/<jobId>/pages/<route>/<viewport>/sections/` so you can inspect every section individually without squinting at a tiny full-page zoom.

2. **Inspect Visuals + `manifest.json` Together**:
   - Open every viewport PNG (`desktop`, `tablet`, `iphone-15`) and section PNG.
   - Read `./webintel-store/metadata/<jobId>/manifest.json` (`horizontalOverflowPx`, `imagesSummary`, `accessibilitySummary`, `consoleErrorCount`).

3. **Apply Focused Code Improvements** (following the 5 Audit Pillars below).

4. **Re-Capture & Deterministic Compare**:
   ```bash
   npx webintel compare \
     ./webintel-store/images/<beforeJobId>/pages/<route>/desktop/full-page.png \
     ./webintel-store/images/<afterJobId>/pages/<route>/desktop/full-page.png \
     --out-dir ./webintel-store/compare/desktop-iter-1
   ```
   Inspect `diff.png` + `comparison.json` (`diffPercent`, `ssim`, `regions[]`) to verify every visual edit landed without breaking neighboring sections.

5. **Repeat** until all acceptance gates pass:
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
