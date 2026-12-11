-- Adds Kinds for logging a character's classes and race, from Justin's
-- request on 2026-12-10, so the reader's character sheet can fill in its
-- Class and Race fields. Nothing here is about the books.
--
-- Classes are a running list: a character can have several at once, so
-- they're logged like items, with "gained" and "lost" facts. A class change
-- is a Class lost and a Class gained, grouped under one lead fact.
--
-- Race is one at a time: the newest Race fact is the current race, the
-- same way Level works. A change is just a new Race fact.
--
-- No kind_entity_types rows, so like every other Kind these are offered for
-- every subject type until Justin narrows them.


-- The Kinds ------------------------------------------------------------------------------

insert into public.kinds
  (name, description, value_type, value_required, needs_related_entity, needs_relationship_type, changes_entity_type, text_template)
values
  ('Class gained', 'Gains a class. A character can have more than one', 'none', false, true, false, false, 'Class gained: {about}'),
  ('Class lost', 'Loses a class. For a class change, log Class lost and Class gained together', 'none', false, true, false, false, 'Class lost: {about}'),
  ('Race', 'The race at this point. A newer Race fact replaces the old one', 'none', false, true, false, false, 'Race: {about}');


-- What the "About" picker offers ------------------------------------------------------

insert into public.kind_related_entity_types (kind_id, entity_type_id)
select k.id, t.id
from (values
  ('Class gained', 'Class'),
  ('Class lost', 'Class'),
  ('Race', 'Race')
) as pair (kind_name, type_name)
join public.kinds k on k.name = pair.kind_name
join public.entity_types t on t.name = pair.type_name;


-- Status change ---------------------------------------------------------------------------

-- Point class and race changes to their own Kinds, so they're never logged
-- two ways. Only the description changes.
update public.kinds
set description = 'Dies, transforms, is destroyed, is promoted and so on. Class and race changes use their own Kinds'
where name = 'Status change';
