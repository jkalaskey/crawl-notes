-- Phase 1, migration 4: the content.
--
--   entities             any thing in the world, with almost nothing fixed
--   entity_names         its names, each revealed at a chapter
--   entity_type_reveals  its type over time, each revealed at a chapter
--   facts                one claim about an entity, revealed at a chapter
--   fact_tags            which tags a fact has
--   fact_issues (view)   facts that no longer fit their Kind
--
-- Every name, type, and fact points at the chapter where it's revealed.
-- That's what spoiler gating will filter on later.
--
-- Also closes a gap the Supabase security check flagged: see the end.


-- Entities ----------------------------------------------------------------------

create table public.entities (
  id uuid primary key default gen_random_uuid(),
  series_id uuid not null references public.series (id) on delete restrict,
  -- A label for Justin only, to tell apart entities that share a name
  -- ("Bob, the shopkeeper"). Never shown to readers. Optional.
  internal_name text check (private.normalize_name(internal_name) <> ''),
  -- Notes for Justin only. Never shown to readers.
  notes text,
  -- Set when this entity was merged into another. The entity stays, so
  -- anything still pointing at it (an unsynced fact or the history) keeps
  -- working, and saves are redirected (see "Following merges" below).
  merged_into_entity_id uuid references public.entities (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint entities_not_merged_into_itself check (merged_into_entity_id <> id)
);

create index entities_series_idx on public.entities (series_id);
create index entities_merged_into_idx on public.entities (merged_into_entity_id);


-- Names -------------------------------------------------------------------------

-- Every name an entity goes by: real names, aliases, and titles, secret
-- identities. Names don't have to be unique: two characters can share one.
create table public.entity_names (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id) on delete restrict,
  name text not null check (private.normalize_name(name) <> ''),
  revealed_at_chapter_id uuid not null references public.chapters (id) on delete restrict,
  -- The name Justin sees in the authoring tool. Never used for readers,
  -- who see the newest name they've reached.
  is_display_name boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index entity_names_entity_idx on public.entity_names (entity_id);
create index entity_names_chapter_idx on public.entity_names (revealed_at_chapter_id);
-- At most one display name per entity.
create unique index entity_names_one_display_name_key on public.entity_names (entity_id)
  where is_display_name;
-- Fuzzy matching, for the "did you mean…" warning before a new entity.
create index entity_names_name_trgm_idx
  on public.entity_names using gin (private.normalize_name(name) extensions.gin_trgm_ops);


-- Facts -------------------------------------------------------------------------

create table public.facts (
  id uuid primary key default gen_random_uuid(),
  -- The subject: who or what the fact is about.
  entity_id uuid not null references public.entities (id) on delete restrict,
  -- "restrict" on Kinds and relationship types: a term that facts use can't
  -- be deleted, only renamed or merged.
  kind_id uuid not null references public.kinds (id) on delete restrict,
  -- The "About" entity: the item, stat, spell, or other entity it points at.
  related_entity_id uuid references public.entities (id) on delete restrict,
  relationship_type_id uuid references public.relationship_types (id) on delete restrict,
  -- The fact in Justin's words. Never quoted book text.
  body text not null check (btrim(body) <> ''),
  value_number numeric,
  value_text text check (btrim(value_text) <> ''),
  revealed_at_chapter_id uuid not null references public.chapters (id) on delete restrict,
  -- Order within the chapter (across all entities), so "gains X" then
  -- "loses X" in one chapter adds up. Filled in automatically: leave it
  -- empty and the fact goes to the end of its chapter.
  sequence integer not null check (sequence >= 1),
  -- Points from this (newer) fact to the older one it replaces inside the
  -- story. "restrict": the older fact can't be deleted while it's replaced.
  supersedes_fact_id uuid references public.facts (id) on delete restrict,
  -- Page or location. Never a quote.
  ref text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- Rules about this row alone. Rules that depend on the Kind's settings
  -- aren't enforced here, because Kinds change; fact_issues lists those.
  constraint facts_related_entity_not_subject check (related_entity_id <> entity_id),
  constraint facts_relationship_needs_related_entity check (
    relationship_type_id is null or related_entity_id is not null
  ),
  constraint facts_one_value check (value_number is null or value_text is null),
  constraint facts_not_superseding_itself check (supersedes_fact_id <> id),
  -- No two facts share a place in a chapter. Deferrable so dragging to
  -- reorder can swap two within one save.
  constraint facts_chapter_sequence_key unique (revealed_at_chapter_id, sequence)
    deferrable initially immediate
);

-- The unique rule above covers lookups by chapter.
create index facts_entity_idx on public.facts (entity_id);
create index facts_related_entity_idx on public.facts (related_entity_id);
create index facts_kind_idx on public.facts (kind_id);
create index facts_relationship_type_idx on public.facts (relationship_type_id);
create index facts_supersedes_idx on public.facts (supersedes_fact_id);
-- Fuzzy matching, to flag possible duplicate facts in "This chapter".
create index facts_body_trgm_idx
  on public.facts using gin (private.normalize_name(body) extensions.gin_trgm_ops);


-- Type reveals --------------------------------------------------------------------

-- An entity's type, tracked over time like its names. The newest one at a
-- position is its type there.
create table public.entity_type_reveals (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id) on delete restrict,
  -- "restrict": an entity type in use can't be deleted.
  entity_type_id uuid not null references public.entity_types (id) on delete restrict,
  revealed_at_chapter_id uuid not null references public.chapters (id) on delete restrict,
  -- The "Type change" fact that recorded this, if any. Deleting that fact
  -- removes this row with it, so the two can't disagree. Empty for the
  -- first type, picked when the entity is created.
  fact_id uuid unique references public.facts (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- One type per entity per chapter, so "the newest" is never a tie.
  constraint entity_type_reveals_entity_chapter_key unique (entity_id, revealed_at_chapter_id)
);

-- The unique rule above covers lookups by entity.
create index entity_type_reveals_type_idx on public.entity_type_reveals (entity_type_id);
create index entity_type_reveals_chapter_idx on public.entity_type_reveals (revealed_at_chapter_id);


-- Fact tags -------------------------------------------------------------------------

create table public.fact_tags (
  id uuid primary key default gen_random_uuid(),
  -- Deleting a fact removes its tag links. A tag in use can't be deleted.
  fact_id uuid not null references public.facts (id) on delete cascade,
  tag_id uuid not null references public.tags (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint fact_tags_pair_key unique (fact_id, tag_id)
);

create index fact_tags_tag_idx on public.fact_tags (tag_id);


-- Following merges -------------------------------------------------------------------

-- Returns the entity an ID ends up at after following merges: if B was
-- merged into A, resolve_entity(B) gives A. Stops after 100 steps in case
-- of a loop (which the trigger below prevents anyway).
create function private.resolve_entity(entity uuid)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  current_id uuid := entity;
  next_id uuid;
begin
  for step in 1..100 loop
    select e.merged_into_entity_id into next_id from public.entities e where e.id = current_id;
    exit when next_id is null;
    current_id := next_id;
  end loop;
  return current_id;
end;
$$;

-- Called from triggers while a signed-in admin saves, so it needs this.
-- It runs with the caller's access, so it can't see past Row Level Security.
revoke all on function private.resolve_entity(uuid) from public, anon;
grant execute on function private.resolve_entity(uuid) to authenticated;

-- When an entity is merged: point straight at the end of any chain, refuse
-- a merge that would loop back to itself, and keep merges inside a series.
create function private.check_entity_merge()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.merged_into_entity_id is not null then
    new.merged_into_entity_id := private.resolve_entity(new.merged_into_entity_id);
    if new.merged_into_entity_id = new.id then
      raise exception 'An entity can''t be merged into itself, even through other merges'
        using errcode = 'check_violation';
    end if;
    if not exists (
      select 1 from public.entities e
      where e.id = new.merged_into_entity_id and e.series_id = new.series_id
    ) then
      raise exception 'An entity can only be merged into one from the same series'
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

create trigger check_entity_merge
  before insert or update of merged_into_entity_id, series_id on public.entities
  for each row execute function private.check_entity_merge();

-- Saves that point at a merged entity are redirected to the one it was
-- merged into. That's how a fact queued offline before a merge still lands
-- on the right entity.
create function private.redirect_merged_entities()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.entity_id := private.resolve_entity(new.entity_id);
  -- Only facts have an About entity. (Two separate checks: a single
  -- "and" would look for the column on every table and fail.)
  if tg_table_name = 'facts' then
    if new.related_entity_id is not null then
      new.related_entity_id := private.resolve_entity(new.related_entity_id);
    end if;
  end if;
  return new;
end;
$$;

create trigger redirect_merged_entities
  before insert or update on public.entity_names
  for each row execute function private.redirect_merged_entities();
create trigger redirect_merged_entities
  before insert or update on public.entity_type_reveals
  for each row execute function private.redirect_merged_entities();
create trigger redirect_merged_entities
  before insert or update on public.facts
  for each row execute function private.redirect_merged_entities();


-- Fact order within a chapter ------------------------------------------------------------

-- Puts a new fact at the end of its chapter, and a fact moved to another
-- chapter at the end of that one (unless the save sets the order itself).
create function private.set_fact_sequence()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (tg_op = 'INSERT' and new.sequence is null)
    or (tg_op = 'UPDATE'
        and new.revealed_at_chapter_id is distinct from old.revealed_at_chapter_id
        and new.sequence is not distinct from old.sequence)
  then
    select coalesce(max(f.sequence), 0) + 1 into new.sequence
    from public.facts f
    where f.revealed_at_chapter_id = new.revealed_at_chapter_id;
  end if;
  return new;
end;
$$;

create trigger set_fact_sequence
  before insert or update of revealed_at_chapter_id on public.facts
  for each row execute function private.set_fact_sequence();

revoke all on function private.check_entity_merge() from public, anon, authenticated;
revoke all on function private.redirect_merged_entities() from public, anon, authenticated;
revoke all on function private.set_fact_sequence() from public, anon, authenticated;


-- Facts that need attention -------------------------------------------------------------

-- One row per problem: which fact, and an issue code. Kinds change over
-- time, so these aren't blocked on save; the Phase 4 cleanup list shows
-- them instead. Codes:
--   value_missing           the Kind requires a value and there isn't one
--   value_not_expected      there's a value but the Kind has no value field
--   value_wrong_type        a number where the Kind wants text, or the reverse
--   about_missing           the Kind needs an About entity and there isn't one
--   about_not_expected      there's an About entity the Kind doesn't use
--   about_type_not_allowed  the About entity's newest type isn't one the Kind allows
--   relationship_missing    the Kind needs a relationship type and there isn't one
--   relationship_not_expected  there's a relationship type the Kind doesn't use
--   kind_not_for_type       the subject's newest type isn't one the Kind is for
--   type_change_not_recorded   a "Type change" fact with no type reveal
--   type_reveal_mismatch    its type reveal is on another entity or chapter
--   supersedes_later_fact   it replaces a fact revealed after it
--   wrong_series            its chapter or About entity is from another series
--
-- "security_invoker" so it follows the asker's access rules (see
-- chapter_positions).
create view public.fact_issues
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
    k.changes_entity_type,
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
  select 'supersedes_later_fact'
  where exists (
    select 1
    from public.facts older
    join public.chapter_positions op on op.chapter_id = older.revealed_at_chapter_id
    where older.id = f.supersedes_fact_id
      and (op.position, older.sequence) > (f.position, f.sequence)
  )
  union all
  select 'wrong_series'
  where exists (
    select 1 from public.entities e
    where e.id in (f.entity_id, f.related_entity_id) and e.series_id <> f.chapter_series_id
  )
) as issue;


-- History, updated_at, and access ---------------------------------------------------------

select private.track_changes('public.entities');
select private.track_changes('public.entity_names');
select private.track_changes('public.entity_type_reveals');
select private.track_changes('public.facts');
select private.track_changes('public.fact_tags');

select private.allow_admins('public.entities');
select private.allow_admins('public.entity_names');
select private.allow_admins('public.entity_type_reveals');
select private.allow_admins('public.facts');
select private.allow_admins('public.fact_tags');

revoke all on table public.fact_issues from anon, authenticated;
grant select on table public.fact_issues to authenticated;


-- Supabase's rls_auto_enable ----------------------------------------------------------------

-- Supabase adds a helper, public.rls_auto_enable(), that anyone using the
-- app's public key could call. It doesn't need to be callable from outside,
-- so take that away. The test database doesn't have it, hence the check.
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end;
$$;
