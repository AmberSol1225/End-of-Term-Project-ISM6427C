# 3. Architecture: static Netlify site + Netlify Functions

> Research brief for the agent team. Read on 2026-12-14. Netlify limits below come from the Netlify docs on that date.

## 3.1 Shape of the system

```
 Phone (PWA)                        Netlify                                        Outside services
 ───────────                        ───────                                        ────────────────
 index.html (app shell), app.js ──HTTPS──▶  CDN (static files from /public, incl. /vendor/supabase.js;
 auth/*.html, js/auth.js                      app-shell routes rewritten to /index.html, /console/* to /console/index.html)
 console/index.html, js/console/*
 service worker
   │  fetch /api/*  ─────────────▶ Netlify Functions (Node, TypeScript; file names per ADR 0008)
   │  (console routes add            ├─ config.mts        (anonymous: Supabase URL + publishable key)
   │   Authorization: Bearer          ├─ meal.mts / search.mts ──▶ TheMealDB (api/json/v1/{key})
   │   <Supabase access token>)       ├─ restaurants.mts / today.mts (read data/restaurants.json; lookups ──▶ TheMealDB)
   │                                  │
   │                                  │  me.mts calls requireUser(); every console route calls consoleGate() =
   │                                  │  requireRole() + Origin check first (netlify/lib/auth.ts, limits.ts):
   │                                  │    verify JWT ──────────────────▶ Supabase Auth JWKS (/auth/v1/.well-known/jwks.json, cached)
   │                                  │    read own role (user's token) ▶ Supabase REST /rest/v1/profiles (RLS)
   │                                  ├─ me.mts           (any signed-in user: {id, email, role, aal})
   │                                  ├─ agents.mts       (parses bundled .claude/agents, docs/agent-brains.md, knowledge titles at run time)
   │                                  ├─ agent-chat.mts   ──stream──▶ Claude Messages API; read tools ──▶ GitHub REST (read)
   │                                  ├─ agent-jobs.mts   (creates job) ──HMAC──▶ agent-job-run.mts
   │                                  ├─ agent-job-run.mts (background, ≤15 min; HMAC, no user token; ADR 0006) ──▶ Claude API, GitHub (read)
   │                                  ├─ job-status.mts / proposals-list.mts / proposal.mts
   │                                  └─ proposal-approve.mts ──▶ GitHub REST API (commit) / proposal-reject.mts
   │                                           │
   │                                  Netlify Blobs (jobs, proposals, counters, cache)
   │
   ├─ js/auth.js (supabase-js) ──HTTPS──▶ Supabase Auth  https://<ref>.supabase.co/auth/v1/*
   │        sign up, sign in, refresh, recover, sign out   (D5 exception; no table access from the browser)
   │
   ├─ "Continue with Google": top-level redirect ──▶ Supabase /auth/v1/authorize ──▶ Google
   │        ──▶ https://<ref>.supabase.co/auth/v1/callback ──▶ our /auth/callback.html?code=… (PKCE, same tab)
   │   email links (confirm, reset, invite) ──▶ /auth/callback.html or /auth/reset.html?token_hash=…&type=… (any tab)
   │
   └─ after an approved commit: GitHub push ──▶ Netlify continuous deployment rebuilds the site
```

**Principle:** the browser talks to our own origin, with one narrow exception (D5, ADR 0009). supabase-js may call **Supabase Auth only** (`https://<ref>.supabase.co/auth/v1/*`), and the browser is redirected to Google and back during "Continue with Google". The browser never reads or writes Supabase tables. It learns its role from `GET /api/me`. TheMealDB, Claude and GitHub are called only from functions. Every secret (Anthropic key, GitHub token, `INTERNAL_SECRET`, TheMealDB premium key if any) lives in **Netlify environment variables** and is read only inside functions with `process.env.NAME`. The Supabase URL and **publishable** key are public by design. They are also set as env vars and reach the browser through `GET /api/config`. **The Supabase secret key and the legacy `service_role` key are never used** (ADR 0009).

**Public recipes never depend on Supabase.** `/api/restaurants`, `/api/meal`, `/api/search`, `/api/today` and the recipe pages are anonymous and never call Supabase. If Supabase is down or paused (Free tier, ADR 0009), only sign-in and the console stop working, and they fail closed.

## 3.2 Repository layout (as built, Wave C review 2026-12-14)

```
/public                 static site: index.html (app shell), offline.html, manifest.webmanifest, sw.js, css/, icons/
  how-it-works/ resources/ guide/   real static pages (no router)
  auth/login.html         email + password sign-in, "Continue with Google", links to register/forgot
  auth/register.html      sign up (email + password)
  auth/forgot.html        request a reset email
  auth/reset.html         set a new password: token_hash link (verifyOtp) or same-tab ?code= (exchangeCodeForSession), then updateUser
  auth/callback.html      OAuth and email-confirmation return page, then /, /auth/mfa.html or /console (from /api/me)
  auth/mfa.html           TOTP enrol and challenge (console role needs aal2)
  console/index.html      the Agent Console page (served for /console/* by a rewrite)
  js/app.js, router.js, api.js, views/*   public app shell: client router, same-origin GET /api/* only
  js/auth.js              the only module that touches supabase-js: getClient() from /api/config, sign in/up/out,
                          resetPassword, verifyEmailLink(), exchangeCode(), MFA, authFetch() (Bearer, one refresh retry)
  js/auth-pages.js        controllers for the auth/*.html pages
  js/console/*            console client (gate, agents, chat, proposals); imports ../auth.js
  vendor/supabase.js      supabase-js UMD bundle copied at build time (git-ignored, hard-denied to the console; ADR 0010)
/netlify/functions      one .mts file per function (modern Request/Response signature; names per ADR 0008)
/netlify/lib            shared helpers: http.ts (json/error helpers, Origin check, body cap), auth.ts (jose verify + profile
                        read + role check), roles.ts (KNOWN_ROLES, CONSOLE_ROLES), limits.ts (consoleGate, counters, job slots,
                        HMAC), blobs.ts, agents.ts (runtime agent parser), claude.ts (tool loop), github.ts, pathPolicy.ts,
                        secretScan.ts, diff.ts, mealdb.ts, scoring.ts, restaurants-data.ts, picks.ts (ADR 0011)
/data/restaurants.json  curated restaurant → dishes → idMeal mapping (see doc 1)
/.claude/agents/*.md    the agent team (parsed at run time by the Agent Console; no build script, no agents.json)
/scripts/copy-vendor.mjs   the only build step: copy node_modules/@supabase/supabase-js/dist/umd/supabase.js → public/vendor/ (reads no env)
/scripts/validate-data.mjs CI check of data/restaurants.json; /scripts/make-icons.mjs renders icons (dev only)
/tests                  unit/ (Vitest), e2e/ (own runner on the playwright library, ADR 0013), fakes/, fixtures/
netlify.toml
```

The public app is one HTML shell with a small client router. Its routes (`/restaurants`, `/restaurants/:slug`, `/recipe/:id`, `/search`, `/saved`) are real URLs, so `netlify.toml` rewrites each of them (status 200, not a redirect) to `/index.html`, and `/console/*` to `/console/index.html`. There is no catch-all rewrite, so an unknown path still returns 404. Auth pages are separate HTML documents rather than router views. Supabase redirects to real URLs (`/auth/callback.html`, `/auth/reset.html`), so they must load without the router. This also keeps supabase-js off the public recipe pages entirely: only the auth pages and the console page load `js/auth.js`, which injects `/vendor/supabase.js` when first used.

A framework is optional. Plain HTML/CSS/ES modules keep the build trivial and the service worker easy to reason about. Vite is a reasonable step up if the team wants components.

### `netlify.toml` (abridged from the built file; the file itself is the source of truth)

```toml
[build]
  publish = "public"
  command = "node scripts/copy-vendor.mjs"   # tests run in CI, not here (ADR 0007, option B)

[build.environment]
  NODE_VERSION = "22"

[functions]
  directory = "netlify/functions"
  node_bundler = "esbuild"
  # Read at run time: agent list (no generated agents.json), restaurant data, knowledge titles
  included_files = [".claude/agents/**", "knowledge/*/docs/**", "knowledge/*/examples/README.md",
                    "docs/agent-brains.md", "data/**"]

# App-shell rewrites (200), no catch-all: /restaurants, /restaurants/*, /recipe/*, /search, /saved → /index.html;
# /console/* → /console/index.html
[[redirects]]
  from = "/recipe/*"
  to = "/index.html"
  status = 200

[[headers]]
  for = "/*"
  [headers.values]
    Content-Security-Policy = "default-src 'self'; img-src 'self' https://www.themealdb.com data:; frame-src https://www.youtube-nocookie.com; connect-src 'self' https://<ref>.supabase.co; form-action 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
    Referrer-Policy = "strict-origin-when-cross-origin"
    X-Content-Type-Options = "nosniff"
    Permissions-Policy = "camera=(), microphone=(), geolocation=(self)"

# Cache-Control: no-cache for /sw.js and /manifest.webmanifest; public, max-age=3600, must-revalidate for /vendor/*;
# no-store (+ X-Robots-Tag noindex for /console/*) for /auth/* and /console/*.
```

`included_files` bundles every listed file with **every** function, the public ones included. Those files hold no secrets (agent prompts, knowledge notes, curated data), and functions never serve them raw: `GET /api/agents` returns titles only (doc 04 §4.2).

**Notes from netlify-engineer (2026-12-14).** `docs.netlify.com` was not reachable from this session (the network proxy refused it), so nothing below was re-fetched today. Items marked "knowledge note" come from `knowledge/netlify-engineer/docs/`, which quotes the official pages as read on 2026-12-14. Items marked "unverified" must be checked before `netlify.toml` is created.

- **`[[headers]]` syntax:** `for = "/path"` plus a `[headers.values]` table, or a `_headers` file in the publish directory. `*` wildcards and `:placeholders` are allowed, but not both in one segment. Multi-value headers use a `'''` multiline string, which Netlify joins with commas. Source: knowledge note `04-headers-and-rate-limits.md`, from https://docs.netlify.com/manage/routing/headers/ .
- **Headers do not apply to function responses:** the headers page says that for "a URL handled by a function ... custom headers won't be applied to that content" and that "the function should return any required headers instead". So every `/api/*` function sets its own `Content-Type`, `Cache-Control` (`no-store` on every console route) and `X-Content-Type-Options`. The CSP above protects HTML pages only. Source: same knowledge note and URL.
- **`included_files`:** a list of globs under `[functions]`, relative to the base directory, that are bundled with every function. Source: knowledge notes for the netlify-engineer and the `netlify-deploy-and-config` skill. **Unverified this session:** the exact glob rules (for example `!` exclusions) and whether `[functions] directory` or `[build] functions` is the preferred key. Both appear in our notes; `netlify/functions` is also Netlify's default folder (knowledge note `01-functions-and-limits.md`). Check https://docs.netlify.com/build/configure-builds/file-based-configuration/ (URL not confirmed this session).
- **Permissions-Policy, reconciled:** this file used `geolocation=(self)`, the `netlify-deploy-and-config` skill sets no Permissions-Policy at all, and the netlify-engineer's example uses `camera=(), microphone=(), geolocation=()`. We use `camera=(), microphone=(), geolocation=(self)`. User story 1 (`docs/01` §1.5) and §3.3 below offer an opt-in "closest first" through `navigator.geolocation`, which `geolocation=()` would block on our own pages. `(self)` keeps it for our origin and still denies it to embedded frames such as the YouTube player. The app needs no camera or microphone, so both are denied. The skill and the knowledge example should be updated to match in a Claude Code session; agents cannot edit `.claude/**` or `knowledge/**`.
- **CSP and Supabase (ADR 0009, software-architect 2026-12-14):** `connect-src` adds the **exact** project origin `https://<ref>.supabase.co`. It is not `https://*.supabase.co`, because a wildcard would let a tampered page send passwords to someone else's Supabase project. The Google sign-in is a top-level navigation, so it needs no CSP entry. `script-src` stays `'self'` (via `default-src`) because supabase-js is served from `/vendor/supabase.js`. The UMD bundle (supabase-js 2.120.0) contains no `eval`, so `'unsafe-eval'` is not needed. The origin is written literally here and also set as `SUPABASE_URL`. A deploy smoke test must check that the CSP origin equals the origin `GET /api/config` returns.

## 3.3 Netlify Functions: the facts that drive the design

Modern function signature (Netlify Functions API reference):

```ts
import type { Config, Context } from "@netlify/functions";

export default async (req: Request, context: Context) => {
  return Response.json({ ok: true });
};

export const config: Config = {
  path: "/api/meal/:id",
  method: "GET",
  rateLimit: { windowSize: 60, windowLimit: 60, aggregateBy: ["ip", "domain"] },
};
```

**Limits (Functions configuration, "Default values"):**

| Setting | Value | Configurable |
|---|---|---|
| Default region | `cmh` (US East, Ohio) | yes |
| Memory | 1024 MB (1024–4096 on credit-based Pro/Enterprise) | yes |
| **Synchronous execution limit** | **60 seconds** | no |
| Scheduled function limit | 30 seconds | no |
| **Background function limit** | **15 minutes** | no |
| Buffered request/response payload | 6 MB (binary bodies are Base64, so about 4.5 MB of real data) | no |
| **Streamed response** | **20 MB, and the 60-second limit still applies** | no |
| Background request/response payload | **256 KB** | no |

- **Streaming:** return a `Response` whose body is a `ReadableStream`. Good for chat tokens, but capped at 60 s.
- **Background functions:** set `config.background = true` (or the legacy `-background` filename suffix). The client immediately gets an **empty `202`**. The function runs up to 15 minutes, **cannot stream**, and its return value is discarded, so results must go to storage (Blobs). If it throws, Netlify **retries after 1 minute, then again 2 minutes later**. Background jobs must therefore be **idempotent**: key them by job id and check the job state before doing work again. Available on credit-based plans including Free, Personal and Pro.
- **`context.waitUntil(promise)`** lets a normal function finish work after responding (e.g. logging), still within its own time limit.
- **Code-based rate limiting** (`config.rateLimit`) is available on all plans: `windowSize` in seconds, `windowLimit` requests, `aggregateBy` `ip` and/or `domain`, action `rate_limit` (returns **429**) or `rewrite`. Enforcement can lag by up to about 10 seconds. Treat it as a coarse shield and also count in Blobs where it matters (Claude spend, approvals). Sign-in, sign-up and password reset now go straight from the browser to Supabase Auth, so our functions never see them. Supabase's own per-IP limits apply instead, for example 30 sign-in/sign-up requests per 5 minutes and 150 token requests per 5 minutes (`/docs/guides/auth/rate-limits`; values from `packages/shared-data/config.ts`).

### "Location" and "environment" variables

- **Location:** every function gets `context.geo` with `city`, `country {code, name}`, `subdivision {code, name}` (e.g. `FL`), `latitude`, `longitude`, `timezone` and `postalCode`, derived from the client IP. It also gets `context.ip`. Use it to **pre-sort restaurants "near you"** (e.g. Miami-Dade vs Broward vs Palm Beach) without asking for permission. It is approximate, so offer the browser Geolocation API (`navigator.geolocation`, asks the user) as an opt-in for "closest first". **Do not store** geo or IP beyond what rate limiting needs.
- **Environment variables:** set in the Netlify UI/CLI/API, read with `process.env.X` inside functions. Netlify also provides read-only runtime variables such as `URL`, `SITE_NAME` and `SITE_ID`. Variables declared only in `netlify.toml` are **not** available to functions. Scoping variables to specific contexts/scopes is a Pro-plan feature. **We are on the Free plan (decision D3)**, so every variable is available to builds as well as functions. Any build step must never read, print or bundle secret variables. Planned variables:

| Name | Used by | Secret? |
|---|---|---|
| `ANTHROPIC_API_KEY` | agent-chat, agent-job-run (`netlify/lib/claude.ts`) | **yes** |
| `GITHUB_TOKEN` (fine-grained PAT, this repo only; ADR 0004) | agent-chat and agent-job-run (read tools), proposal-approve (commit) (`netlify/lib/github.ts`) | **yes** |
| `GITHUB_REPO` = `AmberSol1225/End-of-Term-Project-ISM6427C`, `GITHUB_BRANCH` = `main` | same as `GITHUB_TOKEN` | no |
| `SUPABASE_URL` (`https://<ref>.supabase.co`) | config, me, every console function (via `netlify/lib/auth.ts`); ADR 0009/0010 | no (public by design) |
| `SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_…`) | config, me, every console function | no: Supabase calls it "safe to expose online"; access is limited by RLS |
| `INTERNAL_SECRET` (32+ random bytes, used for nothing else) | agent-jobs (signs), agent-job-run (verifies); ADR 0006 | **yes** |
| `MEALDB_API_KEY` (default `1`) | meal, search, restaurants, today (`netlify/lib/mealdb.ts`) | yes if premium |
| `CLAUDE_DAILY_TOKEN_BUDGET` (default 1,000,000) | agent-chat, agent-jobs, agent-job-run (`netlify/lib/limits.ts`) | no |
| `MAX_APPROVALS_PER_DAY` (default `10`, at most 100; Free plan; ADR 0003) | proposal-approve, proposal, proposals-list | no |
| `URL` (set by Netlify) | Origin check (`netlify/lib/http.ts`), job trigger URL fallback | no |

**Test-only overrides that must never be set on the production site:** `MEALDB_BASE_URL` (TheMealDB base), `GITHUB_API_URL` (GitHub API base) and `CONSOLE_FILES_ROOT` (where the agent files are read from). They exist so the e2e host can point functions at local fakes. As built, `GITHUB_API_URL` accepts any `http://` or `https://` URL, so a wrong value would send `GITHUB_TOKEN` to that host, in clear text if `http://`; security-expert is asked to restrict it to `https://api.github.com` or a loopback address, the way `SUPABASE_URL` is restricted (Wave C review).

Names only: values are set in the Netlify UI (mark the secret ones as secret) and never written in `netlify.toml`, the repo, logs or docs. Variables set in `netlify.toml` do not reach functions and would override UI values for builds.

**Removed by ADR 0009:** `CONSOLE_PASSWORD_HASH` and `SESSION_SECRET`. Delete them from the Netlify UI once Supabase Auth is live. **Never set:** a Supabase secret key (`sb_secret_…`) or the legacy `service_role` key. Both bypass RLS (`/docs/guides/getting-started/api-keys`). CI and the proposal secret scan should treat `sb_secret_` as a secret pattern.

**How the browser gets the two public values:** `GET /api/config` returns `{supabaseUrl, publishableKey}` read from the env vars. We chose this over a build-time `public/config.js` for three reasons. Build scripts stay free of `process.env` reads (ADR 0003, security review §4). There is one source of truth at run time. And no generated file in `public/**` could be overwritten by a console proposal. The cost is one uncached request (`Cache-Control: no-store`, never cached by the service worker) before the auth client starts. Auth needs the network anyway.

(If the assignment's phrase "ingredient variables" meant something else, flag it. This brief reads it as environment variables.)

## 3.4 Netlify Blobs: our only database

Netlify Blobs is a zero-config key/value store, usable from Functions, Edge Functions and build plugins.

- `const store = getStore("proposals")`, then `set`, `setJSON(key, value, { metadata, onlyIfMatch, onlyIfNew })`, `get(key, { type: "json" })`, `getWithMetadata`, `list`, `delete`.
- **Consistency:** eventual by default. New blobs are visible immediately, but **updates and deletes can take up to 60 seconds** to reach every edge location. You can opt into **strong consistency** per store or per read. Use strong consistency for job status, proposals and counters. **Last write wins**; use `onlyIfMatch` (ETag) for safe updates such as "approve only if still pending".
- **Limits:** store name ≤ 64 bytes, key ≤ 600 bytes, cannot start with `/`, object ≤ 5 GB, metadata ≤ 2 KB.
- Data is encrypted at rest. Still never store raw secrets or passwords there.

Stores (as built: `STORES` in `netlify/lib/blobs.ts`; the record types there are the source of truth):

| Store | Key | Value |
|---|---|---|
| `agent-jobs` | `jobId` (UUID) | `{id, status: queued/running/paused/done/error, agent, model, input, progress[], checkpoint?, resultText, proposalIds[], error?, pausedReason?, resumedFrom?, resumedBy?, usage?, createdBy, createdAt, startedAt?, finishedAt?, updatedAt}` (`createdBy` = Supabase user id; ADR 0010) |
| `proposals` | `proposalId` (UUID) | `{id, agent, agentName, model, title, summary, source, files:[{path, before, after, baseSha}], baseCommitSha, status: pending/approving/committed/rejected/stale/failed, attempt?, approvingSince?, candidateCommitSha?, commitSha?, commitUrl?, rejectReason?, error?, guardrailErrors?, staleFiles?, createdBy, createdAt, updatedAt, decidedAt?, decidedBy?}` (`decidedBy` = Supabase user id; never written into commit messages) |
| `counters` | `tokens:{yyyy-mm-dd}`, `approvals:{yyyy-mm-dd}` (all UTC); `job-slots` | numbers, for spend and the daily approval cap (`MAX_APPROVALS_PER_DAY`, ADR 0003); `job-slots` = `{ids: {jobId: startedAtMs}}`, at most 2 running jobs, entries expire after 16 min. Update with `onlyIfNew` / `onlyIfMatch` so concurrent requests cannot overshoot. |

`meal-cache` was planned and is **not built**: CDN caching (`Cache-Control: public, max-age=300`) is enough so far. Adding it later needs no ADR beyond a row here, because it holds only public recipe data.

**Removed by ADR 0009:** the `sessions` store and the `login:{ip}:{hour}` counters. Supabase holds sessions, and its own per-IP limits cover sign-in. User accounts and roles live in Supabase (`auth.users` and `public.profiles`), not in Blobs. Blobs stay the only database for **app** state (D1).

## 3.5 API contract (our functions)

Every route is JSON over `/api/*` (chat streams SSE). Errors are `{error: "plain message", code}` with the right HTTP status. A contract change needs an ADR and updated tests. Function files follow ADR 0008. This table is the route map (path, method, auth, file, rate limit). The full response shapes are in **[`api-contracts.md`](api-contracts.md)**, checked against the code in the Wave C review (2026-12-14).

**Auth column key (ADR 0009, 0010):**
- **—** means anonymous. The route never reads `Authorization` and never calls Supabase.
- **user** means `Authorization: Bearer <Supabase access token>` with a valid token and a `profiles` row with a known role (`requireUser`).
- **console** means the same, the role must also be in `CONSOLE_ROLES` (`["super_admin"]`, defined once in `netlify/lib/roles.ts`; ADR 0009 as amended), and the token must be `aal2` (`consoleGate` = `requireRole` + Origin check). Non-GET console routes also need a same-origin request and `Content-Type: application/json`.

Every **user** and **console** response sets `Cache-Control: no-store`. Every function sets its own `Content-Type`, `X-Content-Type-Options: nosniff` and `Referrer-Policy` (`netlify/lib/http.ts`), because `netlify.toml` headers do not apply to function responses.

| Route | Method | Auth | Function file | Rate limit (per IP / 60 s) | Does |
|---|---|---|---|---|---|
| `/api/restaurants` (`?sort=nearby`) | GET | — | `restaurants.mts` | 60 | curated list; optional geo sort from `context.geo` (`private` cache when sorted) |
| `/api/restaurants/:slug` | GET | — | `restaurants.mts` | 60 | restaurant + dishes with `idMeal`, `match {score, label}`, completeness |
| `/api/meal/:id` | GET | — | `meal.mts` | 60 | `lookup.php?i=`, returns the **normalised** recipe with attribution |
| `/api/search?q=` | GET | — | `search.mts` | 30 | `search.php?s=`, summaries only `{meals:[{id,name,image}], attribution}` |
| `/api/today?days=1..7` | GET | — | `today.mts` | 30 | today's pick and the next `days` picks; seeded daily draw (ADR 0011) |
| `/api/config` | GET | — | `config.mts` | 60 | `{supabaseUrl, publishableKey}` from env; `no-store`; 503 `config_missing` (ADR 0010) |
| `/api/me` | GET | user | `me.mts` | 30 | `{id, email, role, aal}`. `id`, `email` and `aal` come from the verified token, `role` from `profiles` (ADR 0010) |
| `/api/agents` | GET | console | `agents.mts` | 30 | agent list parsed at run time from the bundled `.claude/agents/*.md`, `docs/agent-brains.md` and knowledge titles (no build script, no `agents.json`) |
| `/api/agents/:slug/chat` | POST | console | `agent-chat.mts` | 10 | SSE stream of one tool-loop turn (50 s own deadline) |
| `/api/agents/:slug/jobs` | POST | console | `agent-jobs.mts` | 3 | 202 `{jobId, status:"queued"}`; body `{messages}` or `{resumeFrom}`; stores the job with `createdBy`, then triggers `agent-job-run` |
| `/api/agent-job-run` | POST | **internal HMAC** (`INTERNAL_SECRET`), not a user token; never called by the browser | `agent-job-run.mts` (`background: true`) | none set | always an empty `202` from Netlify; body `{jobId}` only; ADR 0006 |
| `/api/jobs/:id` | GET | console | `job-status.mts` | 60 | job state (strong read; never the input or checkpoint) |
| `/api/proposals?status=` | GET | console | `proposals-list.mts` | 30 | newest 50 summaries + today's approval allowance |
| `/api/proposals/:id` | GET | console | `proposal.mts` | 30 | proposal, per-file diff and policy verdict, `canApprove` |
| `/api/proposals/:id/approve` | POST | console | `proposal-approve.mts` | 5 | `{status:"committed", commitSha, commitUrl, alreadyCommitted, ...}`; records `decidedBy` |
| `/api/proposals/:id/reject` | POST | console | `proposal-reject.mts` | 10 | `{status:"rejected"}`; records `decidedBy` |

**Removed (ADR 0009):** `POST /api/login` and `POST /api/logout`. Sign-in and sign-out happen in the browser through supabase-js against Supabase Auth.

**Common error codes** (`netlify/lib/http.ts`, any route): 400 `bad_request` (and route-specific 400 codes such as `bad_id`, `bad_slug`, `missing_query`, `query_too_long`, `bad_days`, `bad_job_id`, `bad_proposal_id`, `bad_status`, `bad_messages`), 403 `bad_origin`, 404 `not_found`, 405 `method_not_allowed` (with `Allow`), 413 `too_large`, 415 `bad_content_type`, 429 from Netlify's `rateLimit`. Public recipe routes add 502 `upstream_error`, 503 `data_unavailable` and 500 `internal_error`. Console-specific codes are listed per route in `api-contracts.md`.

**Auth error codes** (from `requireUser`/`requireRole`, ADR 0010; every console route and `/api/me` can return them, except `mfa_required`, which only the console routes return, and `config_missing`, which only `/api/config` returns):

| Status | `code` | When | User-facing `error` (Wren to finalise) |
|---|---|---|---|
| 401 | `auth_required` | no `Authorization` header, or it is not `Bearer <token>` | "Please sign in." |
| 401 | `auth_invalid` | the token fails `jwtVerify` (bad signature, algorithm not ES256/RS256, expired, wrong `iss`/`aud`), or claim `role` is not `authenticated`, or `is_anonymous` is true | "Your session has ended. Please sign in again." |
| 403 | `no_profile` | the token is valid but there is no `profiles` row | "Your account isn't set up yet. Ask the project lead." |
| 403 | `profile_mismatch` | the returned row's `id` is not the token's `sub` (RLS misconfigured) | same as `forbidden_role` |
| 403 | `forbidden_role` | the role is not in `KNOWN_ROLES` (also on `/api/me`), or, on a console route, not in `CONSOLE_ROLES` | "You don't have access to the Agent Console." |
| 403 | `mfa_required` | console role, but the token's `aal` is not `aal2` (mandatory TOTP, `docs/security-supabase-auth.md` D-c, R13) | "Confirm your sign-in with your authenticator app." |
| 503 | `auth_unavailable` | `SUPABASE_URL` or `SUPABASE_PUBLISHABLE_KEY` missing or malformed (checked before any fetch); JWKS unreachable; profile read errored or timed out (5 s) | "Sign-in service is unavailable. Try again in a minute." |
| 503 | `config_missing` | `/api/config` only: either env var missing, or the key does not start `sb_publishable_` | "Sign-in isn't set up yet. Try again later." |

The browser's `authFetch()` (in `js/auth.js`) adds the header from `supabase.auth.getSession()`. getSession refreshes an expired access token itself (auth-js 2.120.0 `GoTrueClient.d.ts`). On any 401, authFetch calls `refreshSession()` once and retries. If the retry also fails, it signs this tab out (`scope: "local"`) and sends the user to `/auth/login.html`, with no return URL. Other errors (403 `mfa_required`, 503, …) go back to the caller, which shows the fixed copy for the `code`. authFetch refuses any path that does not start with `/api/`. The chat client keeps using `fetch` POST with a `ReadableStream` reader, because EventSource cannot send headers.

Set response caching so the CDN absorbs traffic and TheMealDB is hit rarely, e.g. `Cache-Control: public, max-age=300` plus a longer CDN-only TTL via `Netlify-CDN-Cache-Control` (check the exact header behaviour in the Netlify caching docs). TheMealDB is CORS-friendly and keyless with key `1`, so the browser *could* call it directly. Going through our function still pays off: we normalise once, we can score server-side, the premium key never reaches the browser, and TheMealDB stays out of `connect-src`.

**Rate limits** are the `config.rateLimit` values in the table above (all `aggregateBy: ["ip", "domain"]`). Whether `rateLimit` applies to background functions is unverified, so `agent-job-run` relies on its HMAC check instead (ADR 0006).

**Service worker** (`public/sw.js`, as built): it never touches `/api/me`, `/api/config`, `/api/agents*`, `/api/jobs*`, `/api/proposals*`, `/api/agent-job-run`, `/console*`, `/js/console/*`, `/auth*` or `/vendor/*`, and leaves every cross-origin request alone except TheMealDB images (`/api/me` is per-user, and the auth pages carry one-time codes in their URLs; `/api/config` is `no-store`, so a key rotation reaches every client at once). It caches `/api/restaurants*`, `/api/meal/*`, `/api/today` and `/api/search` stale-while-revalidate, and never stores a `no-store` or `private` response. Details: `docs/02` §2.3.

## 3.6 Redeploy flow

Netlify continuous deployment rebuilds on every push to the production branch, so **a commit made by the approve function is the deploy trigger**. No extra hook is needed. Build hooks (a unique POST URL from *Project configuration → Build & deploy → Build hooks*, with optional `trigger_branch`, `trigger_title`, `clear_cache`) are only needed to force a rebuild without a commit, e.g. after editing data in Blobs. Functions are immutable per deploy and deploys can be rolled back instantly in the Netlify UI. That is our undo button if an approved change breaks production.

**If the build fails** (netlify-engineer, 2026-12-14): Netlify publishes a deploy only when its build succeeds, so a failed build leaves the previous production deploy live. **Unverified this session:** `docs.netlify.com` was unreachable and none of our knowledge notes quote this. It is the behaviour ADR 0007 relies on, so confirm it on Netlify's deploy docs, or with one deliberately failing build on a test site, before ADR 0007 is accepted. Even when it holds, the bad commit stays on `main` and every later build fails until a human reverts it.

## 3.7 Sign-in flows and the role check (ADR 0009, 0010)

**Browser client** (`public/js/auth.js`, the only module that touches supabase-js): it injects `/vendor/supabase.js` (global `supabase`) on first use, fetches `/api/config` (and re-checks the URL and `sb_publishable_` prefix) and calls `supabase.createClient(url, publishableKey, { auth: { flowType: "pkce", storage: window.sessionStorage, storageKey: "sb-console", persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } })`. supabase-js defaults to `implicit`, so `pkce` must be set (auth-js 2.120.0). `sessionStorage` instead of supabase-js's default `localStorage` means a refresh token does not outlive the tab (`docs/security-supabase-auth.md` R14). **`detectSessionInUrl` is `false`**: supabase-js never reads tokens or codes from the address by itself. Only `/auth/callback.html` and `/auth/reset.html` handle auth parameters, explicitly, and both remove them from the address bar at once (`history.replaceState`).

| Flow | Browser call | Returns to |
|---|---|---|
| Sign up | `auth.signUp({ email, password, options: { emailRedirectTo: origin + "/auth/callback.html" } })` | Confirmation email (custom SMTP, `token_hash` template) → `/auth/callback.html?token_hash=…&type=email` → `verifyOtp` → session |
| Log in | `auth.signInWithPassword({ email, password })` | Session; then `/api/me` decides where to go |
| Google | `auth.signInWithOAuth({ provider: "google", options: { redirectTo: origin + "/auth/callback.html" } })` | Google → `https://<ref>.supabase.co/auth/v1/callback` → `/auth/callback.html?code=…` → `exchangeCodeForSession(code)` (same tab: the PKCE verifier is in this tab's `sessionStorage`) |
| Forgot password | `auth.resetPasswordForEmail(email, { redirectTo: origin + "/auth/reset.html" })`. The answer is the same whether or not the account exists (`/docs/guides/auth/passwords`) | Email (`token_hash` template) → `/auth/reset.html?token_hash=…&type=recovery` → `verifyOtp` → session → `auth.updateUser({ password })` → `signOut({ scope: "others" })`. A same-tab `?code=` marked as recovery is also accepted. |
| Invite (sign-up is invite-only, D-e) | sent from the Supabase dashboard | `/auth/reset.html?token_hash=…&type=invite` → choose a password |
| TOTP | `mfa.enroll` / `mfa.challengeAndVerify` on `/auth/mfa.html` | the console once the session is `aal2` |
| Log out | `auth.signOut({ scope: "local" })` ("Sign out"); `scope: "global"` for "Sign out everywhere" (`/docs/guides/auth/signout`) | `/` |

**Why `token_hash` for email links:** a PKCE `?code=` can only be exchanged in the tab that holds the code verifier, and that verifier is in one tab's `sessionStorage`. A link opened from a mail app lands in a new tab and would always fail. A `token_hash` link is verified with `verifyOtp({ token_hash, type })` and works in any tab. The callback page accepts types `email` and `signup`; the reset page accepts `recovery` and `invite`; anything else fails closed. This needs the Supabase email templates changed by the lead (`06-build-plan.md` P1 step 7a).

The callback, reset and MFA pages accept **no `next`/return-URL parameter**, so they cannot be used as an open redirect, and no URL is ever stored for later. After sign-in the browser asks `/api/me` and goes to one of three fixed places: `/` for a `user` or `admin`, `/auth/mfa.html` for a `super_admin` at `aal1`, or `/console` for a `super_admin` at `aal2` (`destinationFor` in `js/auth.js`; it grants nothing, the server re-checks every request). A failed exchange shows a fixed message, never the Supabase error text.

**Server check** (`netlify/lib/auth.ts`: `requireUser(req)` for `/api/me`, `requireRole(req)` inside `consoleGate(req)` for console routes; steps in ADR 0010):

```
Authorization: Bearer <jwt>
  └─ env check ───────────────── (before any fetch) SUPABASE_URL / publishable key missing or malformed → 503 auth_unavailable
  └─ shape check ─────────────── fail → 401 auth_required
  └─ jose jwtVerify(jwt, JWKS) ── ES256/RS256 only; iss, aud, exp, sub, role=authenticated, is_anonymous≠true; JWKS cached ≤ 10 min
        fail → 401 auth_invalid;  JWKS unreachable → 503 auth_unavailable
  └─ fetch /rest/v1/profiles?select=id,role&id=eq.<sub>   apikey: publishable key + the user's Bearer token → RLS returns only the caller's row
        no row → 403 no_profile;  id ≠ sub → 403 profile_mismatch;  error/timeout (5 s) → 503 auth_unavailable (fail closed)
  └─ role ∈ KNOWN_ROLES? ──────── no → 403 forbidden_role                 (requireUser stops here: /api/me)
  └─ role ∈ CONSOLE_ROLES? ────── no → 403 forbidden_role                 (requireRole only)
  └─ aal = aal2? ─────────────── no (or no claim) → 403 mfa_required     (requireRole only)
  └─ { id, email, role, aal }
  └─ consoleGate: Origin / Sec-Fetch-Site same-origin on non-GET ── no → 403 bad_origin
```

**`public.profiles` contract** (the SQL and RLS policies belong to security-expert in `docs/security-supabase-auth.md`). Functions read only `id uuid` (= `auth.users.id`) and `role text`. Allowed values are `user` (default), `admin` and `super_admin`. A database check constraint is the source of truth for valid values, and `CONSOLE_ROLES` must be a subset of it. RLS lets a user `select` only their own row, and no user can change `role`. The browser never queries `profiles`; it uses `/api/me`. Roles are changed only by the lead in the Supabase SQL editor.

**Revocation:** setting someone's role to `user` takes effect on their next request. Signing out revokes refresh tokens, but an access token already issued stays valid until it expires, 1 hour by default (`/docs/guides/auth/signout`, `/docs/guides/auth/sessions`). The role check limits what such a token can still do.

## Sources

Read in full (2026-12-14):
- Netlify, *Functions overview*: https://docs.netlify.com/build/functions/overview/
- Netlify, *Functions API reference* (Context incl. `geo`, `ip`, `waitUntil`; Config incl. `rateLimit`, `background`; streaming limits): https://docs.netlify.com/build/functions/api/
- Netlify, *Configuration for functions* (Default values table): https://docs.netlify.com/build/functions/configuration/
- Netlify, *Background Functions overview*: https://docs.netlify.com/build/functions/background-functions/
- Netlify, *Netlify Blobs* (consistency, API, limits): https://docs.netlify.com/build/data-and-storage/netlify-blobs/

Read as an AI summary of the page (key points only):
- Netlify, *Environment variables and functions*: https://docs.netlify.com/build/functions/environment-variables/
- Netlify, *Rate limiting*: https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/
- Netlify, *Build hooks*: https://docs.netlify.com/build/configure-builds/build-hooks/

From the netlify-engineer's knowledge notes (quoting the official pages read 2026-12-14; not re-fetched in the 2026-12-14 follow-up because `docs.netlify.com` was blocked):
- Netlify, *Custom headers* (headers do not apply to function responses; `[[headers]]` syntax): https://docs.netlify.com/manage/routing/headers/
- Netlify, *Environment variables overview* (toml variables do not reach functions; scopes are Pro): https://docs.netlify.com/build/environment-variables/overview/

Still to check before implementing: Netlify file-based configuration (`included_files` glob rules, `[functions] directory`), the failed-build/publish behaviour that ADR 0007 relies on, whether `config.rateLimit` applies to background functions, and the CDN caching headers page.

Supabase (supabase.com is blocked by this session's proxy). These pages were read from the official docs source at `https://raw.githubusercontent.com/supabase/supabase/master/apps/docs/content/` on 2026-12-14. Each canonical URL is `https://supabase.com/docs/` plus the path without `.mdx`:
- *API keys* (publishable vs secret, "safe to expose online", RLS bypass): `guides/getting-started/api-keys.mdx`
- *JWTs* and *JWT signing keys* (JWKS endpoint, `getClaims`, asymmetric vs HS256, 10-minute JWKS caches): `guides/auth/jwts.mdx`, `guides/auth/signing-keys.mdx`
- *User sessions* and *Signing out* (1-hour default expiry, access tokens valid until `exp`, `global` default scope): `guides/auth/sessions.mdx`, `guides/auth/signout.mdx`
- *PKCE flow* (same-browser rule): `guides/auth/sessions/pkce-flow.mdx`
- *Redirect URLs* (wildcards, Netlify preview pattern): `guides/auth/redirect-urls.mdx`
- *Auth rate limits* and *Custom SMTP* (built-in sender: team-only, 2 emails/hour): `guides/auth/rate-limits.mdx`, `_partials/auth_rate_limits.mdx`, `guides/auth/auth-smtp.mdx`. The numbers come from `packages/shared-data/config.ts`, which also gives "Inactivity period after which projects may be paused: 1 week" for the Free tier.
- *Row Level Security* (`user_metadata` is user-editable, so never use it for authorisation): `guides/database/postgres/row-level-security.mdx`
- *Social provider setup* (callback `https://<project-ref>.supabase.co/auth/v1/callback`): `_partials/social_provider_setup.mdx`. **Unverified:** the Google-specific guide (`guides/auth/social-login/auth-google`) was not found at the expected path in the source tree, so the Google Cloud console steps are not checked.
- supabase-js 2.120.0 and auth-js 2.120.0 npm tarballs, inspected 2026-12-14: MIT licence, `dist/umd/supabase.js` (single file, global `supabase`, no `eval`), `getClaims(jwt?)` falls back to the Auth server without asymmetric keys, default `flowType: 'implicit'`. `jose` 6.3.1 on npm: MIT, no dependencies.

