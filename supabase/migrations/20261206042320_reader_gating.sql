-- Phase 1, migration 5: spoiler gating.
--
-- The only way readers will ever reach content. Each function takes the
-- reader's place in the story (a chapter) and returns only what they've
-- reached, following "Spoiler gating rules" in PROJECT.md:
--
--   reader_facts      facts the reader can see, with "replaced by" marks
--   reader_entities   entities the reader can see, by their newest visible
--                     name and type
--   reader_search     search suggestions, matching visible names only
--
-- Side works: facts, names, and types from a side work count only if the
-- reader has read that one (side_books_read: a list of book IDs, empty by
-- default). A reader can read one side work and its sequel but skip
-- another, and nothing appears from a book they may not know.
--
-- Derived state (inventory, membership, stats) is worked out by the app
-- from reader_facts, so it can only ever use visible facts (rule 5).
--
-- Not open to anyone yet: readers come in the reader phase, and a later
-- migration grants access then. Until then only the database owner (the
-- tests, the SQL editor) can call these.
--
-- How they're safe: each function runs with its owner's access
-- ("security definer"), because readers have no access to the tables
-- themselves. So the filtering in here is the only guard, and the tests in
-- tests/db/gating.test.ts check every rule.


-- Building blocks (private) ------------------------------------------------------

-- The chapters a reader at at_chapter has reached: same series, released
-- book, position at or before theirs, and only the side works on their
-- list (rule 1).
create function private.reader_chapters(at_chapter uuid, side_books_read uuid[])
returns table (chapter_id uuid, chapter_position integer)
language sql
stable
set search_path = ''
as $$
  select c.chapter_id, c.position
  from public.chapter_positions c
  join public.chapter_positions reader on reader.chapter_id = at_chapter
  where c.series_id = reader.series_id
    and c.is_released
    and c.position <= reader.position
    and (not c.is_side_story or c.book_id = any (coalesce(side_books_read, '{}')));
$$;

-- The entities a reader can see: at least one of their names or facts is
-- in a reached chapter (rule 2). Merged entities are left out: their
-- content has moved to the entity they were merged into.
create function private.reader_entity_ids(at_chapter uuid, side_books_read uuid[])
returns table (entity_id uuid)
language sql
stable
set search_path = ''
as $$
  with reached as (
    select r.chapter_id from private.reader_chapters(at_chapter, side_books_read) r
  )
  select e.id
  from public.entities e
  where e.merged_into_entity_id is null
    and (
      exists (
        select 1 from public.entity_names n
        where n.entity_id = e.id and n.revealed_at_chapter_id in (select chapter_id from reached)
      )
      or exists (
        select 1 from public.facts f
        where f.entity_id = e.id and f.revealed_at_chapter_id in (select chapter_id from reached)
      )
    );
$$;

revoke all on function private.reader_chapters(uuid, uuid[]) from public, anon, authenticated;
revoke all on function private.reader_entity_ids(uuid, uuid[]) from public, anon, authenticated;


-- Facts -----------------------------------------------------------------------------

-- Facts a reader can see:
--   - in a reached chapter (rule 1)
--   - about a visible entity, and if it points at another entity (an item,
--     an ally), that one must be visible too (rule 4). This covers every
--     fact with an About entity, not only relationships, so "gains [an item
--     not yet revealed]" stays hidden too.
-- superseded_by_fact_id is set once the fact that replaces it is visible,
-- so the app can show it as "believed at the time" (rule 6).
-- In story order: position, then order within the chapter.
create function public.reader_facts(at_chapter uuid, side_books_read uuid[] default '{}')
returns table (
  fact_id uuid,
  entity_id uuid,
  kind_id uuid,
  kind_name text,
  related_entity_id uuid,
  relationship_type_id uuid,
  relationship_name text,
  relationship_inverse_name text,
  body text,
  value_number numeric,
  value_text text,
  chapter_id uuid,
  chapter_position integer,
  sequence integer,
  supersedes_fact_id uuid,
  superseded_by_fact_id uuid
)
language sql
stable
security definer
set search_path = ''
as $$
  with
  reached as (select * from private.reader_chapters(at_chapter, side_books_read)),
  visible_entities as (select * from private.reader_entity_ids(at_chapter, side_books_read)),
  visible as (
    select f.*, r.chapter_position
    from public.facts f
    join reached r on r.chapter_id = f.revealed_at_chapter_id
    where f.entity_id in (select v.entity_id from visible_entities v)
      and (
        f.related_entity_id is null
        or f.related_entity_id in (select v.entity_id from visible_entities v)
      )
  )
  select
    f.id, f.entity_id, f.kind_id, k.name,
    f.related_entity_id, f.relationship_type_id, rt.name, rt.inverse_name,
    f.body, f.value_number, f.value_text,
    f.revealed_at_chapter_id, f.chapter_position, f.sequence,
    -- Only point at the older fact if it's visible too.
    (select older.id from visible older where older.id = f.supersedes_fact_id),
    -- The newest visible fact that replaces this one.
    (
      select newer.id from visible newer
      where newer.supersedes_fact_id = f.id
      order by newer.chapter_position desc, newer.sequence desc
      limit 1
    )
  from visible f
  join public.kinds k on k.id = f.kind_id
  left join public.relationship_types rt on rt.id = f.relationship_type_id
  order by f.chapter_position, f.sequence;
$$;


-- Entities --------------------------------------------------------------------------

-- Visible entities, each with its newest visible name and newest visible
-- type (rule 3). Either can be empty: an entity seen in a fact before its
-- name is revealed has no name yet, and one with no type revealed has no
-- type. Justin's internal label and notes are never returned.
create function public.reader_entities(at_chapter uuid, side_books_read uuid[] default '{}')
returns table (
  entity_id uuid,
  name text,
  entity_type_id uuid,
  entity_type_name text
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
    t.entity_type_name
  from private.reader_entity_ids(at_chapter, side_books_read) v
  left join lateral (
    select tr.entity_type_id, et.name as entity_type_name
    from public.entity_type_reveals tr
    join reached r on r.chapter_id = tr.revealed_at_chapter_id
    join public.entity_types et on et.id = tr.entity_type_id
    where tr.entity_id = v.entity_id
    order by r.chapter_position desc
    limit 1
  ) t on true;
$$;


-- Search ----------------------------------------------------------------------------

-- Search suggestions for a reader. Matches only names they've reached, so a
-- secret identity can't be found by typing it before it's revealed (rule 7).
-- Returns the entity's current visible name plus the name that matched
-- (which may be an older alias). Best matches first, at most 20.
create function public.reader_search(
  at_chapter uuid,
  query text,
  side_books_read uuid[] default '{}'
)
returns table (
  entity_id uuid,
  name text,
  matched_name text
)
language sql
stable
security definer
set search_path = ''
as $$
  with
  reached as (select * from private.reader_chapters(at_chapter, side_books_read)),
  wanted as (select private.normalize_name(query) as q),
  matches as (
    select distinct on (n.entity_id)
      n.entity_id,
      n.name as matched_name,
      extensions.similarity(private.normalize_name(n.name), w.q) as score
    from public.entity_names n
    join reached r on r.chapter_id = n.revealed_at_chapter_id
    cross join wanted w
    where w.q <> ''
      and (
        strpos(private.normalize_name(n.name), w.q) > 0
        or extensions.similarity(private.normalize_name(n.name), w.q) > 0.3
      )
    order by n.entity_id, score desc
  )
  select m.entity_id, e.name, m.matched_name
  from matches m
  join public.reader_entities(at_chapter, side_books_read) e on e.entity_id = m.entity_id
  order by m.score desc, e.name
  limit 20;
$$;


-- Access ----------------------------------------------------------------------------

-- Supabase makes new functions callable by anyone by default. Take that
-- away until the reader phase.
revoke all on function public.reader_facts(uuid, uuid[]) from public, anon, authenticated;
revoke all on function public.reader_entities(uuid, uuid[]) from public, anon, authenticated;
revoke all on function public.reader_search(uuid, text, uuid[]) from public, anon, authenticated;
