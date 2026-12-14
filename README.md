# TheMealDB South Florida PWA

A mobile-first Progressive Web App: pick a South Florida restaurant (Miami-Dade, Broward, Palm Beach), see its signature dishes, and cook a home-cook version using recipes from TheMealDB. An internal **Agent Console** lets the team chat with AI agents and approve the changes they propose.

Repository: https://github.com/AmberSol1225/End-of-Term-Project-ISM6427C

Recipe data, photos and videos come from [TheMealDB](https://www.themealdb.com/). Recipes are shown as "home-cook versions inspired by" a restaurant dish; they are not the restaurant's own recipes.

## Architecture in short

- **Static site** in `public/` (plain HTML, CSS, ES modules, service worker). Real pages, no catch-all redirect.
- **Netlify Functions** in `netlify/functions/` are the only server code (decision D1). Routes are `/api/*`, set in each function's `config.path`. Shared code is in `netlify/lib/`.
- **Netlify Blobs** hold app state (jobs, proposals, counters). No other database.
- **Supabase Auth** handles sign-in (email + password, forgot password, Continue with Google; decision D5). The browser only talks to Supabase Auth through supabase-js; functions verify the token and the role (`profiles.role`) on every console request. Only the Supabase URL and **publishable** key are used, never a secret or `service_role` key.
- **Agent Console**: only `super_admin` can open it. Approve commits straight to `main` (D2), which deploys to production. Proposals may only touch `public/**`, `data/restaurants.json`, `docs/**` and `tests/**`.
- **Free plan** (D3): no env-var scopes, so every variable is also visible to the build. Build scripts read no `process.env`. Approvals are capped at 10 per day.

Details: `docs/03-architecture.md`, `docs/04-agent-console-and-security.md`, `docs/security-supabase-auth.md`, `CLAUDE.md`.

## Pages

| Page | What it does |
|---|---|
| Home (`/`) | "Today's pick" (a signature dish with a home-cook recipe) plus the next 5 days. |
| Restaurants (`/restaurants`, `/restaurants/<slug>`) | South Florida restaurants and their signature dishes, each linked to a recipe match. |
| Recipe (`/recipe/<id>`) | Ingredients, instructions, photo and video from TheMealDB, with credit. Can be saved for offline. |
| Search (`/search`) | Search TheMealDB recipes. |
| Saved (`/saved`) | Recipes saved for offline use. |
| Agents (`/console`) | The Agent Console: chat with the agents and Approve their proposed changes. `super_admin` only, with an authenticator code (TOTP). |
| How it works (`/how-it-works/`) | Plain-language explanation of ranks, match scores and recipe completeness. |
| Resources (`/resources/`) | Sources and credits. |
| Guide (`/guide/`) | User guide, including installing the app on a phone. |
| Sign in (`/auth/*`) | `login`, `register`, `forgot`, `reset`, `callback` and `mfa` pages for Supabase Auth. |

## Local development

Requires Node 20 or newer (`.nvmrc` pins 22).

```bash
npm install            # or npm ci to install exactly what the lockfile says
npm run build          # runs scripts/copy-vendor.mjs: copies supabase-js to public/vendor/supabase.js (git-ignored)
npm run test:unit      # vitest (tests/unit, tests/functions); everything mocked
npm run test:e2e       # end-to-end tests (see below)
```

**How the e2e tests run.** `npm run test:e2e` starts fake upstreams (Supabase, Claude, GitHub, TheMealDB) on loopback ports, then `tests/e2e/host.mjs`, which runs the real `netlify/functions/*.mts` and serves `public/`. The browser specs use Playwright's Chromium, so run `npx playwright install chromium` once (add `--with-deps` on a fresh Linux box). It does not use `netlify dev`, because `netlify dev --offline` crashes in some sandboxes. Nothing touches the real internet, and no secret is needed.

**Running the site with `netlify dev`.** This is the normal way to click around locally:

```bash
npm run build
npm run dev            # = netlify dev --port 8888, serves public/ and the functions at http://localhost:8888
```

Put local variables in a git-ignored `.env` (or use `netlify env:import`). Never put real secrets in a file that could be committed; `.env` and `.env.*` are in `.gitignore`. Without `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`, `/api/config` answers 503 and sign-in is unavailable, but the public recipe pages work. `netlify dev` sets `URL` to the local address; the functions accept a loopback `SUPABASE_URL` only in that case, never on a deployed site.

Other scripts in `scripts/`: `npm run validate:data` (shape check of `data/restaurants.json`) and `node scripts/make-icons.mjs` (regenerates the committed app icons; needs Playwright's Chromium; not run by Netlify).

CI (`.github/workflows/ci.yml`) has two jobs. `verify` runs `npm ci`, data validation, unit tests, the build and a secret scan over the repo and build output. `e2e` installs Chromium and runs `npm run test:e2e`. CI uses no secrets and has `contents: read` only. Per ADR 0007 option B the tests run in CI, **not** in the Netlify build, and console approvals deploy without waiting for CI. A red CI after an approval means: roll back (below), then fix.

## Deploy to Netlify (step by step)

1. **Connect the repo.** Netlify: Add new site, Import an existing project, GitHub, pick `AmberSol1225/End-of-Term-Project-ISM6427C`, branch `main`.
2. **Build settings come from `netlify.toml`.** Build command `node scripts/copy-vendor.mjs`, publish directory `public`, functions `netlify/functions`. If the dashboard still has an old Build command or Publish directory, clear it, or leave it: `netlify.toml` overrides the dashboard. The only script the build runs is `scripts/copy-vendor.mjs`, and it reads no environment variables.
3. **Set the environment variables** (Site configuration, Environment variables; table below). Mark the secrets as secret. Do not put values in `netlify.toml`: variables set there never reach functions. On the Free plan every variable is also visible to the build.
4. **Set up Supabase** (next section), then **deploy**: push to `main` or Trigger deploy. New or changed variables only apply to a new deploy.
5. **Check the deploy.** `https://<site>.netlify.app/api/config` returns the Supabase URL and publishable key, and that origin equals the `connect-src` origin in `netlify.toml` (`https://wezohsksnyhlfjonpqfd.supabase.co`). If you ever change the Supabase project, change both. Also check the headers once: `curl -I https://<site>.netlify.app/console/` and `/auth/login.html` should each show one `content-security-policy` header.
6. **Weekly checks.** Netlify credit usage, and that the Supabase Free project has not been paused after a week of inactivity.

### Supabase dashboard steps (project lead, by hand)

Full detail and menu paths: `docs/06-build-plan.md` section P1 and `docs/security-supabase-auth.md`. Menu names may have moved.

1. **API keys.** Copy the project URL and the publishable key (`sb_publishable_...`). Do not create or copy a secret key.
2. **Run the SQL** in `docs/security-supabase-auth.md` section 3 (SQL editor): the `profiles` table, the sign-up trigger, Row Level Security and the role guard. Run the checks listed there.
3. **JWT signing keys.** Use an **asymmetric** key (ES256 or RS256). Functions reject HS256 tokens, so with the legacy shared secret **every console request returns 401**. Whether this project is already on an asymmetric key is unverified; check it.
4. **URL configuration.** Site URL = `https://<site>.netlify.app`. Redirect URLs = exactly `https://<site>.netlify.app/auth/callback.html` and `https://<site>.netlify.app/auth/reset.html`, nothing else (no wildcards on the production project; use a separate dev project if previews must sign in).
5. **Email provider.** Email on, Confirm email on. Set a minimum password length of at least 8.
6. **Email templates** (Authentication, Emails). Change the link in three templates, keeping the rest of the text:
   - Confirm signup: `{{ .SiteURL }}/auth/callback.html?token_hash={{ .TokenHash }}&type=email`
   - Reset password: `{{ .SiteURL }}/auth/reset.html?token_hash={{ .TokenHash }}&type=recovery`
   - Invite user: `{{ .SiteURL }}/auth/reset.html?token_hash={{ .TokenHash }}&type=invite`

   Test each once. These links have not been tried against a real project.
7. **Google provider.** In Google Cloud create a Web OAuth client with the authorised redirect URI `https://wezohsksnyhlfjonpqfd.supabase.co/auth/v1/callback`, then paste the client ID and secret into Supabase, Authentication, Providers, Google. The Google secret lives only in the Supabase dashboard.
8. **Custom SMTP** before real sign-ups (the built-in sender only mails team members, 2 an hour). The SMTP password lives only in Supabase.
9. **TOTP.** Turn on TOTP multi-factor authentication in Supabase. The console requires an authenticator code (`aal2`), so each console user enrolls one on `/auth/mfa.html` after signing in.
10. **First `super_admin`.** Sign up in the app, confirm the email, sign in and set up your authenticator app, then promote your account in the SQL editor by following `docs/security-supabase-auth.md` section 3.4 exactly. This is the only way roles change; the app has no role screen.

### Rollback

A bad Approve on `main` is undone in two steps:
1. Netlify, Deploys, pick the last good deploy, **Publish deploy**. The site is fixed immediately.
2. Revert the bad commit in git (`git revert <sha>`, push). Otherwise the next build brings it back.

## Environment variables

Set in the Netlify UI only (Site configuration, Environment variables). Names are listed here, never values. Functions read them with `process.env`.

| Name | Required? | What it is for | Secret? |
|---|---|---|---|
| `SUPABASE_URL` | Required | Supabase project URL, `https://<ref>.supabase.co`. Served by `/api/config`; used to verify tokens. | No (public) |
| `SUPABASE_PUBLISHABLE_KEY` | Required | The `sb_publishable_...` key from Supabase, Project Settings, API keys. Served by `/api/config`. | No (public) |
| `ANTHROPIC_API_KEY` | Required for the console | Claude API key for agent chat and jobs. Use a dedicated Claude Console workspace with a spend limit. | **Yes** |
| `CLAUDE_DAILY_TOKEN_BUDGET` | Optional | Daily Claude token cap enforced in Blobs. Default 1,000,000. A set but invalid value means 0 (blocked), never unlimited. | No |
| `GITHUB_TOKEN` | Required for Approve | Fine-grained personal access token: this repository only, Contents read/write, no Workflows, with an expiry (D4). | **Yes** |
| `GITHUB_REPO` | Required for Approve | `AmberSol1225/End-of-Term-Project-ISM6427C` | No |
| `GITHUB_BRANCH` | Optional | Branch Approve commits to. `main` (D2). | No |
| `MAX_APPROVALS_PER_DAY` | Optional | Approvals per UTC day. Default and Free-plan cap `10` (D3). | No |
| `INTERNAL_SECRET` | Required for agent jobs | At least 32 characters (for example `openssl rand -hex 32`). Signs the call from the jobs function to the background function; shorter values are refused. | **Yes** |
| `MEALDB_API_KEY` | Optional | TheMealDB key. Defaults to the public test key `1`; a public release needs the supporter key. | No (unless premium key) |
| `MEALDB_BASE_URL` | **Test only** | Points TheMealDB calls at a local fake. | No |
| `ANTHROPIC_BASE_URL` | **Test only** | Read by the Anthropic SDK; points Claude calls at a local fake. | No |
| `GITHUB_API_URL` | **Test only** | Points GitHub calls at a local fake. | No |

**Never set `MEALDB_BASE_URL`, `ANTHROPIC_BASE_URL` or `GITHUB_API_URL` in production.** They exist for the e2e fakes and would redirect real API calls (and the real tokens) elsewhere.

Netlify also provides `URL` (read-only, the site address) to functions at run time; do not set it. Functions also read `CONTEXT`, `CONSOLE_FILES_ROOT`, `LAMBDA_TASK_ROOT` and `NETLIFY_FUNCTIONS_ROOT`, which are set by the platform or the test host, not by you.

**Never create** `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY` or any `sb_secret_...` / `service_role` value. Removed and not to be set: `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET`.

## Credits

Recipe data, photos and videos come from [TheMealDB](https://www.themealdb.com/), credited on every recipe. Home-cook recipes are inspired by restaurant dishes and are not the restaurants' own recipes.

## Rules for contributors

Read `CLAUDE.md` first. Secrets stay in Netlify env vars; the browser talks only to `/api/*` (plus supabase-js to Supabase Auth); credit TheMealDB on every recipe; use no Apple fonts, symbols or assets. `.claude/**`, `CLAUDE.md`, `knowledge/**`, `netlify.toml`, `netlify/**`, `.github/**`, `scripts/**`, `package.json` and lockfiles cannot be changed from the Agent Console.
