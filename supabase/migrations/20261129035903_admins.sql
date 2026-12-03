-- Phase 0: who is allowed to write.
--
-- Every content table's Row Level Security rules will ask one question:
-- "is the signed-in user in the admins table?" Keeping that answer in a table
-- (instead of typing Justin's user ID into every rule) means access can be
-- changed in one place.

-- A schema the website's API can't reach. Helper functions live here so
-- nobody can call them directly over the internet.
create schema if not exists private;

create table public.admins (
  -- The Supabase Auth account. If that account is deleted, its admin row goes too.
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

comment on table public.admins is
  'Accounts allowed to write content. Rows are added by hand in the SQL editor, never through the app.';

alter table public.admins enable row level security;

-- Table-level permission: signed-in users may read (RLS below then narrows it
-- to their own row). Logged-out visitors get no access at all.
revoke all on table public.admins from anon, authenticated;
grant select on table public.admins to authenticated;

-- A signed-in user can see only their own admin row ("am I an admin?").
-- There are no insert/update/delete rules, so nobody can change this table
-- through the API. Changes happen in the Supabase SQL editor.
create policy "Users can see their own admin row"
  on public.admins
  for select
  to authenticated
  using (user_id = (select auth.uid()));

-- True when the current user is an admin. Content tables' write rules call this.
-- "security definer" lets it read the admins table no matter who is asking;
-- "search_path = ''" is a standard safety setting for that kind of function.
create function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.admins where user_id = (select auth.uid())
  );
$$;

-- Signed-in users need permission to use the schema and run the check
-- (RLS rules run as the user making the request). Logged-out visitors get nothing.
grant usage on schema private to authenticated;
revoke all on function private.is_admin() from public, anon;
grant execute on function private.is_admin() to authenticated;
