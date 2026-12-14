# 0009. Supabase Auth replaces the console password gate

## Status
accepted (project lead, 2026-12-14; decision D5 in `docs/README.md`). Supersedes the password-gate part of ADR 0003. Contract details: ADR 0010.
Amended by the project lead (2026-12-14, recorded in CLAUDE.md D5): only `super_admin` may use the console, so `CONSOLE_ROLES = ["super_admin"]`. `admin` stays a known role with no console access. The sentence in the Decision below that gave both roles is kept for the record and marked.

## Context
ADR 0003 gave the Agent Console our own gate: one shared password (scrypt hash in `CONSOLE_PASSWORD_HASH`), a signed `__Host-` cookie (`SESSION_SECRET`), a `sessions` Blobs store and a login lockout counter. The lead now wants named user accounts: email and password sign-up, log in, log out, forgot password, and "Continue with Google". Only an elevated role may open the Agents page, chat with agents or Approve. A shared password cannot say who approved a commit, cannot be revoked for one person, and its hashing, lockout and reset flows are code we would have to write and secure ourselves.

Supabase Auth is a hosted service. It handles email and password accounts, password reset and Google OAuth, and supabase-js runs it from the browser. Supabase splits keys into a **publishable key**, "safe to expose online" and limited to what Row Level Security allows, and a **secret key**, which bypasses RLS and must stay in backend code (`/docs/guides/getting-started/api-keys`). Supabase also signs user access tokens (JWTs). With asymmetric signing keys, a function can verify them against the public JWKS without calling the Auth server (`/docs/guides/auth/signing-keys`). The browser rule in `CLAUDE.md` ("talks only to `/api/*`") and D1 were written before an outside identity provider was in the design.

## Decision
We will use Supabase Auth for every sign-in and delete our own password gate. We will use only the project URL and the **publishable key**. The secret key and the legacy `service_role` key will never be created for this app, set as env vars or committed.

Roles live in `public.profiles`. Each row has one user id, from `auth.users`, and one `role`, which defaults to `user`. RLS lets a user read only their own row, and no user can change their own role. The SQL is in `docs/security-supabase-auth.md` (security-expert). The roles allowed into the console are one constant, `CONSOLE_ROLES`, in `netlify/lib/roles.ts` (originally `["super_admin", "admin"]`; amended to `["super_admin"]`, see Status). Roles are changed only by the lead in the Supabase SQL editor. The app has no role-management screen.

Every console function will verify the bearer access token and read the role from `profiles` on every request. It reads the role through a publishable-key client that carries the user's token, so RLS applies. It never reads the role from `user_metadata` or `app_metadata` (ADR 0010).

We will allow two narrow exceptions to "the browser talks only to `/api/*`". First, supabase-js may call Supabase Auth at `https://<ref>.supabase.co/auth/v1/*`. Second, the browser is redirected to Google and back during "Continue with Google". The browser will not query Supabase tables, not even its own profile. It uses `GET /api/me`, so roles have only one read path. TheMealDB, Claude and GitHub stay function-only.

D1 still holds. Supabase is a hosted third party like Claude and GitHub. We run no server of our own, and Netlify Blobs stay our only app database.

## Alternatives considered
- **Keep our own gate (ADR 0003).** It needs no new account, but it has no per-person identity, no Google sign-in, and we would have to write and secure the password reset flow ourselves.
- **Netlify Identity.** It is not considered further here. Its current status and Free-plan terms were not checked this session (unverified). Choosing it would also tie identity to the same host whose plan limits we already work around.
- **Auth0.** It does the same job, but it adds a second vendor whose Free-tier terms were not checked (unverified). Its SDK is larger, and it has no built-in Postgres table with RLS for roles.

## Consequences
- **Gains.** Approvals and jobs can record who did them (the user id). One person can be removed by setting their role back to `user`, which takes effect on their next request because the role is read on every request. Supabase handles password storage, reset emails and Google OAuth. `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET`, the `sessions` store and the `login:*` counters are deleted.
- **New dependency and account.** We add `@supabase/supabase-js` for the browser and `jose` for functions (both MIT; ADR 0010), and a Supabase account that the lead owns.
- **Free-tier limits.** Free projects may be paused after 1 week of inactivity (Supabase `packages/shared-data/config.ts`, `pausing.free_tier`). How a paused project is restored was not checked (unverified). The built-in email sender sends only to project team members, at 2 emails an hour (`/docs/guides/auth/auth-smtp`), so custom SMTP is required before real sign-ups work. Auth endpoints are rate limited per IP, for example 30 sign-ins or sign-ups per 5 minutes (`/docs/guides/auth/rate-limits`).
- **Public recipes keep working.** The public recipe routes stay anonymous and never call Supabase. If Supabase is down or paused, only sign-in and the console fail, and they fail closed.
- **Tokens and sign-out.** Access tokens live in the browser's storage, not in an HttpOnly cookie. An XSS bug could therefore steal a token, so the strict CSP becomes even more important. Because no cookie is sent automatically, CSRF risk drops. Supabase says a signed-out session's access token stays valid until it expires (1 hour by default; `/docs/guides/auth/signout`). To cut someone off at once, demote their role.
- **A wider CSP.** `connect-src` gains the exact Supabase origin.
- **Security review.** Security-expert must review the role check, the RLS SQL, the redirect allow-list and the new hard-deny entries before any of this is built.
