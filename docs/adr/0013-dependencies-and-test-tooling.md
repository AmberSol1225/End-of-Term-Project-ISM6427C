# 0013. Dependencies and test tooling as built

## Status
proposed (software-architect, 2026-12-14). Records the dependency set in `package.json` on that date and the changes recommended for it. Licence checks belong to `attribution-and-licensing`; only `jose` and `@supabase/supabase-js` (MIT, ADR 0010) were checked.

## Context
The `architecture-and-adrs` skill allows these runtime dependencies: `@netlify/functions`, `@netlify/blobs`, `@anthropic-ai/sdk`; and these dev dependencies: `vitest`, `@playwright/test`, `@axe-core/playwright`, `netlify-cli`. Anything else needs an ADR. ADR 0010 added `jose` (functions) and `@supabase/supabase-js` (browser bundle only, copied by `scripts/copy-vendor.mjs`). The built `package.json` also has `esbuild`, `playwright` (pinned exactly to `1.63.0`, not `@playwright/test`) and `typescript`, none of which has an ADR. A usage check on 2026-12-14 found:

| Package | Used by | Finding |
|---|---|---|
| `esbuild` ^0.28.2 | `tests/e2e/host.mjs` bundles every function the way Netlify does (`node_bundler = "esbuild"`) | used; not on the skill's list |
| `playwright` 1.63.0 | `tests/e2e/lib/*.mjs` (own runner `tests/e2e/run.mjs`, no `playwright.config`), `scripts/make-icons.mjs` | used; the library, not `@playwright/test` |
| `@axe-core/playwright` ^4.14.1 | `tests/e2e/smoke-public.mjs`, `tests/e2e/lib/ui.mjs` | used |
| `vitest` ^5.1.2 | `npm run test:unit`, `vitest.config.mjs` | used |
| `netlify-cli` ^27.29.0 | `npm run dev` only; no test or CI step uses it | used for local dev only |
| `typescript` ^5.9.3 | nothing: no `tsconfig.json`, no `tsc` script, no CI step | unused |

Playwright 1.63.0's `playwright-core/browsers.json` expects Chromium revision 1259 (Chrome for Testing 160.0.8195.19). The Claude Code cloud sandbox ships Chromium revision 1243 in `/opt/pw-browsers` with `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`; a launch there on 2026-12-14 reported browser 158.0.8127.88, so the test run used a browser older than the one this Playwright release was built for. Why the launch succeeds with a mismatched revision was not investigated (unverified). The CI workflow runs `npm ci` and then the e2e suite with no `playwright install` step. Whether `npm ci` alone provides a browser on `ubuntu-latest` was not checked (unverified; we expect it does not).

## Decision
We will keep the dependency set, with these rules:
- **esbuild** stays as a dev dependency: the e2e host must bundle functions the way production does, or import-style and bundling bugs (ADR 0012) reach production unseen.
- **playwright** (the library) replaces `@playwright/test` in the allowed list, because the suite uses its own small runner and Playwright is also used to render icons. It stays pinned to an exact version, so the test browser changes only when someone bumps it on purpose. Each bump updates the CI browser install in the same commit.
- **CI installs its browser explicitly:** `npx playwright install --with-deps chromium` before the e2e step, so CI tests the revision the pinned Playwright expects.
- **typescript** stays only if it earns its place: we will add a `typecheck` script (`tsc -p tsconfig.json`, settings in ADR 0012) and run it in CI. If nobody adds it by the end of Wave C, remove the package.
- **netlify-cli** stays as the documented local-dev server (`netlify dev`). CI installs it on every run without using it; its install time was not measured, so revisit only if CI gets slow.
- The skill's dependency policy table is updated to match this ADR in a Claude Code session (`.claude/**` is not editable here).

## Consequences
Every package has a named user and a reason, and the drift between the skill's list and `package.json` is closed. Local sandbox runs and CI runs can still use different Chromium builds; an e2e result from the sandbox is evidence, not proof, for CI, and the HANDOFF of any UI change should say which environment ran it. Adding `typecheck` will surface type errors that bundling ignores today, and the first run may need fixes across `netlify/**`. Removing `typescript` instead leaves types unchecked except by editors. These changes touch `package.json`, the lockfile and `.github/workflows/**`, which are hard-denied to the Agent Console and must be made in a reviewed Claude Code session.
