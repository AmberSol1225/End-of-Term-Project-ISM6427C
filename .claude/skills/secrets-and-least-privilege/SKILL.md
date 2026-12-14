---
name: secrets-and-least-privilege
description: Rules that keep secrets out of the browser, repo, logs and builds, and keep every credential at least privilege (env vars, fine-grained token, CSP, spend caps, rate limits). Use when touching env vars, logging, headers, build scripts, third-party calls, or reviewing any change for security.
---

# Secrets and least privilege

Decisions: D3 (Free plan, no env-var scopes) and D4 (fine-grained PAT) in `docs/README.md`.

## Where secrets may exist
| Secret | Lives in | Read by |
|---|---|---|
| `ANTHROPIC_API_KEY` | Netlify env var (secret) | agent chat/job functions |
| `GITHUB_TOKEN` (fine-grained PAT) | Netlify env var (secret) | GitHub read tools, approve function |
| `INTERNAL_SECRET` | Netlify env var (secret) | background-job trigger |
| `MEALDB_API_KEY` | Netlify env var | meal functions |
**Supabase (ADR 0009): only two values, both public by design.** `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`) are Netlify env vars served by `GET /api/config`. They are not secrets, but they are the *only* Supabase values the project has. **Never create or store** a Supabase secret key (`sb_secret_...`) or the legacy `service_role` / `anon` JWT keys: not in Netlify, code, docs, tests, fixtures, logs or the browser. A secret key bypasses Row Level Security, so with one a bug anywhere could rewrite roles. The Google OAuth client secret lives only in the Supabase Dashboard. Removed: `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET`.
**Nowhere else:** not in the repo, `netlify.toml`, agent files, skills, `public/**`, `agents.json`, Blobs, logs or error messages.

## Free plan (D3) caveat
Without env-var scopes, secrets are also present during builds. Build scripts (`scripts/*.mjs`) must not touch `process.env` except for named non-secret values, and must never echo the environment.

## Least privilege
- GitHub: one repo, Contents read/write only, no Workflows, with an expiry. Rotate on expiry or on any suspicion of a leak.
- Anthropic: a dedicated Claude Console workspace with a monthly spend limit; plus `CLAUDE_DAILY_TOKEN_BUDGET` enforced in Blobs.
- Agents: propose only; the approve function is the only writer (`proposal-guardrails`).
- Experts in Claude Code cannot spawn agents (`disallowedTools: Agent`).

## Browser hardening
- CSP: `default-src 'self'; img-src 'self' https://www.themealdb.com data:; frame-src https://www.youtube-nocookie.com; connect-src 'self' https://<project-ref>.supabase.co; object-src 'none'; base-uri 'self'; frame-ancestors 'none'`. No inline scripts; no third-party scripts or analytics.
- The service worker never caches console or auth routes, or anything from `*.supabase.co`.
- supabase-js stores the session in localStorage, so script on our origin can act as the signed-in person. Keep `script-src 'self'`, no inline script, and review every `public/**/*.js` proposal diff as code (`supabase-auth`, section Sessions).
- `Referrer-Policy: strict-origin-when-cross-origin`, `X-Content-Type-Options: nosniff`.

## Logging
Log request id, route, status and duration. **Never** log headers, cookies, access or refresh tokens, request bodies of auth or proposals, or env values. Redact `Authorization`. Log the user id and the `auth_*` code, nothing else about the token.

## If a secret leaks
1. Revoke and rotate it immediately (GitHub token settings / Claude Console / regenerate the session secret, which logs everyone out).
2. Update the Netlify env var and redeploy.
3. Remove it from git history if committed, and tell the human lead.

## CI check
CI greps `public/**`, `agents.json` and build output (and the whole repo) for `sk-ant-`, `sb_secret_`, a `service_role` JWT (a token whose payload has `"role":"service_role"`), `github_pat_` and the env var names' values (see `ci-github-actions`).
