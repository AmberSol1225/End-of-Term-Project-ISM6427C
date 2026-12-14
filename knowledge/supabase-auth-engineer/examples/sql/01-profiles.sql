-- public.profiles: one row per Supabase Auth user, holding the app role.
-- Run this in the Supabase SQL editor (as the project owner). It is also what example 03 tests.
--
-- Rules it enforces:
--   * a user can READ their own row and nothing else;
--   * nobody can INSERT, UPDATE or DELETE through the Data API (publishable key), so no user can
--     ever change a role; the new-user trigger is the only writer, and it always writes 'user';
--   * roles change only when the project owner runs SQL here (see the end of this file);
--   * a trigger rejects role changes by the API roles even if someone later adds a grant or policy
--     by mistake (defence in depth).

create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  role       text not null default 'user',
  created_at timestamptz not null default now(),
  constraint profiles_role_check check (role in ('user', 'admin', 'super_admin'))
);
comment on table public.profiles is 'App role per user. Written only by the new-user trigger and by the project owner in the SQL editor.';

alter table public.profiles enable row level security;

-- New tables in public start with every privilege for the API roles on existing projects
-- (docs: api/securing-your-api "Default privileges"), so take everything back, then grant SELECT only.
revoke all on table public.profiles from anon, authenticated, service_role;
grant select on table public.profiles to authenticated;

create policy "profiles: read own row"
  on public.profiles for select to authenticated
  using ((select auth.uid()) = id);
-- No insert, update or delete policy exists on purpose.

-- Create the profile when a user signs up. The role is the literal 'user': it is never read
-- from raw_user_meta_data / raw_app_meta_data, which a sign-up request can influence.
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

-- ---------------------------------------------------------------------------------------
-- Existing users from before this file ran (safe to repeat):
--   insert into public.profiles (id) select id from auth.users on conflict (id) do nothing;
--
-- Make a person super_admin (project owner only, in the SQL editor). Use the id, not the email,
-- and check the email is confirmed first:
--   select u.id, u.email, u.email_confirmed_at, p.role
--     from auth.users u join public.profiles p on p.id = u.id order by u.created_at;
--   update public.profiles set role = 'super_admin' where id = '00000000-0000-0000-0000-000000000000';
--
-- Demote (takes effect on the person's next request, because functions read the role every time):
--   update public.profiles set role = 'user' where id = '00000000-0000-0000-0000-000000000000';
