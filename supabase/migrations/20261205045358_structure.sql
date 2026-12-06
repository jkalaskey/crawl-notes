-- Phase 1, migration 2: the structure facts hang on.
--
--   series → books → chapters
--
-- Plus a view, chapter_positions, that works out each chapter's position
-- (the book's reading order × 1000 + the chapter's order in the book).
-- "Books" includes side works, such as a canonical side story that isn't
-- one of the numbered books: it gets a place in the reading order but no
-- book number. Facts will point at a
-- chapter, never at a position number, so chapters can be reordered or
-- inserted later without touching any facts.
--
-- Justin enters the series, books and chapters himself. This migration
-- creates empty tables only.


-- Series ----------------------------------------------------------------------

create table public.series (
  id uuid primary key default gen_random_uuid(),
  title text not null check (btrim(title) <> ''),
  -- A short, URL-friendly name: lowercase letters, digits and single dashes,
  -- such as "my-series". Used in web addresses later.
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);


-- Books -----------------------------------------------------------------------

create table public.books (
  id uuid primary key default gen_random_uuid(),
  -- "restrict": a series can't be deleted while it still has books.
  series_id uuid not null references public.series (id) on delete restrict,
  -- The book's published number, as in "Book 3". Only a label: it doesn't
  -- decide the order. Empty for a side work that isn't one of the numbered
  -- books.
  number integer check (number >= 1),
  -- Where the book sits in the story's timeline: 1, 2, 3… Positions are
  -- built from this, not from number. To fit a side work between two books,
  -- give it a slot and move the later books down one.
  reading_order integer not null check (reading_order >= 1),
  title text not null check (btrim(title) <> ''),
  -- True for a side work a reader might skip, such as a side story that
  -- follows a different character. How reader gating treats these is
  -- decided in the reader phase (see "Open decisions" in PROJECT.md).
  is_side_story boolean not null default false,
  -- The one switch that makes a book's facts, names and types visible to
  -- readers. Off until Justin finishes logging the book.
  is_released boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- Every main book has a number. Side works may or may not.
  constraint books_main_book_has_number check (is_side_story or number is not null),

  -- No two books in a series share a number, or a place in the reading
  -- order. "deferrable" lets a "reorder books" action swap two of them
  -- inside one save; the check then happens at the end of the save instead
  -- of after each row. (Several side works without a number are fine.)
  constraint books_series_number_key unique (series_id, number)
    deferrable initially immediate,
  constraint books_series_reading_order_key unique (series_id, reading_order)
    deferrable initially immediate
);

-- The unique rules above also create indexes that start with series_id, so
-- looking up a series' books is already fast. No separate index needed.


-- Chapters --------------------------------------------------------------------

create table public.chapters (
  id uuid primary key default gen_random_uuid(),
  -- "restrict": a book can't be deleted while it still has chapters. Later,
  -- facts will do the same for chapters, so a fact can never be orphaned.
  book_id uuid not null references public.books (id) on delete restrict,
  -- The chapter's order within its book: 0 for a prologue, then 1, 2, 3…
  -- Must stay under 1000, or it would spill into the next book's positions.
  sort_order integer not null check (sort_order between 0 and 999),
  -- What the chapter is called: "1", "Prologue", "Interlude 2".
  label text not null check (btrim(label) <> ''),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- No two chapters in a book share a place in the order. Deferrable for the
  -- same reason as books: reordering chapters swaps numbers inside one save.
  constraint chapters_book_sort_order_key unique (book_id, sort_order)
    deferrable initially immediate
);

-- No two chapters in a book share a label, ignoring case and extra spaces
-- ("Prologue" and " prologue " count as the same). Catches typing a chapter
-- twice. The index on (book_id, sort_order) above covers looking up a book's
-- chapters.
create unique index chapters_book_label_key
  on public.chapters (book_id, lower(btrim(label)));


-- Positions -------------------------------------------------------------------

-- One row per chapter, with its position worked out fresh every time it's
-- read, so it can never go out of date when books are reordered.
--
-- "security_invoker": the view follows the access rules of whoever is asking.
-- Without it, a view runs with its creator's permissions and skips Row Level
-- Security, which would leak unreleased books once readers exist.
create view public.chapter_positions
with (security_invoker = true)
as
select
  c.id as chapter_id,
  c.book_id,
  b.series_id,
  b.number as book_number,
  b.reading_order,
  c.sort_order,
  c.label,
  b.is_side_story,
  b.is_released,
  b.reading_order * 1000 + c.sort_order as position
from public.chapters c
join public.books b on b.id = c.book_id;


-- History and updated_at --------------------------------------------------------

select private.track_changes('public.series');
select private.track_changes('public.books');
select private.track_changes('public.chapters');


-- Access ----------------------------------------------------------------------

-- Same pattern for all three tables:
--   - Logged-out visitors get nothing. (Readers will come in later through
--     gated database functions, never these tables.)
--   - Signed-in users get table permissions, and the rule below narrows
--     them to admins only.

alter table public.series enable row level security;
alter table public.books enable row level security;
alter table public.chapters enable row level security;

revoke all on table public.series, public.books, public.chapters from anon, authenticated;
grant select, insert, update, delete
  on table public.series, public.books, public.chapters
  to authenticated;

revoke all on table public.chapter_positions from anon, authenticated;
grant select on table public.chapter_positions to authenticated;

create policy "Admins can do everything"
  on public.series for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy "Admins can do everything"
  on public.books for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy "Admins can do everything"
  on public.chapters for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));
