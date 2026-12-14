# 0010. Bearer-token role check, /api/me and /api/config, and the supabase-js dependency

## Status
proposed (software-architect, 2026-12-14). Implements ADR 0009. Needs security-expert review before it is accepted.

## Context
ADR 0009 replaces our cookie session with Supabase Auth. The console functions (`agents`, `agent-chat`, `agent-jobs`, `job-status`, `proposal`, `proposal-approve`, `proposal-reject`) each need a single rule for "who is calling, and may they?". The browser needs the Supabase URL and publishable key at run time, and a way to learn the user's role. The front end has no bundler (`frontend-implementation` skill). supabase-js 2.120.0 ships `dist/index.mjs`, which imports bare package names and so cannot load in a browser as is, and a single-file `dist/umd/supabase.js` (about 218 KB) that defines a global `supabase` and contains no `eval` or `new Function`. We checked this by inspecting the npm tarball on 2026-12-14. supabase-js defaults to `flowType: 'implicit'` (auth-js 2.120.0 `GoTrueClient.js`). `auth.getClaims(jwt?)` verifies a token locally against the JWKS when the project uses asymmetric signing keys. Otherwise it asks the Auth server (auth-js `GoTrueClient.d.ts`).

## Decision
We will send `Authorization: Bearer <access_token>` on every console request and drop cookies entirely. Every console function will call `requireRole(req, CONSOLE_ROLES)` from `netlify/lib/auth.ts` before it does anything else. The function:
1. Takes the header, which must match `^Bearer [A-Za-z0-9._-]{20,4096}$`. Otherwise it returns 401 `auth_required`.
2. Calls `supabase.auth.getClaims(token)`. It requires `iss` = `${SUPABASE_URL}/auth/v1`, `aud` = `authenticated` and a UUID `sub`. Otherwise it returns 401 `auth_invalid`.
3. Reads `profiles?select=id,role&id=eq.<sub>` with a publishable-key client that carries the token (`global.headers.Authorization`; `persistSession`, `autoRefreshToken` and `detectSessionInUrl` all false) and a 5-second timeout. No row returns 403 `no_profile`. A Supabase error or timeout returns 503 `auth_unavailable`, so the check fails closed.
4. Returns 403 `forbidden_role` unless the role is in `CONSOLE_ROLES`.
5. Returns `{userId, email, role}`, where `email` comes from the verified claims.

The function never reads the role from `user_metadata` or `app_metadata`. Every POST still requires `Content-Type: application/json` and a same-origin `Origin` as defence in depth.

We will add two routes and remove two:
- `GET /api/me` (`me.mts`, any signed-in user, `no-store`) returns `{id, email, role}` and uses the same steps with no role filter.
- `GET /api/config` (`config.mts`, anonymous) returns `{supabaseUrl, publishableKey}` from env vars, with `Cache-Control: public, max-age=300`.
- `POST /api/login` and `POST /api/logout` are removed. Sign-out is `supabase.auth.signOut()` in the browser.

We will add `@supabase/supabase-js` as a runtime dependency, pinned by the lockfile. In functions, it is imported normally. For the browser, a build step `scripts/copy-vendor.mjs`, which reads no environment variables, copies `dist/umd/supabase.js` to `public/vendor/supabase.js`. That path is git-ignored and added to the console hard-deny list. The browser client uses `flowType: 'pkce'`.

Jobs will record `createdBy` and proposals `decidedBy` (the user id) in Blobs. User ids and emails stay out of commit messages.

## Consequences
One helper is the only gate, so its unit tests cover every route: missing or garbage header, expired token, wrong issuer, no profile, `user` role, Supabase down, and the allowed roles. Each console request costs one Supabase REST round trip, so we place the Supabase project near Netlify's default `cmh` region (US East). A demotion takes effect on the next request. `getClaims` is fast only with asymmetric signing keys, so the lead must check that setting during setup. The browser script is same-origin, so `script-src` stays `'self'`. The Supabase origin appears in two places, the env var and the CSP in `netlify.toml`. A deploy smoke test must compare them. EventSource cannot send headers, but chat already uses `fetch` POST, so nothing changes there. A PKCE email link has to be opened in the same browser that asked for it (`/docs/guides/auth/sessions/pkce-flow`). Once accepted, the contract in `docs/03` §3.5, ADR 0008's table, the `architecture-and-adrs` and `console-auth` skills, `api-contract.json` and the tests must be updated.
