-- Name types: nicknames and other names that don't replace a subject's name.
--
--   name_types     Name, Nickname… Each has a switch, is_main_name, that
--                  decides how readers see names of that type
--   entity_names   each name gets a type, and can point at the "New name"
--                  fact that recorded it
--   kinds          a new switch, adds_name, marks the "New name" Kind:
--                  saving it also records the name, like Type change
--   fact_issues    flags a "New name" fact whose name is missing or
--                  doesn't match
--   reader_entities  shows the newest main name, not the newest name
--   reader_names   every name a reader has reached, with its type, for
--                  "Also known as"
--
-- Why: readers see the newest name they've reached. Without types, a
-- nickname revealed later would replace a character's real name everywhere.
-- Nothing here is about the books.


-- Name types -------------------------------------------------------------------------

create table public.name_types (
  id uuid primary key default gen_random_uuid(),
  name text not null check (private.normalize_name(name) <> ''),
  description text,
  -- On: a name of this type is the subject's name, and readers see the
  -- newest one they've reached ("Name"). Off: shown as "also known as"
  -- ("Nickname"). The app reads this switch, never the type's name.
  is_main_name boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index name_types_name_key on public.name_types (private.normalize_name(name));
create index name_types_name_trgm_idx
  on public.name_types using gin (private.normalize_name(name) extensions.gin_trgm_ops);

select private.track_changes('public.name_types');
select private.allow_admins('public.name_types');

insert into public.name_types (name, is_main_name) values
  ('Name', true),
  ('Nickname', false);


-- Each name's type, and the fact that recorded it ---------------------------------------

alter table public.entity_names
  -- "restrict": a name type in use can't be deleted.
  add column name_type_id uuid references public.name_types (id) on delete restrict,
  -- The "New name" fact that recorded this name, if any. Deleting that
  -- fact removes the name with it, so the two can't disagree. Empty for
  -- names added when the subject was created.
  add column fact_id uuid unique references public.facts (id) on delete cascade;

-- Names that already exist are main names.
update public.entity_names
set name_type_id = (select id from public.name_types where name = 'Name')
where name_type_id is null;

-- From now on, every name has a type.
alter table public.entity_names alter column name_type_id set not null;

-- The unique rule on fact_id covers lookups by fact. This covers lookups by type.
create index entity_names_name_type_idx on public.entity_names (name_type_id);


-- The "New name" Kind -------------------------------------------------------------------

alter table public.kinds
  -- Marks the Kind that also records a name when saved ("New name"). The
  -- app finds it by this switch, never by its name.
  add column adds_name boolean not null default false,
  -- One Kind can't do both jobs.
  add constraint kinds_one_job check (not (adds_name and changes_entity_type));

-- Only one Kind can be the "New name" Kind.
create unique index kinds_one_adds_name_key on public.kinds (adds_name) where adds_name;

insert into public.kinds (name, description, adds_name) values
  ('New name', 'A new name, nickname, or other name is revealed. Also records the name', true);


-- Facts that need attention: two new codes -------------------------------------------

-- name_not_recorded: a "New name" fact with no name linked to it.
-- name_mismatch: the linked name belongs to another entity or chapter.
-- Otherwise the same as migration 6's version.
create or replace view public.fact_issues
with (security_invoker = true)
as
with newest_type as (
  -- Each entity's newest type, by story position.
  select distinct on (r.entity_id) r.entity_id, r.entity_type_id
  from public.entity_type_reveals r
  join public.chapter_positions p on p.chapter_id = r.revealed_at_chapter_id
  order by r.entity_id, p.position desc
),
fact as (
  select
    f.*,
    k.value_type, k.value_required, k.needs_related_entity, k.needs_relationship_type,
    k.changes_entity_type, k.text_template, k.adds_name,
    p.series_id as chapter_series_id,
    p.position
  from public.facts f
  join public.kinds k on k.id = f.kind_id
  join public.chapter_positions p on p.chapter_id = f.revealed_at_chapter_id
)
select f.id as fact_id, issue.code as issue
from fact f
cross join lateral (
  select 'value_missing' as code
  where f.value_required and f.value_number is null and f.value_text is null
  union all
  select 'value_not_expected'
  where f.value_type = 'none' and (f.value_number is not null or f.value_text is not null)
  union all
  select 'value_wrong_type'
  where (f.value_type = 'number' and f.value_text is not null)
     or (f.value_type = 'text' and f.value_number is not null)
  union all
  select 'about_missing'
  where f.needs_related_entity and f.related_entity_id is null
  union all
  select 'about_not_expected'
  where not f.needs_related_entity and f.related_entity_id is not null
  union all
  select 'about_type_not_allowed'
  where f.related_entity_id is not null
    and exists (select 1 from public.kind_related_entity_types a where a.kind_id = f.kind_id)
    and not exists (
      select 1
      from newest_type t
      join public.kind_related_entity_types a
        on a.kind_id = f.kind_id and a.entity_type_id = t.entity_type_id
      where t.entity_id = f.related_entity_id
    )
  union all
  select 'relationship_missing'
  where f.needs_relationship_type and f.relationship_type_id is null
  union all
  select 'relationship_not_expected'
  where not f.needs_relationship_type and f.relationship_type_id is not null
  union all
  select 'kind_not_for_type'
  where exists (select 1 from public.kind_entity_types s where s.kind_id = f.kind_id)
    and not exists (
      select 1
      from newest_type t
      join public.kind_entity_types s
        on s.kind_id = f.kind_id and s.entity_type_id = t.entity_type_id
      where t.entity_id = f.entity_id
    )
  union all
  select 'type_change_not_recorded'
  where f.changes_entity_type
    and not exists (select 1 from public.entity_type_reveals r where r.fact_id = f.id)
  union all
  select 'type_reveal_mismatch'
  where exists (
    select 1 from public.entity_type_reveals r
    where r.fact_id = f.id
      and (r.entity_id <> f.entity_id or r.revealed_at_chapter_id <> f.revealed_at_chapter_id)
  )
  union all
  select 'name_not_recorded'
  where f.adds_name
    and not exists (select 1 from public.entity_names n where n.fact_id = f.id)
  union all
  select 'name_mismatch'
  where exists (
    select 1 from public.entity_names n
    where n.fact_id = f.id
      and (n.entity_id <> f.entity_id or n.revealed_at_chapter_id <> f.revealed_at_chapter_id)
  )
  union all
  select 'supersedes_later_fact'
  where exists (
    select 1
    from public.facts older
    join public.chapter_positions op on op.chapter_id = older.revealed_at_chapter_id
    where older.id = f.supersedes_fact_id
      and (op.position, older.sequence) > (f.position, f.sequence)
  )
  union all
  select 'text_missing'
  where f.body is null and f.text_template is null
  union all
  select 'wrong_series'
  where exists (
    select 1 from public.entities e
    where e.id in (f.entity_id, f.related_entity_id) and e.series_id <> f.chapter_series_id
  )
) as issue;


-- Readers: the main name first ---------------------------------------------------------

-- Same as migration 7's version, except for which name is shown: the
-- newest main name the reader has reached. If they haven't reached a main
-- name yet, the newest name of any type (a subject first met by its
-- nickname is shown by it). Same columns, so it's replaced in place.
create or replace function public.reader_entities(at_chapter uuid, side_books_read uuid[] default '{}')
returns table (
  entity_id uuid,
  name text,
  entity_type_id uuid,
  entity_type_name text,
  entity_subtype_id uuid,
  entity_subtype_name text
)
language sql
stable
security definer
set search_path = ''
as $$
  with reached as (select * from private.reader_chapters(at_chapter, side_books_read))
  select
    v.entity_id,
    (
      select n.name
      from public.entity_names n
      join reached r on r.chapter_id = n.revealed_at_chapter_id
      join public.name_types nt on nt.id = n.name_type_id
      where n.entity_id = v.entity_id
      order by nt.is_main_name desc, r.chapter_position desc, n.created_at desc, n.id desc
      limit 1
    ),
    t.entity_type_id,
    t.entity_type_name,
    t.entity_subtype_id,
    t.entity_subtype_name
  from private.reader_entity_ids(at_chapter, side_books_read) v
  left join lateral (
    select
      tr.entity_type_id,
      et.name as entity_type_name,
      tr.entity_subtype_id,
      st.name as entity_subtype_name
    from public.entity_type_reveals tr
    join reached r on r.chapter_id = tr.revealed_at_chapter_id
    join public.entity_types et on et.id = tr.entity_type_id
    -- "left join": a reveal with no sub-type still counts.
    left join public.entity_subtypes st on st.id = tr.entity_subtype_id
    where tr.entity_id = v.entity_id
    order by r.chapter_position desc
    limit 1
  ) t on true;
$$;

revoke all on function public.reader_entities(uuid, uuid[]) from public, anon, authenticated;


-- Readers: every name they've reached ------------------------------------------------------

-- Each visible entity's names that the reader has reached, oldest first,
-- with their type: what an "Also known as" list is built from. Only names
-- at or before the reader's position, from books they count (rule 1), and
-- only for entities they can see (rule 2). The name reader_entities shows
-- is in this list too; the app leaves it out of "Also known as".
create function public.reader_names(at_chapter uuid, side_books_read uuid[] default '{}')
returns table (
  entity_id uuid,
  name text,
  name_type_name text,
  is_main_name boolean,
  chapter_id uuid,
  chapter_position integer
)
language sql
stable
security definer
set search_path = ''
as $$
  with reached as (select * from private.reader_chapters(at_chapter, side_books_read))
  select n.entity_id, n.name, nt.name, nt.is_main_name, r.chapter_id, r.chapter_position
  from public.entity_names n
  join reached r on r.chapter_id = n.revealed_at_chapter_id
  join public.name_types nt on nt.id = n.name_type_id
  where n.entity_id in (select v.entity_id from private.reader_entity_ids(at_chapter, side_books_read) v)
  order by n.entity_id, r.chapter_position, n.created_at, n.id;
$$;

-- Closed until the reader phase, like the other reader functions.
revoke all on function public.reader_names(uuid, uuid[]) from public, anon, authenticated;
