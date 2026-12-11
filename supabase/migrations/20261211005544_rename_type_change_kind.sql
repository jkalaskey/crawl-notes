-- Renames the "Type change" Kind to "Subject type change", and words its
-- description to match, from Justin's request on 2026-12-10. Nothing here is
-- about the books.
--
-- The Kind is found by its changes_entity_type switch, not its name, so the
-- rename keeps every link and the app keeps finding it.

update public.kinds
set name = 'Subject type change',
    description = 'The subject''s type changes or is revealed. Also records the new type'
where changes_entity_type;
