-- Phase 1, migration 6: fact templates and grouped facts.
--
-- Templates: a Kind can have a sentence template, such as
-- "Status change: {value}". A fact of that Kind can leave its text empty,
-- and the sentence is built each time the fact is read, from what Justin
-- entered. Nothing is invented. Built at read time, not saved, so:
--   - readers only ever see names they've reached (a secret name can't
--     leak through a saved sentence)
--   - renaming an entity or editing a template updates every sentence
--   - "raises to" or "lowers to" compares with the previous value the
--     reader has seen
-- Typed text always wins over the template.
--
-- Placeholders:
--   {value}         the value field: "Unconscious", "10"
--   {about}         the About entity's name
--   {relationship}  the relationship type, from the subject's side
--   {change}        "raises to", "lowers to" or "stays at", compared with
--                   the previous value for the same subject, Kind and
--                   About entity; "is" when there's no earlier value
--
-- Grouped facts: a fact can be grouped under a lead fact, for things that
-- happen at the same time because of one action. One level only, and a
-- grouped fact always shares its lead fact's chapter.


-- Templates -----------------------------------------------------------------------

alter table public.kinds
  add column text_template text check (btrim(text_template) <> '');

-- A fact's text can now be empty, when its Kind has a template. Blank text
-- is still refused. (fact_issues flags an empty text with no template.)
alter table public.facts alter column body drop not null;

-- Builds a fact's sentence. Typed text wins; otherwise the Kind's template
-- is filled in. "immutable": same inputs, same output.
create function private.fact_text(
  template text,
  body text,
  value_number numeric,
  value_text text,
  about_name text,
  relationship_name text,
  previous_number numeric
)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when body is not null then body
    when template is null then null
    else btrim(regexp_replace(
      -- {value} goes last, so a typed value can't be mistaken for a
      -- placeholder.
      replace(replace(replace(replace(template,
        '{change}', case
          when value_number is null or previous_number is null then 'is'
          when value_number > previous_number then 'raises to'
          when value_number < previous_number then 'lowers to'
          else 'stays at'
        end),
        '{relationship}', coalesce(relationship_name, '')),
        '{about}', coalesce(about_name, '(unnamed)')),
        -- trim_scale drops trailing zeros: 10.0 shows as "10".
        '{value}', coalesce(trim_scale(value_number)::text, value_text, '')),
      '\s+', ' ', 'g'))
  end;
$$;

revoke all on function private.fact_text(text, text, numeric, text, text, text, numeric)
  from public, anon;
grant execute on function private.fact_text(text, text, numeric, text, text, text, numeric)
  to authenticated;

-- Starting templates, following Justin's "Kind: detail" pattern. Editable
-- like any other taxonomy field. Kinds about writing (Description, Trait…)
-- have none, so they're always typed. Looked up by name, so a renamed Kind
-- just gets no template.
update public.kinds k
set text_template = t.template
from (values
  ('Status change', 'Status change: {value}'),
  ('Stat', 'Stat: {about} {change} {value}'),
  ('Level', 'Level {change} {value}'),
  ('Ability gained', 'Ability gained: {about}'),
  ('Ability level', 'Ability level: {about} {change} {value}'),
  ('Item gained', 'Item gained: {about}'),
  ('Item lost', 'Item lost: {about}'),
  ('Achievement earned', 'Achievement earned: {about}'),
  ('Relationship starts', 'Relationship starts: {relationship} {about}'),
  ('Relationship ends', 'Relationship ends: {relationship} {about}')
) as t (kind_name, template)
where k.name = t.kind_name;


-- Each fact's text, for the authoring tool ------------------------------------------

-- What Justin sees: the About entity by its display name (or newest name),
-- and "raises to" compared with the previous value in the whole story.
-- Admin-only, like the tables it reads.
create view public.fact_texts
with (security_invoker = true)
as
select
  f.id as fact_id,
  private.fact_text(
    k.text_template, f.body, f.value_number, f.value_text,
    about.name, rt.name, previous.value_number
  ) as text
from public.facts f
join public.kinds k on k.id = f.kind_id
join public.chapter_positions fp on fp.chapter_id = f.revealed_at_chapter_id
left join public.relationship_types rt on rt.id = f.relationship_type_id
left join lateral (
  select n.name
  from public.entity_names n
  join public.chapter_positions np on np.chapter_id = n.revealed_at_chapter_id
  where n.entity_id = f.related_entity_id
  order by n.is_display_name desc, np.position desc, n.created_at desc
  limit 1
) about on true
left join lateral (
  select pf.value_number
  from public.facts pf
  join public.chapter_positions pp on pp.chapter_id = pf.revealed_at_chapter_id
  where pf.entity_id = f.entity_id
    and pf.kind_id = f.kind_id
    and pf.related_entity_id is not distinct from f.related_entity_id
    and pf.value_number is not null
    and (pp.position, pf.sequence) < (fp.position, f.sequence)
  order by pp.position desc, pf.sequence desc
  limit 1
) previous on true;

revoke all on table public.fact_texts from anon, authenticated;
grant select on table public.fact_texts to authenticated;


-- Grouped facts -------------------------------------------------------------------

alter table public.facts
  -- The lead fact this one is grouped under. "restrict": a lead fact can't
  -- be deleted while facts are grouped under it.
  add column parent_fact_id uuid references public.facts (id) on delete restrict,
  add constraint facts_not_own_parent check (parent_fact_id <> id);

create index facts_parent_idx on public.facts (parent_fact_id);

-- Keeps groups one level deep, and puts a grouped fact in its lead fact's
-- chapter.
create function private.check_fact_parent()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  lead record;
begin
  if new.parent_fact_id is not null then
    select f.parent_fact_id, f.revealed_at_chapter_id into lead
    from public.facts f where f.id = new.parent_fact_id;

    if lead.parent_fact_id is not null
      or exists (select 1 from public.facts f where f.parent_fact_id = new.id)
    then
      raise exception 'Facts can only be grouped one level deep'
        using errcode = 'check_violation';
    end if;

    new.revealed_at_chapter_id := lead.revealed_at_chapter_id;
  end if;
  return new;
end;
$$;

-- Named to run before the other "before" triggers (they run in name
-- order), so set_fact_sequence sees the final chapter.
create trigger check_fact_parent
  before insert or update on public.facts
  for each row execute function private.check_fact_parent();

-- set_fact_sequence used to run only when a save named the chapter. Now
-- the chapter can also change because of the lead fact, so run it on every
-- save; it still only acts when the chapter changed.
drop trigger set_fact_sequence on public.facts;
create trigger set_fact_sequence
  before insert or update on public.facts
  for each row execute function private.set_fact_sequence();

-- When a lead fact moves to another chapter, its grouped facts follow.
create function private.move_grouped_facts()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.revealed_at_chapter_id is distinct from old.revealed_at_chapter_id then
    update public.facts
    set revealed_at_chapter_id = new.revealed_at_chapter_id
    where parent_fact_id = new.id;
  end if;
  return null;
end;
$$;

create trigger move_grouped_facts
  after update of revealed_at_chapter_id on public.facts
  for each row execute function private.move_grouped_facts();

revoke all on function private.check_fact_parent() from public, anon, authenticated;
revoke all on function private.move_grouped_facts() from public, anon, authenticated;


-- Facts that need attention: one new code -----------------------------------------

-- text_missing: no typed text and the Kind has no template, so there's
-- nothing to show.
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
    k.changes_entity_type, k.text_template,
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
  select 'text_missing'
  where f.body is null and f.text_template is null
  union all
  select 'wrong_series'
  where exists (
    select 1 from public.entities e
    where e.id in (f.entity_id, f.related_entity_id) and e.series_id <> f.chapter_series_id
  )
) as issue;


-- Reader facts, with sentences and groups -------------------------------------------

-- Same gating as before (see migration 5), plus:
--   text            the typed text, or the template filled in with names
--                   the reader has reached and the previous value they've
--                   seen. Replaces "body".
--   parent_fact_id  the lead fact, if the reader can see it
-- Grouped facts come right after their lead fact.
-- The columns change, so the old function is dropped and recreated.
drop function public.reader_facts(uuid, uuid[]);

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
  text text,
  value_number numeric,
  value_text text,
  chapter_id uuid,
  chapter_position integer,
  sequence integer,
  parent_fact_id uuid,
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
  ),
  -- Each visible entity's newest name the reader has reached.
  names as (select e.entity_id, e.name from public.reader_entities(at_chapter, side_books_read) e)
  select
    f.id, f.entity_id, f.kind_id, k.name,
    f.related_entity_id, f.relationship_type_id, rt.name, rt.inverse_name,
    private.fact_text(
      k.text_template, f.body, f.value_number, f.value_text,
      (select n.name from names n where n.entity_id = f.related_entity_id),
      rt.name,
      -- The previous value the reader has seen, for {change}.
      (
        select pf.value_number from visible pf
        where pf.entity_id = f.entity_id
          and pf.kind_id = f.kind_id
          and pf.related_entity_id is not distinct from f.related_entity_id
          and pf.value_number is not null
          and (pf.chapter_position, pf.sequence) < (f.chapter_position, f.sequence)
        order by pf.chapter_position desc, pf.sequence desc
        limit 1
      )
    ),
    f.value_number, f.value_text,
    f.revealed_at_chapter_id, f.chapter_position, f.sequence,
    lead.id,
    (select older.id from visible older where older.id = f.supersedes_fact_id),
    (
      select newer.id from visible newer
      where newer.supersedes_fact_id = f.id
      order by newer.chapter_position desc, newer.sequence desc
      limit 1
    )
  from visible f
  join public.kinds k on k.id = f.kind_id
  left join public.relationship_types rt on rt.id = f.relationship_type_id
  left join visible lead on lead.id = f.parent_fact_id
  -- Story order, with grouped facts right after their lead fact.
  order by f.chapter_position, coalesce(lead.sequence, f.sequence), lead.id is not null, f.sequence;
$$;

revoke all on function public.reader_facts(uuid, uuid[]) from public, anon, authenticated;
