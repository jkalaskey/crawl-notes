-- Adds a quantity to facts, for things that come several at once: "Item
-- gained: [Loot box A] ×5". From Justin's request on 2026-12-11. Nothing
-- here is about the books.
--
-- A quantity says how many this one fact is about. It isn't the same as
-- value_number, which says what a number is now ("Level is 10"). Keeping
-- them apart is what lets gains and losses add up.
--
-- Running totals (gained 5, lost 3, so 2 left) are never stored. They're
-- worked out from the facts, like all current state, so a reader's total
-- only counts what they've reached. The reader app adds that in Phase 7.
--
-- Two switches decide when the form shows the Quantity field. Both must be on:
--   kinds.has_quantity               facts of this Kind can have one
--   entity_types.comes_in_multiples  things of this type come several at once
-- The type is the About entity's ("gains 5 of [Item A]"), or the subject's
-- for a Kind with no About entity ("5 of [Mob A] appear"). So "Appears"
-- and "Status change" show Quantity for a mob but not for a character.


-- The new columns ---------------------------------------------------------------------

alter table public.kinds
  add column has_quantity boolean not null default false;

alter table public.entity_types
  add column comes_in_multiples boolean not null default false;

-- Whole numbers, 1 or more. Empty when the form didn't show the field;
-- anything adding up quantities counts empty as 1.
alter table public.facts
  add column quantity integer check (quantity >= 1);


-- Starting settings --------------------------------------------------------------------

-- Looked up by name, like the rest of the starting list. After this, the
-- app only reads the switches, so the terms can be renamed freely.
update public.entity_types set comes_in_multiples = true
where name in ('Item', 'Loot box', 'Mob');

update public.kinds set has_quantity = true
where name in ('Item gained', 'Item lost', 'Appears', 'Status change');

-- Show the quantity in the sentence. Only where the template is still the
-- starting one, so an edited template is left alone.
update public.kinds set text_template = text_template || ' {quantity}'
where (name, text_template) in (
  ('Item gained', 'Item gained: {about}'),
  ('Item lost', 'Item lost: {about}'),
  ('Status change', 'Status change: {value}')
);

-- Loot boxes are gained and lost like items, so the About picker offers them.
insert into public.kind_related_entity_types (kind_id, entity_type_id)
select k.id, t.id
from public.kinds k
cross join public.entity_types t
where k.name in ('Item gained', 'Item lost') and t.name = 'Loot box'
-- "do nothing": skip a pair that's already linked.
on conflict do nothing;


-- Sentences: the {quantity} placeholder ----------------------------------------------------

-- Same as migration 6's version, plus {quantity}: "×5", or nothing for one,
-- so a single item still reads "Item gained: [Item A]". It takes one more
-- input, which makes it a new function; the old one is dropped at the end,
-- once nothing uses it.
create function private.fact_text(
  template text,
  body text,
  value_number numeric,
  value_text text,
  about_name text,
  relationship_name text,
  previous_number numeric,
  quantity integer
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
      replace(replace(replace(replace(replace(template,
        '{change}', case
          when value_number is null or previous_number is null then 'is'
          when value_number > previous_number then 'raises to'
          when value_number < previous_number then 'lowers to'
          else 'stays at'
        end),
        '{quantity}', case when quantity > 1 then '×' || quantity else '' end),
        '{relationship}', coalesce(relationship_name, '')),
        '{about}', coalesce(about_name, '(unnamed)')),
        -- trim_scale drops trailing zeros: 10.0 shows as "10".
        '{value}', coalesce(trim_scale(value_number)::text, value_text, '')),
      '\s+', ' ', 'g'))
  end;
$$;

revoke all on function private.fact_text(text, text, numeric, text, text, text, numeric, integer)
  from public, anon;
grant execute on function private.fact_text(text, text, numeric, text, text, text, numeric, integer)
  to authenticated;

-- What Justin sees. Same as migration 6's version, passing the quantity on.
create or replace view public.fact_texts
with (security_invoker = true)
as
select
  f.id as fact_id,
  private.fact_text(
    k.text_template, f.body, f.value_number, f.value_text,
    about.name, rt.name, previous.value_number, f.quantity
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


-- Facts that need attention: one new code ---------------------------------------------------

-- quantity_not_expected: there's a quantity, but the Kind doesn't use one.
-- Otherwise the same as migration drop_fact_ref left it.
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
    k.changes_entity_type, k.text_template, k.adds_name, k.has_quantity,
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
  select 'quantity_not_expected'
  where not f.has_quantity and f.quantity is not null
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


-- Reader facts, with the quantity ------------------------------------------------------------

-- Same gating as before. Adds a quantity column, and {quantity} in the
-- sentence. The columns change, so the old function is dropped and recreated.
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
  quantity integer,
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
      ),
      f.quantity
    ),
    f.value_number, f.value_text, f.quantity,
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


-- Nothing uses the old sentence function any more.
drop function private.fact_text(text, text, numeric, text, text, text, numeric);
