-- Splits the "Buff/Debuff" entity type into "Buff" and "Debuff", from
-- Justin's request on 2026-12-10. Nothing here is about the books.
--
-- The rename keeps the existing row, so anything already filed under
-- Buff/Debuff becomes Buff. (Nothing was, when this was written.)

update public.entity_types set name = 'Buff' where name = 'Buff/Debuff';

insert into public.entity_types (name, description) values ('Debuff', null);
