-- Phase 1, migration 1: foundations that every later table relies on.
--
-- 1. Fuzzy text matching (pg_trgm), used later for duplicate warnings.
-- 2. A trigger that keeps updated_at current.
-- 3. The audit_log table: a history of every change, so changes can be
--    seen and undone.
-- 4. track_changes(): one line in a later migration switches on 2 and 3
--    for a table.
--
-- This migration creates no content tables. Later migrations call
-- private.track_changes('public.<table>') for each one they create.


-- 1. Fuzzy matching ---------------------------------------------------------

-- pg_trgm compares text by its three-letter chunks, so "Test Charcter" can be
-- matched to "Test Character". Supabase keeps extensions in their own schema
-- named "extensions". Later indexes refer to it as extensions.gin_trgm_ops.
create extension if not exists pg_trgm with schema extensions;


-- 2. Keeping updated_at current ---------------------------------------------

-- Postgres doesn't change updated_at by itself. This runs just before a row
-- is saved and stamps the current time onto it. A save that changes nothing
-- leaves the time alone (and so isn't recorded in the history either).
create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new is distinct from old then
    new.updated_at = now();
  end if;
  return new;
end;
$$;


-- 3. History ----------------------------------------------------------------

create table public.audit_log (
  -- A counting number (1, 2, 3…), not a random UUID like the content tables.
  -- It records the exact order of changes: every change in one transaction
  -- gets the same created_at, so undo uses id to reverse steps last-to-first.
  -- (Content tables use UUIDs because the app creates their IDs before
  -- saving; history rows are only ever created here, by the trigger.)
  id bigint generated always as identity primary key,
  -- Which table the change happened in, such as 'facts'.
  table_name text not null,
  -- The id of the row that changed. Empty only for a table without an id column.
  row_id uuid,
  operation text not null check (operation in ('INSERT', 'UPDATE', 'DELETE')),
  -- The whole row as it was before the change. This is what an undo restores.
  -- Empty for a new row (INSERT): there was nothing before it, and undoing
  -- it just removes the row by its id.
  old_row jsonb,
  -- Every row changed by one action (one save, one merge, one rename) shares
  -- this ID, so the whole action can be undone together.
  change_group_id uuid not null,
  -- Who made the change. Empty when the change came from the Supabase SQL
  -- editor rather than the app.
  changed_by uuid,
  created_at timestamptz not null default now()
  -- No updated_at: history rows are never edited.
);

comment on table public.audit_log is
  'History of every new row, update and delete in the content tables. Written only by triggers.';

-- Look up "the history of this row" and "everything in this action" quickly.
create index audit_log_table_row_idx on public.audit_log (table_name, row_id);
create index audit_log_change_group_idx on public.audit_log (change_group_id);

alter table public.audit_log enable row level security;

-- Signed-in users may read (the rule below narrows it to admins). Nobody can
-- add, change or delete history through the API, so there are no insert,
-- update or delete permissions at all. Logged-out visitors get nothing.
revoke all on table public.audit_log from anon, authenticated;
grant select on table public.audit_log to authenticated;

create policy "Admins can read the history"
  on public.audit_log
  for select
  to authenticated
  using ((select private.is_admin()));

-- Runs after a row is added, updated or deleted, and writes it to audit_log:
--   - new row: just its id (old_row stays empty)
--   - update or delete: a copy of the row as it was before
--
-- Undoing an action means walking its rows from the highest id to the lowest:
-- remove rows it added, restore rows it changed, put back rows it deleted.
--
-- Grouping: the first change in a transaction (one request from the app, or
-- one database function) creates a group ID and remembers it until that
-- transaction ends. Every later change in the same transaction reuses it.
-- A database function can also set app.change_group_id itself beforehand.
--
-- "security definer" lets it write to audit_log, which the signed-in user
-- can't do directly.
create function private.audit_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  group_id uuid := nullif(current_setting('app.change_group_id', true), '')::uuid;
begin
  if group_id is null then
    group_id := gen_random_uuid();
    -- "true" = forget it when this transaction ends.
    perform set_config('app.change_group_id', group_id::text, true);
  end if;

  if tg_op = 'INSERT' then
    insert into public.audit_log (table_name, row_id, operation, old_row, change_group_id, changed_by)
    values (tg_table_name, (to_jsonb(new) ->> 'id')::uuid, tg_op, null, group_id, auth.uid());
  else
    insert into public.audit_log (table_name, row_id, operation, old_row, change_group_id, changed_by)
    values (tg_table_name, (to_jsonb(old) ->> 'id')::uuid, tg_op, to_jsonb(old), group_id, auth.uid());
  end if;

  return null; -- The return value of an "after" trigger is ignored.
end;
$$;


-- 4. Switching it on for a table --------------------------------------------

-- private.track_changes('public.facts') adds both triggers to a table:
--   - before an update: stamp updated_at
--   - after a new row, update or delete: record it in audit_log
--     (an update that changes nothing is skipped)
-- The table must have an id column and an updated_at column.
create function private.track_changes(target regclass)
returns void
language plpgsql
set search_path = ''
as $$
begin
  execute format(
    'create trigger set_updated_at before update on %s
       for each row execute function private.set_updated_at()',
    target
  );
  execute format(
    'create trigger audit_insert after insert on %s
       for each row execute function private.audit_row()',
    target
  );
  execute format(
    'create trigger audit_update after update on %s
       for each row when (old.* is distinct from new.*)
       execute function private.audit_row()',
    target
  );
  execute format(
    'create trigger audit_delete after delete on %s
       for each row execute function private.audit_row()',
    target
  );
end;
$$;

-- These functions run only as triggers or from migrations. Nobody calls them
-- over the API.
revoke all on function private.set_updated_at() from public, anon, authenticated;
revoke all on function private.audit_row() from public, anon, authenticated;
revoke all on function private.track_changes(regclass) from public, anon, authenticated;
