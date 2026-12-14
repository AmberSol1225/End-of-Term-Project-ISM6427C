---
name: supabase-rls-and-roles
description: The profiles table with Row Level Security and the role gate every Netlify Function runs, which verifies the Supabase access token with jose, reads profiles.role with the user's own token, allows only CONSOLE_ROLES and fails closed with fixed error codes. Includes the SQL, how the lead assigns super_admin, and the tests. Use when writing or reviewing netlify/lib/auth.ts, netlify/lib/roles.ts, any console function, or the SQL in Supabase.
---

# Supabase RLS and roles (server side)

ADR 0009 and 0010. Sources and unverified items: `knowledge/supabase-auth-engineer/docs/02` and `03`. Runnable proof: `knowledge/supabase-auth-engineer/examples/` (`01` token verification, `02` the gate, `03` the SQL on a real Postgres). Client flows: `supabase-auth`.

## The allowed roles live in one place
```ts
// netlify/lib/roles.ts
export const KNOWN_ROLES = ["user", "admin", "super_admin"] as const;      // mirrors the SQL CHECK
export const CONSOLE_ROLES = ["super_admin", "admin"] as const;            // who may open the Agents page, chat, Approve
```
Change the console set here only (plus an ADR). No other file lists role names. The least-privilege option is `["super_admin"]`; ADR 0009 chose both, so `admin` can use the console too.

## The table (`knowledge/supabase-auth-engineer/examples/sql/01-profiles.sql` is the full, tested file)
- `public.profiles(id uuid primary key references auth.users(id) on delete cascade, role text not null default 'user' check (role in ('user','admin','super_admin')), created_at)`.
- `enable row level security`; `revoke all` from `anon, authenticated, service_role` (new tables get every privilege by default); `grant select` to `authenticated`; one policy: `for select to authenticated using ((select auth.uid()) = id)`. **No insert, update or delete policy or grant.**
- `handle_new_user()` AFTER INSERT on `auth.users`: `security definer set search_path = ''`, inserts the literal role `'user'` (never from metadata), EXECUTE revoked from public roles.
- `profiles_guard()` BEFORE INSERT/UPDATE: API roles (`anon`, `authenticated`, `service_role`) cannot insert a non-`user` role or change `role`/`id`, even if a grant or policy is added by mistake later.
- Roles change only when the lead runs SQL in the Supabase SQL editor, using the steps in `docs/security-supabase-auth.md` §3.4: promote by email, in one statement that also requires `email_confirmed_at` and exactly one account with that address, and `returning` the changed row (an id-based form is the alternative there). Demote the same way with `set role = 'user'`; it applies on that person's next request. There is no role screen in the app.
- Never authorise from `user_metadata` (the user can edit it) or `app_metadata`/claims copies of the role (stale until refresh). The role comes from this table, every request.
- Run the SQL as a migration or in the SQL editor; test it with `node knowledge/supabase-auth-engineer/examples/03-profiles-rls.mjs` (needs Postgres binaries).

## `requireRole(req, allowed)` in `netlify/lib/auth.ts`
Every console function calls it first. Steps and fixed codes (ADR 0010; MFA step from `docs/security-supabase-auth.md` D-c and R13):
1. `Authorization` must match `^Bearer [A-Za-z0-9._-]{20,4096}$`, else **401 `auth_required`**.
2. Verify with `jose` `jwtVerify` against `${SUPABASE_URL}/auth/v1/.well-known/jwks.json` (`createRemoteJWKSet`, cache at most 10 minutes, 3 s timeout): `algorithms: ["ES256","RS256"]` only, `issuer` = `${SUPABASE_URL}/auth/v1`, `audience: "authenticated"`, `exp` and `sub` required, 5 s clock tolerance; then `sub` is a UUID, claim `role` is `authenticated`, `is_anonymous` is not true. Any token failure: **401 `auth_invalid`**. If the key lookup itself fails (JWKS timeout, non-200, network error, unusable key set), that says nothing about the token: **503 `auth_unavailable`** (fail closed; an unknown `kid` is still a 401). No supabase-js on the server: `getClaims()` silently becomes an Auth-server call on an HS256 project.
3. Plain `fetch` of `GET ${SUPABASE_URL}/rest/v1/profiles?select=id,role&id=eq.<sub>` with headers `apikey: <publishable key>` and `Authorization: Bearer <the user's token>`, 5 s timeout, so RLS applies. No row: **403 `no_profile`**. Row id not equal to `sub`: **403 `profile_mismatch`**. HTTP error, timeout, or more than one row: **503 `auth_unavailable`** (fail closed).
4. Role not in `KNOWN_ROLES` or not in `allowed`: **403 `forbidden_role`**.
5. **`aal2` step-up:** for a role in `CONSOLE_ROLES`, the verified token claim `aal` must equal `"aal2"` (TOTP done), else **403 `mfa_required`**. It runs after the role check, so a `user` still gets `forbidden_role` and a missing profile `no_profile`. This also covers Google-only admins, whose sign-in is `aal1` until they enrol TOTP.
6. Return `{ userId, email, role }`; `email` comes from the verified claims.
Error body: `{ error: "plain message", code }`. Never echo token contents or jose messages. Log the user id and the code only. Every POST also needs `Content-Type: application/json` and a same-origin `Origin`.
`GET /api/me` runs steps 1 to 3 and 5 with no role filter and returns `{ id, email, role }` with `Cache-Control: no-store`. `GET /api/config` is anonymous and returns exactly `{ supabaseUrl, publishableKey }`; if `SUPABASE_URL` or `SUPABASE_PUBLISHABLE_KEY` is missing, or the key does not begin `sb_publishable_`, it returns **503 `config_missing`** (it never serves a secret key, and nothing else is returned).

## For the Approve route (high impact, D2)
Call the same gate, then record `decidedBy = userId`. `aal2` is mandatory for every console role (step 5), not optional, so Approve is covered by the same gate (`docs/security-supabase-auth.md` D-c, R13). Do not accept the role from the request body or query.

## Tests that must exist (`testing-automation`)
Missing or garbage header; bad signature; `alg: none`; HS256 forged with the public key; expired; wrong issuer; wrong audience; anonymous user; no profile; `user` role; unknown role; role only in `user_metadata`; console role with `aal1` or no `aal` claim (403 `mfa_required`) and with `aal2` (200); `user` with `aal1` still `forbidden_role` (role check first); JWKS fetch timeout or HTTP 500 (503 `auth_unavailable`, not 401); `/api/config` with a missing URL, missing key or a key without the `sb_publishable_` prefix (503 `config_missing`); Supabase REST 500 and timeout (503); lookup returns another user's row; demotion applies on the next request. `examples/01` and `02` already contain these as a model. SQL tests: own row only, anon denied, no role change by any API role, trigger ignores metadata, mistaken grant still blocked.

## Do not
Use the secret or `service_role` key; add a role-management endpoint; cache the profile between requests; read the role from the token; log `Authorization`.
