-- LOCAL TEST ONLY. Never run this in Supabase: the real project already has an `auth` schema,
-- these roles and these helper functions. This stub only gives a plain Postgres enough of the
-- same shape for sql/01-profiles.sql to be tested: the three API roles, auth.users, and
-- auth.uid() / auth.jwt() reading the `request.jwt.claims` setting that PostgREST sets per request.
-- (Modelled on Supabase's documented behaviour; not a copy of their definitions.)

create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema auth;
create table auth.users (
  id                 uuid primary key default gen_random_uuid(),
  email              text,
  email_confirmed_at timestamptz,
  raw_app_meta_data  jsonb not null default '{}',
  raw_user_meta_data jsonb not null default '{}',
  created_at         timestamptz not null default now()
);

create function auth.jwt() returns jsonb language sql stable as
$$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;

create function auth.uid() returns uuid language sql stable as
$$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;

grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.jwt(), auth.uid() to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;

-- What the Supabase docs say new tables in `public` get on existing projects
-- (api/securing-your-api, "Default privileges"): every privilege for all three roles.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
