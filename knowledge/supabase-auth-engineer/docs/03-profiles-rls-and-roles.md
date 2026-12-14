# The profiles table, Row Level Security and roles

Sources (read 2026-12-14; supabase.com is blocked, so read from the docs source on GitHub, repo `supabase/supabase`, branch `master`):
- https://supabase.com/docs/guides/auth/managing-user-data , `apps/docs/content/guides/auth/managing-user-data.mdx`
- https://supabase.com/docs/guides/database/postgres/row-level-security , `apps/docs/content/guides/database/postgres/row-level-security.mdx`
- https://supabase.com/docs/guides/database/postgres/column-level-security , `apps/docs/content/guides/database/postgres/column-level-security.mdx`
- https://supabase.com/docs/guides/api/custom-claims-and-role-based-access-control-rbac , `apps/docs/content/guides/api/custom-claims-and-role-based-access-control-rbac.mdx`
- https://supabase.com/docs/guides/api/securing-your-api , `apps/docs/content/guides/api/securing-your-api.mdx`
- Postgres itself (trigger and privilege behaviour we rely on) is exercised by `examples/03-profiles-rls.mjs` on a real local Postgres 16, not cited from the Postgres manual (not fetched).

## What Supabase documents for a profiles table
- "For security, the Auth schema is not exposed in the auto-generated API", so keep user data in your own `public` table that references `auth.users` with `on delete cascade`. Reference **primary keys only**: "Primary keys are guaranteed not to change. Columns, indices, constraints or other database objects managed by Supabase may change at any time."
- A trigger on `auth.users` creates the row: `security definer set search_path = ''`, schema-qualified names inside ("The trigger then fails, and every sign-up fails with `Database error saving new user`" if you forget). "If the trigger fails, it could block signups, so test your code thoroughly."
- "Don't insert the profile from the client after sign-up. The trigger already creates it, and the table has no insert policy". "A function created in the Dashboard or by a migration is owned by `postgres`, which bypasses Row Level Security."
- "With RLS enabled and no policies, the `anon` and `authenticated` roles can't read or change any row." Their sample policies let each user read and update their own profile with `to authenticated using ( (select auth.uid()) = id )`. **We keep only the SELECT policy**, because our table holds a role.
- Wrap helpers as `(select auth.uid())`: "Wrapping the function causes an `initPlan` to be run by the Postgres optimizer", so it is evaluated once per statement.
- `auth.uid()` "returns `null` for any request whose JWT has no `sub` claim"; never add `or auth.uid() is null` to a policy.
- `security definer` functions: "Set `search_path = ''` on every `security definer` function and schema-qualify the names inside it." One "in an exposed schema is callable over the Data API with the creator's privileges"; keep EXECUTE revoked from API roles.

## Never use user_metadata for authorization
- "creating an RLS policy that relies on the `user_metadata` claim can create security issues in your application as this information can be modified by authenticated end users."
- `raw_user_meta_data` "can be updated by the authenticated user using the `supabase.auth.updateUser()` function. It is not a good place to store authorization data." `raw_app_meta_data` "cannot be updated by the user". (Sign-up options `data` also write to `raw_user_meta_data`.)
- A JWT claim "is not always up-to-date ... will not be reflected using `auth.jwt()` until the user's JWT is refreshed." That is why we read the role from the table on every request and do not copy it into a token claim (the Custom Access Token Hook route in the RBAC page).

## The RBAC page and why we do not follow it exactly
The RBAC guide adds a `user_roles` table plus a Custom Access Token Hook that puts the role into the JWT, then reads `auth.jwt() ->> 'user_role'` in policies. It warns: both tables "need Row Level Security. ... Without `enable row level security`, any signed-in user could then read and write these tables, including inserting a row that grants themselves the `admin` role." We need the role only in Netlify Functions, not in RLS policies on other tables, so the simpler design (one `profiles.role` read per request with the user's token) avoids a hook and avoids stale roles. This is our design choice, not Supabase's recommendation. The column-level security page says it is "an advanced feature" and recommends "RLS policies in combination with a dedicated table for handling user roles" for most users.

## Grants (the part people forget)
New `public` tables get every privilege for `anon`, `authenticated`, `service_role` on existing projects (see doc 01). RLS "no policy" blocks rows, but only if RLS is on. The safe order from the RLS page: enable RLS, `revoke all ... from anon, authenticated`, grant back only the needed privileges, add a policy per operation, test allow and deny for `anon` and `authenticated`.
Column privileges (`revoke update (role) ...`) exist, but the page says "all operations (insert, update, delete) as well as using `select *` will fail" for restricted columns and "restricted roles cannot use the wildcard" for them; granting no UPDATE at all on `profiles` is simpler.

## Our design (project decisions; proven by `examples/03-profiles-rls.mjs`)
- Table `public.profiles(id uuid pk references auth.users on delete cascade, role text not null default 'user' check (role in ('user','admin','super_admin')), created_at)`.
- RLS on; `revoke all` from `anon`, `authenticated`, `service_role`; `grant select` to `authenticated`; one policy: select own row.
- `handle_new_user()` (`security definer`, `search_path=''`, EXECUTE revoked) inserts the literal role `'user'`, never from metadata.
- `profiles_guard()` BEFORE INSERT/UPDATE trigger: the API roles (`anon`, `authenticated`, `service_role`) cannot insert a non-`user` role or change `role`/`id`, even if a grant or policy is added by mistake later.
- Roles change only when the project owner runs `update public.profiles set role = ...` in the SQL editor, by user id. That the SQL editor runs as `postgres` (not one of the three API roles) is **unverified** here; the trigger's role list assumes it.
- The server reads the row with plain fetch: publishable key in `apikey`, the user's token in `Authorization`, so RLS returns at most that user's row (doc 02). The browser never reads tables; it asks `GET /api/me`.

## Unverified
- That the lead's project is on Postgres with these default grants (depends on creation date and the "Automatically expose new tables" Data API setting; the page says defaults differ). The SQL starts with `revoke all`, so it is safe either way.
- That `revoke execute ... from service_role` on the trigger function has no side effect in a real Supabase project (tested only on plain Postgres with a stub `auth` schema).
- Ban/suspend handling (`auth.users.banned_until`): not read; demotion in `profiles` is the supported cut-off in our design.
