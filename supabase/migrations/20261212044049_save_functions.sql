-- Phase 3b: what the entry form needs to save.
--
--   author_settings   remembers the book and chapter Justin is on, so phone
--                     and desktop agree
--   save functions    one per thing the form saves: a fact, a subject, a
--                     chapter, a Kind, a tag…
--
-- Why functions, instead of the app writing to the tables directly:
--   - One save can touch several tables (a "New name" fact is a fact, a
--     name, and its tags). Inside a function, either all of it is saved or
--     none of it, and the history groups it as one action.
--   - The app's save queue retries when the signal drops, sometimes after
--     the first try did get through. Every function here can safely run
--     twice: the second time changes nothing.
--
-- They all follow the same pattern:
--   - Inputs start with p_, so they can't be confused with column names.
--   - p_id is the ID the app made up for the new row before saving.
--   - They return the ID of the row that now holds what was saved. That's
--     p_id, unless the other device already added the same thing (a tag with
--     that name, say). Then it's the existing row's ID, and the app switches
--     to it. Empty means it wasn't done.
--
-- None of them is "security definer", so they run with the access of
-- whoever calls them, and Row Level Security still lets only admins write.


-- Where Justin is ---------------------------------------------------------------------

create table public.author_settings (
  -- One row per author. If the admin row goes, so does this.
  user_id uuid primary key references public.admins (user_id) on delete cascade,
  -- Removing the chapter empties this; the app then picks another.
  current_chapter_id uuid references public.chapters (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.author_settings is
  'Each author''s current chapter in the entry form. Not recorded in audit_log: it isn''t content.';

-- Only the updated_at trigger, not private.track_changes(). Recording every
-- chapter change would bury the real edits in the history.
create trigger set_updated_at before update on public.author_settings
  for each row execute function private.set_updated_at();

alter table public.author_settings enable row level security;
revoke all on table public.author_settings from anon, authenticated;
grant select, insert, update on table public.author_settings to authenticated;

create policy "Admins can manage their own settings"
  on public.author_settings for all to authenticated
  using (user_id = (select auth.uid()) and (select private.is_admin()))
  with check (user_id = (select auth.uid()) and (select private.is_admin()));

create function public.set_current_chapter(p_id uuid)
returns uuid
language sql
set search_path = ''
as $$
  insert into public.author_settings (user_id, current_chapter_id)
  values (auth.uid(), p_id)
  -- "excluded" is the row that was about to be added.
  on conflict (user_id) do update set current_chapter_id = excluded.current_chapter_id;
  select p_id;
$$;


-- Chapters ----------------------------------------------------------------------------

-- Adds a chapter at the end of a book. If the book already has one with that
-- label (added from the other device), returns that one instead.
create function public.add_chapter(p_id uuid, p_book_id uuid, p_label text)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  existing uuid;
begin
  -- Lock the book until this is done, so two devices adding a chapter at
  -- the same moment take turns instead of both taking the same place.
  perform 1 from public.books b where b.id = p_book_id for no key update;

  select c.id into existing
  from public.chapters c
  where c.id = p_id
    or (c.book_id = p_book_id and lower(btrim(c.label)) = lower(btrim(p_label)))
  order by (c.id = p_id) desc
  limit 1;
  if existing is not null then
    return existing;
  end if;

  insert into public.chapters (id, book_id, sort_order, label)
  values (
    p_id,
    p_book_id,
    (select coalesce(max(c.sort_order), 0) + 1 from public.chapters c where c.book_id = p_book_id),
    btrim(p_label)
  );
  return p_id;
end;
$$;

-- Removes a chapter nothing points at. If something does (logged from the
-- other device), the chapter stays and the answer is empty.
create function public.remove_chapter(p_id uuid)
returns uuid
language plpgsql
set search_path = ''
as $$
begin
  delete from public.chapters c where c.id = p_id;
  return p_id;
exception
  when foreign_key_violation or restrict_violation then
    return null;
end;
$$;


-- Taxonomy terms added from the forms ---------------------------------------------------

-- All four work the same way. "on conflict do nothing" skips the insert when
-- the name (or the ID, on a retry) is already there; the select then finds
-- whichever row it is.

create function public.add_tag(p_id uuid, p_name text)
returns uuid
language sql
set search_path = ''
as $$
  insert into public.tags (id, name) values (p_id, btrim(p_name)) on conflict do nothing;
  select t.id from public.tags t
  where t.id = p_id or private.normalize_name(t.name) = private.normalize_name(p_name)
  order by (t.id = p_id) desc limit 1;
$$;

create function public.add_entity_type(p_id uuid, p_name text)
returns uuid
language sql
set search_path = ''
as $$
  insert into public.entity_types (id, name) values (p_id, btrim(p_name)) on conflict do nothing;
  select t.id from public.entity_types t
  where t.id = p_id or private.normalize_name(t.name) = private.normalize_name(p_name)
  order by (t.id = p_id) desc limit 1;
$$;

create function public.add_entity_subtype(p_id uuid, p_entity_type_id uuid, p_name text)
returns uuid
language sql
set search_path = ''
as $$
  insert into public.entity_subtypes (id, entity_type_id, name)
  values (p_id, p_entity_type_id, btrim(p_name)) on conflict do nothing;
  select s.id from public.entity_subtypes s
  where s.id = p_id
    or (s.entity_type_id = p_entity_type_id
        and private.normalize_name(s.name) = private.normalize_name(p_name))
  order by (s.id = p_id) desc limit 1;
$$;

-- A new name type isn't a main name, so readers see it as "also known as".
create function public.add_name_type(p_id uuid, p_name text)
returns uuid
language sql
set search_path = ''
as $$
  insert into public.name_types (id, name) values (p_id, btrim(p_name)) on conflict do nothing;
  select n.id from public.name_types n
  where n.id = p_id or private.normalize_name(n.name) = private.normalize_name(p_name)
  order by (n.id = p_id) desc limit 1;
$$;


-- Kinds -------------------------------------------------------------------------------

-- Turns a Kind on or off for one subject type ("Edit list" in the Kind picker).
-- No rows for a Kind means every type, so:
--   - turning the first type off lists all the others
--   - turning the last missing type on goes back to no rows
--   - the only type left can't be turned off (no rows would turn it on
--     everywhere instead); the answer is then empty
create function public.set_kind_for_type(p_id uuid, p_entity_type_id uuid, p_on boolean)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  listed integer;
begin
  select count(*) into listed from public.kind_entity_types k where k.kind_id = p_id;

  if p_on then
    if listed > 0 then
      insert into public.kind_entity_types (kind_id, entity_type_id)
      values (p_id, p_entity_type_id) on conflict do nothing;
      if not exists (
        select 1 from public.entity_types t
        where not exists (
          select 1 from public.kind_entity_types k
          where k.kind_id = p_id and k.entity_type_id = t.id
        )
      ) then
        delete from public.kind_entity_types k where k.kind_id = p_id;
      end if;
    end if;
  elsif listed = 0 then
    insert into public.kind_entity_types (kind_id, entity_type_id)
    select p_id, t.id from public.entity_types t where t.id <> p_entity_type_id;
  else
    if not exists (
      select 1 from public.kind_entity_types k
      where k.kind_id = p_id and k.entity_type_id <> p_entity_type_id
    ) then
      return null;
    end if;
    delete from public.kind_entity_types k
    where k.kind_id = p_id and k.entity_type_id = p_entity_type_id;
  end if;
  return p_id;
end;
$$;

-- Adds a Kind, offered for one subject type to start with. If there's
-- already a Kind with that name, it's made available for the type instead.
create function public.add_kind(
  p_id uuid,
  p_name text,
  p_value_type text,
  p_needs_related_entity boolean,
  p_entity_type_id uuid
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  existing uuid;
begin
  insert into public.kinds (id, name, value_type, needs_related_entity)
  values (p_id, btrim(p_name), p_value_type, p_needs_related_entity)
  on conflict do nothing;
  -- "found" is true when the insert added a row.
  if found then
    insert into public.kind_entity_types (kind_id, entity_type_id)
    values (p_id, p_entity_type_id);
    return p_id;
  end if;

  select k.id into existing
  from public.kinds k
  where k.id = p_id or private.normalize_name(k.name) = private.normalize_name(p_name)
  order by (k.id = p_id) desc
  limit 1;
  if existing <> p_id then
    perform public.set_kind_for_type(existing, p_entity_type_id, true);
  end if;
  return existing;
end;
$$;


-- Subjects ----------------------------------------------------------------------------

-- Adds a subject with its first name and type, both revealed at p_chapter_id.
-- The name is a main name, and the one Justin sees in the authoring tool.
-- The series comes from the chapter's book.
create function public.save_entity(
  p_id uuid,
  p_name text,
  p_entity_type_id uuid,
  p_chapter_id uuid,
  p_entity_subtype_id uuid default null,
  p_internal_name text default null,
  p_notes text default null
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  found_series uuid;
begin
  -- A retry of a save that did get through.
  if exists (select 1 from public.entities e where e.id = p_id) then
    return p_id;
  end if;

  select b.series_id into found_series
  from public.chapters c join public.books b on b.id = c.book_id
  where c.id = p_chapter_id;
  if found_series is null then
    raise exception 'Its chapter no longer exists' using errcode = 'foreign_key_violation';
  end if;

  insert into public.entities (id, series_id, internal_name, notes)
  values (p_id, found_series, p_internal_name, p_notes);

  insert into public.entity_names
    (entity_id, name, revealed_at_chapter_id, is_display_name, name_type_id)
  values (
    p_id, btrim(p_name), p_chapter_id, true,
    -- The oldest main name type, in case another is ever added.
    (select n.id from public.name_types n where n.is_main_name order by n.created_at, n.id limit 1)
  );

  insert into public.entity_type_reveals
    (entity_id, entity_type_id, entity_subtype_id, revealed_at_chapter_id)
  values (p_id, p_entity_type_id, p_entity_subtype_id, p_chapter_id);

  return p_id;
end;
$$;


-- Facts -------------------------------------------------------------------------------

-- Saves a fact, its tags, and, for the two Kinds that record something
-- extra, the new type ("Subject type change") or the new name ("New name").
-- The fact goes to the end of its chapter.
create function public.save_fact(
  p_id uuid,
  p_entity_id uuid,
  p_kind_id uuid,
  p_chapter_id uuid,
  p_related_entity_id uuid default null,
  p_relationship_type_id uuid default null,
  p_body text default null,
  p_value_number numeric default null,
  p_value_text text default null,
  p_quantity integer default null,
  p_parent_fact_id uuid default null,
  p_tag_ids uuid[] default '{}',
  p_new_type_id uuid default null,
  p_new_subtype_id uuid default null,
  p_new_name text default null,
  p_new_name_type_id uuid default null
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  saved record;
begin
  -- Lock the chapter until this is done, so two devices saving at the same
  -- moment take turns and get different places in the list.
  perform 1 from public.chapters c where c.id = p_chapter_id for no key update;

  -- A retry of a save that did get through.
  if exists (select 1 from public.facts f where f.id = p_id) then
    return p_id;
  end if;

  insert into public.facts (
    id, entity_id, kind_id, related_entity_id, relationship_type_id, body,
    value_number, value_text, quantity, revealed_at_chapter_id, parent_fact_id
  )
  values (
    p_id, p_entity_id, p_kind_id, p_related_entity_id, p_relationship_type_id, p_body,
    p_value_number, p_value_text, p_quantity, p_chapter_id, p_parent_fact_id
  )
  -- Read these back: a trigger may have followed a merge to another entity,
  -- or moved a grouped fact to its lead's chapter.
  returning entity_id, revealed_at_chapter_id into saved;

  insert into public.fact_tags (fact_id, tag_id)
  select distinct p_id, tag from unnest(p_tag_ids) as tag;

  if p_new_type_id is not null then
    insert into public.entity_type_reveals
      (entity_id, entity_type_id, entity_subtype_id, revealed_at_chapter_id, fact_id)
    values (saved.entity_id, p_new_type_id, p_new_subtype_id, saved.revealed_at_chapter_id, p_id)
    -- A subject has one type per chapter. If this chapter already set one
    -- (the subject first appeared in it), the newer one takes its place.
    on conflict (entity_id, revealed_at_chapter_id) do update
      set entity_type_id = excluded.entity_type_id,
          entity_subtype_id = excluded.entity_subtype_id,
          fact_id = excluded.fact_id;
  end if;

  if p_new_name is not null then
    insert into public.entity_names
      (entity_id, name, revealed_at_chapter_id, name_type_id, fact_id)
    values (saved.entity_id, btrim(p_new_name), saved.revealed_at_chapter_id, p_new_name_type_id, p_id);
  end if;

  return p_id;
end;
$$;


-- Who can call them ---------------------------------------------------------------------

-- New functions are callable by everyone until that's taken away. Signed-in
-- users may call these; Row Level Security then stops anyone but an admin.
do $$
declare
  fn regprocedure;
begin
  for fn in
    select p.oid::regprocedure
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in (
        'set_current_chapter', 'add_chapter', 'remove_chapter', 'add_tag', 'add_entity_type',
        'add_entity_subtype', 'add_name_type', 'set_kind_for_type', 'add_kind', 'save_entity',
        'save_fact'
      )
  loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end;
$$;
