-- Sub-types for entity types, plus changes to the starting list of types.
--
--   entity_subtypes      a finer kind within one type: Character → Earthling,
--                        Item → Consumable, Loot box → Bronze…
--   entity_type_reveals  gains an optional sub-type, so a sub-type is
--                        revealed over time along with the type
--   reader_entities      also returns the newest visible sub-type
--
-- A subject has one type and at most one sub-type at a time. A sub-type is
-- optional, even for types that have some. Changing it later in the story
-- is a new type reveal (logged with the Type change fact), like a type.
-- Kinds still follow the type, not the sub-type.
--
-- The new type and sub-type names are Justin's, from his request on
-- 2026-12-10. Nothing here is about the books.


-- Sub-types -------------------------------------------------------------------------

create table public.entity_subtypes (
  id uuid primary key default gen_random_uuid(),
  -- The type it belongs to. "cascade": deleting a type removes its
  -- sub-types too. (A type that's in use can't be deleted anyway.)
  entity_type_id uuid not null references public.entity_types (id) on delete cascade,
  name text not null check (private.normalize_name(name) <> ''),
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- Lets a type reveal point at "this sub-type of this type" (see below).
  -- The id alone is already unique; this pair is what that pointer uses.
  constraint entity_subtypes_id_type_key unique (id, entity_type_id)
);

-- No two sub-types of the same type share a name, ignoring case and extra
-- spaces. Two types can each have one with the same name. This also covers
-- looking up a type's sub-types.
create unique index entity_subtypes_name_key
  on public.entity_subtypes (entity_type_id, private.normalize_name(name));

-- Fuzzy matching, to warn about a near-duplicate before one is created.
create index entity_subtypes_name_trgm_idx
  on public.entity_subtypes using gin (private.normalize_name(name) extensions.gin_trgm_ops);

select private.track_changes('public.entity_subtypes');
select private.allow_admins('public.entity_subtypes');


-- The sub-type on each type reveal ----------------------------------------------------

-- Empty when there's no sub-type (or it isn't known yet). The pointer
-- checks the pair (sub-type, type), so a reveal can't combine Item with a
-- Character sub-type. When the sub-type is empty, the check is skipped.
-- "restrict": a sub-type in use can't be deleted or moved to another type.
alter table public.entity_type_reveals
  add column entity_subtype_id uuid,
  add constraint entity_type_reveals_subtype_fkey
    foreign key (entity_subtype_id, entity_type_id)
    references public.entity_subtypes (id, entity_type_id)
    on delete restrict;

create index entity_type_reveals_subtype_idx on public.entity_type_reveals (entity_subtype_id);


-- Changes to the starting list ----------------------------------------------------------

-- A rename keeps every link to the type.
update public.entity_types
set name = 'Mob', description = 'Common mobs, not including named bosses'
where name = 'Monster';

insert into public.entity_types (name, description) values
  ('Boss', 'Named bosses'),
  ('Pet', null);

insert into public.entity_subtypes (entity_type_id, name, description)
select t.id, v.name, v.description
from (values
  ('Character', 'Earthling', 'Someone on Earth who is not in the dungeon'),
  ('Character', 'Earth Crawler', null),
  ('Character', 'Former Crawler', null),
  ('Character', 'Dungeon Admin', null),
  ('Character', 'NPC', null),
  ('Character', 'Alien', null),
  ('Character', 'Syndicate', null),
  ('Item', 'Consumable', null),
  ('Item', 'Gear', null),
  ('Loot box', 'Bronze', null),
  ('Loot box', 'Silver', null),
  ('Loot box', 'Gold', null),
  ('Loot box', 'Platinum', null),
  ('Loot box', 'Legendary', null),
  ('Loot box', 'Celestial', null),
  ('Loot box', 'Benefactor Box', null)
) as v (type_name, name, description)
join public.entity_types t on t.name = v.type_name;


-- Readers see the sub-type too ----------------------------------------------------------

-- Same as migration 5's version, plus the sub-type from the same reveal as
-- the type. Adding columns to what a function returns means replacing it.
drop function public.reader_entities(uuid, uuid[]);

create function public.reader_entities(at_chapter uuid, side_books_read uuid[] default '{}')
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
      where n.entity_id = v.entity_id
      order by r.chapter_position desc, n.created_at desc, n.id desc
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

-- A new function is callable by everyone until this is taken away. Readers
-- get access in the reader phase, as with the other reader functions.
revoke all on function public.reader_entities(uuid, uuid[]) from public, anon, authenticated;
