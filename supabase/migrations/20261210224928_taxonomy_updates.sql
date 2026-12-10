-- Changes to the starting taxonomy, from Justin's request on 2026-12-10.
-- Renames keep every link, so nothing that uses these terms changes.
-- Nothing here is about the books.


-- Entity types ------------------------------------------------------------------------

update public.entity_types set name = 'Location' where name = 'Place';
update public.entity_types set name = 'Key event' where name = 'Event';

insert into public.entity_types (name, description) values
  ('Deity', null),
  ('AI', null),
  ('System', 'The dungeon crawl as a whole');


-- Sub-types -----------------------------------------------------------------------------

-- Same meaning, new name, so the description stays.
update public.entity_subtypes s
set name = 'Native'
from public.entity_types t
where t.id = s.entity_type_id and t.name = 'Character' and s.name = 'Earthling';


-- Relationship types ----------------------------------------------------------------------

insert into public.relationship_types (name, inverse_name, is_symmetric, description) values
  ('sponsors', 'sponsored by', false, null);
