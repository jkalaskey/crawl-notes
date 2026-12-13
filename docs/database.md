# Crawl Notes database reference

A plain-language guide to the Crawl Notes database. It describes what exists today, what is planned, and how the pieces fit together. All examples use placeholders such as "[Book A]" and "Test Character". They are not real book content.

Sources: `PROJECT.md`, `CLAUDE.md`, the files in `supabase/migrations/`, and the tests in `tests/db/`. If this guide and those files ever disagree, the files win.

## 1. Overview

### What the database is for

Crawl Notes stores facts you log while re-reading. Every fact is tied to the chapter where it is revealed. Later, a reader app will let someone set how far they have read, and it will show only the facts up to that point.

That is the big idea: **facts are tied to chapters, and readers only see what they have reached.** Hiding things that a reader has not reached yet is called spoiler gating. It is a correctness requirement, not a nice-to-have.

A **database** is a set of **tables**. A table is like a spreadsheet: each **row** is one record (one book, one chapter) and each **column** (also called a field) is one piece of information about it. The database here is **Postgres**, hosted by **Supabase**.

### What exists now and what is planned

| Part                                                                              | Status | Where                                   |
| --------------------------------------------------------------------------------- | ------ | --------------------------------------- |
| `admins` table and the `is_admin()` check                                         | Built  | Migration 0 (admins)                    |
| Fuzzy text matching (`pg_trgm`), `updated_at` trigger, `audit_log` table          | Built  | Migration 1 (foundations)               |
| `series`, `books`, `chapters` tables, `chapter_positions` view                    | Built  | Migration 2 (structure)                 |
| Taxonomy tables and starting list (entity types, Kinds, relationship types, tags) | Built  | Migration 3 (taxonomy)                  |
| Content tables (entities, names, type reveals, facts, fact tags), `fact_issues`   | Built  | Migration 4 (content)                   |
| Spoiler gating functions for readers (closed until the reader phase)              | Built  | Migration 5 (reader_gating)             |
| Sentence templates on Kinds, grouped facts                                        | Built  | Migration 6 (fact_templates_and_groups) |
| Entity sub-types, Mob/Boss/Pet types, sub-types for readers                       | Built  | Migration 7 (entity_subtypes)           |
| Renamed and added types, Native, "sponsors" relationship                          | Built  | Migration 8 (taxonomy_updates)          |
| Name types, the "New name" Kind, main names for readers, `reader_names`           | Built  | Migration 9 (name_types)                |
| Buff and Debuff as separate types                                                 | Built  | Migration 10 (split_buff_debuff)        |
| No page or location on facts                                                      | Built  | Migration 11 (drop_fact_ref)            |
| "Type change" Kind renamed to "Subject type change"                               | Built  | Migration 12 (rename_type_change_kind)  |
| Class gained, Class lost, and Race Kinds                                          | Built  | Migration 13 (class_and_race_kinds)     |
| Quantities on facts                                                               | Built  | Migration 14 (fact_quantity)            |
| `author_settings` table, and the functions the entry form saves with              | Built  | Migration 15 (save_functions)           |
| Functions that edit and delete facts and subjects                                 | Built  | Migration 16 (edit_functions)           |
| Functions that release a book, and insert, rename, and move chapters              | Built  | Migration 17 (chapter_functions)        |

The migration files are `admins` (Phase 0), then `foundations`, `structure`, `taxonomy`, `content`, `reader_gating`, and `fact_templates_and_groups` (Phase 1, migrations 1–6), then `entity_subtypes`, `taxonomy_updates`, `name_types`, `split_buff_debuff`, `drop_fact_ref`, `rename_type_change_kind`, `class_and_race_kinds`, `fact_quantity`, `save_functions`, `edit_functions`, and `chapter_functions` (migrations 7–17).

No migration contains series, book or chapter data: you add those yourself. The only data a migration adds is the starting taxonomy list from `PROJECT.md`, which you can edit like any other row.

## 2. Tables that exist now

Terms used below:

- **Constraint:** a rule the database enforces on its own. If you break one, the save is refused with an error that names the constraint.
- **Foreign key:** a field that points at a row in another table, such as a book pointing at its series. The database refuses a pointer to a row that does not exist.
- **UUID:** a long random ID like `3f2b8c1e-...`. It is the standard ID for most tables here.
- **timestamptz:** a date and time that includes the time zone.

### admins

**What it is for:** the list of accounts allowed to write. Right now that is only you.

| Field        | What it holds                          | Required? | Notes                                                                                                     |
| ------------ | -------------------------------------- | --------- | --------------------------------------------------------------------------------------------------------- |
| `user_id`    | The login account (from Supabase Auth) | Yes       | This is the primary key, so each account can appear once. Deleting the account removes its admin row too. |
| `created_at` | When the row was added                 | Yes       | Filled in automatically.                                                                                  |

Rules the database enforces:

- Nobody can add, change or delete admin rows through the app. Rows are added by hand in the Supabase SQL Editor (see `README.md`, step 8).
- A signed-in user can see only their own admin row. That is how the app can ask "am I an admin?".
- Logged-out visitors cannot touch the table at all.

### author_settings

**What it is for:** remembering the chapter you're on in the entry form, so your phone and desktop agree. One row per author: `user_id` and `current_chapter_id`. You can only see and change your own. Removing the chapter empties `current_chapter_id`, and the app then starts at the first chapter. Changes aren't recorded in `audit_log`, because they aren't content.

### audit_log

**What it is for:** the history of changes. It is described in detail in section 4. You never type into it. Database triggers write to it.

| Field             | What it holds                                    | Required? | Notes                                                                                   |
| ----------------- | ------------------------------------------------ | --------- | --------------------------------------------------------------------------------------- |
| `id`              | A counting number (1, 2, 3, ...)                 | Yes       | Automatic. It records the exact order of changes. It is not a UUID.                     |
| `table_name`      | Which table changed, such as `books`             | Yes       |                                                                                         |
| `row_id`          | The `id` of the row that changed                 | No        | Empty only for a table with no `id` column.                                             |
| `operation`       | `INSERT`, `UPDATE` or `DELETE`                   | Yes       | Anything else is refused.                                                               |
| `old_row`         | The whole row as it was before the change        | No        | Empty for `INSERT`, because nothing existed before.                                     |
| `change_group_id` | A UUID shared by every change made in one action | Yes       | See section 4.                                                                          |
| `changed_by`      | The account that made the change                 | No        | Empty when the change came from the Supabase dashboard or SQL Editor.                   |
| `created_at`      | When the change was recorded                     | Yes       | Several changes in one save share the same time, so use `id` for order, not this field. |

Rules the database enforces:

- `operation` must be one of the three words above.
- Nobody can write to this table through the app, not even an admin. Only the triggers write to it.
- Admins can read it. Other signed-in users and logged-out visitors cannot.

### series

**What it is for:** the series a set of books belongs to. One row for now. The schema allows more than one series, but there is no screen for that.

| Field        | What it holds                                  | Required? | Notes                                                        |
| ------------ | ---------------------------------------------- | --------- | ------------------------------------------------------------ |
| `id`         | UUID                                           | Yes       | Automatic.                                                   |
| `title`      | The series title                               | Yes       | Cannot be blank.                                             |
| `slug`       | A short web-friendly name, such as `my-series` | Yes       | Lowercase letters, digits and single dashes. Must be unique. |
| `created_at` | When the row was added                         | Yes       | Automatic.                                                   |
| `updated_at` | When the row last changed                      | Yes       | Kept current by a trigger (see section 4).                   |

Rules the database enforces:

- `series_title_check`: the title cannot be empty or only spaces. (This constraint name is generated by Postgres. Your error message may show a slightly different generated name, but it will say "check constraint".)
- `series_slug_check`: the slug must be lowercase letters and digits, with single dashes between groups. "Has Spaces", "trailing-" and "Has-Caps" are all refused.
- `series_slug_key`: two series cannot share a slug.
- A series cannot be deleted while it still has books.

### books

**What it is for:** one row per book. A "book" includes side works, such as a side story that is not one of the numbered books.

| Field           | What it holds                                             | Required?           | Notes                                                                                                              |
| --------------- | --------------------------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `id`            | UUID                                                      | Yes                 | Automatic.                                                                                                         |
| `series_id`     | Which series the book belongs to                          | Yes                 | Foreign key to `series`.                                                                                           |
| `number`        | The published label, as in "Book 3"                       | Main books only     | A whole number, 1 or higher. Only a label. It does not decide order. Leave empty for a side work without a number. |
| `reading_order` | Where the book sits in the story's timeline: 1, 2, 3, ... | Yes                 | A whole number, 1 or higher. Positions are built from this.                                                        |
| `title`         | The book title                                            | Yes                 | Cannot be blank.                                                                                                   |
| `is_side_story` | True for a side work a reader might skip                  | Yes (default false) | See the open decision in section 9.                                                                                |
| `is_released`   | True when the book is finished and public                 | Yes (default false) | The one switch that makes a book's content visible to readers.                                                     |
| `created_at`    | When the row was added                                    | Yes                 | Automatic.                                                                                                         |
| `updated_at`    | When the row last changed                                 | Yes                 | Kept current by a trigger.                                                                                         |

Rules the database enforces:

- `books_main_book_has_number`: if `is_side_story` is false, `number` must be filled in. Side works may leave it empty.
- `books_series_number_key`: no two books in a series share a `number`. Several side works with an empty number are fine, because empty is not treated as a match.
- `books_series_reading_order_key`: no two books in a series share a `reading_order`.
- A check constraint refuses a `number` or `reading_order` below 1, and a blank `title`.
- A book cannot be deleted while it still has chapters.

The two "no two books share" rules are **deferrable**. Normally Postgres checks them after every single row. "Deferrable" means a single save that changes several rows can wait and check at the end. That is what lets a future "reorder books" action swap two books inside one save.

#### number versus reading_order

- `number` is the **label** on the cover: "Book 3". It never changes how things are ordered.
- `reading_order` is the **timeline**: where the book falls in the story. Positions are calculated from this.
- `is_side_story` marks a side work. It can sit anywhere in the reading order and need not have a number.

If the published numbers and the story timeline ever disagree, change `reading_order` and leave `number` alone. Changing only `number` does not move any position.

#### Worked example: slotting a side story between two books

Start with two books and one chapter each:

| Title    | number | reading_order | is_side_story | Chapter 1 position |
| -------- | ------ | ------------- | ------------- | ------------------ |
| [Book A] | 1      | 1             | false         | 1001               |
| [Book B] | 2      | 2             | false         | 2001               |

You want [Side Story A] to be read between them. Do this in order:

1. Change [Book B]'s `reading_order` from 2 to 3. Leave its `number` at 2.
2. Add [Side Story A] with `reading_order` 2, `number` empty and `is_side_story` true.
3. Add its chapters.

Result:

| Title          | number | reading_order | is_side_story | Chapter 1 position |
| -------------- | ------ | ------------- | ------------- | ------------------ |
| [Book A]       | 1      | 1             | false         | 1001               |
| [Side Story A] | empty  | 2             | true          | 2001               |
| [Book B]       | 2      | 3             | false         | 3001               |

No chapter row was touched. [Book B] is still labeled "Book 2", but its chapters now sit at positions 3001 and up. With more than two books, move the **last** book first, then the one before it, and so on. Otherwise you would briefly put two books in the same slot and the save would be refused.

#### Dashboard tip: swapping two books

The Supabase Table Editor saves **one row at a time**, and the "no two books share" rules are checked straight away. So you cannot swap two books' `reading_order` directly: after the first edit, two books would hold the same number.

Use a temporary unused slot:

1. Set book 1's `reading_order` to an unused number such as 99.
2. Set book 2's `reading_order` to the old value of book 1.
3. Set book 1's `reading_order` to the old value of book 2.

The same trick works for chapter `sort_order` and for `number`.

### chapters

**What it is for:** one row per chapter, including prologues and interludes. You enter the chapter list for each book yourself: from the entry form as you read, or on the Books screen, which can also insert, rename, and move them.

| Field        | What it holds                                              | Required? | Notes                                                                 |
| ------------ | ---------------------------------------------------------- | --------- | --------------------------------------------------------------------- |
| `id`         | UUID                                                       | Yes       | Automatic.                                                            |
| `book_id`    | Which book the chapter is in                               | Yes       | Foreign key to `books`.                                               |
| `sort_order` | The chapter's order within its book                        | Yes       | 0 to 999. Use 0 for a prologue, then 1, 2, 3, ... See the rule below. |
| `label`      | What the chapter is called: "1", "Prologue", "Interlude 2" | Yes       | Cannot be blank.                                                      |
| `created_at` | When the row was added                                     | Yes       | Automatic.                                                            |
| `updated_at` | When the row last changed                                  | Yes       | Kept current by a trigger.                                            |

Rules the database enforces:

- `chapters_book_sort_order_key`: no two chapters in a book share a `sort_order`. Deferrable, like the book rules.
- `chapters_book_label_key`: no two chapters in a book share a label, ignoring capital letters and extra spaces. "Prologue" and " prologue " count as the same. This catches typing a chapter twice.
- A check constraint keeps `sort_order` between 0 and 999. It must stay under 1000, or the position number would spill into the next book's range (see section 3).
- A check constraint refuses a blank `label`.
- A book cannot be deleted while it still has chapters. Later, facts will protect chapters the same way, so a fact can never point at a missing chapter.

Chapters have no `is_released` field. A chapter counts as released when its book is.

### chapter_positions (a view)

A **view** is a saved question. It looks like a table but holds no data of its own. Each time you read it, the database works out the answer from the real tables.

`chapter_positions` has one row per chapter:

| Field           | What it holds                                                 |
| --------------- | ------------------------------------------------------------- |
| `chapter_id`    | The chapter                                                   |
| `book_id`       | The chapter's book                                            |
| `series_id`     | The book's series                                             |
| `book_number`   | The book's `number` label (empty for a side work without one) |
| `reading_order` | The book's `reading_order`                                    |
| `sort_order`    | The chapter's `sort_order`                                    |
| `label`         | The chapter's `label`                                         |
| `is_side_story` | Whether the book is a side story                              |
| `is_released`   | Whether the book is released                                  |
| `position`      | `reading_order * 1000 + sort_order`                           |

The view follows the access rules of whoever reads it. See section 5.

### Taxonomy tables

The vocabulary facts are filed with, shared across every series. All of it is data, not code, so you can add, rename or remove terms from the app (or the Table Editor) without a migration. Migrations 3, 7, 8, and 9 loaded the starting list from `PROJECT.md`: 24 entity types, 16 sub-types, 2 name types, 17 Kinds, and 8 relationship types. There are no tags yet.

**Names in every list are unique ignoring capitals and extra spaces.** "Loot box", "loot box" and " Loot box " count as the same name. The database compares names using `private.normalize_name()`, which lowercases, squeezes runs of spaces to one and trims the ends. A clash shows up as an error ending in `_name_key`, such as `tags_name_key`. Names can't be blank.

Every taxonomy table has `id`, `created_at` and `updated_at`, filled in automatically. They're left out of the field tables below.

#### entity_types

What an entity can be: Character, Location, Item, and so on.

| Field                | What it holds                                                                                         | Required?         |
| -------------------- | ----------------------------------------------------------------------------------------------------- | ----------------- |
| `name`               | The type's name                                                                                       | Yes               |
| `description`        | When to use it, in your own words                                                                     | No                |
| `comes_in_multiples` | Whether things of this type come several at once. On for Item, Loot box, and Mob in the starting list | Yes (default off) |

#### entity_subtypes

A finer kind within one entity type: Character → Native, Item → Consumable, Loot box → Bronze. Optional: an entity doesn't need one, even when its type has some.

| Field            | What it holds                     | Required? |
| ---------------- | --------------------------------- | --------- |
| `entity_type_id` | The type it belongs to            | Yes       |
| `name`           | The sub-type's name               | Yes       |
| `description`    | When to use it, in your own words | No        |

- Names are unique **within a type** (`entity_subtypes_name_key`), ignoring capitals and extra spaces. Two types can each have a sub-type with the same name.
- Kinds follow the type, not the sub-type, so `kind_entity_types` links Kinds to types only.
- Deleting an unused type deletes its sub-types too. A sub-type that a type reveal uses can't be deleted or moved to another type.

#### kinds

What sort of fact a fact is: Description, Stat, Item gained and so on. Each Kind's switches decide which fields the entry form shows.

| Field                     | What it holds                                                                                                                                           | Required?            |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| `name`                    | The Kind's name                                                                                                                                         | Yes                  |
| `description`             | Its definition, which keeps entries consistent over months                                                                                              | No                   |
| `value_type`              | Which value field the form shows: `none`, `number` or `text`                                                                                            | Yes (default `none`) |
| `value_required`          | Whether the value must be filled in                                                                                                                     | Yes (default off)    |
| `needs_related_entity`    | Shows the "About" picker: the item, stat, spell, or other entity the fact points at                                                                     | Yes (default off)    |
| `needs_relationship_type` | Shows the relationship type picker ("member of", "allied with")                                                                                         | Yes (default off)    |
| `changes_entity_type`     | Marks the "Subject type change" Kind, which also records the entity's new type. The app finds it by this switch, so you can rename the Kind freely      | Yes (default off)    |
| `adds_name`               | Marks the "New name" Kind, which also records a name. Found by this switch too                                                                          | Yes (default off)    |
| `has_quantity`            | Whether facts of this Kind can have a quantity. On for Item gained, Item lost, Appears, and Status change in the starting list (see "Quantities" below) | Yes (default off)    |
| `text_template`           | A sentence template, such as `Status change: {value}`, so facts of this Kind don't need typing (see "Sentence templates" below)                         | No                   |

Rules:

- `kinds_required_value_needs_type`: a value can't be required when `value_type` is `none`.
- `kinds_relationship_needs_related_entity`: a Kind with the relationship picker must also have the "About" picker, because a relationship always points at another entity.
- `kinds_one_type_change_key`: only one Kind can have `changes_entity_type` on.
- `kinds_one_adds_name_key`: only one Kind can have `adds_name` on.
- `kinds_one_job`: a Kind can't have both `changes_entity_type` and `adds_name` on.
- `value_type` must be one of `none`, `number` or `text`.

In the starting list, Stat, Level and Ability level require a number. Status change has optional text: a short status label such as "Petrified", which lets the reader app show an entity's current status later. Skip it when there's no clean one-word state.

#### name_types

What sort of name a name is: Name, Nickname, and any you add.

| Field          | What it holds                                                                                                                                | Required?         |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| `name`         | The name type's name                                                                                                                         | Yes               |
| `description`  | When to use it                                                                                                                               | No                |
| `is_main_name` | On: names of this type are the subject's name, and readers see the newest one. Off: listed as "also known as", never replacing the main name | Yes (default off) |

The starting list has Name (on) and Nickname (off). A name type in use can't be deleted.

#### kind_entity_types

Which Kinds the entry form offers for a subject of a given type. Each row links one Kind to one entity type (`kind_id`, `entity_type_id`).

- **A Kind with no rows here is offered for every type.** The starting list has none, so every Kind starts out available everywhere.
- **Adding rows narrows that Kind.** Linking "Level" to Character and Mob means only those two types see "Level". Kinds you haven't linked keep showing everywhere.
- Each pair can only be linked once (`kind_entity_types_pair_key`).

#### kind_related_entity_types

Which entity types the "About" picker offers for a Kind. Same shape and same rule: no rows means the picker offers every type. The starting list links Stat → Stat, Ability gained and Ability level → Spell or Skill, Item gained and Item lost → Item or Loot box, Class gained and Class lost → Class, Race → Race, and Achievement earned → Achievement or Title. The relationship Kinds have no rows, so they can point at anything.

Deleting a Kind or an entity type also removes its rows in both linking tables. Kinds, types, relationship types, and tags that are in use can't be deleted: the save is refused with a `foreign key` error. Rename or merge them instead.

#### relationship_types

How two entities are connected.

| Field          | What it holds                                      | Required?              |
| -------------- | -------------------------------------------------- | ---------------------- |
| `name`         | How it reads from the subject's side: "mentor of"  | Yes                    |
| `inverse_name` | How it reads from the other side: "mentored by"    | Only for one-way types |
| `is_symmetric` | On when it reads the same both ways: "allied with" | Yes (default off)      |
| `description`  | When to use it                                     | No                     |

Rule `relationship_types_inverse_matches_symmetry`: a two-way (symmetric) type has no inverse name, and a one-way type must have one.

#### tags

Labels for facts. Tags go on facts only, never on whole entities: a tag on an entity would have no chapter attached and could leak spoilers. Fields: `name` (required) and `description`.

### Content tables

Everything you log. Each name, type and fact points at the chapter where it's revealed, which is what spoiler gating filters on. These tables also have `id`, `created_at` and `updated_at`.

#### entities

One row per thing in the world. Almost nothing about it is fixed, because even names and types are revealed over time.

| Field                   | What it holds                                                                          | Required? |
| ----------------------- | -------------------------------------------------------------------------------------- | --------- |
| `series_id`             | The series it belongs to                                                               | Yes       |
| `internal_name`         | A label for you only, to tell apart entities that share a name ("Bob, the shopkeeper") | No        |
| `notes`                 | Notes for you only                                                                     | No        |
| `merged_into_entity_id` | Set when this entity was merged into another (see "Merges" below)                      | No        |

Readers never see `internal_name` or `notes`. The label doesn't have to be unique.

#### entity_names

Every name an entity goes by: real names, nicknames, aliases, and titles. Fields: `entity_id`, `name`, `name_type_id` (required), `revealed_at_chapter_id`, `is_display_name` (the name you see in the authoring tool; readers see their own, see rule 3 in section 6), and `fact_id` (the "New name" fact that recorded it, if any; deleting that fact deletes the name). Names don't have to be unique, because two characters can share one. Each entity has at most one display name (`entity_names_one_display_name_key`).

#### entity_type_reveals

An entity's type and sub-type over time. Fields: `entity_id`, `entity_type_id`, `entity_subtype_id` (optional), `revealed_at_chapter_id`, and `fact_id`. The newest one in story order is the entity's type and sub-type at that point. A newer row with no sub-type means no sub-type from then on.

- One type per entity per chapter (`entity_type_reveals_entity_chapter_key`), so "the newest" is never a tie.
- The sub-type must belong to the row's type (`entity_type_reveals_subtype_fkey`), so a reveal can't pair Item with a Character sub-type.
- `fact_id` links a reveal to the "Subject type change" fact that recorded it. Deleting that fact deletes the reveal with it. The first type, picked when you create an entity, has no fact.
- An entity is never left without a type. If a "Subject type change" took the place of the first type (see "One type per chapter" under Save functions), deleting that fact keeps its type as the first one. You can then correct it with Edit on the subject's page.

#### facts

One claim about an entity, in your words.

| Field                    | What it holds                                                                                   | Required?               |
| ------------------------ | ----------------------------------------------------------------------------------------------- | ----------------------- |
| `entity_id`              | The subject                                                                                     | Yes                     |
| `kind_id`                | What sort of fact it is                                                                         | Yes                     |
| `related_entity_id`      | The "About" entity: the item, stat, spell, or other entity it points at                         | No                      |
| `relationship_type_id`   | For relationship facts                                                                          | No                      |
| `body`                   | The fact, in your words. Never quoted book text. Can be left empty when the Kind has a template | Only without a template |
| `value_number`           | A number value, such as a stat                                                                  | No                      |
| `value_text`             | A text value, such as a status                                                                  | No                      |
| `quantity`               | How many this fact is about, such as 5 loot boxes gained. Empty counts as 1                     | No                      |
| `revealed_at_chapter_id` | The chapter where it's revealed                                                                 | Yes                     |
| `sequence`               | Its place in the chapter's list, across all entities                                            | Filled in for you       |
| `supersedes_fact_id`     | The older fact this one replaces inside the story (a retcon or a lie revealed)                  | No                      |
| `parent_fact_id`         | The lead fact this one is grouped under (see "Grouped facts" below)                             | No                      |

Rules the database enforces:

- `facts_related_entity_not_subject`: the About entity can't be the subject.
- `facts_relationship_needs_related_entity`: a relationship type needs an About entity.
- `facts_one_value`: at most one of the two value fields.
- `facts_not_superseding_itself`: a fact can't replace itself.
- `facts_quantity_check`: a quantity is a whole number, 1 or more.
- `facts_chapter_sequence_key`: no two facts share a place in a chapter. Leave `sequence` empty and the fact goes to the end of its chapter. Move a fact to another chapter and it goes to the end of that one.
- A fact can't be deleted while a newer fact replaces it. Remove the link first.

Rules that depend on the Kind's settings ("Stat needs a number") aren't enforced on save, because Kinds change over time. The `fact_issues` view lists them instead.

#### fact_tags

Links facts to tags (`fact_id`, `tag_id`), each pair once (`fact_tags_pair_key`). Deleting a fact removes its tag links.

#### fact_issues (a view)

Facts that need attention, one row per problem: `fact_id` and an `issue` code. It's the list behind the Phase 4 cleanup screen.

| Code                        | Meaning                                                  |
| --------------------------- | -------------------------------------------------------- |
| `value_missing`             | The Kind requires a value and there isn't one            |
| `value_not_expected`        | There's a value but the Kind has no value field          |
| `value_wrong_type`          | A number where the Kind wants text, or the reverse       |
| `quantity_not_expected`     | There's a quantity but the Kind doesn't use one          |
| `about_missing`             | The Kind needs an About entity and there isn't one       |
| `about_not_expected`        | There's an About entity the Kind doesn't use             |
| `about_type_not_allowed`    | The About entity's newest type isn't one the Kind allows |
| `relationship_missing`      | The Kind needs a relationship type and there isn't one   |
| `relationship_not_expected` | There's a relationship type the Kind doesn't use         |
| `kind_not_for_type`         | The subject's newest type isn't one the Kind is for      |
| `type_change_not_recorded`  | A "Subject type change" fact with no type reveal         |
| `type_reveal_mismatch`      | Its type reveal is on another entity or chapter          |
| `name_not_recorded`         | A "New name" fact with no name linked to it              |
| `name_mismatch`             | Its name is on another entity or chapter                 |
| `supersedes_later_fact`     | It replaces a fact revealed after it                     |
| `wrong_series`              | Its chapter or About entity is from another series       |
| `text_missing`              | No typed text, and the Kind has no template              |

#### Sentence templates

A Kind can have a `text_template`. A fact of that Kind can leave `body` empty, and the sentence is built from what you entered each time the fact is read. Typed text always wins over the template.

| Placeholder      | Becomes                                                                                                                                                    |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `{value}`        | The value field: "Unconscious", "10" (whole numbers without trailing zeros)                                                                                |
| `{about}`        | The About entity's name                                                                                                                                    |
| `{relationship}` | The relationship type, from the subject's side: "mentor of"                                                                                                |
| `{quantity}`     | "×5", or nothing when there's only one                                                                                                                     |
| `{change}`       | "raises to", "lowers to", or "stays at", compared with the previous value for the same subject, Kind, and About entity. "is" when there's no earlier value |

Starting templates (edit them freely): Status change, Stat, Level, Ability gained, Ability level, Item gained, Item lost, Achievement earned, Relationship starts, and Relationship ends. Kinds about writing, like Description and Trait, have none.

**Why built on read, not saved:** a saved sentence would freeze names. "Item gained: {about}" saved today would use the item's name as you know it, which could be a secret name a Book 1 reader mustn't see. Built on read, you see each entity by its display name (the `fact_texts` view), and readers see only names they've reached. Renames and template edits show up everywhere at once. `{change}` also compares only with values the reader has seen, so skipping a side story can change "lowers to" into "raises to".

#### Quantities

Some things come several at once: five loot boxes, three mobs. The form shows a Quantity field when two switches are both on:

1. The Kind's `has_quantity`.
2. `comes_in_multiples` on the type of the thing being counted. That's the About entity ("gains 5 of [Item A]"), or the subject when the Kind has no About entity ("5 of [Mob A] appear"). So "Appears" and "Status change" ask for a quantity for a mob, but not for a character.

**A quantity is not a value.** `value_number` says what a number is now: "Level is 10". `quantity` says how many this one fact adds or takes away: 5 more.

**Totals are never stored.** Gained 5, then lost 3, leaves 2: that's worked out from the facts each time, so correcting a fact corrects the total, and a reader's total only counts chapters they've reached. The reader app shows it (Phase 7).

#### Grouped facts

A fact can be grouped under a lead fact (`parent_fact_id`), for things that happen at the same time because of one action: "[Hit by a spell]", then "Status change: Unconscious" and "Stat: Dexterity raises to 10".

- One level only: a grouped fact can't have its own group.
- A grouped fact always shares its lead fact's chapter. Move the lead and its group moves with it, in the same order. To move a grouped fact on its own, take it out of the group first.
- Grouped facts can be about other entities than the lead fact.
- A lead fact can't be deleted while facts are grouped under it.
- Readers see grouped facts right after their lead fact. If the lead is still hidden from a reader, each grouped fact shows on its own.

#### Merges

You merge entities yourself, from the Phase 4 cleanup tools. The database never merges anything on its own. Merging B into A moves B's facts, names, and type reveals to A and sets B's `merged_into_entity_id` to A. B isn't deleted. From then on:

- Any save that points at B lands on A instead. A fact you queued offline before the merge still ends up in the right place.
- If A is later merged into C, B points straight at C.
- An entity can't be merged into itself, even through a chain of merges, or into an entity from another series.

Fuzzy-matching indexes on entity names and fact text power the "did you mean…" warnings.

### Save functions

The authoring screens never write to the tables directly. They call one **function** (a named piece of code stored in the database) per thing it saves.

| Function                                                            | What it does                                                                                                                 |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `save_fact`                                                         | Adds a fact and its tags, plus the new type or new name for the two Kinds that record one                                    |
| `save_entity`                                                       | Adds a subject with its first name and type                                                                                  |
| `update_fact`                                                       | Changes a fact, its tags, and the type or name it recorded. In another chapter it goes to the end                            |
| `delete_fact`                                                       | Deletes a fact, with the type or name it recorded                                                                            |
| `update_entity`                                                     | Changes a subject's first name and type, where it first appears, the name shown in the tool, and its private label and notes |
| `delete_entity`                                                     | Deletes a subject that isn't in any fact                                                                                     |
| `add_chapter`                                                       | Adds a chapter at the end of a book                                                                                          |
| `insert_chapter`                                                    | Adds a chapter anywhere in a book. Can renumber the chapters after it                                                        |
| `update_chapter`                                                    | Renames a chapter and moves it within its book. Can renumber the chapters after it                                           |
| `set_book_released`                                                 | Releases a book to readers, or takes it back                                                                                 |
| `remove_chapter`                                                    | Removes a chapter, unless something points at it                                                                             |
| `set_current_chapter`                                               | Remembers the chapter you're on                                                                                              |
| `add_kind`                                                          | Adds a Kind, offered for one type                                                                                            |
| `set_kind_for_type`                                                 | Turns a Kind on or off for a type. Won't turn off the last one, because a Kind with no types listed is offered for all       |
| `add_tag`, `add_entity_type`, `add_entity_subtype`, `add_name_type` | Add a term                                                                                                                   |

Why functions:

- **All or nothing.** A fact with two tags is three rows. Either all three are saved or none are, and the history treats them as one action.
- **Safe to repeat.** When the signal drops, the app can't always tell whether a save got through, so it sends it again. A function that sees an ID it already has does nothing.
- **Two devices can add the same thing.** If your phone already added a tag with that name, the function returns that tag's ID and the app switches to it.

They run with the caller's own access, so only admins can save with them. `tests/db/saving.test.ts`, `tests/db/editing.test.ts`, and `tests/db/chapters.test.ts` check all of this.

**One type per chapter:** a "Subject type change" logged in the chapter where the subject first appears replaces its first type, because a subject has one type per chapter.

**Editing sends the whole form.** `update_fact` and `update_entity` take every field, not only the changed ones, and a field left out is emptied. If both devices edit the same thing, the last save wins, and the history keeps the earlier version. If the fact or subject was deleted on the other device, the edit is refused and stays listed in the app, so what you typed isn't lost.

**What can't be deleted:** a fact with others grouped under it, a fact that a newer one replaces, and a subject that any fact involves.

**Renumbering chapters.** If a chapter was skipped, inserting it under a number that's taken can push every numbered chapter after it up by one. Changing a chapter's number can shift the ones after it by the same amount, up or down. Only labels change: facts point at a chapter's ID, so they stay in the chapter they were logged in. Named chapters ("Interlude") keep their names. If two chapters would end up with the same number, nothing is saved.

## 3. How positions work

A **position** is a single number for "where a reader is". It is worked out like this:

```
position = book's reading_order * 1000 + chapter's sort_order
```

For example, chapter 12 of the book at `reading_order` 3 has position 3012. A prologue (`sort_order` 0) of that book is 3000. A bigger position always means "later in the story".

This is why `sort_order` must stay below 1000: otherwise chapter 1000 of book 3 (4000) would collide with the prologue of book 4.

### Why it is a view and not a stored number

A stored number would have to be updated every time a book moves, and it could be forgotten. A column also cannot read from another table. A view is recalculated each time, so it cannot go out of date when you reorder books.

### Why facts point at chapters

Facts (planned) will store a `chapter_id`, never a position number. That means you can insert a side story, reorder books or add a missing chapter later, and no fact needs to be edited. The positions simply recalculate.

## 4. History and undo (audit_log)

**What it is for:** you can see what changed, and you can undo it.

A **trigger** is a small piece of code that the database runs automatically when something happens to a table, such as a row being saved. Triggers are how history is recorded, so nobody has to remember to do it.

### What is recorded

Every new row, update and delete in a tracked table gets one `audit_log` row:

| Operation | What `old_row` holds                | To undo it                        |
| --------- | ----------------------------------- | --------------------------------- |
| `INSERT`  | Empty (nothing existed before)      | Delete the row with that `row_id` |
| `UPDATE`  | The row as it was before the change | Put the old values back           |
| `DELETE`  | The row as it was before the delete | Insert the old row again          |

`series`, `books` and `chapters` are tracked. Future content tables will switch tracking on with one line each: `private.track_changes('public.<table>')`. That function adds two things to a table: a trigger that keeps `updated_at` current, and the triggers that write to `audit_log`.

Two details:

- A save that changes nothing is skipped. It does not change `updated_at` and does not appear in the history.
- `updated_at` is stamped by a trigger because Postgres does not do it on its own.

### Change groups

One action in the app (a save, a merge, a rename) can change many rows. All rows changed in the same **transaction** share one `change_group_id`. A transaction is a bundle of changes that either all succeed or all fail.

The first change in a transaction creates a group ID. Later changes in the same transaction reuse it. A database function can also set the ID itself before it starts.

### Order

Changes in one transaction all get the same `created_at`, so time cannot tell you the order. The counting `id` can. Higher `id` means later.

### How undo is meant to work

To undo one action, take every `audit_log` row with that `change_group_id` and walk them from the **highest `id` to the lowest**. For each one:

- If it was an `INSERT`, remove the row.
- If it was an `UPDATE`, restore the row from `old_row`.
- If it was a `DELETE`, put the row back from `old_row`.

Going last-to-first matters. If a single action added a row and then changed it, you must reverse the change before you remove the row.

The undo action itself does not exist yet. It is planned for the cleanup phase. The history it will use is already being recorded.

### Who made the change

`changed_by` holds the account that made the change when it came through the app. It is **empty for edits made in the Supabase dashboard or SQL Editor**, because those do not run as a signed-in app user. The changes are still recorded.

## 5. Who can see and change what

**Row Level Security (RLS)** is a Postgres feature that attaches rules to a table about which rows each person may see or change. Every table here has it switched on. With RLS on and no matching rule, the answer is "no rows".

How the pieces fit:

- **`admins` table:** the list of accounts allowed to write. Access is changed in one place, not by typing your user ID into every rule.
- **`private.is_admin()`:** a small function that answers "is the signed-in user listed in `admins`?". Every write rule calls it. It lives in a `private` schema (a folder for database objects) that the website's API cannot reach.
- **`series`, `books`, `chapters` and the six taxonomy tables:** one rule named "Admins can do everything". Admins can read and write. Everyone else sees nothing. From migration 3 on, `private.allow_admins('public.<table>')` applies this whole setup to a table in one line.
- **`audit_log`:** admins can read. Nobody can write through the app.
- **`chapter_positions`:** readable by signed-in users, but the rules of the underlying tables still apply (see the next bullet).
- **Logged-out visitors:** no access to any of these tables.

### The dashboard bypasses the rules

The Supabase dashboard (Table Editor and SQL Editor) runs as the database **owner**. The owner ignores Row Level Security. So when you edit rows there, the rules do not apply to you, and `changed_by` is empty. The rules protect the app and the API, not the dashboard.

### Readers will use gated functions only

In the reader phase, readers will never query the tables directly. They will call the **reader functions** in section 6, which return only what is allowed. The spoiler tests call those same functions. The functions exist now but nobody can call them yet, not even signed-in users: a migration in the reader phase opens them up. Until then there is no public read access at all.

### security_invoker on views

A view normally runs with its creator's permissions and skips Row Level Security. That would leak unreleased books once readers exist. `chapter_positions` is created with `security_invoker = true`, which makes it follow the rules of whoever is asking. Every future view must do the same.

### Tested behavior

`tests/db/structure.test.ts` checks that a signed-in non-admin sees zero rows from all four objects, even from a released book, and cannot insert. It also checks that logged-out visitors get a "permission denied" error. `tests/db/admins.test.ts` checks the admins rules.

## 6. Spoiler gating rules

These rules come from `PROJECT.md`. They're built as database functions (migrations 5, 7, and 9), and `tests/db/gating.test.ts` checks every rule with a fictional series.

For a reader at position **P**, where P is the chapter they're reading now:

1. A fact, name, or type reveal is visible if its chapter's position is below P and its book is released. The reader's own chapter is excluded because they're partway through it: someone who enters Chapter 5 sees everything up to the end of Chapter 4. **As built, the functions still include `at_chapter` itself** (at or below P). See "Still to build".
2. An entity is visible if at least one of its facts or names is visible.
3. An entity is shown by its most recent visible **main** name (a name whose type has `is_main_name` on), or, before any main name is visible, its most recent visible name of any type. Its other visible names, such as nicknames, can be listed as "also known as". It's labeled with its most recent visible type and sub-type. If no type is visible yet, no type is shown.
4. A relationship fact is visible only if both entities are visible. **As built, this applies to every fact that points at another entity**, not only relationships, so "gains [an item not yet revealed]" stays hidden too.
5. Derived state (inventory, membership, current stats) is calculated only from visible facts.
6. A superseded fact is shown normally until the fact that supersedes it becomes visible. After that, show the newer fact and mark the older one as replaced (for example, "believed at the time").
7. Counts, search suggestions, and graphs must never reveal hidden items. No "3 facts locked" messages.

**Side stories** count only if the reader has read that particular one. Each function takes `side_books_read`, a list of side book IDs, empty by default. A reader can pick a side story and its sequel and skip another. A fact from a book the reader hasn't read would appear with no explanation, so nothing from an unlisted side book shows. Listing a main book or an unreleased book changes nothing.

### The reader functions

Each takes the reader's chapter (`at_chapter`) instead of a position number. The function works out the position and the series from it. Each also takes `side_books_read` (empty unless given).

| Function                                            | Returns                                                                                                                                                                                                                                                                                                       |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `reader_facts(at_chapter, side_books_read)`         | Visible facts in story order, grouped facts right after their lead. `text` is the typed text or the filled-in template, using only names the reader has reached. `superseded_by_fact_id` is filled in once the replacing fact is visible (rule 6). `parent_fact_id` is set only when the lead fact is visible |
| `reader_entities(at_chapter, side_books_read)`      | Visible entities with their newest visible main name (or, before one is reached, their newest name of any type), type, and sub-type. Any of them can be empty, such as an entity seen in a fact before its name is revealed. Never your internal label or notes                                               |
| `reader_names(at_chapter, side_books_read)`         | Every name of each visible entity that the reader has reached, oldest first, with its name type and whether it's a main name. For "also known as" lists. Includes the name `reader_entities` shows, so the app leaves that one out                                                                            |
| `reader_search(at_chapter, query, side_books_read)` | Up to 20 suggestions, matching only names the reader has reached. Shows the current name plus the name that matched, which may be an older alias                                                                                                                                                              |

Merged entities never appear. Derived state like an inventory is worked out by the app from `reader_facts` (gains minus losses, using each fact's `quantity`), so it can only use visible facts.

**How they're safe:** readers have no access to the tables, so these functions run with their owner's access ("security definer") and do the filtering themselves. That makes the filtering the only guard, which is why every rule is tested. Each safeguard was also deliberately broken once to confirm a test catches it.

## 7. Working with the database

### Adding rows in the Table Editor

The Table Editor in the Supabase dashboard is the quickest way to enter series, books and chapters.

- **Leave empty:** `id`, `created_at`, `updated_at` (all fill themselves in), and `number` for a side work without one.
- **Leave at the default:** `is_side_story` and `is_released` (both false).
- **Add in this order:** a series first, then its books, then their chapters. Each one points at the one before.
- **Save one row at a time.** For swaps, use the temporary-slot tip in section 2.
- **Check `reading_order` before you save.** It decides every position.

### Changing the database structure

Every structure change is a **migration**: a SQL file that describes one change to the database. Migrations live in `supabase/migrations/`, run in file-name order and are never edited after they have been applied. The structure is never changed only through the dashboard.

The workflow:

1. Create a file: `npm run db:new -- <name>`.
2. Write and review the SQL. There is no local copy of Supabase, so migrations go straight to the hosted project.
3. Apply it: `npm run db:push`.
4. Regenerate the TypeScript types: `npm run db:types`. This writes `src/lib/database.types.ts`, which tells the app what the tables look like.
5. Commit the migration and the updated types together.

### Running the tests

Run `npm test`. The database tests are in `tests/db/`.

- They use **PGlite**, a copy of Postgres that runs inside Node. No Docker is needed and the hosted Supabase project is never touched.
- Each test file starts a fresh empty database and applies every migration in order.
- A small stand-in creates the parts of Supabase that plain Postgres lacks (the `anon` and `authenticated` roles, `auth.users` and `auth.uid()`), so the access rules behave as they do on Supabase.
- PGlite is **pinned to version 0.4.6, which runs Postgres 17**, to match the hosted project. A newer PGlite could run a newer Postgres and let tests pass on features production does not have. If the Supabase project is upgraded, upgrade PGlite to match.
- All test data is placeholder text such as `[Book A]` and `[Item A]`.

### Postgres 17 and IDs

The project runs Postgres 17. That means new rows get their random IDs from `gen_random_uuid()`. The newer `uuidv7()` function needs Postgres 18 and is not available.

### Other commands

| What                         | Command                    |
| ---------------------------- | -------------------------- |
| New migration                | `npm run db:new -- <name>` |
| Apply migrations to Supabase | `npm run db:push`          |
| Generate database types      | `npm run db:types`         |
| Run tests                    | `npm test`                 |
| Type check                   | `npm run check`            |

## 8. Still to build

- **Opening the reader functions** (reader phase): a migration that lets readers call them.
- **Excluding the reader's current chapter** (reader phase): change the reader functions so `at_chapter` is the chapter being read and only earlier chapters count (below P, not at or below), and update `tests/db/gating.test.ts` to match. "Earlier" follows reading order and the side books the reader has read, so it crosses book boundaries correctly. The first chapter of the series shows nothing.

## 9. Open decisions

From `PROJECT.md`:

- **Chapter structure for each book:** prologues, interludes and numbering, to be confirmed by you.
- **Entity tags:** decided "no" for now. Revisit after the first-book pilot.
- **"See related":** whether it will also be derived automatically (from shared facts or tags) on top of explicit links.
- **Illustrations:** your own artwork per entity, with storage via Supabase Storage if needed.
- **Rights and permissions** from the author or publisher, before any public release.
- **Side-story gating:** how reader gating treats side works (`is_side_story`). One timeline assumes everyone reads everything in order. A reader who skips a side work would still see its facts once they pass its slot. The likely rule is that side works only count if the reader says they have read them. This is decided in the reader phase. A side work that runs alongside a main book, rather than between two, gets a single slot as an approximation.

## 10. Glossary

| Term        | Meaning                                                                                                                                                           |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Entity      | Any thing in the world: a character, place, item, spell, party and so on. Almost nothing about it is fixed, because almost everything is a spoiler at some point. |
| Fact        | One claim about an entity, in your words, tied to the chapter where it is revealed. It should make sense on its own.                                              |
| Kind        | The type of a fact (for example Description, Stat, Item gained). Kinds live in a table and can be added from the app.                                             |
| Position    | Where a reader is: `reading_order * 1000 + chapter sort_order`. Worked out by the `chapter_positions` view, never stored.                                         |
| Supersede   | A newer fact replaces an older one inside the story (a retcon, a correction, a lie revealed). Fixing your own typo is a normal edit, not a supersede.             |
| Released    | A book you have finished logging and made public. Readers only see content from released books.                                                                   |
| Migration   | A SQL file that describes one change to the database structure. Applied in order, never edited afterward.                                                         |
| RLS         | Row Level Security. Rules on a table that decide which rows each person can see or change.                                                                        |
| Trigger     | Code the database runs automatically when a row is added, changed or deleted. Used for `updated_at` and the history.                                              |
| View        | A saved question that looks like a table but stores nothing. It is recalculated each time you read it.                                                            |
| Foreign key | A field that points at a row in another table. The database refuses a pointer to a row that does not exist.                                                       |
| Constraint  | A rule the database enforces on its own, such as "title cannot be blank" or "no two books share a number".                                                        |
