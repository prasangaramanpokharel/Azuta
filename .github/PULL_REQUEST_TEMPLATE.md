## Overview
<!-- Concise summary of what this PR changes and why (use Conventional Commit PR titles: feat:, fix:, refactor:, docs:, test:, chore:) -->

Closes #

## Type of Change
- [ ] Feature (`feat:`)
- [ ] Bug fix (`fix:`)
- [ ] Refactoring (`refactor:`)
- [ ] Performance (`perf:`)
- [ ] Security (`security:`)
- [ ] Documentation / Chore (`docs:` / `chore:`)

## Architecture & Impact
- [ ] Breaking API or CLI change (requires semver bump & docs update)
- [ ] New environment variables or auth options documented in `README.md` / `AGENT.md`
- [ ] Modifies SSRF, auth scoping, or secret redaction (`src/security/`)

## Quality & Verification Checklist
- [ ] `npm run typecheck` passes with 0 errors
- [ ] `npm run build` compiles cleanly
- [ ] `npm test` passes (unit, visual, browser, integration, and security suites)
- [ ] No private keys, bearer tokens, cookies, or `store/` artifacts are committed
