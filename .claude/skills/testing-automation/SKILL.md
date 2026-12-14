---
name: testing-automation
description: How this project is tested (Vitest units, recorded TheMealDB fixtures, mocked Claude, GitHub and Supabase, Playwright on phone viewports and offline, axe accessibility, Lighthouse CI, the real-device checklist) and the must-pass security cases. Use when writing code that needs tests, writing or fixing tests, or deciding whether something is done.
---

# Testing (owner: qa-engineer; every builder writes tests for their own code)

Background: `docs/05-testing-and-accessibility.md`.

## Layout
```
tests/
  unit/*.test.ts         vitest: lib helpers, scoring, pathPolicy, auth, parsers
  functions/*.test.ts    vitest: call handlers with new Request(...) + fake Context
  fixtures/mealdb/*.json recorded responses: full meal, blank measures, meals:null, search, filter
  e2e/*.spec.ts          playwright: phone projects (iPhone 15, Pixel 8)
  evals/*.md             agent evals (see agent-evals); never run in CI
```

## Rules
- **No real network in tests.** Mock `fetch` for TheMealDB, GitHub and Supabase (JWKS and `/rest/v1/profiles`; sign tokens with a throw-away key generated in the test, see `knowledge/supabase-auth-engineer/examples/`; Playwright stubs `/api/config`, `/api/me` and the supabase-js session, never the real Supabase); `vi.mock("@anthropic-ai/sdk")` for Claude. No test may write to the real repo or spend Claude tokens.
- Blobs: use an in-memory fake store implementing `get/getWithMetadata/setJSON/delete/list` with `onlyIfMatch`/`onlyIfNew` semantics.
- Every bug fix starts with a failing test.
- Playwright: run with `--trace off` (turn traces on only to debug one test); headless Chromium; mobile emulation by device name.

## Must-pass cases
- **Recipe:** ingredient pairing skips empty slots and keeps blank measures; `meals:null` → "No home recipe yet"; completeness and match thresholds; attribution present.
- **PWA:** manifest has the required members and 192/512 icons; SW registers; offline home + saved recipe render; console routes never in `caches`; old caches deleted after a version bump; iOS help sheet shown on an iOS UA when not standalone.
- **Security (fail closed):** no/garbage/expired/wrong-issuer/wrong-audience token → 401 (`auth_required` / `auth_invalid`); signed in without a profile → 403 `no_profile`; role `user` → 403 `forbidden_role` on every console route; console role with `aal1` → 403 `mfa_required` (S15) and `aal2` → 200 (S8); Supabase or JWKS down or slow → 503 `auth_unavailable`; `/api/config` misconfigured → 503 `config_missing`; the full table is `docs/security-supabase-auth.md` S1–S21 (every case on every console route); a role in `user_metadata`/`app_metadata` changes nothing; foreign Origin → 403; every path in `proposal-guardrails`' required tests rejected; the secret scan rejects keys; double approve → one commit; `baseSha` mismatch → stale; a background job retried while running → no-op; approvals/day cap; no `sb_secret_`/`service_role` value anywhere in the repo or build output; built `public/**` contains no secrets or system prompts.
- **Accessibility:** axe (`wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa`) has zero violations on Restaurants, Restaurant, Recipe, Saved, Login and Console chat.

## Definition of done (for any task)
Tests added or updated → `npx vitest run` green → relevant Playwright specs green → no new axe violations → the hand-off says how it was verified.

## Before a demo
Real iPhone + Android: install, launch standalone, go offline, VoiceOver/TalkBack pass. Lighthouse CI on the deploy (performance, accessibility, best-practices, SEO; there is no PWA category in Lighthouse 12+).
