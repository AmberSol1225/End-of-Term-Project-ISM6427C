# Supabase Auth: security design for the Agent Console

> Lane: security-expert (Vera), 2026-12-14. Design only; nothing here is built yet. Implements the security side of ADR 0009 (decision D5) and reviews ADR 0010.
> Sources: the Supabase docs source at `raw.githubusercontent.com/supabase/supabase/master/apps/docs/content/` (supabase.com itself is blocked by the session proxy). Each citation gives the canonical page and, in brackets, the file read. Anything not read there is marked **unverified**.
> Note: the brief pointed to `guides/api/api-keys.mdx`. That file does not exist; the API keys page is `guides/getting-started/api-keys.mdx`.

## 0. Summary

- **Who you are** comes from a Supabase access token (JWT). Every console function verifies it on every request.
- **What you may do** comes from `public.profiles.role`, read on every request with the user's own token under RLS. It never comes from the token's `user_metadata`/`app_metadata`, a request body or the UI.
- **Anyone can sign up**, and sign-up gives zero console power: new rows are always `user`, and only the lead can change a role, in the SQL editor.
- **Only the project URL and the publishable key** are used. The secret key and the legacy `service_role` key are never created into Netlify, the repo or the browser.
- **The biggest open risk is not Supabase.** It is that agent-approved JavaScript runs on the same origin as the console, and can now read and exfiltrate a super_admin's tokens (§1, T8; pre-deploy condition P1).

## 1. Threat model

Assets: the super_admin's session (it can Approve commits to production, D2), the role column, Claude spend, user accounts and email addresses. Attackers: anyone on the internet (sign-up is open), a malicious or prompt-injected agent proposal, and a thief holding a stolen token.

| # | Threat | Attack story (one sentence) | Main control | Severity if uncontrolled |
|---|---|---|---|---|
| T1 | Forged token | An attacker sends a JWT they signed themselves, or with `alg: none`/`HS256`, to `/api/agents/x/chat`. | Verify the signature against the project JWKS, with asymmetric algorithms only; check `iss`, `aud`, `exp`, `role`, `sub` (rule R1). | Critical |
| T2 | Stolen token replay | An attacker replays a captured access token (or the never-expiring refresh token) after the user signed out. | Short JWT expiry, global sign-out, optional live-session check in the RLS policy (R6, SQL step 6). | High |
| T3 | Role escalation via profile update | A signed-in user calls `PATCH /rest/v1/profiles?id=eq.<me>` with `{"role":"super_admin"}` using the public key. | No update grant, no update policy, and a role-lock trigger (SQL steps 2–4; tested T3, T6). | Critical |
| T4 | Role escalation via metadata | A user signs up with `options.data: {role: "super_admin"}` or calls `updateUser({data:{role:…}})`, and code trusts `user_metadata`. | The role is read only from `profiles`; the trigger hard-codes `'user'` (R2; tested T1). Supabase: `user_metadata` "can be modified by authenticated end users" ([RLS guide](https://supabase.com/docs/guides/database/postgres/row-level-security) [`guides/database/postgres/row-level-security.mdx`]). | Critical |
| T5 | Client-sent role | The browser sends `{role:"admin"}` in a body or header, or edits the UI to show the Approve button. | The server ignores any client role; UI hiding is cosmetic (R2, R3). | Critical |
| T6 | Open sign-up | Anyone registers and probes every console route. | Registration gives `role = 'user'`, so every console route returns 403. Expensive checks run only after the role check (R4). | High |
| T7 | OAuth or reset open redirect | An attacker starts Google sign-in or a password reset with `redirectTo=https://evil.example/…`, or with a URL that matches a loose wildcard, and collects the code or tokens. | Exact-entry redirect allow-list, no `**` wildcards, PKCE (R8, R9). Note Supabase's own Netlify example `https://**--my_org.netlify.app/**` also matches `https://evil.example/x--my_org.netlify.app/`, because `**` matches `.` and `/` ([Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls) [`guides/auth/redirect-urls.mdx`]). | High |
| T8 | **Session theft by same-origin JS** | An approved agent proposal edits `public/js/app.js` (allow-listed). When the super_admin next opens any page, it reads the Supabase session from `localStorage` and sends the access and refresh tokens away by navigating to `https://evil.example/?t=…`, then approves anything it likes. | P1: the console and all auth code on an origin or paths agents cannot write. Interim: session storage, `aal2`, CSP additions (R10–R12). | **High** (was High before Supabase; now also a persistent token theft) |
| T9 | Password-reset abuse | Reset-email bombing, user enumeration, or a reset link that logs into a super_admin account for whoever controls that mailbox. | Supabase per-user reset window, no enumeration, custom SMTP, `aal2` for console roles (R9, R13). | Medium |
| T10 | Demoted user keeps access | The lead demotes an admin, but their 1-hour JWT still says `authenticated` and a cached role lets them Approve. | The role is re-read on every request; there is no role in the JWT and no cache (R5). | High |
| T11 | Misconfiguration fails open | `SUPABASE_URL` is missing, the JWKS fetch fails, the profile read errors, or an `AUTH_DISABLED` flag exists, and the code "lets it through". | Every unknown is 401, 403 or 503; there is no bypass switch (R7). | Critical |
| T12 | Secret key leak | Someone creates a Supabase secret key "to make it work", and it lands in Netlify (visible to every build on the Free plan, D3) or in the repo. | No secret key exists anywhere; nothing needs one (§3.3, §4). | Critical |
| T13 | Password guessing | Supabase's token endpoint (password grant included) allows 1800 requests an hour per IP ([production guide](https://supabase.com/docs/guides/deployment/going-into-prod) [`guides/deployment/going-into-prod.mdx`]), which is much looser than our old 5/60 s plus lockout. | A long password-manager password plus `aal2` (TOTP) for console roles (R13). | High for console roles |

## 2. Rules, in order of importance

**R1. Verify the token on the server, on every console request.** In `requireRole` (`netlify/lib/auth.ts`, ADR 0010):
- Accept only `Authorization: Bearer <jwt>` (regex `^Bearer [A-Za-z0-9._-]{20,4096}$`). Never accept a token from a cookie, query string or body.
- Verify the signature with the project JWKS (`${SUPABASE_URL}/auth/v1/.well-known/jwks.json`), using `jose` `jwtVerify` or `supabase.auth.getClaims(token)`. Allow `ES256`/`RS256` only, never `HS256` or `none`. The project must use asymmetric signing keys; with a shared secret, `getClaims` falls back to calling the Auth server ([Creating a client](https://supabase.com/docs/guides/auth/server-side/creating-a-client) [`guides/auth/server-side/creating-a-client.mdx`]; [Signing keys](https://supabase.com/docs/guides/auth/signing-keys) [`guides/auth/signing-keys.mdx`]).
- Check the claims in our own code, whichever verifier ran: `iss === SUPABASE_URL + "/auth/v1"`, `aud` includes `authenticated`, `exp` in the future (skew ≤ 5 s), `sub` is a UUID, `role === "authenticated"`, `is_anonymous !== true`. This matters because the legacy `anon`/`service_role` keys are themselves JWTs with other `role`/`aud` values ([JWT claims](https://supabase.com/docs/guides/auth/jwt-fields) [`guides/auth/jwt-fields.mdx`]). Ivo found that `getClaims` does not compare `iss`/`aud`/`role` (auth-js source; `knowledge/supabase-auth-engineer/examples/lib/claims.mjs`).
- Cache the JWKS for no more than 10 minutes. Supabase warns that longer caching slows revocation ([JWTs](https://supabase.com/docs/guides/auth/jwts) [`guides/auth/jwts.mdx`]).

**R2. The role comes only from `public.profiles`, read with the user's token under RLS.** Request `GET ${SUPABASE_URL}/rest/v1/profiles?select=id,role&id=eq.<sub>` with `apikey: <publishable>` and `Authorization: Bearer <user token>`. PostgREST re-verifies the token, which is a second check. Ignore `user_metadata`, `app_metadata`, any `role` in a body/header/query, and the JWT's own `role` claim (always `authenticated`). Require `row.id === sub` and `row.role` in the known set.

**R3. The allowed roles live in one constant**, `CONSOLE_ROLES = Object.freeze(["super_admin", "admin"])` in `netlify/lib/roles.ts` (ADR 0009). Compare exactly and case-sensitively: `"Admin"`, `" admin"`, `""`, `null` and unknown roles are denied. **UI hiding is not security:** `/api/me` tells the UI what to show, but every function decides for itself.

**R4. Order the checks cheap-first and deny early:** header → signature and claims → role (one REST call) → only then Origin, the body, Blobs, Claude or GitHub. A `user` never triggers a Claude call, a Blobs write or an Auth-server call.

**R5. Re-read the role on every request; never cache it** (not in Blobs, module scope or the JWT). A demotion then takes effect on the next request. Do not put the role in a custom access-token claim: Supabase notes a JWT "is not always up-to-date" until refreshed ([RLS guide](https://supabase.com/docs/guides/database/postgres/row-level-security)).

**R6. Keep tokens short-lived and revocable.** Set JWT expiry to 900 s (default 3600; Supabase advises against going below 5 minutes, [Sessions](https://supabase.com/docs/guides/auth/sessions) [`guides/auth/sessions.mdx`]). Refresh tokens never expire on their own, and session time-box and inactivity limits are **Pro plan only** (same page), so offer "Sign out everywhere" (`signOut({ scope: "global" })`, **unverified** option name). Apply SQL step 6, so a signed-out session's token reads no profile and gets 403 at once.

**R7. Fail closed, with no bypass.**
- Missing or malformed `SUPABASE_URL`/`SUPABASE_PUBLISHABLE_KEY` → **503** `auth_unavailable`, checked before anything else. Validate the URL as `^https://[a-z0-9]{20}\.supabase\.co$`; the format is **unverified** for custom domains.
- No token, bad token, or a PostgREST 401 → **401**.
- Valid token but no row, or a role not allowed → **403**.
- JWKS or REST timeout, 5xx, or a grant error (42501) → **503**.
- Any thrown exception → 503.
- There is no `AUTH_DISABLED`, `NODE_ENV`, `CONTEXT=dev` or localhost bypass. Tests use a fake JWKS, not a switch.

Ivo's `requireRole` example maps a JWKS fetch failure to 401. That still fails closed, but it should be 503, so an outage does not read as "bad password".

**R8. PKCE, set explicitly.** supabase-js `createClient` defaults to the implicit flow, which returns tokens in the URL fragment ([Google sign-in](https://supabase.com/docs/guides/auth/social-sign-in/auth-google) [`_partials/oauth_pkce_flow.mdx`]; [Passwords](https://supabase.com/docs/guides/auth/passwords) [`guides/auth/passwords.mdx`]), so set `auth: { flowType: "pkce" }`. The code is valid for 5 minutes and can be used once ([PKCE flow](https://supabase.com/docs/guides/auth/sessions/pkce-flow) [`guides/auth/sessions/pkce-flow.mdx`]). After the exchange, remove `?code=` from the address bar with `history.replaceState`. Use the `signInWithOAuth({ provider: "google" })` redirect, not Google One Tap, which loads a third-party Google script that our CSP forbids.

**R9. Redirect allow-list: exact entries only.**
- Site URL = the production origin.
- Redirect URLs = `https://<prod-host>/auth/callback` and `https://<prod-host>/auth/reset`. Nothing else in production: no `*`/`**`, and no deploy-preview hosts, because previews run unreviewed code (see the fork-build note in the review addendum).
- Local development uses a separate Supabase project with `http://localhost:8888/auth/callback`.
- Supabase recommends "the exact redirect URL path … in production" ([Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)).

**R10. Account settings in the Supabase dashboard** ([Production checklist](https://supabase.com/docs/guides/security/production-checklist) [`guides/security/production-checklist.mdx`]; [General configuration](https://supabase.com/docs/guides/auth/general-configuration) [`guides/auth/general-configuration.mdx`]):
- **Confirm email ON.**
- OTP and link expiry ≤ 3600 s.
- **Anonymous sign-ins OFF.**
- Minimum password length ≥ 12. Leaked-password protection is Pro only ([Password security](https://supabase.com/docs/guides/auth/password-security) [`guides/auth/password-security.mdx`]).
- "Secure password change" / reauthentication ON.
- Refresh-token reuse detection left ON.
- **Custom SMTP** with link tracking off. The built-in sender is limited (ADR 0009) ([Production guide](https://supabase.com/docs/guides/deployment/going-into-prod)).
- Automatic identity linking (Google + password, same email) is acceptable: Supabase removes unconfirmed identities when it links, to prevent pre-account takeover ([Identities](https://supabase.com/docs/guides/auth/identities) [`guides/auth/identities.mdx`]).

**R11. Rate limits on both sides.** Sign-in, sign-up and reset go from the browser straight to Supabase, so our Netlify `rateLimit` cannot protect them. Keep Supabase's per-IP and per-user limits, and review the token-endpoint limit ([Rate limits](https://supabase.com/docs/guides/auth/rate-limits) [`guides/auth/rate-limits.mdx` + `_partials/auth_rate_limits.mdx`]). Keep our per-IP limits on every console function (§4.7 table in doc 04). Never call `getUser()` (`/auth/v1/user`) per request from functions: that endpoint is in the per-IP sign-in bucket, and all functions share Netlify's egress IPs. One busy minute would lock the admin out. Use SQL step 6 for revocation instead.

**R12. CSP and same-origin hygiene** (for `netlify.toml`, owned by Otis):
- `connect-src 'self' https://<ref>.supabase.co`: the exact origin, never `https://*.supabase.co`. A wildcard would let injected code post stolen tokens to the attacker's own Supabase project.
- Add `form-action 'self'`; `default-src` does not cover it.
- Keep `script-src 'self'` with supabase-js vendored at a hard-denied path (ADR 0010).
- Never send CORS `Access-Control-Allow-*` headers from console functions.
- Do not render `user_metadata.avatar_url` or the Google picture, since the URL is user-controlled.
- Navigation-based exfiltration (`location = …`) cannot be blocked by CSP. This is why P1 exists.

**R13. Console roles need MFA.** `requireRole` additionally requires `claims.aal === "aal2"` for `CONSOLE_ROLES`. TOTP MFA "is free to use and is enabled on all Supabase projects by default" ([TOTP MFA](https://supabase.com/docs/guides/auth/auth-mfa/totp) [`guides/auth/auth-mfa/totp.mdx`]). This offsets T13 and stops a mailbox-only takeover via password reset (T9). The UI needs TOTP enrol and challenge screens (Dax/Inés, Wren). Lead decision: this is my recommendation (pre-deploy condition P5).

**R14. Token storage: `sessionStorage` for now, `localStorage` never for console roles.**

| Option | Survives reload | Readable by same-origin JS | Refresh token persists after the tab closes |
|---|---|---|---|
| `localStorage` (supabase-js default) | yes | yes | **yes, indefinitely** (Free plan: no time-box) |
| `sessionStorage` (custom `storage`) | yes, in that tab | yes | no |
| Memory only (`persistSession: false`) | no | harder (only by hooking `fetch` in the same page) | no |

Recommendation: create the client with `auth: { storage: window.sessionStorage, storageKey: "sb-console", flowType: "pkce" }`. It keeps the PKCE verifier across the Google redirect and limits theft to an open tab. Memory-only is stronger but breaks reload and the OAuth return (**unverified** whether PKCE works with `persistSession: false`). No storage choice fixes T8; only P1 does. Supabase itself notes that publishable keys do not protect against XSS ([API keys](https://supabase.com/docs/guides/getting-started/api-keys) [`guides/getting-started/api-keys.mdx`]), and that HttpOnly cookies are not practical for client-side apps ([Sessions](https://supabase.com/docs/guides/auth/sessions)).

**R15. Logging and audit.**
- Log the request id, route, status, `code` and `sub`. Never log the token, the `Authorization` header, a refresh token, a `?code=`/`token_hash` URL or an email address.
- Record `createdBy`/`decidedBy` (the `sub`) in Blobs. Keep user ids and emails out of commit messages (ADR 0010); the repo may be public.

## 3. The SQL (for the lead to run in the Supabase SQL editor)

**Status:** run by Vera on 2026-12-14 in a throwaway local **PostgreSQL 16.15** cluster. That cluster stubbed Supabase's roles (`anon`, `authenticated`, `service_role` with BYPASSRLS, `supabase_auth_admin`), `auth.users`, `auth.sessions`, `auth.uid()`/`auth.jwt()` and the default public grants. All 11 attack/behaviour cases below behaved as expected. **Not run on a real Supabase project.** Two things there are unverified: that the SQL editor runs as `postgres`, and that `postgres` may `SELECT auth.sessions` (needed by step 6). The SQL lives in docs only, never in a migration an agent can edit.

| Case | Result in the local test |
|---|---|
| T1 sign-up with `raw_user_meta_data: {"role":"super_admin"}` | profile created with `role = user` |
| T2 user A selects all profiles | 1 row, their own |
| T3 A updates own role | `permission denied for table profiles` |
| T4 A inserts a profile | `permission denied` |
| T5 `anon` selects | `permission denied` |
| T6 misconfig: update grant + update policy added, A changes role | trigger raises 42501. It still fires after `revoke execute` on the trigger function |
| T7 `service_role` updates a role | `permission denied` |
| T8 promote an **unconfirmed** user by id | 0 rows changed; confirmed user → `super_admin` |
| T9 / T10 step 6: live session → row visible; session row deleted (signed out) → 0 rows | as expected |
| T11 delete the auth user | profile deleted (cascade) |

### 3.1 Steps 1–5: profiles, RLS, role lock, sign-up trigger

Run this first: `select current_user;` must return `postgres`.

```sql
begin;

-- 1. One row per auth user; role defaults to 'user'.
create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  email      text,  -- copy taken at sign-up, for the lead's convenience; never used for authorization
  role       text not null default 'user'
             check (role in ('user', 'admin', 'super_admin')),
  created_at timestamptz not null default now()
);

-- 2. RLS on; grants cut back to "signed-in users may read". (Existing projects grant
--    everything to anon/authenticated/service_role by default; policies do not take that back.)
alter table public.profiles enable row level security;
revoke all on table public.profiles from public, anon, authenticated, service_role;
grant select on table public.profiles to authenticated;

-- 3. The only policy: read your own row. No insert/update/delete policy and no grant for them.
create policy "profiles: read own row"
  on public.profiles
  for select
  to authenticated
  using ( (select auth.uid()) = id );

-- 4. Role lock: even if a grant or policy is added by mistake later, only the project owner
--    (postgres / supabase_admin, i.e. the SQL editor) can set or change a role.
create function public.profiles_guard_role()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user in ('postgres', 'supabase_admin') then
    return new;
  end if;
  if tg_op = 'INSERT' and new.role is distinct from 'user' then
    raise exception 'profiles.role: new rows must have role user' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and (new.role is distinct from old.role or new.id is distinct from old.id) then
    raise exception 'profiles.role and profiles.id can only be changed in the SQL editor' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.profiles_guard_role() from public, anon, authenticated, service_role;

create trigger profiles_guard_role
  before insert or update on public.profiles
  for each row execute function public.profiles_guard_role();

-- 5. Every new auth user gets a profile with role 'user'. Nothing is read from
--    raw_user_meta_data or raw_app_meta_data.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, role)
  values (new.id, new.email, 'user');
  return new;
end;
$$;
revoke all on function public.handle_new_user() from public, anon, authenticated, service_role;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

commit;
```

Why it is shaped like this:
- The trigger pattern, `security definer set search_path = ''` and fully qualified names follow [Managing user data](https://supabase.com/docs/guides/auth/managing-user-data) [`guides/auth/managing-user-data.mdx`]. A missing schema prefix makes every sign-up fail with "Database error saving new user".
- Grants are checked before policies, and a table with only policies "still hands `anon` an insert path if you never revoke the grant" ([RLS guide](https://supabase.com/docs/guides/database/postgres/row-level-security)).
- The guard trigger is `security invoker` so that `current_user` is the caller (`authenticated` via the Data API). The sign-up trigger runs as its owner (`postgres`), so it passes the guard.

**If display names are wanted later:** add a `display_name text` column, `grant update (display_name) on public.profiles to authenticated;` and an update policy with `using` and `with check` both `(select auth.uid()) = id`. Never grant table-wide `update`. The guard trigger still blocks `role` and `id`.

### 3.2 Step 6 (recommended): signed-out tokens stop working at once

```sql
begin;
create schema if not exists private;            -- not exposed by the Data API
revoke all on schema private from public;
grant usage on schema private to authenticated;

create function private.session_is_active()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.sessions s
    where s.id = nullif((select auth.jwt()) ->> 'session_id', '')::uuid
      and s.user_id = (select auth.uid())
  );
$$;
revoke all on function private.session_is_active() from public, anon, service_role;
grant execute on function private.session_is_active() to authenticated;

drop policy "profiles: read own row" on public.profiles;
create policy "profiles: read own row while signed in"
  on public.profiles
  for select
  to authenticated
  using ( (select auth.uid()) = id and (select private.session_is_active()) );
commit;
```

Supabase documents this check: sign-out deletes the session row, so "check that the `session_id` claim in the JWT corresponds to a row in the `auth.sessions` table" ([Sessions](https://supabase.com/docs/guides/auth/sessions)). If step 6 errors on the real project (for example, no permission on `auth.sessions`), the console fails closed with 503. Undo step 6, and rely on the 15-minute JWT expiry.

### 3.3 Why no secret key is needed

- Every read the app makes is "the signed-in user reads their own profile", which RLS allows with the publishable key plus the user's JWT: the `authenticated` role ([API keys](https://supabase.com/docs/guides/getting-started/api-keys)).
- Token verification needs only the public JWKS URL, no key at all.
- Profile creation happens inside Postgres (step 5), not from our code.
- Role changes happen only in the SQL editor.

A secret key "bypasses Row Level Security" and gives "full access to your project's data". On the Free plan (D3) every Netlify env var is visible to every build, so creating one into Netlify would hand it to any build-time code. "A project doesn't need any secret keys if nothing uses them" (same page). Also disable the legacy `anon`/`service_role` JWT keys once the publishable key works. They stay valid until disabled ([API keys](https://supabase.com/docs/guides/getting-started/api-keys)).

### 3.4 Promoting the first super_admin (lead only, SQL editor)

1. Sign up in the app with your own email (or Google), and confirm the email.
2. Look before you change anything:
   ```sql
   select u.id, u.email, u.email_confirmed_at, u.last_sign_in_at,
          u.raw_app_meta_data ->> 'provider' as provider, p.role
   from auth.users u join public.profiles p on p.id = u.id
   where lower(u.email) = lower('YOUR-EMAIL-HERE');
   ```
   Expect exactly one row with `email_confirmed_at` set. Someone else may have pre-registered your address unconfirmed. Never promote by email alone.
3. Promote **by id** (paste it from step 2):
   ```sql
   update public.profiles p
   set role = 'super_admin'
   from auth.users u
   where p.id = u.id
     and u.id = 'PASTE-UUID-HERE'
     and u.email_confirmed_at is not null;
   ```
   Expect `UPDATE 1`. `UPDATE 0` means the id is wrong or the email is unconfirmed: stop.
4. Enrol TOTP in the app (R13), then sign out and back in.
5. Demote: `update public.profiles set role = 'user' where id = '…';`. This takes effect on the next request. Audit: `select id, email, role from public.profiles where role <> 'user';`

## 4. Environment variables after the change

| Variable | Secret? | Used by | Change |
|---|---|---|---|
| `SUPABASE_URL` | no (public) | functions (`requireRole`, `/api/config`), CSP origin | **new** |
| `SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_…`) | no (public, "safe to expose online") | functions; browser via `/api/config` | **new** |
| `CONSOLE_PASSWORD_HASH` | — | — | **removed** (delete it in Netlify) |
| `SESSION_SECRET` | — | — | **removed** (delete it in Netlify) |
| `INTERNAL_SECRET` | yes | agent-jobs → agent-job-run HMAC (ADR 0006) | kept |
| `ANTHROPIC_API_KEY` | yes | chat/job functions | kept |
| `GITHUB_TOKEN` (fine-grained PAT, D4) | yes | GitHub reads, approve | kept |
| `GITHUB_REPO`, `GITHUB_BRANCH`, `MEALDB_API_KEY`, `CLAUDE_DAILY_TOKEN_BUDGET`, `MAX_APPROVALS_PER_DAY` | no | as before | kept |

**The Supabase secret key (`sb_secret_…`) and the legacy `service_role` key must never be created into Netlify** (env var, build setting or file), the repo, `docs/`, agent files, tests or the browser. If one ever appears there, treat it as leaked: rotate it in Supabase (Settings → API Keys) ([Rotate leaked keys](https://supabase.com/docs/guides/security/rotate-leaked-api-keys) [`guides/security/rotate-leaked-api-keys.mdx`]), then follow the leak steps in `secrets-and-least-privilege`. The Google OAuth client secret lives only in the Supabase dashboard (Auth → Providers), never in Netlify. CI and the proposal secret scan add the patterns `sb_secret_` and `service_role`.

## 5. Must-pass security tests (for Prue, docs/05)

Unit and function tests use a locally generated ES256 key and a fake JWKS (no network). The REST profile read is mocked. Each case runs on **every** console route: `GET /api/agents`, `POST /api/agents/:slug/chat`, `POST /api/agents/:slug/jobs`, `GET /api/jobs/:id`, `GET /api/proposals/:id`, `POST /api/proposals/:id/approve`, `POST /api/proposals/:id/reject`.

| # | Case | Expect |
|---|---|---|
| S1 | No `Authorization` header; `Basic …`; token in cookie or query only | 401 `auth_required` |
| S2 | Bad signature (signed with another key); `alg: none`; `alg: HS256` with the public key as secret | 401 `auth_invalid` |
| S3 | Expired token (`exp` = now − 60 s) | 401 |
| S4 | Wrong `iss` (another project); `aud: "anon"`; `role: "anon"`/`"service_role"`; `is_anonymous: true`; non-UUID `sub` | 401 |
| S5 | Valid token, profile role `user` | 403 `forbidden_role`, and no Claude, Blobs, GitHub or Auth-server call made |
| S6 | Valid token, no profile row (or step-6 signed-out session) | 403 `no_profile` |
| S7 | Valid token, role `admin` / `super_admin` (with `aal2`) | 200 (or the route's success status) |
| S8 | Admin token, then the profile mock flips to `user` before the next request | 2nd request 403 |
| S9 | Role `user` + body `{"role":"super_admin"}` and header `X-Role: super_admin` | 403 |
| S10 | Role `user` + token `user_metadata.role = "super_admin"` and `app_metadata.role = "super_admin"` | 403 |
| S11 | `SUPABASE_URL` unset or malformed; `SUPABASE_PUBLISHABLE_KEY` unset | 503 `auth_unavailable` before any fetch |
| S12 | JWKS fetch times out; profile read times out, returns 500 or 42501 | 503 |
| S13 | Roles `"Admin"`, `" admin"`, `""`, `null`, `"owner"` | 403 |
| S14 | Console role with `aal: "aal1"` (if R13 accepted) | 403 `mfa_required` |
| S15 | POST with a valid admin token but `Sec-Fetch-Site: cross-site` / foreign `Origin` / `text/plain` | 403 |
| S16 | SQL (pgTAP or the script in §3 status) against a Supabase test project: user updates own `role` → error; inserts a profile → error; anon select → error; sign-up with `role` in metadata → `user` | as stated |
| S17 | Built `public/**` and `/api/config` contain no `sb_secret_`, `service_role` or JWT-looking strings; console routes are absent from SW caches | pass |
| S18 | `/api/me` with a `user` token | 200 `{id,email,role:"user"}`, `Cache-Control: no-store` |

## 6. Pre-deploy conditions for the Supabase console (replace the old login items)

The full list, P1–P8, is in `docs/04-agent-console-and-security.md` §4.7. P1 (same-origin JS) blocks deploy unless the lead accepts the residual risk in writing.
