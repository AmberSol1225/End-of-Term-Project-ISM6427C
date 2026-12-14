# 6. Build plan: the whole app, in phases

> Software-architect (Teo), 2026-12-14. Decisions D1–D5 are in `docs/README.md`. The architecture and contracts are in `docs/03-architecture.md`. Console design is in `docs/04`, and the Supabase security design (profiles, RLS SQL) is in `docs/security-supabase-auth.md`. Nothing here is built yet. This plan orders the work and gives each part one owner.

## How to read this plan

- Each phase has a **goal**, **owners** (lead agent first, reviewers after), the **files** it may touch, and **done when**. The orchestrator turns each phase into delegation prompts (`orchestration-and-handoffs`).
- **Files are disjoint across phases that run at the same time.** If a phase needs a change in a file it does not own, it asks the owner through its HANDOFF.
- `netlify.toml`, `netlify/**`, `scripts/**`, `package.json`, lockfiles and `.github/**` are hard-denied to the Agent Console. They are built in Claude Code sessions with human review, as is everything in this plan.
- Every phase ends with qa-engineer's tests green (all outside services mocked: TheMealDB, Claude, GitHub, **Supabase**). Every phase that touches auth, secrets, functions that call Claude or GitHub, or `pathPolicy` gets security-expert's review first.

## Waves (what runs in parallel)

```
Wave A (start together):  P0 contracts & team   P1 Supabase setup (lead)   P2 scaffold & CI   P3 design & flows   P4 recipe data & API
Wave B (after A's inputs): P5 public PWA front end   P6 auth (Supabase)   P7 console back end
Wave C:                    P8 console front end
Wave D:                    P9 hardening & release
```

| Phase | Can start when | Runs in parallel with |
|---|---|---|
| P0 Contracts & team | now | P1, P2, P3, P4 |
| P1 Supabase setup (lead) | now | P0, P2, P3, P4 (P6's end-to-end tests wait for it) |
| P2 Scaffold, config & CI | now | P0, P1, P3, P4 |
| P3 Design system & flows | now | P0, P1, P2, P4 |
| P4 Recipe data & public API | P2's `package.json` and test harness exist (it can start on `data/` and `netlify/lib/mealdb.ts` at once) | P0–P3 |
| P5 Public PWA front end | P2 + P3 tokens and specs + P4 contracts | P6, P7 |
| P6 Auth (Supabase) | P0 (ADR 0010 accepted, security review of the SQL) + P2 + P3 auth specs; P1 for end-to-end runs | P5, P7 |
| P7 Console back end | P0 (ADRs 0006/0008/0010) + P2; codes against the `requireRole` signature from ADR 0010 with a stub until P6 lands | P5, P6 |
| P8 Console front end | P6 (`js/auth.js`) + P7 routes + P3 console specs | — |
| P9 Hardening & release | P5–P8 done | — |

---

## P0. Contracts, decisions and the team

- **Goal:** every contract the builders need is accepted, and the team has an owner for auth.
- **Owners:** software-architect (ADRs, contracts). Security-expert reviews ADR 0010 and writes `docs/security-supabase-auth.md`. Meta-agent creates the **`supabase-auth-engineer`** agent and its skill, retires or rewrites the `console-auth` skill, and updates `proposal-guardrails` (secret pattern `sb_secret_`; hard-deny additions `public/vendor/**`, `public/js/auth.js`, `public/sw.js`, `public/console/**`, `public/auth/**` are proposed, awaiting project lead; CLAUDE.md is the source of truth until then), `secrets-and-least-privilege`, `netlify-deploy-and-config` and the roster docs. The project lead accepts ADRs and decides open questions.
- **Files:** `docs/adr/**`, `docs/03-architecture.md`, `docs/06-build-plan.md` (architect); `docs/04-agent-console-and-security.md`, `docs/security-supabase-auth.md` (security-expert); `.claude/**`, `knowledge/**`, `docs/agent-brains.md`, `docs/agent-console-and-security.md` (meta-agent); `CLAUDE.md` (lead, from the text the architect returned).
- **Done when:** ADRs 0006, 0008 and 0010 are accepted, or changed and accepted. The lead has picked an ADR 0007 option. `knowledge/software-architect/examples/api-contract.json` and the `architecture-and-adrs` route table match `docs/03` §3.5. The contract drift check and the ADR lint pass. The `supabase-auth-engineer` agent exists with `disallowedTools: Agent`. CLAUDE.md has D5 and the new browser and secrets rules.

## P1. Supabase setup (the project lead, by hand)

- **Goal:** a Supabase project that the app can use, with only public values handed to Netlify.
- **Owner:** the project lead. It needs an account and possibly money (SMTP), and it handles credentials. Security-expert supplies the SQL and checks the settings. Netlify-engineer adds the env vars and the CSP origin afterwards.
- **Files:** none in the repo. The lead passes the project ref (`<ref>`) to netlify-engineer for the CSP.
- **Steps.** UI labels and menu paths come from Supabase's docs source as read on 2026-12-14. They may have moved, so treat them as a guide.
  1. **Create the project.** Make a Supabase account and a Free-plan organisation and project. Pick a region in US East, close to Netlify's default function region `cmh` (Ohio). The exact Supabase region names were not checked (unverified). Keep the database password in a password manager. The app never uses it.
  2. **API keys** (*Settings → API Keys*). Copy the **project URL** and the **publishable key** (`sb_publishable_…`). Do **not** create or copy a secret key. Once the app works with the publishable key, disable the legacy `anon` and `service_role` keys. The API keys guide says they "stay valid until you disable them".
  3. **JWT signing keys** (*Settings → JWT signing keys*). Make sure an **asymmetric** key (ES256 recommended) is in use, so functions verify tokens locally through the JWKS. If the project still uses the legacy shared secret, follow *Migrate JWT secret* in the signing-keys guide. Whether new projects start on asymmetric keys was not checked (unverified).
  4. **URL configuration** (*Authentication → URL Configuration*). Set the Site URL to `https://<site>.netlify.app` (the production URL). Add these Redirect URLs:
     - `https://<site>.netlify.app/auth/callback.html` and `https://<site>.netlify.app/auth/reset.html`, and nothing else. Supabase recommends exact URLs in production, and these are the exact `redirectTo` values the app sends (`public/js/auth.js`).
     - **Not** the Netlify deploy-preview pattern `https://**--<site>.netlify.app/**` from the Redirect URLs guide, and not `http://localhost:8888/**`: security-expert rejected wildcards on the production project (`docs/security-supabase-auth.md` §6 D-d). If previews or `netlify dev` need sign-in, use a separate Supabase dev project with no real users.
  5. **Email provider** (*Authentication → Sign In / Providers → Email*). Turn it on with **Confirm email** on. Set the minimum password length and leaked-password options that security-expert asks for. Whether leaked-password protection is on the Free plan is unverified. Decide whether sign-ups are open or closed (open question in `docs/README.md`).
  6. **Google.** In the Google Cloud console, configure the OAuth consent screen and create an **OAuth client ID** of type *Web application*. Set its authorised redirect URI to **`https://<ref>.supabase.co/auth/v1/callback`** (Supabase's social provider setup). Paste the client ID and client secret into *Authentication → Sign In / Providers → Google*. The Google client secret lives **only** in the Supabase dashboard, never in Netlify or the repo. The Google-specific Supabase guide was not read this session, so the consent-screen details are unverified.
  7. **Custom SMTP** (*Authentication → SMTP settings*). The built-in sender only mails the project's team members, at 2 emails an hour, and "is not meant for production use" (`guides/auth/auth-smtp`). Pick an SMTP provider, verify the sending domain (SPF/DKIM), and enter the host, port, user and password. The SMTP password lives only in Supabase. Turning custom SMTP on in the dashboard sets the email limit to 30 an hour, and you can change it. **This may cost money, so it is the lead's call** (provider free tiers unverified).
  7a. **Email templates** (*Authentication → Emails → Templates*; menu path unverified). The app verifies email links with `token_hash`, because a PKCE `?code=` link only works in the tab that started the flow (`docs/03-architecture.md` §3.7). Change the link in three templates, keeping the rest of the text:
     - *Confirm signup*: `{{ .SiteURL }}/auth/callback.html?token_hash={{ .TokenHash }}&type=email`
     - *Reset password*: `{{ .SiteURL }}/auth/reset.html?token_hash={{ .TokenHash }}&type=recovery`
     - *Invite user*: `{{ .SiteURL }}/auth/reset.html?token_hash={{ .TokenHash }}&type=invite`
     `{{ .SiteURL }}` is the Site URL from step 4, so set that first. The variable names follow the pattern quoted in `knowledge/supabase-auth-engineer/docs/04-email-password-and-recovery.md`; the three links have not been tried against a real project (unverified end to end). Test each once after setting it: the link must open the page and sign in, in a different browser tab from the one that asked.
  8. **Database.** In the SQL editor, run the profiles, trigger and RLS SQL from **`docs/security-supabase-auth.md`**. Then run the checks listed there. A normal user can read only their own row, and updating `role` fails.
  9. **First super_admin.** Sign up through the app (or *Authentication → Users*), confirm the email, sign in to the app and set up the authenticator app yourself, then follow `docs/security-supabase-auth.md` §3.4 step by step in the SQL editor: look up your account, promote it by email (change only the address between the quotes and keep the quotes; it promotes only a confirmed address that exactly one account has, and shows the row it changed), then run the check that lists everyone with a role. "No rows returned" means nothing changed; §3.4 says why and what to do. This is the only way roles change. The app has no role screen.
  10. **Netlify env vars** (*Site configuration → Environment variables*). Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. They are not secret, but set them in the UI, not in `netlify.toml`, because toml variables don't reach functions. Give `<ref>` to netlify-engineer for the CSP. Redeploy. After P9, delete `CONSOLE_PASSWORD_HASH` and `SESSION_SECRET` if they were ever set.
  11. **Keep it awake.** Free projects may be paused after **1 week of inactivity** (Supabase `packages/shared-data/config.ts`). Put a weekly calendar check next to the Netlify credit check (ADR 0003). How to restore a paused project was not checked (unverified).
- **Done when:** `GET /api/config` returns the URL and publishable key. A sign-up to an address **outside** the Supabase team gets its confirmation email, and its link signs in on `/auth/callback.html`. "Continue with Google" lands on `/auth/callback.html` signed in. `GET /api/me` for the lead returns `role: "super_admin"`. No secret key exists in Netlify or the repo.

## P2. Scaffold, config and CI

- **Goal:** an empty app that builds and deploys, with headers, the test harness and CI in place.
- **Owners:** netlify-engineer (`netlify.toml`, build, env-var list) and qa-engineer (test harness, CI), reviewed by security-expert (headers, CSP, CI secret grep).
- **Files:** `netlify.toml`, `package.json`, the lockfile, `.gitignore` (adds `public/vendor/`), `scripts/copy-vendor.mjs`, `.github/workflows/**`, `tests/setup/**`, `vitest.config.*`, `playwright.config.*`, `public/index.html` (a placeholder only, handed to P5 afterwards).
- **Done when:** a push to `main` deploys. The CSP is as in `docs/03` §3.2, with the exact Supabase origin (a `<ref>` placeholder until P1 step 10). `public/vendor/supabase.js` is produced by the build and not committed. Runtime deps are `@netlify/functions`, `@netlify/blobs`, `@anthropic-ai/sdk`, `jose` (functions) and `@supabase/supabase-js` (browser bundle only) (ADR 0010). CI runs lint, unit and e2e tests, plus a secret grep with `sb_secret_` added to the patterns. Build scripts read no `process.env`.

## P3. Design system and flows

- **Goal:** tokens and screen specs that the builders can follow.
- **Owners:** ui-designer-apple-liquid-glass (Sable: tokens, materials) and ux-designer-apple-hig (Wren: flows, states, copy, accessibility).
- **Files:** `public/css/tokens.css` (Sable). Specs go in `docs/design/**` (new; Wren and Sable).
- **Done when:** the specs cover the public screens (restaurant list, restaurant, recipe, saved, offline, install help) and the **auth screens**: login with "Continue with Google", register, forgot, reset, callback success and failure (including "open the link on the same device"), signed-out, and "no console access" (`forbidden_role`). They also cover the console screens (agent list, chat, job progress, proposal and diff, approve dialog). Each spec has its empty, error and offline states and final wording for the error codes in `docs/03` §3.5. Contrast is checked and the WCAG 2.2 AA notes are written.

## P4. Recipe data and public API

- **Goal:** the anonymous recipe API works against recorded fixtures.
- **Owners:** mealdb-api-expert (Basil: `mealdb.ts`, `scoring.ts`, `meal`/`search`/`restaurants` functions) and restaurant-data-curator (Lucía: data), with qa-engineer for the tests.
- **Files:** `netlify/lib/mealdb.ts`, `netlify/lib/scoring.ts`, `netlify/lib/restaurants-data.ts`, `netlify/lib/picks.ts` (ADR 0011), `netlify/functions/meal.mts`, `search.mts`, `restaurants.mts`, `today.mts`, `data/restaurants.json`, `scripts/validate-data.mjs`, `tests/unit/mealdb*`, `tests/fixtures/mealdb/**`.
- **Done when:** the routes match `docs/03` §3.5 and the drift check. `meals: null` gives a clean 404. Attribution is in every meal payload. Every dish in `restaurants.json` has a source and an `idMeal` that exists. None of these routes imports anything from Supabase.

## P5. Public PWA front end

- **Goal:** a user can browse restaurants, open a recipe, save it for offline use and install the app.
- **Owners:** frontend-engineer (Inés: pages and views) and mobile-pwa-expert (Kai: manifest, `sw.js`, install UI), reviewed by Wren (accessibility).
- **Files:** `public/index.html`, `public/css/app.css`, `public/js/app.js`, `router.js`, `api.js`, `public/js/views/{restaurants,restaurant,recipe,saved}.js` (Inés); `public/manifest.webmanifest`, `public/sw.js`, `public/icons/**`, `public/offline.html` (Kai); `docs/02-pwa-installability.md` (Kai adds rows: `/api/me`, `/api/config` and `/auth/*.html` never cached).
- **Done when:** the Playwright phone-viewport flows pass online and offline. There are no axe violations. The service worker never caches `/api/me`, `/auth/*`, console routes or `*.supabase.co`. A "Sign in" link goes to `/auth/login.html`. The public pages load no supabase-js.

## P6. Auth (Supabase)

- **Goal:** sign up, log in, log out, forgot and reset password, Google sign-in, and a server role check that every console function can call.
- **Owners:** **supabase-auth-engineer** (new agent; builds all of it), reviewed by **security-expert** (required before merge). Frontend-engineer reviews the auth pages against P3's specs and owns any shared CSS they need. Qa-engineer reviews the tests.
- **Files:** `netlify/lib/auth.ts`, `netlify/lib/roles.ts`, `netlify/functions/config.mts`, `netlify/functions/me.mts`, `public/js/auth.js`, `public/js/auth-pages.js`, `public/auth/{login,register,forgot,reset,callback,mfa}.html`, `tests/unit/auth*`, `tests/e2e/auth*`, `tests/fixtures/supabase/**`.
- **Done when:**
  - `requireRole` follows ADR 0010 exactly, with unit tests for: no header, malformed header, expired token, `HS256` or `none` algorithm, wrong `iss`, wrong `aud`, no profile, a profile row for a different `sub` (`profile_mismatch`), an unknown role, role `user`, `admin`, `super_admin`, Supabase error and Supabase timeout (all fail closed). The knowledge examples in `knowledge/supabase-auth-engineer/examples/` are the starting point. A test proves a role in `user_metadata` or `app_metadata` is ignored.
  - `/api/me` and `/api/config` match `docs/03` §3.5. No code path reads a secret or `service_role` key.
  - Browser flows use `flowType: "pkce"` with `detectSessionInUrl: false` (only the callback and reset pages exchange a `?code=`, explicitly), verify email links with `token_hash`, take redirect targets from `location.origin`, and accept no `next` parameter. Sign-out works. A failed exchange on the callback page shows P3's copy.
  - E2E tests run against a mocked Supabase in CI. A manual run against the real project (P1) is recorded in the HANDOFF.
  - Security-expert signs off on the code and on the P1 settings.

## P7. Agent Console back end

- **Goal:** chat, jobs, proposals and Approve-to-commit, all behind `requireRole`.
- **Owners:** agent-console-engineer (Dax), reviewed by security-expert (`pathPolicy`, approve, GitHub, Claude) and qa-engineer.
- **Files:** `netlify/functions/{agents,agent-chat,agent-jobs,agent-job-run,job-status,proposal,proposal-approve,proposal-reject}.mts`, `netlify/lib/{pathPolicy,github,blobs,claude}.ts`, `tests/unit/console*`, `tests/unit/pathPolicy*`, `tests/fixtures/{claude,github}/**`. Until P6 lands, Dax imports `requireRole` from a stub with ADR 0010's signature. The stub is **not** merged to `main`, and P6 owns the real `netlify/lib/auth.ts`.
- **Done when:** every console route returns 401 or 403 without a valid console role (tested per route). Jobs store `createdBy` and proposals `decidedBy`. The approve tests from `docs/05` pass (allow-list, hard-deny per CLAUDE.md, plus the proposed `public/vendor/**`, `public/js/auth.js`, `public/sw.js`, `public/console/**`, `public/auth/**` once the lead confirms them, secret scan including `sb_secret_`, `baseSha` conflict, approve-once, daily cap). ADR 0006's HMAC tests pass.

## P8. Agent Console front end

- **Goal:** the console screens, usable only by `super_admin` or `admin`.
- **Owners:** frontend-engineer (Inés), with agent-console-engineer for the stream and job clients. Wren reviews.
- **Files:** `public/js/views/console/**`, `public/js/console/chat.js`, `public/js/console/diff.js`.
- **Done when:** opening the console loads `js/auth.js` on demand and calls `/api/me`. Signed-out users go to login, and the `forbidden_role` screen shows for `user`. Every console request goes through `authFetch()`. Chat streams with the Bearer header. Approve has a confirmation dialog and shows "Committed … deploying". Playwright and axe pass.

## P9. Hardening and release

- **Goal:** production ready, reviewed and documented.
- **Owners:** qa-engineer (Prue: full suite, Lighthouse, real-device checklist), security-expert (final review), ux-designer (accessibility pass), netlify-engineer (deploy, env-var clean-up), and the orchestrator (report to the lead).
- **Files:** `tests/**`, `docs/05-testing-and-accessibility.md`, and the release notes in `docs/`.
- **Done when:** a deploy smoke test passes. It checks that the CSP's Supabase origin equals `/api/config`'s `supabaseUrl`, that `/api/agents` without a token returns 401, and that the public routes work with Supabase unreachable. The real-device checklist passes (iPhone Safari and Android Chrome, including Google sign-in in standalone mode, unverified so far). Old env vars are removed. Every ADR is in its final status. The lead has received the report.

## Definition of done (every phase)

The acceptance criteria are met, tests are written and green, no new axe violations exist, the security review is done where required, docs and ADRs are updated, and a HANDOFF has been returned (`orchestration-and-handoffs`).
