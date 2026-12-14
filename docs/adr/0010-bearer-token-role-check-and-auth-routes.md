# 0010. Bearer-token role check, /api/me and /api/config, and the jose and supabase-js dependencies

## Status
proposed (software-architect, 2026-12-14). Implements ADR 0009. security-expert review (`docs/security-supabase-auth.md` §7) applied; awaiting the project lead.

## Context
ADR 0009 replaces our cookie session with Supabase Auth. The console functions (`agents`, `agent-chat`, `agent-jobs`, `job-status`, `proposal`, `proposal-approve`, `proposal-reject`) each need a single rule for "who is calling, and may they?". The browser needs the Supabase URL and publishable key at run time, and a way to learn the user's role. The front end has no bundler (`frontend-implementation` skill). supabase-js 2.120.0 ships `dist/index.mjs`, which imports bare package names and so cannot load in a browser as is, and a single-file `dist/umd/supabase.js` (about 218 KB) that defines a global `supabase` and contains no `eval` or `new Function`. We checked this by inspecting the npm tarball on 2026-12-14. supabase-js defaults to `flowType: 'implicit'` (auth-js 2.120.0 `GoTrueClient.js`). Its server-side `auth.getClaims(jwt?)` verifies locally only with asymmetric keys, and quietly falls back to an Auth-server call otherwise (auth-js `GoTrueClient.d.ts`). The supabase-auth-engineer's knowledge example instead uses `jose` (MIT, no dependencies) with an explicit algorithm list and an injectable key resolver, so it can be tested offline. Supabase's JWT guide shows the same `createRemoteJWKSet` + `jwtVerify` pattern.

## Decision
We will send `Authorization: Bearer <access_token>` on every console request and drop cookies entirely. Every console function will call `requireRole(req, CONSOLE_ROLES)` from `netlify/lib/auth.ts` before it does anything else. If `SUPABASE_URL` or `SUPABASE_PUBLISHABLE_KEY` is missing or malformed, it returns 503 `auth_unavailable` before any fetch. Then:
1. The header must match `^Bearer [A-Za-z0-9._-]{20,4096}$`. Otherwise 401 `auth_required`.
2. `jose` `jwtVerify` against `${SUPABASE_URL}/auth/v1/.well-known/jwks.json` (JWKS cached at most 10 minutes) allows only `ES256` and `RS256` and requires `iss` = `${SUPABASE_URL}/auth/v1`, `aud` = `authenticated`, `exp`, a UUID `sub`, claim `role` = `authenticated` and `is_anonymous` not true. Otherwise 401 `auth_invalid`. A JWKS fetch failure or timeout is 503 `auth_unavailable`, not 401.
3. `GET ${SUPABASE_URL}/rest/v1/profiles?select=id,role&id=eq.<sub>` with plain `fetch`, `apikey: <publishable key>` and the user's token, so RLS applies, 5-second timeout. No row: 403 `no_profile`. Row `id` not `sub`: 403 `profile_mismatch`. Error or timeout: 503 `auth_unavailable` (fail closed).
4. A role not in `CONSOLE_ROLES`, or outside `user`/`admin`/`super_admin`: 403 `forbidden_role`.
5. For `CONSOLE_ROLES`, claim `aal` must be `aal2` (mandatory TOTP, security decision D-c). Otherwise 403 `mfa_required`.
6. Returns `{userId, email, role}`, `email` from the verified claims.

The role never comes from `user_metadata` or `app_metadata`. Every POST also requires `Content-Type: application/json` and a same-origin `Origin`.

Routes:
- `GET /api/me` (`me.mts`, any signed-in user, `no-store`) returns `{id, email, role}` using steps 1-3 and 6.
- `GET /api/config` (`config.mts`, anonymous) returns `{supabaseUrl, publishableKey}` with `Cache-Control: no-store`; the service worker never caches it. Either env var missing, or a key not starting `sb_publishable_`: 503 `config_missing`.
- `POST /api/login` and `POST /api/logout` are removed.

Dependencies, pinned by the lockfile: `jose` in functions only (no supabase-js there, avoiding its silent HS256 fallback). `@supabase/supabase-js` in the browser only: `scripts/copy-vendor.mjs`, which reads no environment variables, copies `dist/umd/supabase.js` to the git-ignored `public/vendor/supabase.js`. The browser client uses `flowType: 'pkce'`, `storage: sessionStorage`, `storageKey: "sb-console"`. The CSP adds `form-action 'self'` and the exact Supabase origin in `connect-src` (no wildcard).

Hard-deny additions are **proposed, awaiting project lead; CLAUDE.md is the source of truth until then**: `public/vendor/**`, `public/js/auth.js`, `public/sw.js`, `public/console/**`, `public/auth/**`.

Jobs record `createdBy` and proposals `decidedBy` (user id) in Blobs; ids and emails stay out of commit messages.

## Consequences
One helper is the only gate, so its unit tests cover every route: missing or garbage header, expired token, wrong issuer, anonymous user, no profile, `user` role, `aal1` admin, Supabase or JWKS down, missing env, and the allowed roles. Console users must enrol TOTP, so enrol and challenge screens are needed. A session lasts only as long as its tab. Each console request costs one Supabase REST round trip, so we place the Supabase project near Netlify's default `cmh` region (US East). A demotion takes effect on the next request. Only asymmetric signing keys are accepted, so the lead must switch the project to them during setup, or every console request fails with 401. The JWKS cache means a revoked signing key can be trusted for up to about 20 minutes (`/docs/guides/auth/signing-keys`). The browser script is same-origin, so `script-src` stays `'self'`. The Supabase origin appears in two places, the env var and the CSP in `netlify.toml`. A deploy smoke test must compare them. EventSource cannot send headers, but chat already uses `fetch` POST, so nothing changes there. A PKCE email link has to be opened in the same browser that asked for it (`/docs/guides/auth/sessions/pkce-flow`). Once accepted, the contract in `docs/03` §3.5, ADR 0008's table, the `architecture-and-adrs` and `console-auth` skills, `api-contract.json` and the tests must be updated.
