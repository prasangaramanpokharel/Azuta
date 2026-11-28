---
name: e2e-testing
description: Master end-to-end functional, authenticated Bearer-token, interactive state-flow, and visual regression testing playbook powered by @skillfullstack/webintel.
---

# End-to-End Testing & Verification (`e2e-testing`)

Use this skill to verify real browser user journeys, authenticated pages, API-backed UI states, and CI regression gates deterministically.

---

## 1. Interactive Flow Testing (`mode: "interactive"`)

Test multi-step user journeys (login forms, modals, filters, checkout, drawers) and capture evidence at each state transition:

```ts
import { createCaptureEngine } from "@skillfullstack/webintel";

const engine = createCaptureEngine({ outputDir: "./store", headless: true });

try {
  const result = await engine.run({
    url: "http://localhost:3000/app",
    security: { allowlist: ["localhost", "127.0.0.1"] },
    capture: {
      mode: "interactive",
      fullPage: false,
      steps: [
        { name: "01-landing", action: "waitForSelector", selector: "#cta", capture: true },
        { name: "02-open-modal", action: "click", selector: "#cta", capture: true },
        { name: "03-fill-form", action: "fill", selector: "input[name='email']", value: "qa@example.com", capture: true },
        { name: "04-submit", action: "click", selector: "button[type='submit']", capture: true },
        { name: "05-success", action: "waitForSelector", selector: "[data-testid='success-banner']", capture: true },
      ],
    },
    monitoring: {
      console: true,
      network: true,
      performance: true,
      trace: "on-failure",
      video: "on-failure",
    },
    reporting: { formats: ["json", "html", "junit", "markdown"] },
  });
} finally {
  await engine.close();
}
```

---

## 2. Authenticated URLs & Bearer Token Testing

Never hardcode tokens in configs or leak `Authorization` headers to 3rd-party scripts/CDNs:

```bash
TEST_BEARER_TOKEN="eyJ..." npx webintel capture https://staging.example.com/dashboard \
  --bearer-env TEST_BEARER_TOKEN \
  --strategy hybrid \
  --selector "[data-testid='dashboard-root']" \
  --trace on-failure \
  --report json,html,junit
```

- `auth.allowedAuthOrigins` defaults strictly to the target URL origin.
- `SecretScrubber` masks tokens in logs, `manifest.json`, network ledgers, and HTML/Markdown/SARIF reports.

---

## 3. Visual Regression CI Gate

1. **Approve trusted baseline**:
   ```bash
   npx webintel baseline approve checkout-desktop ./store/images/<jobId>/pages/checkout/full-page.png
   ```
2. **Gate PRs deterministically** (`pixelmatch` + `SSIM` + `maskSelectors` + `freezeAnimations`):
   - Set `visual: { enabled: true, baselineKey: "checkout-desktop", maxDiffPercent: 0.1, minSsim: 0.98, failOnMismatch: true }`.
   - Export `junit` + `markdown` for CI status checks and PR comments.
3. **Debug Failures**: When `trace: "on-failure"` is enabled, open `store/traces/<jobId>/trace.zip` with `npx playwright show-trace`.

---

## 4. Mandatory Pass Criteria

- `manifest.status === "SUCCESS"` (or explicitly triaged `"PARTIAL"`)
- `monitoring.consoleErrorCount === 0` and `monitoring.pageErrorCount === 0`
- `monitoring.failedRequestCount === 0` and `monitoring.httpErrorCount === 0`
- `visualComparison?.passed === true` (when visual gating enabled)
- All `artifacts[].integrity.valid === true` with `blankDetected === false` and `truncatedDetected === false`
