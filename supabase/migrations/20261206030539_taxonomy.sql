-- Phase 1, migration 3: the taxonomy.
--
-- The vocabulary facts are filed with, shared across every series:
--   entity_types        Character, Place, Item…
--   kinds               what sort of fact it is: Description, Stat, Item gained…
--   kind_entity_types   which Kinds the form offers for which subject types
--   kind_related_entity_types  which types the "About" picker offers per Kind
--   relationship_types  member of / has member, allied with…
--   tags                labels for facts
--
-- All of it is data, not code, so new terms can be added from the app.
-- The starting list at the bottom comes from PROJECT.md ("Starting
-- taxonomy"), as Justin wrote it. Nothing here is about the books.


-- Helpers -----------------------------------------------------------------------

-- Turns a name into the form used to spot duplicates: lowercase, with runs
-- of spaces squeezed to one and spaces at either end removed. So
-- "Loot  Box " and "loot box" both become "loot box".
-- "immutable" promises the same input always gives the same output, which
-- Postgres requires before a function can be used in an index.
create function private.normalize_name(value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select lower(btrim(regexp_replace(value, '\s+', ' ', 'g')));
$$;

-- Unique-name rules and checks run while a signed-in user saves, so they
-- need permission to call it. It only reshapes text, so this is harmless.
revoke all on function private.normalize_name(text) from public, anon;
grant execute on function private.normalize_name(text) to authenticated;

-- private.allow_admins('public.tags') applies the standard access setup to a
-- table:
--   - Row Level Security on
--   - logged-out visitors get nothing
--   - signed-in users get table permissions, narrowed by a rule to admins
-- Readers will reach content later through gated database functions, never
-- these tables. Later migrations reuse this for every content table.
create function private.allow_admins(target regclass)
returns void
language plpgsql
set search_path = ''
as $$
begin
  execute format('alter table %s enable row level security', target);
  execute format('revoke all on table %s from anon, authenticated', target);
  execute format('grant select, insert, update, delete on table %s to authenticated', target);
  execute format(
    'create policy "Admins can do everything" on %s for all to authenticated
       using ((select private.is_admin()))
       with check ((select private.is_admin()))',
    target
  );
end;
$$;

revoke all on function private.allow_admins(regclass) from public, anon, authenticated;


-- Entity types ------------------------------------------------------------------

create table public.entity_types (
  id uuid primary key default gen_random_uuid(),
  name text not null check (private.normalize_name(name) <> ''),
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);


-- Kinds -------------------------------------------------------------------------

create table public.kinds (
  id uuid primary key default gen_random_uuid(),
  name text not null check (private.normalize_name(name) <> ''),
  -- The definition that keeps entries consistent over months.
  description text,
  -- Which value field the form shows: none, a number, or text.
  value_type text not null default 'none' check (value_type in ('none', 'number', 'text')),
  -- Whether the value must be filled in.
  value_required boolean not null default false,
  -- Shows the "About" picker: the item, stat, spell or other entity the fact
  -- points at.
  needs_related_entity boolean not null default false,
  -- Shows the relationship type picker ("member of", "allied with"…).
  needs_relationship_type boolean not null default false,
  -- Marks the Kind that also records a new entity type when saved ("Type
  -- change"). The app finds it by this switch, never by its name, so the
  -- Kind can be renamed freely.
  changes_entity_type boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- A value can't be required if the Kind has no value field.
  constraint kinds_required_value_needs_type check (not value_required or value_type <> 'none'),
  -- A relationship always points at another entity.
  constraint kinds_relationship_needs_related_entity check (
    not needs_relationship_type or needs_related_entity
  )
);

-- Only one Kind can be the "Type change" Kind.
create unique index kinds_one_type_change_key on public.kinds (changes_entity_type)
  where changes_entity_type;


-- Which Kinds go with which entity types -------------------------------------------

-- Which Kinds the form offers for a subject of a given type. If a Kind has
-- no rows here, it's offered for every type.
create table public.kind_entity_types (
  id uuid primary key default gen_random_uuid(),
  -- "cascade": deleting a Kind or type removes these links with it. (Kinds
  -- and types that facts use can't be deleted; that's enforced once the
  -- facts table exists.)
  kind_id uuid not null references public.kinds (id) on delete cascade,
  entity_type_id uuid not null references public.entity_types (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint kind_entity_types_pair_key unique (kind_id, entity_type_id)
);
-- The unique rule covers lookups by Kind. This covers lookups by type.
create index kind_entity_types_entity_type_idx on public.kind_entity_types (entity_type_id);

-- Which entity types the "About" picker offers for a Kind (Stat → only Stat
-- entities). If a Kind has no rows here, the picker offers every type.
create table public.kind_related_entity_types (
  id uuid primary key default gen_random_uuid(),
  kind_id uuid not null references public.kinds (id) on delete cascade,
  entity_type_id uuid not null references public.entity_types (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint kind_related_entity_types_pair_key unique (kind_id, entity_type_id)
);
create index kind_related_entity_types_entity_type_idx
  on public.kind_related_entity_types (entity_type_id);


-- Relationship types --------------------------------------------------------------

create table public.relationship_types (
  id uuid primary key default gen_random_uuid(),
  -- How it reads from the subject's side: "mentor of".
  name text not null check (private.normalize_name(name) <> ''),
  -- How it reads from the other side: "mentored by". Empty when symmetric.
  inverse_name text,
  -- Reads the same both ways: "allied with".
  is_symmetric boolean not null default false,
  -- When to use it, like the other taxonomy lists.
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- A symmetric type has no separate inverse; any other type needs one.
  constraint relationship_types_inverse_matches_symmetry check (
    (is_symmetric and inverse_name is null)
    -- "is not null" matters: comparing an empty value gives "unknown", and
    -- a check that comes out "unknown" lets the row through.
    or (not is_symmetric and inverse_name is not null and private.normalize_name(inverse_name) <> '')
  )
);


-- Tags ----------------------------------------------------------------------------

-- Labels for facts only (see PROJECT.md for why not for entities).
create table public.tags (
  id uuid primary key default gen_random_uuid(),
  name text not null check (private.normalize_name(name) <> ''),
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);


-- Unique names and duplicate warnings -----------------------------------------------

-- No two terms in a list share a name, ignoring case and extra spaces.
create unique index entity_types_name_key on public.entity_types (private.normalize_name(name));
create unique index kinds_name_key on public.kinds (private.normalize_name(name));
create unique index relationship_types_name_key
  on public.relationship_types (private.normalize_name(name));
create unique index tags_name_key on public.tags (private.normalize_name(name));

-- Fuzzy-match indexes, so "Lot box" can be matched to "Loot box" before a
-- near-duplicate is created. (The lists are short, so this matters little
-- for speed now; it keeps the pattern consistent with entity names later.)
create index entity_types_name_trgm_idx
  on public.entity_types using gin (private.normalize_name(name) extensions.gin_trgm_ops);
create index kinds_name_trgm_idx
  on public.kinds using gin (private.normalize_name(name) extensions.gin_trgm_ops);
create index tags_name_trgm_idx
  on public.tags using gin (private.normalize_name(name) extensions.gin_trgm_ops);


-- History, updated_at and access ------------------------------------------------------

select private.track_changes('public.entity_types');
select private.track_changes('public.kinds');
select private.track_changes('public.kind_entity_types');
select private.track_changes('public.kind_related_entity_types');
select private.track_changes('public.relationship_types');
select private.track_changes('public.tags');

select private.allow_admins('public.entity_types');
select private.allow_admins('public.kinds');
select private.allow_admins('public.kind_entity_types');
select private.allow_admins('public.kind_related_entity_types');
select private.allow_admins('public.relationship_types');
select private.allow_admins('public.tags');


-- Starting list (from PROJECT.md, editable later) ---------------------------------------

insert into public.entity_types (name) values
  ('Character'), ('Monster'), ('Place'), ('Floor'), ('Party/Group'), ('Faction'),
  ('Item'), ('Spell'), ('Skill'), ('Class'), ('Race'), ('Achievement'), ('Title'),
  ('Loot box'), ('Buff/Debuff'), ('Quest'), ('Stat'), ('Event'), ('Term');

insert into public.kinds
  (name, description, value_type, value_required, needs_related_entity, needs_relationship_type, changes_entity_type)
values
  ('Description', 'What it is or looks like, how it works', 'none', false, false, false, false),
  ('Backstory', 'History from before the story''s present, or revealed past', 'none', false, false, false, false),
  ('Trait', 'Personality, habit or behavior', 'none', false, false, false, false),
  ('Status change', 'Dies, transforms, is destroyed, is promoted and so on', 'text', false, false, false, false),
  ('Stat', 'A stat''s value at this point', 'number', true, true, false, false),
  ('Level', 'Overall level at this point', 'number', true, false, false, false),
  ('Ability gained', 'Gains a spell or skill', 'none', false, true, false, false),
  ('Ability level', 'A spell''s or skill''s level at this point', 'number', true, true, false, false),
  ('Item gained', 'Acquires an item', 'none', false, true, false, false),
  ('Item lost', 'Loses, uses up or gives away an item', 'none', false, true, false, false),
  ('Relationship starts', 'A relationship or membership begins', 'none', false, true, true, false),
  ('Relationship ends', 'A relationship or membership ends', 'none', false, true, true, false),
  ('Achievement earned', 'Earns an achievement or title', 'none', false, true, false, false),
  ('Rule', 'How a spell, item, system or mechanic works', 'none', false, false, false, false),
  ('Appears', 'Notable appearance, useful for "first seen"', 'none', false, false, false, false),
  ('Type change', 'The entity''s type changes or is revealed. Also records the new type', 'none', false, false, false, true);

-- The "About?" column of the starting table. Relationship Kinds have no rows,
-- so they can point at any type.
insert into public.kind_related_entity_types (kind_id, entity_type_id)
select k.id, t.id
from (values
  ('Stat', 'Stat'),
  ('Ability gained', 'Spell'),
  ('Ability gained', 'Skill'),
  ('Ability level', 'Spell'),
  ('Ability level', 'Skill'),
  ('Item gained', 'Item'),
  ('Item lost', 'Item'),
  ('Achievement earned', 'Achievement'),
  ('Achievement earned', 'Title')
) as pair (kind_name, type_name)
join public.kinds k on k.name = pair.kind_name
join public.entity_types t on t.name = pair.type_name;

insert into public.relationship_types (name, inverse_name, is_symmetric, description) values
  ('member of', 'has member', false, null),
  ('mentor of', 'mentored by', false, null),
  ('owns', 'owned by', false, null),
  ('allied with', null, true, null),
  ('enemy of', null, true, null),
  ('related to', null, true, 'Family, with detail in the fact'),
  ('see also', null, true, null);
