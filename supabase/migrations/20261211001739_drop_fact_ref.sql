-- Removes facts.ref (page or location). Justin decided on 2026-12-10 that
-- he won't record it. No fact had one when this was written.
--
-- The fact_issues view was built from every column of facts (f.*), so
-- Postgres won't drop a column while the view exists. The view is dropped,
-- the column removed, and the view recreated exactly as migration
-- name_types left it. Its output (fact_id, issue) doesn't change.

drop view public.fact_issues;

alter table public.facts drop column ref;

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

-- Recreating the view resets its access, so set it again: Justin's account
-- reads it through RLS on the tables underneath (security_invoker).
revoke all on table public.fact_issues from anon, authenticated;
grant select on table public.fact_issues to authenticated;
