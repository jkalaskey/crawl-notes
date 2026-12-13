-- Phase 4: what the cleanup screens need to change what's already saved.
--
--   update_fact     saves changes to a fact, with its tags and the name or
--                   type it recorded
--   delete_fact     deletes a fact, with the name or type it recorded
--   update_entity   changes a subject's first name, first type, where it
--                   first appears, and its private label and notes
--   delete_entity   deletes a subject no fact points at
--
-- They follow the pattern in save_functions: inputs start with p_, all or
-- nothing is saved, the history groups it as one action, running one twice
-- is harmless, and Row Level Security still lets only admins write.
--
-- An edit of something that's gone (deleted on the other device) is refused
-- with a message instead of skipped, so what Justin typed stays listed in the
-- app until he decides what to do with it. "raise exception" does that: it
-- stops the function, undoes anything it did, and sends the message back.
--
-- No tables change here, and no rows are touched.


-- Names get an ID the app knows ---------------------------------------------------------

-- Editing a subject has to say which name is which. The app knows the IDs of
-- names it has loaded, but not of one saved a moment ago, whose ID used to be
-- made up here. Now a subject's first name uses the subject's own ID, and a
-- name recorded by a fact uses the fact's ID. (IDs only have to be unique
-- within a table.) Names saved before this keep the IDs they have.
--
-- Both functions below are otherwise the same as in save_functions.

create or replace function public.save_entity(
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
    (id, entity_id, name, revealed_at_chapter_id, is_display_name, name_type_id)
  values (
    p_id, p_id, btrim(p_name), p_chapter_id, true,
    -- The oldest main name type, in case another is ever added.
    (select n.id from public.name_types n where n.is_main_name order by n.created_at, n.id limit 1)
  );

  insert into public.entity_type_reveals
    (entity_id, entity_type_id, entity_subtype_id, revealed_at_chapter_id)
  values (p_id, p_entity_type_id, p_entity_subtype_id, p_chapter_id);

  return p_id;
end;
$$;

create or replace function public.save_fact(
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
      (id, entity_id, name, revealed_at_chapter_id, name_type_id, fact_id)
    values (
      p_id, saved.entity_id, btrim(p_new_name), saved.revealed_at_chapter_id,
      p_new_name_type_id, p_id
    );
  end if;

  return p_id;
end;
$$;


-- Moving a group keeps its order ----------------------------------------------------------

-- When a lead fact moves to another chapter, its grouped facts follow. They
-- used to be moved all at once, in whatever order Postgres had them stored,
-- so "gains X" and "loses X" could swap places. Now they go one at a time, in
-- the order they were in.
create or replace function private.move_grouped_facts()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  grouped record;
begin
  if new.revealed_at_chapter_id is distinct from old.revealed_at_chapter_id then
    for grouped in
      select f.id from public.facts f where f.parent_fact_id = new.id order by f.sequence
    loop
      update public.facts
      set revealed_at_chapter_id = new.revealed_at_chapter_id
      where id = grouped.id;
    end loop;
  end if;
  return null;
end;
$$;


-- A subject is never left without a type --------------------------------------------------

-- Lets go of the type a "Subject type change" fact recorded, when the fact is
-- deleted or stops being about that. The type goes too, with one exception.
-- A type change logged in the chapter where the subject first appears takes
-- the place of its first type (see save_fact), so removing it could leave the
-- subject with no type at that point. In that case the type stays, as the
-- subject's first type, and Justin can correct it with Edit on the subject.
create function private.release_type_reveal(p_fact_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  update public.entity_type_reveals r
  set fact_id = null
  where r.fact_id = p_fact_id
    -- No first type of its own…
    and not exists (
      select 1 from public.entity_type_reveals other
      where other.entity_id = r.entity_id and other.fact_id is null
    )
    -- …and nothing that says what it was before this.
    and not exists (
      select 1
      from public.entity_type_reveals other
      join public.chapter_positions op on op.chapter_id = other.revealed_at_chapter_id
      join public.chapter_positions rp on rp.chapter_id = r.revealed_at_chapter_id
      where other.entity_id = r.entity_id and op.position < rp.position
    );

  delete from public.entity_type_reveals r where r.fact_id = p_fact_id;
end;
$$;

-- Called by the functions below, which run with the caller's access.
revoke all on function private.release_type_reveal(uuid) from public, anon;
grant execute on function private.release_type_reveal(uuid) to authenticated;


-- Facts -------------------------------------------------------------------------------

-- Saves changes to a fact. It takes everything the form shows, not only what
-- changed: an input left out means "empty". In another chapter, the fact goes
-- to the end, and any facts grouped under it follow (the triggers do both).
create function public.update_fact(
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
  -- The older fact this one replaces inside the story (a retcon).
  p_supersedes_fact_id uuid default null,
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
  -- Take turns with other saves to the same chapter (see save_fact).
  perform 1 from public.chapters c where c.id = p_chapter_id for no key update;

  update public.facts f
  set entity_id = p_entity_id,
      kind_id = p_kind_id,
      related_entity_id = p_related_entity_id,
      relationship_type_id = p_relationship_type_id,
      body = p_body,
      value_number = p_value_number,
      value_text = p_value_text,
      quantity = p_quantity,
      parent_fact_id = p_parent_fact_id,
      supersedes_fact_id = p_supersedes_fact_id,
      revealed_at_chapter_id = p_chapter_id
  where f.id = p_id
  returning f.entity_id, f.revealed_at_chapter_id into saved;
  if not found then
    raise exception 'This fact was deleted on another device.';
  end if;

  delete from public.fact_tags t where t.fact_id = p_id and t.tag_id <> all (p_tag_ids);
  insert into public.fact_tags (fact_id, tag_id)
  select distinct p_id, tag from unnest(p_tag_ids) as tag
  on conflict do nothing;

  -- The name it recorded, if its Kind still records one.
  if p_new_name is null then
    delete from public.entity_names n where n.fact_id = p_id;
  else
    update public.entity_names n
    set name = btrim(p_new_name),
        name_type_id = p_new_name_type_id,
        revealed_at_chapter_id = saved.revealed_at_chapter_id,
        entity_id = saved.entity_id,
        -- Given to another subject, it doesn't replace the name shown there.
        is_display_name = n.is_display_name and n.entity_id = saved.entity_id
    where n.fact_id = p_id;
    if not found then
      insert into public.entity_names
        (id, entity_id, name, revealed_at_chapter_id, name_type_id, fact_id)
      values (
        p_id, saved.entity_id, btrim(p_new_name), saved.revealed_at_chapter_id,
        p_new_name_type_id, p_id
      );
    end if;
  end if;

  -- The type it recorded, the same way.
  if p_new_type_id is null then
    perform private.release_type_reveal(p_id);
  else
    update public.entity_type_reveals r
    set entity_type_id = p_new_type_id, entity_subtype_id = p_new_subtype_id
    where r.fact_id = p_id
      and r.entity_id = saved.entity_id
      and r.revealed_at_chapter_id = saved.revealed_at_chapter_id;
    if not found then
      -- It's on another subject or chapter now, or it's new.
      perform private.release_type_reveal(p_id);
      insert into public.entity_type_reveals
        (entity_id, entity_type_id, entity_subtype_id, revealed_at_chapter_id, fact_id)
      values (saved.entity_id, p_new_type_id, p_new_subtype_id, saved.revealed_at_chapter_id, p_id)
      on conflict (entity_id, revealed_at_chapter_id) do update
        set entity_type_id = excluded.entity_type_id,
            entity_subtype_id = excluded.entity_subtype_id,
            fact_id = excluded.fact_id;
    end if;
  end if;

  return p_id;
end;
$$;

-- Deletes a fact, its tag links, and the name or type it recorded. Refused
-- while other facts depend on it. Already gone counts as done.
create function public.delete_fact(p_id uuid)
returns uuid
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.facts f where f.parent_fact_id = p_id) then
    raise exception 'Other facts are grouped under this one.';
  end if;
  if exists (select 1 from public.facts f where f.supersedes_fact_id = p_id) then
    raise exception 'A newer fact replaces this one.';
  end if;

  perform private.release_type_reveal(p_id);
  delete from public.facts f where f.id = p_id; -- the rest goes with it ("on delete cascade")
  return p_id;
end;
$$;


-- Subjects ----------------------------------------------------------------------------

-- Changes a subject itself. Its first name and first type are the ones given
-- when it was added; both move with p_chapter_id, where it first appears.
-- Later names and types came from facts, so editing those facts changes them.
create function public.update_entity(
  p_id uuid,
  p_name_id uuid, -- which of its names is the first one
  p_name text,
  p_display_name_id uuid, -- the name Justin sees in this tool
  p_chapter_id uuid,
  p_entity_type_id uuid default null, -- left out: the first type stays as it is
  p_entity_subtype_id uuid default null,
  p_internal_name text default null,
  p_notes text default null
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  first_type uuid;
begin
  update public.entities e
  set internal_name = p_internal_name, notes = p_notes
  where e.id = p_id and e.merged_into_entity_id is null;
  if not found then
    raise exception 'This subject was deleted or merged on another device.';
  end if;

  update public.entity_names n
  set name = btrim(p_name), revealed_at_chapter_id = p_chapter_id
  where n.id = p_name_id and n.entity_id = p_id;
  if not found then
    raise exception 'This subject’s name was changed on another device.';
  end if;

  -- Only one name can be the one shown, so turn the old one off first. If the
  -- picked name is gone, nothing changes.
  if exists (
    select 1 from public.entity_names n where n.id = p_display_name_id and n.entity_id = p_id
  ) then
    update public.entity_names n set is_display_name = false
    where n.entity_id = p_id and n.is_display_name and n.id <> p_display_name_id;
    update public.entity_names n set is_display_name = true
    where n.id = p_display_name_id;
  end if;

  if p_entity_type_id is not null then
    select r.id into first_type
    from public.entity_type_reveals r
    join public.chapter_positions p on p.chapter_id = r.revealed_at_chapter_id
    where r.entity_id = p_id and r.fact_id is null
    order by p.position
    limit 1;

    if exists (
      select 1 from public.entity_type_reveals r
      where r.entity_id = p_id and r.revealed_at_chapter_id = p_chapter_id and r.id <> first_type
    ) then
      raise exception 'A fact already changes this subject’s type in that chapter.';
    end if;

    update public.entity_type_reveals r
    set entity_type_id = p_entity_type_id,
        entity_subtype_id = p_entity_subtype_id,
        revealed_at_chapter_id = p_chapter_id
    where r.id = first_type;
  end if;

  return p_id;
end;
$$;

-- Deletes a subject added by mistake, with its name and type. Refused while
-- any fact is about it or points at it. Already gone counts as done.
create function public.delete_entity(p_id uuid)
returns uuid
language plpgsql
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.facts f where f.entity_id = p_id or f.related_entity_id = p_id
  ) then
    raise exception 'There are facts that involve this subject.';
  end if;
  if exists (select 1 from public.entities e where e.merged_into_entity_id = p_id) then
    raise exception 'Another subject was merged into this one.';
  end if;

  delete from public.entity_names n where n.entity_id = p_id;
  delete from public.entity_type_reveals r where r.entity_id = p_id;
  delete from public.entities e where e.id = p_id;
  return p_id;
end;
$$;


-- Who can call them ---------------------------------------------------------------------

-- Signed-in users may call these; Row Level Security then stops anyone but an
-- admin. (The two functions replaced above keep the access they had.)
do $$
declare
  fn regprocedure;
begin
  for fn in
    select p.oid::regprocedure
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('update_fact', 'delete_fact', 'update_entity', 'delete_entity')
  loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end;
$$;
