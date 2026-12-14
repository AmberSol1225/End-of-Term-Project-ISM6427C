# 3. Architecture: static Netlify site + Netlify Functions

> Research brief for the agent team. Read on 2026-12-14. Netlify limits below come from the Netlify docs on that date.

## 3.1 Shape of the system

```
 Phone (PWA)                       Netlify                                   Outside services
 ───────────                       ───────                                   ────────────────
 index.html, app.js  ──HTTPS──▶  CDN (static files from /public)
 service worker                    │
   │  fetch /api/*  ─────────────▶ Netlify Functions (Node, TypeScript; file names per ADR 0008)
   │                                ├─ meal.mts / search.mts ──▶ TheMealDB (api/json/v1/{key})
   │                                ├─ restaurants.mts  (reads data/restaurants.json)
   │                                ├─ agents.mts       (reads bundled .claude/agents)
   │                                ├─ agent-chat.mts   ──stream──▶ Claude Messages API
   │                                ├─ agent-jobs.mts   (creates job) ──HMAC──▶ agent-job-run.mts
   │                                ├─ agent-job-run.mts (background: true, ≤15 min; ADR 0006) ──▶ Claude API
   │                                ├─ job-status.mts / proposal.mts
   │                                ├─ proposal-approve.mts ──▶ GitHub REST API (commit) / proposal-reject.mts
   │                                └─ login.mts / logout.mts
   │                                         │
   │                                Netlify Blobs (jobs, proposals, sessions, counters, cache)
   │
   └─ after an approved commit: GitHub push ──▶ Netlify continuous deployment rebuilds the site
```

**Principle:** the browser only ever talks to our own origin. Every secret (Anthropic key, GitHub token, TheMealDB premium key if any, session secret) lives in **Netlify environment variables** and is read only inside functions with `process.env.NAME`.

## 3.2 Suggested repository layout

```
/public                 static site (index.html, css, js, manifest.webmanifest, sw.js, icons/)
/netlify/functions      one .mts file per function (modern Request/Response signature)
/netlify/lib            shared helpers: auth.ts, rateLimit.ts, mealdb.ts, scoring.ts, pathPolicy.ts
/data/restaurants.json  curated restaurant → dishes → idMeal mapping (see doc 1)
/.claude/agents/*.md    the agent team (read by the Agent Console)
/scripts/build-agents.mjs  build step: parse .claude/agents → public/agents.json (names, models, descriptions only)
/tests                  vitest unit tests + playwright e2e
netlify.toml
```

A framework is optional. Plain HTML/CSS/ES modules keep the build trivial and the service worker easy to reason about. Vite is a reasonable step up if the team wants components.

### `netlify.toml` sketch

```toml
[build]
  publish = "public"
  command = "node scripts/build-agents.mjs"
  # ADR 0007 (proposed, blocked by security review) would make the build a gate:
  # command = "node scripts/validate-data.mjs && npm run test:unit && node scripts/build-agents.mjs"

[functions]
  directory = "netlify/functions"
  # Bundle the agent definitions and data so functions can read them at runtime
  included_files = [".claude/agents/**", "data/**"]

[[headers]]
  for = "/*"
  [headers.values]
    Content-Security-Policy = "default-src 'self'; img-src 'self' https://www.themealdb.com data:; frame-src https://www.youtube-nocookie.com; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
    Referrer-Policy = "strict-origin-when-cross-origin"
    X-Content-Type-Options = "nosniff"
    Permissions-Policy = "camera=(), microphone=(), geolocation=(self)"

[[headers]]
  for = "/sw.js"
  [headers.values]
    Cache-Control = "no-cache"
```

**Notes from netlify-engineer (2026-12-14).** `docs.netlify.com` was not reachable from this session (the network proxy refused it), so nothing below was re-fetched today. Items marked "knowledge note" come from `knowledge/netlify-engineer/docs/`, which quotes the official pages as read on 2026-12-14. Items marked "unverified" must be checked before `netlify.toml` is created.

- **`[[headers]]` syntax:** `for = "/path"` plus a `[headers.values]` table, or a `_headers` file in the publish directory. `*` wildcards and `:placeholders` are allowed, but not both in one segment. Multi-value headers use a `'''` multiline string, which Netlify joins with commas. Source: knowledge note `04-headers-and-rate-limits.md`, from https://docs.netlify.com/manage/routing/headers/ .
- **Headers do not apply to function responses:** the headers page says that for "a URL handled by a function ... custom headers won't be applied to that content" and that "the function should return any required headers instead". So every `/api/*` function sets its own `Content-Type`, `Cache-Control` (`no-store` on every console route) and `X-Content-Type-Options`. The CSP above protects HTML pages only. Source: same knowledge note and URL.
- **`included_files`:** a list of globs under `[functions]`, relative to the base directory, that are bundled with every function. Source: knowledge notes for the netlify-engineer and the `netlify-deploy-and-config` skill. **Unverified this session:** the exact glob rules (for example `!` exclusions) and whether `[functions] directory` or `[build] functions` is the preferred key. Both appear in our notes; `netlify/functions` is also Netlify's default folder (knowledge note `01-functions-and-limits.md`). Check https://docs.netlify.com/build/configure-builds/file-based-configuration/ (URL not confirmed this session).
- **Permissions-Policy, reconciled:** this file used `geolocation=(self)`, the `netlify-deploy-and-config` skill sets no Permissions-Policy at all, and the netlify-engineer's example uses `camera=(), microphone=(), geolocation=()`. We use `camera=(), microphone=(), geolocation=(self)`. User story 1 (`docs/01` §1.5) and §3.3 below offer an opt-in "closest first" through `navigator.geolocation`, which `geolocation=()` would block on our own pages. `(self)` keeps it for our origin and still denies it to embedded frames such as the YouTube player. The app needs no camera or microphone, so both are denied. The skill and the knowledge example should be updated to match in a Claude Code session; agents cannot edit `.claude/**` or `knowledge/**`.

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
- **Code-based rate limiting** (`config.rateLimit`) is available on all plans: `windowSize` in seconds, `windowLimit` requests, `aggregateBy` `ip` and/or `domain`, action `rate_limit` (returns **429**) or `rewrite`. Enforcement can lag by up to about 10 seconds. Treat it as a coarse shield and also count in Blobs where it matters (login, Claude spend).

### "Location" and "environment" variables

- **Location:** every function gets `context.geo` with `city`, `country {code, name}`, `subdivision {code, name}` (e.g. `FL`), `latitude`, `longitude`, `timezone` and `postalCode`, derived from the client IP. It also gets `context.ip`. Use it to **pre-sort restaurants "near you"** (e.g. Miami-Dade vs Broward vs Palm Beach) without asking for permission. It is approximate, so offer the browser Geolocation API (`navigator.geolocation`, asks the user) as an opt-in for "closest first". **Do not store** geo or IP beyond what rate limiting needs.
- **Environment variables:** set in the Netlify UI/CLI/API, read with `process.env.X` inside functions. Netlify also provides read-only runtime variables such as `URL`, `SITE_NAME` and `SITE_ID`. Variables declared only in `netlify.toml` are **not** available to functions. Scoping variables to specific contexts/scopes is a Pro-plan feature. **We are on the Free plan (decision D3)**, so every variable is available to builds as well as functions. `scripts/build-agents.mjs` and any other build step must never read, print or bundle secret variables. Planned variables:

| Name | Used by | Secret? |
|---|---|---|
| `ANTHROPIC_API_KEY` | agent-chat, agent-job-run | **yes** |
| `GITHUB_TOKEN` (fine-grained PAT, this repo only; ADR 0004) | agent-job-run (read tools), proposal-approve | **yes** |
| `GITHUB_REPO` = `AmberSol1225/End-of-Term-Project-ISM6427C`, `GITHUB_BRANCH` = `main` | agent-job-run, proposal-approve | no |
| `CONSOLE_PASSWORD_HASH` (scrypt hash, not the password) | login | **yes** |
| `SESSION_SECRET` (32+ random bytes) | every session-protected function | **yes** |
| `INTERNAL_SECRET` (32+ random bytes, separate from `SESSION_SECRET`) | agent-jobs (signs), agent-job-run (verifies); ADR 0006 | **yes** |
| `MEALDB_API_KEY` (default `1`) | meal, search | yes if premium |
| `CLAUDE_DAILY_TOKEN_BUDGET` | agent-chat, agent-job-run | no |
| `MAX_APPROVALS_PER_DAY` (default `10`, Free plan; ADR 0003) | proposal-approve | no |

Names only: values are set in the Netlify UI (mark the secret ones as secret) and never written in `netlify.toml`, the repo, logs or docs. Variables set in `netlify.toml` do not reach functions and would override UI values for builds.

(If the assignment's phrase "ingredient variables" meant something else, flag it. This brief reads it as environment variables.)

## 3.4 Netlify Blobs: our only database

Netlify Blobs is a zero-config key/value store, usable from Functions, Edge Functions and build plugins.

- `const store = getStore("proposals")`, then `set`, `setJSON(key, value, { metadata, onlyIfMatch, onlyIfNew })`, `get(key, { type: "json" })`, `getWithMetadata`, `list`, `delete`.
- **Consistency:** eventual by default. New blobs are visible immediately, but **updates and deletes can take up to 60 seconds** to reach every edge location. You can opt into **strong consistency** per store or per read. Use strong consistency for job status, proposals, sessions and counters. **Last write wins**; use `onlyIfMatch` (ETag) for safe updates such as "approve only if still pending".
- **Limits:** store name ≤ 64 bytes, key ≤ 600 bytes, cannot start with `/`, object ≤ 5 GB, metadata ≤ 2 KB.
- Data is encrypted at rest. Still never store raw secrets or passwords there.

Planned stores:

| Store | Key | Value |
|---|---|---|
| `agent-jobs` | `jobId` | `{status: queued/running/paused/done/error, agent, input, progress[], checkpoint?, resultText, proposalId?, createdAt, updatedAt}` |
| `proposals` | `proposalId` | `{agent, model, summary, files:[{path, content, baseSha}], status: pending/approving/committed/rejected/stale, commitSha?, error?, createdAt, decidedAt}` |
| `sessions` | `sessionId` | `{createdAt, expiresAt}` (for logout/revocation) |
| `counters` | `login:{ip}:{yyyy-mm-dd-hh}`, `tokens:{yyyy-mm-dd}`, `approvals:{yyyy-mm-dd}` (all UTC) | numbers, for brute-force, spend and the daily approval cap (`MAX_APPROVALS_PER_DAY`, ADR 0003). Update with `onlyIfNew` / `onlyIfMatch` so concurrent requests cannot overshoot. |
| `meal-cache` | `lookup:{idMeal}` | normalised meal JSON (optional; CDN caching may be enough) |

## 3.5 API contract (our functions)

Every route is JSON over `/api/*` (chat streams SSE). Errors are `{error: "plain message", code}` with the right HTTP status. A contract change needs an ADR and updated tests. Function files follow ADR 0008.

| Route | Method | Auth | Function file | Does |
|---|---|---|---|---|
| `/api/restaurants` | GET | — | `restaurants.mts` | curated list (+ optional geo sort using `context.geo`) |
| `/api/restaurants/:slug` | GET | — | `restaurants.mts` | restaurant + dishes, each with `idMeal`, match label |
| `/api/meal/:id` | GET | — | `meal.mts` | calls `lookup.php?i=`, returns a **normalised** recipe `{id, name, area, category, image, youtube, source, ingredients:[{name, measure}], steps:[...], completeness, attribution}` |
| `/api/search?q=` | GET | — | `search.mts` | `search.php?s=`, summaries only `{meals:[{id,name,image}]}` |
| `/api/login` | POST | — (rate-limited, lockout) | `login.mts` | 204 + `__Host-console` cookie |
| `/api/logout` | POST | session | `logout.mts` | 204, deletes the session |
| `/api/agents` | GET | session | `agents.mts` | agent list from `agents.json` |
| `/api/agents/:slug/chat` | POST | session | `agent-chat.mts` | SSE stream |
| `/api/agents/:slug/jobs` | POST | session | `agent-jobs.mts` | `{jobId}`; stores the job, then triggers `agent-job-run` |
| `/api/agent-job-run` | POST | **internal HMAC** (`INTERNAL_SECRET`), not the session; never called by the browser | `agent-job-run.mts` (`background: true`) | always an empty `202` from Netlify; body `{jobId}` only; ADR 0006 |
| `/api/jobs/:id` | GET | session | `job-status.mts` | job state (strong read) |
| `/api/proposals/:id` | GET | session | `proposal.mts` | proposal + diff inputs |
| `/api/proposals/:id/approve` | POST | session | `proposal-approve.mts` | `{status, commitSha?, commitUrl?}` |
| `/api/proposals/:id/reject` | POST | session | `proposal-reject.mts` | `{status}` |

Set response caching so the CDN absorbs traffic and TheMealDB is hit rarely, e.g. `Cache-Control: public, max-age=300` plus a longer CDN-only TTL via `Netlify-CDN-Cache-Control` (check the exact header behaviour in the Netlify caching docs). TheMealDB is CORS-friendly and keyless with key `1`, so the browser *could* call it directly. Going through our function still pays off: we normalise once, we can score server-side, the premium key never reaches the browser, and the CSP stays `connect-src 'self'`.

## 3.6 Redeploy flow

Netlify continuous deployment rebuilds on every push to the production branch, so **a commit made by the approve function is the deploy trigger**. No extra hook is needed. Build hooks (a unique POST URL from *Project configuration → Build & deploy → Build hooks*, with optional `trigger_branch`, `trigger_title`, `clear_cache`) are only needed to force a rebuild without a commit, e.g. after editing data in Blobs. Functions are immutable per deploy and deploys can be rolled back instantly in the Netlify UI. That is our undo button if an approved change breaks production.

**If the build fails** (netlify-engineer, 2026-12-14): Netlify publishes a deploy only when its build succeeds, so a failed build leaves the previous production deploy live. **Unverified this session:** `docs.netlify.com` was unreachable and none of our knowledge notes quote this. It is the behaviour ADR 0007 relies on, so confirm it on Netlify's deploy docs, or with one deliberately failing build on a test site, before ADR 0007 is accepted. Even when it holds, the bad commit stays on `main` and every later build fails until a human reverts it.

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
