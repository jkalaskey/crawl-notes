-- Phase 4: what the Books screen needs to release a book and arrange its
-- chapters.
--
--   set_book_released   shows or hides everything in a book for readers
--   insert_chapter      adds a chapter anywhere in a book
--   update_chapter      renames a chapter and moves it within its book
--
-- (Deleting an empty chapter uses remove_chapter, from save_functions.)
--
-- They follow the pattern in save_functions and edit_functions: inputs start
-- with p_, all or nothing is saved, the history groups it as one action,
-- running one twice is harmless, and Row Level Security still lets only
-- admins write. "raise exception" refuses a change with a message the app
-- lists.
--
-- Facts point at a chapter's ID, never at its label or place, so nothing
-- here touches a fact.
--
-- No tables change here, and no rows are touched.


-- Releasing a book ----------------------------------------------------------------------

create function public.set_book_released(p_id uuid, p_is_released boolean)
returns uuid
language plpgsql
set search_path = ''
as $$
begin
  update public.books b set is_released = p_is_released where b.id = p_id;
  if not found then
    raise exception 'This book no longer exists.';
  end if;
  return p_id;
end;
$$;


-- Steps both chapter functions share ----------------------------------------------------

-- These two live in "private", so the app can't call them directly.

-- Puts a chapter right after another one in its book, or first when p_after_id
-- is empty, and gives every chapter its place from that.
create function private.place_chapter(p_id uuid, p_after_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  in_book uuid;
  after_place integer;
begin
  select c.book_id into in_book from public.chapters c where c.id = p_id;

  if p_after_id is not null then
    select c.sort_order into after_place
    from public.chapters c
    where c.id = p_after_id and c.book_id = in_book and c.id <> p_id;
    if after_place is null then
      raise exception 'The chapter it goes after no longer exists.';
    end if;
  end if;

  -- Everything up to the "after" chapter (0), then this one (1), then the
  -- rest (2). The numbers start where they did before, so a book that starts
  -- at 1 still does. It's one statement because "no two chapters share a
  -- place" is checked once the whole statement is done.
  update public.chapters c
  set sort_order = placed.place
  from (
    select
      o.id,
      min(o.sort_order) over () - 1 + row_number() over (
        order by
          case
            when o.id = p_id then 1
            when o.sort_order <= after_place then 0 -- never true when it goes first
            else 2
          end,
          o.sort_order
      ) as place
    from public.chapters o
    where o.book_id = in_book
  ) placed
  where c.id = placed.id and c.sort_order <> placed.place;
end;
$$;

-- Adds p_by to the label of every numbered chapter in a list. Named chapters
-- ("Interlude") are skipped. They change one at a time, starting from the end
-- they're moving toward, so no two share a label along the way: to go up by
-- one, 12 becomes 13 before 11 becomes 12.
create function private.shift_chapter_labels(p_ids uuid[], p_by numeric)
returns void
language plpgsql
set search_path = ''
as $$
declare
  chapter record;
begin
  for chapter in
    select c.id, btrim(c.label)::numeric as number
    from public.chapters c
    where c.id = any(p_ids) and btrim(c.label) ~ '^[0-9]+$'
    order by btrim(c.label)::numeric * -sign(p_by)
  loop
    if chapter.number + p_by < 0 then
      raise exception 'Renumbering would go below zero.';
    end if;
    update public.chapters c
    set label = (chapter.number + p_by)::text
    where c.id = chapter.id;
  end loop;
exception
  when unique_violation then
    raise exception 'Renumbering would give two chapters the same number.';
end;
$$;


-- Adding a chapter anywhere -------------------------------------------------------------

-- p_after_id is the chapter it goes after; empty puts it first in the book.
--
-- If the label is taken: with p_renumber, every numbered chapter after the new
-- one goes up by one to make room. Without it, the other device must have
-- added the same chapter, so the answer is that one's ID, like add_chapter.
create function public.insert_chapter(
  p_id uuid,
  p_book_id uuid,
  p_label text,
  p_after_id uuid default null,
  p_renumber boolean default false
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  taken_by uuid;
  after_place integer;
begin
  -- Lock the book until this is done, so two devices changing its chapters
  -- at the same moment take turns.
  perform 1 from public.books b where b.id = p_book_id for no key update;
  if not found then
    raise exception 'Its book no longer exists.';
  end if;

  -- A retry of a save that did get through.
  if exists (select 1 from public.chapters c where c.id = p_id) then
    return p_id;
  end if;

  select c.id into taken_by
  from public.chapters c
  where c.book_id = p_book_id and lower(btrim(c.label)) = lower(btrim(p_label));

  if taken_by is not null then
    if not p_renumber then
      return taken_by;
    end if;
    select c.sort_order into after_place from public.chapters c where c.id = p_after_id;
    perform private.shift_chapter_labels(
      array(
        select c.id from public.chapters c
        where c.book_id = p_book_id and (p_after_id is null or c.sort_order > after_place)
      ),
      1
    );
  end if;

  -- At the end first, then to its place.
  insert into public.chapters (id, book_id, sort_order, label)
  values (
    p_id,
    p_book_id,
    (select coalesce(max(c.sort_order), 0) + 1 from public.chapters c where c.book_id = p_book_id),
    btrim(p_label)
  );
  perform private.place_chapter(p_id, p_after_id);
  return p_id;
exception
  -- Its number belongs to a chapter before it, which renumbering leaves alone.
  when unique_violation then
    raise exception 'This book already has that chapter.';
end;
$$;


-- Renaming and moving a chapter ---------------------------------------------------------

-- With p_renumber, every numbered chapter after it goes up or down by as much
-- as its own number does: 7 becoming 8 also makes the old 8 a 9, and so on.
-- (A named chapter that takes a number in use pushes the rest up by one.)
-- Run twice, the number is already right the second time, so nothing shifts.
create function public.update_chapter(
  p_id uuid,
  p_label text,
  p_after_id uuid default null,
  p_renumber boolean default false
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  in_book uuid;
  old_label text;
  shift_by numeric := 0;
begin
  select c.book_id into in_book from public.chapters c where c.id = p_id;
  if in_book is null then
    raise exception 'This chapter was deleted on another device.';
  end if;
  perform 1 from public.books b where b.id = in_book for no key update;

  perform private.place_chapter(p_id, p_after_id);

  -- Read after the lock, so it's the label as it is now.
  select btrim(c.label) into old_label from public.chapters c where c.id = p_id;
  if p_renumber and btrim(p_label) ~ '^[0-9]+$' then
    if old_label ~ '^[0-9]+$' then
      shift_by := btrim(p_label)::numeric - old_label::numeric;
    elsif exists (
      select 1 from public.chapters c
      where c.book_id = in_book and c.id <> p_id and btrim(c.label) = btrim(p_label)
    ) then
      shift_by := 1;
    end if;
  end if;

  if shift_by <> 0 then
    perform private.shift_chapter_labels(
      array(
        select c.id
        from public.chapters c
        join public.chapters me on me.id = p_id
        where c.book_id = in_book
          and (
            c.sort_order > me.sort_order
            -- A numbered chapter shifts along with the rest, so its old
            -- number is free by the time another one needs it.
            or (c.id = p_id and old_label ~ '^[0-9]+$')
          )
      ),
      shift_by
    );
  end if;

  update public.chapters c set label = btrim(p_label)
  where c.id = p_id and c.label <> btrim(p_label);
  return p_id;
exception
  when unique_violation then
    raise exception 'This book already has that chapter.';
end;
$$;


-- Who can call them ---------------------------------------------------------------------

-- Signed-in users only, and Row Level Security narrows that to admins.
do $$
declare
  fn regprocedure;
begin
  for fn in
    select p.oid::regprocedure
    from pg_proc p
    where (
        p.pronamespace = 'public'::regnamespace
        and p.proname in ('set_book_released', 'insert_chapter', 'update_chapter')
      )
      or (
        p.pronamespace = 'private'::regnamespace
        and p.proname in ('place_chapter', 'shift_chapter_labels')
      )
  loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end;
$$;
