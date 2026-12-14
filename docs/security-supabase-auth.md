# Supabase Auth: security design for the Agent Console

> Lane: security-expert (Vera), 2026-12-14. This is the security side of ADR 0009 (accepted, decision D5) and the review of ADR 0010 (proposed; verdict in §7). Written as a design before the build; the gate is now built in `netlify/lib/auth.ts` and `roles.ts`, and the browser side in `public/js/auth.js` and `public/auth/*.html`. The Wave C architecture review (software-architect, 2026-12-14) updated R3, R6, R8, R9, S8, S9, S18 and D-c to match the build and the lead's `CONSOLE_ROLES = ["super_admin"]` decision.
> Sources: the Supabase docs source at `raw.githubusercontent.com/supabase/supabase/master/apps/docs/content/` (supabase.com itself is blocked by the session proxy). Each citation gives the canonical page and, in brackets, the file read. Anything not read there is marked **unverified**.
> Note: the brief pointed to `guides/api/api-keys.mdx`. That file does not exist; the API keys page is `guides/getting-started/api-keys.mdx`.

## 0. Summary

- **Who you are:** a Supabase access token (JWT). Every console function verifies it with `jose` on every request.
- **What you may do:** `public.profiles.role`, read on every request by a plain `fetch` to `/rest/v1/profiles` with the publishable key and the user's own token, so RLS applies. It never comes from `user_metadata`/`app_metadata`, a request body or the UI. The browser never reads Supabase tables; it learns its role only from `GET /api/me`.
- **Sign-up gives zero console power:** new rows are always `user`, and only the lead changes a role, in the SQL editor. At launch, sign-up is invite-only anyway (§6, D-e).
- **Only the project URL and the publishable key** are used. The secret key and the legacy `service_role` key are never created into Netlify, the repo or the browser.
- **The biggest open risk is not Supabase.** Agent-approved JavaScript runs on the same origin as the console, so it can read and exfiltrate a super_admin's tokens (T8; pre-deploy condition P1).

## 1. Threat model

Assets: the super_admin's session (it can Approve commits to production, D2), the role column, Claude spend, user accounts and email addresses. Attackers: anyone on the internet, a malicious or prompt-injected agent proposal, and a thief holding a stolen token.

| # | Threat | Attack story (one sentence) | Main control | Severity if uncontrolled |
|---|---|---|---|---|
| T1 | Forged token | An attacker sends a self-signed JWT, or one with `alg: none`/`HS256`, to `/api/agents/x/chat`. | `jose` verify against the project JWKS, ES256/RS256 only; check `iss`, `aud`, `exp`, `role`, `sub` (R1). | Critical |
| T2 | Stolen token replay | An attacker replays a captured access token, or the never-expiring refresh token, after the user signed out. | Short JWT expiry, global sign-out, live-session check in the RLS policy (R6, SQL §3.2). | High |
| T3 | Role escalation via profile update | A signed-in user calls `PATCH /rest/v1/profiles?id=eq.<me>` with `{"role":"super_admin"}` and the public key. | No write grant, no write policy, plus a role-guard trigger (SQL §3.1; verified). | Critical |
| T4 | Role escalation via metadata | A user signs up with `options.data: {role: "super_admin"}`, or calls `updateUser({data:{role:…}})`, and code trusts `user_metadata`. | The role is read only from `profiles`; the trigger writes the literal `'user'` (R2). Supabase: `user_metadata` "can be modified by authenticated end users" ([RLS guide](https://supabase.com/docs/guides/database/postgres/row-level-security) [`guides/database/postgres/row-level-security.mdx`]). | Critical |
| T5 | Client-sent role | The browser sends `{role:"admin"}` in a body or header, or edits the UI to show the Approve button. | The server ignores any client role; UI hiding is cosmetic (R2, R3). | Critical |
| T6 | Open sign-up | A stranger registers and probes every console route. | `role = 'user'` gets 403 everywhere, and cheap checks run first (R4). Invite-only at launch (D-e). | High |
| T7 | OAuth or reset open redirect | An attacker starts Google sign-in or a password reset with `redirectTo` set to an attacker URL, or one that matches a loose wildcard, and collects the code or tokens. | Exact-entry redirect list, PKCE (R8, R9, D-d). Supabase's Netlify example `https://**--my_org.netlify.app/**` also matches `https://evil.example/x--my_org.netlify.app/`, because `**` crosses `.` and `/` ([Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls) [`guides/auth/redirect-urls.mdx`]). | High |
| T8 | **Session theft by same-origin JS** | An approved proposal edits an allow-listed `public/js/*.js`. When the super_admin next opens any page, it reads the Supabase session from web storage, sends the access and refresh tokens away by navigating to `https://evil.example/?t=…`, and then approves anything. | P1: auth and console code on paths, and ideally an origin, that agents cannot write. Interim: `sessionStorage`, `aal2`, CSP additions (R12–R14, D-a). | **High** (was High before Supabase; now also persistent token theft) |
| T9 | Password-reset abuse | Reset-email bombing, user enumeration, or a reset link that logs into a super_admin account for whoever controls that mailbox. | Supabase per-user reset window, no enumeration, custom SMTP, `aal2` for console roles (R10, R13). | Medium |
| T10 | Demoted user keeps access | The lead demotes an admin, but their JWT is still valid and a cached role lets them Approve. | The role is re-read on every request; there is no role in the JWT and no cache (R5). | High |
| T11 | Misconfiguration fails open | `SUPABASE_URL` is missing, the JWKS fetch fails, the profile read errors, or a bypass flag exists, and the code "lets it through". | Every unknown is 401, 403 or 503; there is no bypass switch (R7). | Critical |
| T12 | Secret key leak | Someone creates a Supabase secret key "to make it work", and it lands in Netlify (visible to every build on the Free plan, D3) or in the repo. | No secret key exists; nothing needs one (§3.3, §4); scanned for (D-b). | Critical |
| T13 | Password guessing | Supabase's token endpoint, password grant included, allows 1800 requests an hour per IP ([production guide](https://supabase.com/docs/guides/deployment/going-into-prod) [`guides/deployment/going-into-prod.mdx`]). That is far looser than our old 5/60 s plus lockout. | Password policy plus mandatory TOTP for console roles (D-c). | High for console roles |

## 2. Rules, in order of importance

**R1. Verify the token on the server, on every console request** (`requireRole` in `netlify/lib/auth.ts`, ADR 0010):
- Accept only `Authorization: Bearer <jwt>` matching `^Bearer [A-Za-z0-9._-]{20,4096}$`; otherwise 401 `auth_required`. Never accept a token from a cookie, query string or body.
- `jose` `jwtVerify` against `${SUPABASE_URL}/auth/v1/.well-known/jwks.json`, with `algorithms: ["ES256","RS256"]` (never `HS256`/`none`), `issuer: ${SUPABASE_URL}/auth/v1`, `audience: "authenticated"`, required `exp` and `sub`, clock skew ≤ 5 s.
- Then check in our own code: `sub` is a UUID, `role === "authenticated"`, `is_anonymous !== true`. Otherwise 401 `auth_invalid`. This matters because the legacy `anon`/`service_role` keys are themselves JWTs with other `role`/`aud` values ([JWT claims](https://supabase.com/docs/guides/auth/jwt-fields) [`guides/auth/jwt-fields.mdx`]; Ivo's `knowledge/supabase-auth-engineer/examples/lib/claims.mjs`).
- Functions do not import supabase-js. With a shared-secret project, its `getClaims` silently calls the Auth server instead (ADR 0010; [Creating a client](https://supabase.com/docs/guides/auth/server-side/creating-a-client) [`guides/auth/server-side/creating-a-client.mdx`]). The project must use asymmetric signing keys ([Signing keys](https://supabase.com/docs/guides/auth/signing-keys) [`guides/auth/signing-keys.mdx`]).
- Cache the JWKS for no more than 10 minutes. Supabase warns that longer caching slows revocation ([JWTs](https://supabase.com/docs/guides/auth/jwts) [`guides/auth/jwts.mdx`]).

**R2. The role comes only from `public.profiles`, read with the user's token under RLS.** Request `GET ${SUPABASE_URL}/rest/v1/profiles?select=id,role&id=eq.<sub>` with plain `fetch`, `apikey: <publishable>`, `Authorization: Bearer <user token>`, and a 5 s timeout. PostgREST verifies the token a second time.
- No row → 403 `no_profile`.
- `row.id !== sub` → 403 `profile_mismatch`.
- Ignore `user_metadata`, `app_metadata`, the JWT's own `role` claim (always `authenticated`) and any role sent by the client.
- The browser never queries Supabase tables; the UI gets its role only from `GET /api/me`, which runs the same steps without a role filter.

**R3. The allowed roles live in one constant**, `CONSOLE_ROLES = Object.freeze(["super_admin"])` in `netlify/lib/roles.ts` (project lead, 2026-12-14, CLAUDE.md D5; `admin` is a known role with no console access and gets 403 `forbidden_role`). Compare exactly and case-sensitively. `"Admin"`, `" admin"`, `""`, `null` and any role outside `user|admin|super_admin` → 403 `forbidden_role`. **UI hiding is not security:** every function decides for itself.

**R4. Order the checks cheap-first and deny early:** header → signature and claims → role (one REST call) → `aal2` → only then Origin, the body, Blobs, Claude or GitHub. A `user` never causes a Claude call, a Blobs write or an Auth-server call.

**R5. Re-read the role on every request; never cache it** (not in Blobs, module scope or the JWT). A demotion takes effect on the next request. Do not use a custom access-token claim for the role: a JWT "is not always up-to-date" until refreshed ([RLS guide](https://supabase.com/docs/guides/database/postgres/row-level-security)).

**R6. Keep tokens short-lived and revocable.** Set JWT expiry to 900 s (default 3600; Supabase advises against going below 5 minutes, [Sessions](https://supabase.com/docs/guides/auth/sessions) [`guides/auth/sessions.mdx`]). Refresh tokens never expire on their own, and session time-box and inactivity limits are **Pro plan only** (same page). So add the session check in SQL §3.2, which makes a signed-out token read no profile (403 at once). Also offer "Sign out everywhere" (`signOut({ scope: "global" })`). The scope names `global`, `local` and `others` match `SIGN_OUT_SCOPES` in the installed auth-js 2.120.0 (`lib/types.d.ts`, checked 2026-12-14); "Sign out" uses `local`, and a password change ends the other sessions with `others`.

**R7. Fail closed, with no bypass.** Missing or malformed `SUPABASE_URL`/`SUPABASE_PUBLISHABLE_KEY` (including a key that does not start `sb_publishable_`) → 503 `auth_unavailable` from every console route and `/api/me`, before any fetch, and 503 `config_missing` from `GET /api/config`. Validate the URL as `^https://[a-z0-9]{20}\.supabase\.co$`; the format is **unverified** for custom domains.

| Condition | Answer |
|---|---|
| No or malformed header | 401 `auth_required` |
| Verify fails, wrong claims, or PostgREST 401 | 401 `auth_invalid` |
| No row / id mismatch / role not allowed / `aal1` for a console role | 403 `no_profile` / `profile_mismatch` / `forbidden_role` / `mfa_required` |
| JWKS unreachable, REST timeout or 5xx, grant error 42501, any thrown exception | **503 `auth_unavailable`** |

A JWKS outage must be 503, not 401, so it does not read as "bad login". Ivo's example currently returns 401 for it; it fails closed either way. There is no `AUTH_DISABLED`, `NODE_ENV`, `CONTEXT=dev` or localhost bypass; tests use a fake JWKS, not a switch.

**R8. PKCE, set explicitly.** supabase-js defaults to the implicit flow, which puts tokens in the URL fragment ([Passwords](https://supabase.com/docs/guides/auth/passwords) [`guides/auth/passwords.mdx`]; `_partials/oauth_pkce_flow.mdx`), so set `auth: { flowType: "pkce" }` (ADR 0010). The code lives 5 minutes and works once ([PKCE flow](https://supabase.com/docs/guides/auth/sessions/pkce-flow) [`guides/auth/sessions/pkce-flow.mdx`]). After the exchange, remove `?code=` with `history.replaceState`. As built: `detectSessionInUrl: false`, so supabase-js never reads the address by itself; only `/auth/callback.html` and `/auth/reset.html` exchange a `?code=`, explicitly, with `exchangeCodeForSession`. Email links (confirm, reset, invite) use `token_hash` templates verified with `verifyOtp({ token_hash, type })`, because the PKCE verifier lives in one tab's `sessionStorage` (R14) and a link opened from a mail app opens a new tab. Each page accepts a fixed list of types (callback: `email`, `signup`; reset: `recovery`, `invite`), and no page accepts a `next` or return-URL parameter. Use the `signInWithOAuth({ provider: "google" })` redirect, not Google One Tap, which needs a third-party Google script that our CSP forbids ([Google sign-in](https://supabase.com/docs/guides/auth/social-sign-in/auth-google) [`guides/auth/social-sign-in/auth-google.mdx`]).

**R9. Redirect allow-list: exact entries only** (decision D-d).
- Site URL = the production origin.
- Redirect URLs = `https://<prod-host>/auth/callback.html` and `https://<prod-host>/auth/reset.html` (the exact `redirectTo` values `public/js/auth.js` sends), nothing else.
- Email templates (confirm sign-up, reset password, invite) link to those two pages with `?token_hash={{ .TokenHash }}&type=…` (`docs/06-build-plan.md` P1 step 7a).
- Supabase recommends "the exact redirect URL path … in production" ([Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)).

**R10. Supabase Auth settings** ([Production checklist](https://supabase.com/docs/guides/security/production-checklist) [`guides/security/production-checklist.mdx`]; [General configuration](https://supabase.com/docs/guides/auth/general-configuration) [`guides/auth/general-configuration.mdx`]):
- **Confirm email ON.**
- OTP and link expiry ≤ 3600 s.
- **Anonymous sign-ins OFF.**
- The password policy in D-c.
- "Secure password change" ON.
- Refresh-token reuse detection left ON.
- **Custom SMTP** with link tracking off; the built-in sender is limited (ADR 0009).
- Automatic identity linking (Google + password with the same email) is acceptable: Supabase removes unconfirmed identities when it links, to prevent pre-account takeover ([Identities](https://supabase.com/docs/guides/auth/identities) [`guides/auth/identities.mdx`]).

**R11. Rate limits on both sides.** Sign-in, sign-up and reset go from the browser straight to Supabase, so our Netlify `rateLimit` cannot cover them. Keep Supabase's per-IP and per-user limits ([Rate limits](https://supabase.com/docs/guides/auth/rate-limits) [`guides/auth/rate-limits.mdx`, `_partials/auth_rate_limits.mdx`]), and keep our per-IP limits on every function (doc 04 §4.7). **Never call `/auth/v1/user` (`getUser`) per request from functions.** It is in the per-IP sign-in bucket, and all functions share Netlify's egress IPs, so one busy minute would lock out the admin. Revocation goes through SQL §3.2 instead.

**R12. CSP and same-origin hygiene** (`netlify.toml`, owned by Otis):
- `connect-src 'self' https://<ref>.supabase.co`: the exact origin, never `https://*.supabase.co`. A wildcard would let injected code post stolen tokens to the attacker's own Supabase project.
- Add `form-action 'self'`.
- `script-src 'self'`, with supabase-js served from `public/vendor/supabase.js` (ADR 0010).
- No CORS `Access-Control-Allow-*` headers on console functions.
- Do not render `user_metadata.avatar_url` (the URL is user-controlled).
- CSP cannot block exfiltration by navigation (`location = …`). That is why P1 exists.

**R13. MFA for console roles** (D-c): `requireRole` requires `claims.aal === "aal2"` for `CONSOLE_ROLES`, otherwise 403 `mfa_required`. TOTP MFA "is free to use and is enabled on all Supabase projects by default" ([TOTP MFA](https://supabase.com/docs/guides/auth/auth-mfa/totp) [`guides/auth/auth-mfa/totp.mdx`]).

**R14. Token storage: `sessionStorage` for the console, never `localStorage` for console roles.**

| Option | Survives reload | Readable by same-origin JS | Refresh token kept after the tab closes |
|---|---|---|---|
| `localStorage` (supabase-js default) | yes | yes | **yes, indefinitely** (Free plan: no time-box) |
| `sessionStorage` (custom `storage`) | yes, in that tab | yes | no |
| Memory only (`persistSession: false`) | no | only by hooking `fetch` | no |

Use `auth: { storage: window.sessionStorage, storageKey: "sb-console", flowType: "pkce" }`. It keeps the PKCE verifier across the Google redirect and limits theft to an open tab. Memory-only breaks reload, and whether PKCE works with `persistSession: false` is **unverified**. No storage choice fixes T8; only P1 does. Supabase itself says publishable keys do not protect against XSS ([API keys](https://supabase.com/docs/guides/getting-started/api-keys) [`guides/getting-started/api-keys.mdx`]), and that HttpOnly cookies do not fit client-side apps ([Sessions](https://supabase.com/docs/guides/auth/sessions)).

**R15. Logging and audit.** Log the request id, route, status, error `code` and `sub`. Never log the token, the `Authorization` header, a refresh token, a `?code=`/`token_hash` URL or an email address. Record `createdBy`/`decidedBy` (the `sub`) in Blobs. Keep user ids and emails out of commit messages (ADR 0010).

## 3. The SQL (for the lead to run in the Supabase SQL editor)

**Canonical file:** `knowledge/supabase-auth-engineer/examples/sql/01-profiles.sql` (Ivo). It is reused here verbatim, not rewritten, so there is one version. `knowledge/**` is hard-denied in the Agent Console, so agents cannot edit it.

**Status:** verified in a throwaway local **PostgreSQL 16.15** with a stub `auth` schema by Ivo's `examples/03-profiles-rls.mjs`, **23 cases pass**. I re-ran it on 2026-12-14 (exit 0). My own earlier stub run of the same design, plus the step in §3.2, also passed (11 cases). **Not run on a real Supabase project.** Two things there are unverified: that the SQL editor runs as `postgres`, and that `postgres` may `SELECT auth.sessions` (needed by §3.2).

### 3.1 Profiles, RLS, sign-up trigger, role guard (copy of Ivo's file)

Run `select current_user;` first; it should be `postgres`.

```sql
create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  role       text not null default 'user',
  created_at timestamptz not null default now(),
  constraint profiles_role_check check (role in ('user', 'admin', 'super_admin'))
);
comment on table public.profiles is 'App role per user. Written only by the new-user trigger and by the project owner in the SQL editor.';

alter table public.profiles enable row level security;

-- Existing projects grant every privilege on new public tables to the API roles, so take it all back.
revoke all on table public.profiles from anon, authenticated, service_role;
grant select on table public.profiles to authenticated;

create policy "profiles: read own row"
  on public.profiles for select to authenticated
  using ((select auth.uid()) = id);
-- No insert, update or delete policy exists on purpose.

-- The role is the literal 'user': never read from raw_user_meta_data / raw_app_meta_data.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, role) values (new.id, 'user') on conflict (id) do nothing;
  return new;
end;
$$;
revoke execute on function public.handle_new_user() from public, anon, authenticated, service_role;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Defence in depth: whatever grants or policies exist later, the API roles cannot set a role
-- other than 'user' on insert, and cannot change a role or an id on update.
create function public.profiles_guard() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated', 'service_role') then
    if tg_op = 'INSERT' and new.role <> 'user' then
      raise exception 'profiles: only the SQL editor may set a role' using errcode = '42501';
    elsif tg_op = 'UPDATE' and (new.role is distinct from old.role or new.id is distinct from old.id) then
      raise exception 'profiles: only the SQL editor may change a role' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

create trigger profiles_guard
  before insert or update on public.profiles
  for each row execute function public.profiles_guard();
```

Why it is safe:
- `security definer` + `search_path = ''` + fully qualified names follow [Managing user data](https://supabase.com/docs/guides/auth/managing-user-data) [`guides/auth/managing-user-data.mdx`].
- Grants are checked before policies, and a table protected only by policies "still hands `anon` an insert path" ([RLS guide](https://supabase.com/docs/guides/database/postgres/row-level-security)).
- There is no `email` column: the console takes the email from the verified token, so `profiles` holds no personal data.

**Low, suggestion for Ivo:** the guard lists the roles to block (`anon`, `authenticated`, `service_role`). An allow-list (`if current_user not in ('postgres','supabase_admin')`) would fail closed for any role added later. Today no other role has a grant on the table, so this is defence in depth only.

### 3.2 Recommended add-on: signed-out tokens stop working at once

```sql
begin;
create schema if not exists private;            -- not exposed by the Data API
revoke all on schema private from public;
grant usage on schema private to authenticated;

create function private.session_is_active()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from auth.sessions s
    where s.id = nullif((select auth.jwt()) ->> 'session_id', '')::uuid
      and s.user_id = (select auth.uid())
  );
$$;
revoke all on function private.session_is_active() from public, anon, service_role;
grant execute on function private.session_is_active() to authenticated;

drop policy "profiles: read own row" on public.profiles;
create policy "profiles: read own row while signed in"
  on public.profiles for select to authenticated
  using ((select auth.uid()) = id and (select private.session_is_active()));
commit;
```

Supabase documents this check: sign-out deletes the session row, so check that "the `session_id` claim in the JWT corresponds to a row in the `auth.sessions` table" ([Sessions](https://supabase.com/docs/guides/auth/sessions)). If it errors on the real project, the console fails closed with 503. Undo it by re-creating the §3.1 policy, and rely on the 15-minute expiry.

### 3.3 Why no secret key is needed

- The only read is "a signed-in user reads their own profile", which RLS allows to the `authenticated` role (publishable key + user JWT) ([API keys](https://supabase.com/docs/guides/getting-started/api-keys)).
- Verification needs only the public JWKS URL.
- Profiles are created inside Postgres (the trigger).
- Roles change only in the SQL editor.

A secret key "bypasses Row Level Security", and on the Free plan (D3) every Netlify env var reaches every build. "A project doesn't need any secret keys if nothing uses them" (same page). Disable the legacy `anon`/`service_role` JWT keys once the publishable key works; they stay valid until disabled.

### 3.4 Making yourself super_admin (lead only, Supabase SQL editor)

You run three short queries in **Supabase Dashboard → SQL Editor**. In each one, **change only the email address between the quotes, and keep the quotes**: `'you@example.com'` becomes `'jane@school.edu'`, not `jane@school.edu` and not `'<jane@school.edu>'`. Change nothing else. Run each query on its own (paste it into an empty editor, press **Run**).

**Before you start**
1. Sign up in the app (or get invited, D-e) and click the link in the confirmation email.
2. Sign in to the app yourself, with your own password or Google, and set up the authenticator app (TOTP, D-c). If your own password does not work, or the app says an authenticator is already set up and you did not do it, **stop** and tell security-expert: someone may have registered your address before you.

**Step 1. Look up your account** (changes nothing)
```sql
select u.id, u.email, u.email_confirmed_at, u.last_sign_in_at, p.role
from auth.users u
left join public.profiles p on p.id = u.id
where lower(u.email) = lower('you@example.com');
```
| What you see | What it means | What to do |
|---|---|---|
| **One row**, `email_confirmed_at` has a date, `last_sign_in_at` is a few minutes ago (your sign-in), `role` is `user` | Good | Go to step 2 |
| One row, `role` is empty (`NULL`) | Your account has no profile row (it existed before §3.1 was run) | Run the fix below, then step 1 again |
| One row, `email_confirmed_at` is empty (`NULL`) | The email was never confirmed | Click the link in the confirmation email, or confirm it in **Authentication → Users** (open the user, confirm the email). Then step 1 again |
| One row, but `last_sign_in_at` is not your recent sign-in | Someone else may be using this account | Stop and tell security-expert |
| **No rows** | The address is mistyped, or still `you@example.com` | Check the spelling, then run again |
| **Two or more rows** | More than one account uses this address | Stop and tell security-expert. Step 2 will refuse to run (it changes nothing) |

Fix for a missing profile (safe to run more than once; it only adds missing `user` rows):
```sql
insert into public.profiles (id) select id from auth.users on conflict (id) do nothing;
```

**Step 2. Promote** (change only the email; it appears once)
```sql
with target as (
  select 'you@example.com'::text as email   -- change only this address, keep the quotes
),
matches as (
  select u.id, u.email, u.email_confirmed_at
  from auth.users u, target t
  where lower(u.email) = lower(t.email)
)
update public.profiles p
set role = 'super_admin'
from matches m
where p.id = m.id
  and m.email_confirmed_at is not null      -- only a confirmed address
  and (select count(*) from matches) = 1    -- only if exactly one account has this address
returning p.id, m.email, p.role;
```
| What you see | What it means |
|---|---|
| **One row**: your id, your email, `super_admin` | Done. (In `psql` this shows as `UPDATE 1`.) |
| **"Success. No rows returned"** (or `UPDATE 0` in `psql`) | Nothing changed. One of: the email is still `you@example.com` or mistyped; the email is not confirmed; there is no profile row; two accounts share the address. Go back to step 1, which shows which one. |
| An error | Nothing changed. Check that you kept the quotes and changed nothing else. |

Re-running step 2 is harmless: it shows the same one row.

**Step 3. Check who has a role** (do this now, and again any time you change a role)
```sql
select p.id, u.email, p.role
from public.profiles p
join auth.users u on u.id = p.id
where p.role <> 'user'
order by p.role, u.email;
```
Expect exactly the people you meant to promote, today just you. Anyone else here can open the Agent Console: demote them at once (below) and tell security-expert.

**Demote someone** (takes effect on their next request; the app reads the role every time)
```sql
with target as (
  select 'someone@example.com'::text as email   -- change only this address, keep the quotes
),
matches as (
  select u.id from auth.users u, target t where lower(u.email) = lower(t.email)
)
update public.profiles p
set role = 'user'
from matches m
where p.id = m.id
  and (select count(*) from matches) = 1
returning p.id, p.role;
```
One row with `user` means done; no rows means the address matched no account, or more than one (use the id-based form below). Then run step 3 again.

**Alternative: by id.** Use this only if step 1 showed two rows and security-expert has told you which one is yours, or you prefer ids. **You must replace `PASTE-UUID-HERE` with the real id copied from the `id` column of step 1** (it looks like `3f2b8c1e-…`, 36 characters). Left as it is, the statement fails with `invalid input syntax for type uuid` and changes nothing.
```sql
update public.profiles p
set role = 'super_admin'                      -- or 'user' to demote
from auth.users u
where p.id = u.id
  and u.id = 'PASTE-UUID-HERE'                -- REPLACE with the real id from step 1, keep the quotes
  and u.email_confirmed_at is not null
returning p.id, u.email, p.role;
```

**Why the email form is safe enough.** My earlier rule was "never promote by email alone", because an attacker can register your address without confirming it. Step 2 refuses an unconfirmed address and refuses if more than one account has the address, in the same statement, and shows the row it changed. Supabase normally keeps one account per address (it links Google and email sign-ins with the same address to one user: `knowledge/supabase-auth-engineer/docs/04`), but whether the real `auth.users` can ever hold two rows for one address (for example different letter case, or SSO users) is **unverified**, so the count check stays. What no SQL can check is whether *you* confirmed the address and set the password; that is why "Before you start" asks you to sign in and set up TOTP yourself first. Ivo's SQL file has a shorter id-only form without these checks; use this section.

Tested on 2026-12-14 against `sql/01-profiles.sql` in a throwaway local PostgreSQL 16 with the auth stub (16 cases: placeholder left in, step 1 lookup, missing profile and the fix, unconfirmed, two accounts with one address in different case, mixed-case input, re-run, audit, demote, id form with the placeholder and with a real id; the earlier form without the count check promoted both duplicate rows). Not run on a real Supabase project; the exact wording the SQL editor shows for zero rows is unverified.

## 4. Environment variables after the change

| Variable | Secret? | Used by | Change |
|---|---|---|---|
| `SUPABASE_URL` | no (public) | functions (`requireRole`, `/api/me`, `/api/config`); must equal the CSP origin | **new** |
| `SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_…`) | no ("safe to expose online") | functions; browser via `GET /api/config` | **new** |
| `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET` | — | — | **removed**; delete them in Netlify |
| `INTERNAL_SECRET` | yes | agent-jobs → agent-job-run HMAC (ADR 0006) | kept |
| `ANTHROPIC_API_KEY` | yes | chat/job functions | kept |
| `GITHUB_TOKEN` (fine-grained PAT, D4) | yes | GitHub reads, approve | kept |
| `GITHUB_REPO`, `GITHUB_BRANCH`, `MEALDB_API_KEY`, `CLAUDE_DAILY_TOKEN_BUDGET`, `MAX_APPROVALS_PER_DAY` | no | as before | kept |

**The Supabase secret key (`sb_secret_…`) and the legacy `service_role` key must never be created into Netlify** (env var, build setting or file), the repo, `docs/`, agent files, tests or the browser. If one appears anywhere, treat it as leaked: rotate it ([Rotate leaked keys](https://supabase.com/docs/guides/security/rotate-leaked-api-keys) [`guides/security/rotate-leaked-api-keys.mdx`]) and follow `secrets-and-least-privilege`. The Google OAuth client secret lives only in the Supabase dashboard, never in Netlify. `GET /api/config` returns exactly `{supabaseUrl, publishableKey}` and nothing else.

## 5. Must-pass security tests (for Prue, docs/05)

Use a locally generated ES256 key and a fake JWKS; mock the REST profile read; no network. Run each case on **every** console route: `GET /api/agents`, `POST /api/agents/:slug/chat`, `POST /api/agents/:slug/jobs`, `GET /api/jobs/:id`, `GET /api/proposals/:id`, `POST /api/proposals/:id/approve`, `POST /api/proposals/:id/reject`.

| # | Case | Expect |
|---|---|---|
| S1 | No `Authorization`; `Basic …`; token only in a cookie or query string | 401 `auth_required` |
| S2 | Bad signature (another key); `alg: none`; `alg: HS256` using the public key as the secret | 401 `auth_invalid` |
| S3 | Expired token (`exp` = now − 60 s) | 401 `auth_invalid` |
| S4 | Wrong `iss` (another project); `aud: "anon"`; `role: "anon"`/`"service_role"`; `is_anonymous: true`; non-UUID `sub` | 401 `auth_invalid` |
| S5 | Valid token, profile role `user` | 403 `forbidden_role`, and no Claude, Blobs, GitHub or Auth-server call made |
| S6 | Valid token, no row (or §3.2 signed-out session) | 403 `no_profile` |
| S7 | Row returned with `id ≠ sub` | 403 `profile_mismatch` |
| S8 | Valid token, role `super_admin`, `aal2` → 200 (or the route's success status); role `admin`, `aal2` → 403 `forbidden_role` | as stated |
| S9 | `super_admin` token, then the profile mock flips to `user` before the next request | 2nd request 403 |
| S10 | Role `user` + body `{"role":"super_admin"}` and header `X-Role: super_admin` | 403 |
| S11 | Role `user` + token `user_metadata.role`/`app_metadata.role` = `"super_admin"` | 403 |
| S12 | `SUPABASE_URL` unset or malformed; `SUPABASE_PUBLISHABLE_KEY` unset or not starting `sb_publishable_` | console routes and `/api/me`: 503 `auth_unavailable`, before any fetch; `GET /api/config`: 503 `config_missing` |
| S13 | JWKS fetch times out; profile read times out, returns 500 or 42501 | 503 `auth_unavailable` |
| S14 | Roles `"Admin"`, `" admin"`, `""`, `null`, `"owner"` | 403 `forbidden_role` |
| S15 | Console role with `aal: "aal1"` | 403 `mfa_required` |
| S16 | POST with a valid admin token but `Sec-Fetch-Site: cross-site` / foreign `Origin` / `text/plain` body | 403 |
| S17 | SQL: `knowledge/supabase-auth-engineer/examples/03-profiles-rls.mjs` (23 cases; supabase-auth-engineer Mira's example, built by Ivo) green locally, and the same four checks run once on the real project: own-role update → error, insert → error, anon select → error, sign-up with `role` in metadata → `user` | pass |
| S18 | `GET /api/me` with a `user` token → 200 `{id,email,role:"user",aal}`, `Cache-Control: no-store`; `GET /api/config` → exactly two keys, no `sb_secret_`, `Cache-Control: no-store` | pass |
| S19 | `POST /api/login` and `/api/logout` | 404 |
| S20 | pathPolicy rejects proposals touching `public/vendor/x.js`, `public/js/auth.js`, `public/sw.js`, and content containing `sb_secret_…` or a JWT-shaped `eyJ….eyJ…` string | rejected |
| S21 | Built `public/**` contains no `sb_secret_` and no JWT-shaped strings; console routes and the Supabase origin are absent from SW caches | pass |

## 6. Decisions (security-expert, 2026-12-14; the lead may overrule, in writing)

**D-a. Console hard-deny additions: yes (security-expert). Status: proposed, awaiting project lead; CLAUDE.md is the source of truth until then.**
- Proposed paths, exactly: `public/vendor/**`, `public/js/auth.js`, `public/sw.js`, `public/console/**` (console pages and their scripts), `public/auth/**` (sign-in, callback and reset pages). These join `.env*`, `public/_headers` and `public/_redirects`, already in the `proposal-guardrails` skill.
- Reasons: agent-written code there could read passwords as they are typed, or tokens. A malicious service worker sees every `Authorization` header and survives a Netlify rollback until it is replaced.
- This narrows a CLAUDE.md rule, so the lead confirms it, and Ivo updates `proposal-guardrails`.
- This is necessary but not sufficient: any allow-listed `public/js/*.js` still runs on the same origin (P1).

**D-b. Secret scan: yes.** Add `sb_secret_` and JWT-shaped strings (`eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}`, which catches the legacy `service_role` key and pasted user tokens) to the pathPolicy scan and to CI. Do not block `sb_publishable_`, which is public by design.

**D-c. Passwords and MFA.**
- Everyone: minimum length 12, no composition rules (length beats character classes; password managers and paste allowed, WCAG 2.2 SC 3.3.8).
- Leaked-password protection is Pro only ([Password security](https://supabase.com/docs/guides/auth/password-security) [`guides/auth/password-security.mdx`]), so we go without it.
- **Console role (`super_admin`; `admin` before the lead's 2026-12-14 change): TOTP is mandatory**, enforced server-side by `aal === "aal2"` (R13). This also applies to Google-only admins, because `aal1` is all a Google sign-in gives Supabase. `GET /api/me` returns `aal`, so the browser sends a `super_admin` at `aal1` to `/auth/mfa.html` first.
- Needs TOTP enrol and challenge screens (Dax/Inés, reviewed by Wren).

**D-d. The deploy-preview wildcard `https://**--<site>.netlify.app/**`: rejected.** Never add it to the production project.
- `**` crosses `.` and `/`, so it matches attacker URLs.
- Deploy previews serve unreviewed (and, for forks, untrusted) code, so a preview page could receive codes and tokens.
- If previews need sign-in, use a separate Supabase dev project with no real users, and add the exact preview URL of one specific deploy while testing.

**D-e. Sign-up: invite-only at launch.**
- Turn "Allow new users to sign up" OFF, and invite team members from the Supabase dashboard.
- The design is safe with open sign-up (T6: `user` has zero console power). But today the public app has no account features (ADR 0009: public routes stay anonymous), so open sign-up adds email-bombing, spam-account and Free-tier quota exposure for no benefit.
- The lead can turn it on with one setting once a public account feature exists; nothing else changes.
- Whether turning sign-up off also blocks first-time Google users is **unverified**; check it in a test project.

## 7. Review of ADR 0010

**Verdict: acceptable with these changes.** All six were applied to ADR 0010 on 2026-12-14 (software-architect); D-a stays proposed until the lead confirms it.

1. **Claims:** add `role === "authenticated"` and `is_anonymous !== true` to step 2 (as Ivo's `claims.mjs` does).
2. **Errors:** map a JWKS fetch failure to 503 `auth_unavailable`, not 401.
3. **MFA:** add the `aal2` check and the 403 `mfa_required` code (D-c).
4. **Storage:** say `storage: sessionStorage`, `storageKey: "sb-console"` for the console client (R14).
5. **Hard-deny:** add `public/js/auth.js`, `public/sw.js`, `public/console/**` and `public/auth/**` next to `public/vendor/**` (D-a; proposed, awaiting project lead).
6. **CSP:** add `form-action 'self'` and an exact `connect-src` origin (R12).

Choosing `jose` in functions and not importing supabase-js there is the right call; it removes the silent HS256 fallback. Pre-deploy conditions P1–P8 are in `docs/04-agent-console-and-security.md` §4.7. P1 blocks deploy unless the lead accepts the residual risk in writing.
