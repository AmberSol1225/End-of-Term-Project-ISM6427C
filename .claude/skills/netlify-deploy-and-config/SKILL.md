---
name: netlify-deploy-and-config
description: "Netlify site configuration and deployment for this project on the Free plan: netlify.toml, included_files, security and cache headers, env var setup, the push-to-main deploy, previews and rollback. Use when changing netlify.toml, headers, build settings or env vars, or when deploying or rolling back."
---

# Netlify deploy and config

Background: `docs/03-architecture.md`. Decisions: D2 (approved changes commit straight to `main`), D3 (**Free plan**), D4 (fine-grained PAT) in `docs/README.md`.

## netlify.toml (target)
```toml
[build]
  publish = "public"
  command = "node scripts/build-agents.mjs"

[functions]
  directory = "netlify/functions"
  included_files = [".claude/agents/**", "data/**"]

[[headers]]
  for = "/*"
  [headers.values]
    Content-Security-Policy = "default-src 'self'; img-src 'self' https://www.themealdb.com data:; frame-src https://www.youtube-nocookie.com; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
    Referrer-Policy = "strict-origin-when-cross-origin"
    X-Content-Type-Options = "nosniff"

[[headers]]
  for = "/sw.js"
  [headers.values]
    Cache-Control = "no-cache"
```
Check `included_files` and the header syntax against Netlify's file-based configuration docs when you first implement them (not re-fetched in the research pass).

## Deploys
- Netlify continuous deployment builds **every push to `main`** → production. An Agent Console approval is a push to `main` (D2), so it deploys within minutes.
- Pull requests get Deploy Previews; use them for human-made changes.
- **Rollback:** Netlify UI → Deploys → pick the last good deploy → "Publish deploy". This is the undo for a bad approval. Then revert the commit in git so the next build doesn't bring it back.
- Build hooks only when a rebuild is needed without a commit.

## Free plan consequences (D3)
- No built-in password protection, so the console is gated by Supabase Auth plus a role check in every function (`supabase-auth`, `supabase-rls-and-roles`; ADR 0009). `console-auth` is superseded.
- No env-var scopes: **every env var is also visible during the build**. Build scripts must never read, print or bundle secrets.
- No memory/vCPU tuning: functions run with 1024 MB.
- Builds and function time draw on the monthly credits. Approvals are capped at 10/day; check usage in the Netlify UI weekly.

## Env vars to set (Site configuration → Environment variables; mark secrets as secret)
`ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `GITHUB_REPO`, `GITHUB_BRANCH=main`, `INTERNAL_SECRET`, `MEALDB_API_KEY=1`, `CLAUDE_DAILY_TOKEN_BUDGET`, `MAX_APPROVALS_PER_DAY=10`.
Supabase (public values, not secrets, but still env vars so one place changes them): `SUPABASE_URL` (`https://<project-ref>.supabase.co`) and `SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`). **Never** create `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY` or any `sb_secret_...` value. Removed: `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET`.

## Supabase and the CSP
- `connect-src 'self' https://<project-ref>.supabase.co` (the **exact** origin, no wildcard). `script-src 'self'` stays: supabase-js is copied at build to `public/vendor/supabase.js` (same origin). No Google script or frame is loaded: "Continue with Google" is a full-page redirect through Supabase (ADR 0009). The origin in `SUPABASE_URL` and in `netlify.toml` must match; a deploy smoke test compares them.
- Supabase Dashboard (lead): Site URL = the production URL; redirect allow-list = exact production `/auth/callback` and `/reset-password`, plus a deploy-preview wildcard if previews sign in (`supabase-auth`).
- The service worker never caches `*.supabase.co` or the auth callback pages (`service-worker-offline`).

## Agent Console limits
`netlify.toml` and `netlify/**` are on the hard-deny list: console proposals can never change them. Platform changes go through a Claude Code session and human review.
