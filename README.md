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

## Local development

Requires Node 20 or newer (`.nvmrc` pins 22).

```bash
npm ci                 # install exactly what the lockfile says
npm run build          # copies supabase-js to public/vendor/supabase.js (git-ignored)
npx netlify dev --port 8888   # or: npm run dev
```

`netlify dev` serves `public/` and runs the functions at http://localhost:8888. Put local variables in a git-ignored `.env`, or use `netlify env:import`; never put real secrets in a file that could be committed. `.env` and `.env.*` are in `.gitignore`.

## Tests and checks

```bash
npm run validate:data  # shape check of data/restaurants.json
npm run test:unit      # vitest (tests/unit, tests/functions); everything mocked
npm run test:e2e       # Playwright runner owned by tests/e2e (run with --trace off)
```

Tests mock TheMealDB, Claude, GitHub and Supabase. No test touches the real network. CI (`.github/workflows/ci.yml`) runs `npm ci`, data validation, unit tests, the build, a secret scan over the repo and build output, then the e2e runner if present. It uses no secrets and has `contents: read` only. Per ADR 0007 option B the tests run in CI, **not** in the Netlify build, and console approvals deploy without waiting for CI. A red CI after an approval means: roll back (below), then fix.

## Deploy to Netlify (step by step)

1. **Connect the repo.** Netlify: Add new site, Import an existing project, GitHub, pick `AmberSol1225/End-of-Term-Project-ISM6427C`, branch `main`.
2. **Build settings come from `netlify.toml`.** Publish directory `public`, functions `netlify/functions`, build command `node scripts/copy-vendor.mjs`. Settings in `netlify.toml` override the dashboard, so leave the dashboard fields alone. Every script that command names is in the repo.
3. **Set environment variables** (Site configuration, Environment variables; table below). Mark the secrets as secret. Do not put values in `netlify.toml`: variables set there never reach functions.
4. **Supabase setup** (project lead, by hand). Follow `docs/06-build-plan.md` section P1 and run the SQL in `docs/security-supabase-auth.md` section 3. In short:
   - Copy the project URL and the publishable key (Project Settings, API keys). Do not create or copy a secret key.
   - Project Settings, JWT signing keys: use an **asymmetric** key (ES256 or RS256). Functions reject HS256 tokens, so with the legacy shared secret every console request fails with 401. Whether this project currently uses an asymmetric key is **unverified**; check it.
   - Authentication, Providers: Email with Confirm email on.
   - Authentication, URL Configuration: Site URL = `https://<site>.netlify.app`; Redirect URLs = `https://<site>.netlify.app/auth/callback.html`, `https://<site>.netlify.app/auth/reset.html`, plus `http://localhost:8888/**` for local dev (and a deploy-preview pattern only if previews must sign in, see P1 step 4).
   - Custom SMTP before real sign-ups (the built-in sender only mails team members).
5. **Google provider.** Create a Web OAuth client in Google Cloud with the authorised redirect URI `https://wezohsksnyhlfjonpqfd.supabase.co/auth/v1/callback`, then paste the client ID and secret into Supabase, Authentication, Providers, Google. The Google secret lives only in the Supabase dashboard.
6. **Deploy.** Push to `main` (or Trigger deploy). Check `https://<site>.netlify.app/api/config` returns the Supabase URL and publishable key, and that its origin equals the `connect-src` origin in `netlify.toml` (`https://wezohsksnyhlfjonpqfd.supabase.co`). If you ever change the Supabase project, change both.
7. **First `super_admin`.** Sign up in the app, confirm the email, sign in and set up your authenticator app (the console requires it), then promote your account in the Supabase SQL editor by following `docs/security-supabase-auth.md` section 3.4 exactly. This is the only way roles change.
8. **Weekly checks.** Netlify credit usage, and that the Supabase Free project has not been paused after inactivity.

### Rollback

A bad Approve on `main` is undone in two steps:
1. Netlify, Deploys, pick the last good deploy, **Publish deploy**. The site is fixed immediately.
2. Revert the bad commit in git (`git revert <sha>`, push). Otherwise the next build brings it back.

## Environment variables

Set in the Netlify UI only. Names are listed here, never values.

| Name | Secret? | Value / purpose |
|---|---|---|
| `ANTHROPIC_API_KEY` | **secret** | Claude API key for the agent chat and jobs. Use a dedicated Claude Console workspace with a spend limit. |
| `GITHUB_TOKEN` | **secret** | Fine-grained personal access token: this repository only, Contents read/write, no Workflows, with an expiry (D4). |
| `GITHUB_REPO` | no | `AmberSol1225/End-of-Term-Project-ISM6427C` |
| `GITHUB_BRANCH` | no | `main` |
| `INTERNAL_SECRET` | **secret** | 32 random bytes (for example `openssl rand -hex 32`), used only to sign background-job triggers. |
| `SUPABASE_URL` | no (public) | `https://wezohsksnyhlfjonpqfd.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | no (public) | The `sb_publishable_...` key. Copy it from Supabase, Project Settings, API keys. Not written here. |
| `MEALDB_API_KEY` | no (unless premium) | TheMealDB key; default `1` (the public test key). |
| `CLAUDE_DAILY_TOKEN_BUDGET` | no | Daily token cap enforced in Blobs. |
| `MAX_APPROVALS_PER_DAY` | no | `10` (Free plan cap). |

**Never create** `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY` or any `sb_secret_...` / `service_role` value. Removed and not to be set: `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET`.

**Test-only overrides** (local runs and e2e mocks only; **never set in production**): `MEALDB_BASE_URL` (TheMealDB mock), `ANTHROPIC_BASE_URL` (read by the Anthropic SDK), `GITHUB_API_URL` (GitHub mock).

## Rules for contributors

Read `CLAUDE.md` first. Secrets stay in Netlify env vars; the browser talks only to `/api/*` (plus supabase-js to Supabase Auth); credit TheMealDB on every recipe; use no Apple fonts, symbols or assets. `.claude/**`, `CLAUDE.md`, `knowledge/**`, `netlify.toml`, `netlify/**`, `.github/**`, `scripts/**`, `package.json` and lockfiles cannot be changed from the Agent Console.
