# Crawl Notes: project brief

## The idea

A personal, spoiler-free encyclopedia for the _Dungeon Crawler Carl_ series. Unlike a wiki, every piece of information is tagged with the book and chapter where it's revealed. A reader sets their progress, and the app only shows what they've already read.

**Phase one is the authoring tool.** Justin re-reads the series and logs facts on his phone or desktop as he goes. A reader-facing app comes later and reads from the same database.

**Positioning:** everything is written by a human. No AI reads the books or writes the content. See the hard rules in `CLAUDE.md`.

## User stories

### Authoring (now)

- As Justin, I want to log facts about characters, places, spells, items, mobs and more while I read, so I never have to re-read to find where something first happened.
- As Justin, I want **the same full capability on phone and desktop**: entry, editing, cleanup and review. I read on the go.
- As Justin, I want to add new Kinds, entity types, tags and relationship types as the series introduces new concepts.
- As Justin, I want to link entries to each other: parties, relationships, membership, ownership and "see related."
- As Justin, I want to set my current book and chapter once per session, so every fact I log inherits it.
- As Justin, I want the tool to warn me about likely duplicates (entities, tags, Kinds) before I create them.
- As Justin, I want to merge duplicates and rename taxonomy terms without breaking links.
- As Justin, I want to search everything and open any entity to see its full timeline of facts.
- As Justin, I want to release one book at a time, so readers only see books I've finished logging.
- As Justin, I want an edit history, so I can see and undo changes.
- As Justin, I want my data backed up somewhere I control.
- As Justin, I never want to lose a fact because a save failed.

### Reading (later)

- As a reader, I enter the book and chapter I'm reading, and I only see what was revealed before that chapter, so nothing in the chapter I'm partway through is spoiled.
- As a reader, I tap a name and get a card with what I knew about that character at my position.
- As a reader, I see a character's bio grow as I progress, plus stat progression and relationships.

### Out of scope for now

- Monetization, payments, multiple authors or editors, full offline-first sync, any AI features, other series (the schema allows them, but there's no UI for them).

## Core concepts (glossary)

- **Entity:** any thing in the world: a character, place, item, spell, party and so on. It has an ID. Almost nothing else about it is fixed, because almost everything is a spoiler at some point. Even its name and its type are revealed over time.
- **Fact:** one claim about an entity, written in Justin's words (one sentence or several) and tied to the chapter where it's revealed. It should make sense on its own, without the facts around it.
- **Kind:** what type of fact it is (Description, Stat, Item gained and so on).
- **Position:** where a reader is. It's the book's place in the reading order plus the chapter's order within the book, and handles prologues and interludes.
- **Event-based changes:** state is never overwritten. "Carl gains X" and "Carl loses X" are two facts. Current state (inventory, party membership, stat values) is calculated from the facts up to a position.
- **Supersede:** a newer fact replaces an older one _inside the story_ (a retcon, an in-world correction, a lie revealed). Fixing Justin's own typo or mistake is not a supersede. That's a normal edit, kept in the history.
- **Released:** a book Justin has finished logging and made public. Readers only ever see facts, names and types from released books.

## Data model (starting point, expect revisions after the Book 1 pilot)

### Every table

- `id` is a UUID (a long random ID). The app creates the ID for new facts _before_ saving, so a retried save can't create a duplicate. The database default is `gen_random_uuid()` (the Supabase project runs Postgres 17, so `uuidv7()` isn't available). Exception: `audit_log` uses a counting number, because undo needs the exact order of changes.
- `created_at` and `updated_at` (`timestamptz`). `updated_at` is kept current by a trigger (`private.set_updated_at()`, hand-written so the test database can run it), because Postgres doesn't update it on its own.
- If a fixed list of values is ever needed, use `text` plus a `CHECK` constraint, not a Postgres `ENUM` type. That makes it easy to change in a migration.

### Structure

- `series`: title, slug.
- `books`: series_id, number, `reading_order`, title, `is_side_story` (true/false, default false), `is_released` (true/false, default false). `number` is the published label ("Book 3"); it's empty for a side work that isn't one of the numbered books, and required otherwise. `reading_order` is the book's place in the story's timeline and is what positions are built from, so a side work can be slotted between two books. `(series_id, number)` and `(series_id, reading_order)` are each unique. Releasing a book is one switch that makes all of its facts, names and types visible to readers. There's no per-fact review step, so once a book is released, any new fact or edit in it goes public as soon as it's saved.
- `chapters`: book_id, `sort_order` (order within the book), `label` ("1", "Prologue", "Interlude 2"). `(book_id, sort_order)` is unique. Justin enters the chapter list per book, adding chapters from the entry form as he reads.
- **Position** is not stored. A database view, `chapter_positions`, works it out by joining books and chapters: `position = book.reading_order * 1000 + sort_order`. (A stored column can't read from another table, and a view can't go out of date when books are reordered.) Facts always point at a `chapter_id`, never a position number, so chapters can be reordered or inserted later without touching any facts.

### Taxonomy (all editable from the UI, shared across all series)

Names are unique ignoring case and extra spaces, including runs of spaces in the middle (`private.normalize_name(name)`).

- `entity_types`: name, description, `comes_in_multiples` (true/false; on for Item, Loot box, and Mob). Things of this type can come several at once, so facts about them can have a quantity.
- `entity_subtypes`: entity_type_id, name, description. A finer kind within one type (Character → Native, Item → Consumable, Loot box → Bronze). Names are unique within a type; two types can each have a sub-type with the same name. Kinds follow the type, not the sub-type.
- `name_types`: name, description, `is_main_name` (true/false). What sort of name a name is (Name, Nickname). A name whose type has `is_main_name` on is the subject's name, and readers see the newest one; other names, like nicknames, are listed as "also known as" and never replace it. The app finds main names by this switch, never by the type's name.
- `kinds`: name, description, and:
  - `value_type`: `none` | `number` | `text`. Decides which value field the form shows.
  - `value_required`: true/false.
  - `needs_related_entity`: true/false. Shows the "About" picker.
  - `needs_relationship_type`: true/false. Shows the relationship type picker. Requires `needs_related_entity`.
  - `changes_entity_type`: true/false. Marks the one "Subject type change" Kind, so the app finds it by this switch and never by its name.
  - `adds_name`: true/false. Marks the one "New name" Kind, found the same way. A Kind can't have both switches on.
  - `has_quantity`: true/false. Facts of this Kind can have a quantity (on for Item gained, Item lost, Appears, and Status change). The form shows Quantity when the thing being counted is also of a type that comes in multiples: the About entity, or the subject for a Kind with no About.
  - `text_template` (optional): a sentence such as `Status change: {value}`, with placeholders `{value}`, `{about}`, `{relationship}`, `{quantity}` ("×5", or nothing for one), and `{change}` ("raises to", "lowers to", "stays at", or "is"). Facts of the Kind can then leave `body` empty. The sentence is built each time it's read, never saved, so readers only see names they've reached and renames update everywhere.
- `kind_entity_types`: which Kinds apply to which subject entity types. Decides which Kinds the form offers. No rows for a Kind means it's offered for every type; adding rows narrows it. The starting list has none, so every Kind starts out available everywhere.
- `kind_related_entity_types`: which entity types the "About" picker offers for a Kind (for example, Stat → only Stat entities). No rows means any type.
- `relationship_types`: name, `inverse_name` ("mentor of" / "mentored by"), `is_symmetric` ("allied with"), description. A symmetric type has no inverse name; any other type needs one.
- `tags`: name, description. **Tags apply to facts only**, where they're spoiler-gated along with the fact. Tags on whole entities would have no chapter attached and would leak spoilers; search, relationships, entity type and notes cover Justin's own organizing. Revisit after the Book 1 pilot if a real need shows up.

### Content

- `entities`: series_id, `internal_name` (for Justin only, never shown to readers), notes (for Justin only), `merged_into_entity_id` (optional, see Merging).
- `entity_names`: entity_id, name, `name_type_id` (required), `revealed_at_chapter_id`, `is_display_name` (the name Justin sees in the authoring tool; never used for readers), `fact_id` (optional: the "New name" fact that recorded it). Handles nicknames, aliases, titles, and secret identities. Names don't have to be unique, because two characters can share a name.
- `entity_type_reveals`: entity_id, entity_type_id, `entity_subtype_id` (optional), `revealed_at_chapter_id`. An entity's type and sub-type can change during the story, so they're tracked over time like names. The newest row is the entity's current type and sub-type. An entity has at most one sub-type at a time, and it must belong to the row's type. A sub-type is never required, even for a type that has some, because it may be revealed later than the type.
- `facts`:
  - `entity_id`: the subject.
  - `kind_id`.
  - `related_entity_id` (optional): the item, stat, spell or other entity the fact points at. Can't be the same as the subject.
  - `relationship_type_id` (optional): needs a related entity.
  - `body`: the fact in Justin's words, one sentence or several. Rumors and hints are expressed in the wording ("It's rumored that…"). Optional when the Kind has a template; typed text wins over the template.
  - `value_number` (`numeric`) or `value_text` (optional, never both).
  - `quantity` (optional, a whole number, 1 or more): how many this one fact is about, such as 5 loot boxes gained. Empty counts as 1. A value says what a number is now; a quantity says how many more or fewer. Running totals (gained 5, lost 3, so 2 left) are calculated from the facts, never stored.
  - `revealed_at_chapter_id`.
  - `sequence`: order within the chapter, so "gains X" then "loses X" in the same chapter adds up correctly. Set automatically in the order facts are logged; Justin only touches it (drag to reorder) if he logs something out of order.
  - `supersedes_fact_id` (optional): points from the **newer** fact to the older one it replaces. Logging a correction is a single new row; the older fact isn't touched.
  - `parent_fact_id` (optional): the lead fact this one is grouped under, for things that happen at the same time because of one action. One level only. A grouped fact always shares its lead's chapter and moves with it. Readers see grouped facts right after their lead.
- `fact_tags`: join between facts and tags.
- `audit_log`: history for every table. On every insert, update or delete, a trigger saves the table name, row ID, the operation, the old row (as JSONB; empty for an insert), who made the change, the time, and a `change_group_id`. All rows changed by one action (a merge, a rename) share a group ID so the whole action can be undone together, in reverse order of `id`. Inserts are recorded so undoing an action can remove the rows it created.

### Changing an entity's type

Logging a **Subject type change** fact also adds an `entity_type_reveals` row at the same chapter, in one save. Justin enters it once, so the fact and the type record can't disagree. A change of sub-type alone (same type, new sub-type) is also a Subject type change. In the authoring form, the Kinds menu follows the entity's newest type.

### Adding a name

Logging a **New name** fact also adds an `entity_names` row at the same chapter, in one save, the same way a Subject type change records a type. The form asks for the name and its name type (Name, Nickname, or a new one added inline). Deleting the fact deletes the name with it. The first name, given when a subject is created, is a main name and has no fact.

### Merging

Merging entity B into A moves all of B's facts, names, type reveals and relations to A. B is **not deleted**. It gets `merged_into_entity_id = A`, and reads and saves follow the redirect. That way a queued, unsynced fact that still points at B saves correctly, and the merge can be undone from `audit_log`.

Taxonomy terms (Kinds, tags, types) that are in use can't be deleted, only merged or renamed.

### Duplicate detection

Matching ignores case and extra spaces, plus fuzzy matching (the Postgres `pg_trgm` extension) on entity names, Kinds, tags, entity types and fact bodies. The tool suggests an existing match before creating a new one, and flags possible duplicate facts in the "This chapter" list. Entity names get a warning, never a hard block.

### Integrity checks

- Simple rules that only involve one row are enforced by the database (related entity ≠ subject, relationship type needs a related entity, only one value field filled).
- Rules that depend on a Kind's settings ("this Kind needs an About entity") are checked by the form, **not** blocked by the database, because Kinds will change over time. A database view, `fact_issues`, lists facts that no longer fit their Kind, and shows up in the Phase 4 cleanup tools.

### Indexes

- Every foreign-key column (Postgres doesn't index these on its own): `facts(entity_id)`, `facts(related_entity_id)`, `facts(kind_id)`, `facts(revealed_at_chapter_id)`, `entity_names(entity_id)`, `entity_type_reveals(entity_id)`, `chapters(book_id)`, `books(series_id)`, and the second column of each join table.
- GIN `pg_trgm` indexes for fuzzy matching on the lowercased name columns and `facts.body`.
- No partitioning or other scale measures. Even the full series is a small database.

### Access (Row Level Security)

- Write access is granted to users listed in an `admins` table (just Justin), not a user ID typed into each policy.
- In the reader phase, readers never query tables directly. They go through gated database functions (for example `facts_at(position)`). The gating tests call those same functions.

## Starting taxonomy (seed data, editable later)

**Entity types:** Character, Mob (common mobs, not including named bosses), Boss (named bosses), Pet, Location, Floor, Party/Group, Faction, Item, Spell, Skill, Class, Race, Achievement, Title, Loot box, Buff, Debuff, Quest, Stat, Key event, Term, Deity, AI, System (the dungeon crawl as a whole).

**Sub-types:**

- Character: Native (someone on Earth who is not in the dungeon), Earth Crawler, Former Crawler, Dungeon Admin, NPC, Alien, Syndicate.
- Item: Consumable, Gear.
- Loot box: Bronze, Silver, Gold, Platinum, Legendary, Celestial, Benefactor.

**Kinds** (definitions keep entries consistent over months; refine them during the pilot):

| Kind                | Meaning                                                                                                | Value?        | About?            |
| ------------------- | ------------------------------------------------------------------------------------------------------ | ------------- | ----------------- |
| Description         | What it is or looks like, how it works                                                                 | No            | No                |
| Backstory           | History from before the story's present, or revealed past                                              | No            | No                |
| Trait               | Personality, habit or behavior                                                                         | No            | No                |
| Status change       | Dies, transforms, is destroyed, is promoted and so on. Class and race changes use their own Kinds      | Optional text | No                |
| Stat                | A stat's value at this point                                                                           | Number        | Stat              |
| Level               | Overall level at this point                                                                            | Number        | No                |
| Race                | The race at this point. A newer Race fact replaces the old one                                         | No            | Race              |
| Class gained        | Gains a class. A character can have more than one                                                      | No            | Class             |
| Class lost          | Loses a class. For a class change, log Class lost and Class gained together (grouped)                  | No            | Class             |
| Ability gained      | Gains a spell or skill                                                                                 | No            | Spell/Skill       |
| Ability level       | A spell's or skill's level at this point                                                               | Number        | Spell/Skill       |
| Item gained         | Acquires an item or loot box, with a quantity                                                          | No            | Item/Loot box     |
| Item lost           | Loses, uses up or gives away an item or loot box, with a quantity                                      | No            | Item/Loot box     |
| Relationship starts | A relationship or membership begins                                                                    | No            | Any + type        |
| Relationship ends   | A relationship or membership ends                                                                      | No            | Any + type        |
| Achievement earned  | Earns an achievement or title                                                                          | No            | Achievement/Title |
| Rule                | How a spell, item, system or mechanic works                                                            | No            | No                |
| Appears             | Notable appearance, useful for "first seen". For a mob, with a quantity                                | No            | No                |
| Subject type change | The subject's type changes or is revealed. Also records the new type (see "Changing an entity's type") | No            | No                |
| New name            | A new name, nickname, or other name is revealed. Also records the name (see "Adding a name")           | No            | No                |

**Name types:** Name (main name), Nickname.

**Relationship types:** member of / has member, mentor of / mentored by, owns / owned by, allied with (symmetric), enemy of (symmetric), related to (family, symmetric, with detail in the fact), see also (symmetric), sponsors / sponsored by.

## Spoiler gating rules

For a reader at position **P**, where P is the chapter they're reading now:

1. A fact, name or type reveal is visible if its chapter's position is < P and its book is released. The reader's own chapter is excluded because they're partway through it. Someone who enters Chapter 5 sees everything up to the end of Chapter 4.
   - "The chapter before" means the previous chapter the reader counts in reading order, not the chapter number minus one. That way it works across book boundaries, prologues, and interludes, and it skips side books the reader hasn't marked as read. Entering the first chapter of the series shows nothing.
2. An entity is visible if at least one of its facts or names is visible.
3. An entity is shown by its most recent visible **main** name (a name whose type has `is_main_name` on), or, before any main name is visible, its most recent visible name of any type. Its other visible names, such as nicknames, can be listed as "also known as". It's labeled with its most recent visible type and sub-type. If no type is visible yet, no type is shown.
4. A relationship fact is visible only if **both** entities are visible.
5. Derived state (inventory, membership, current stats) is calculated only from visible facts.
6. A superseded fact is shown normally until the fact that supersedes it becomes visible. After that, show the newer fact, and mark the older one as replaced (for example, "believed at the time").
7. Counts, search suggestions and graphs must never reveal hidden items. No "3 facts locked" messages.

Side works count only if the reader has marked that side book as read. Readers choose side books individually. The gating functions take the list of side books read.

## Entry experience requirements

Claude builds this form in code with Justin's guidance, starting from the reference mockup. It stays front-end only, with mock data, until Justin approves the UI (Phase 3a). Only then is it connected to Supabase (Phase 3b).

- The current book and chapter at the top of the entry form, above the subject, and of the New subject screen, set once and inherited by every fact. It remembers the last book and chapter, saved with Justin's account so phone and desktop agree, and he never sets them again until he moves on. It also shows whether the current book is released.
- Adding chapters while reading: on a book's last chapter, a "+ Chapter N" button adds the next numbered chapter and moves to it. The chapter picker can also add a chapter with any label ("Interlude 2"). New chapters go at the end of the book; inserting one earlier belongs to the cleanup tools. The picker can remove a book's last chapter while nothing points at it, to undo adding one by mistake.
- Subject first. The form shows only the Kinds for the subject's entity type, then the fields the picked Kind uses, then the fact text and tags. The Subject is a typeahead; creating a new entity happens inline (type a name, press Enter, pick a type, then an optional sub-type if the type has any). Before anything is typed, the list shows the 8 most recently used subjects and how many more there are ("3 more. Type to search.").
- Which Kinds apply to a type can be changed from the Kind picker ("Edit list"). New Kinds can be added inline with a duplicate check, and apply to the subject's type.
- Conditional fields: Value and About appear only when the Kind needs them. Quantity appears next to About for things that come in multiples, and starts at 1. The Subject type change Kind adds New type and an optional New sub-type; the New name Kind adds Name and Name type (with "+ New name type").
- Sentence templates: when the Kind has a `text_template`, the fact text is optional. The form shows a live preview of the sentence it will make ("Status change: Unconscious", "Stat: Dexterity raises to 10") and still lets Justin type his own text instead.
- Grouped facts: a way to log facts that happen at the same time because of one action under a lead fact (for example, an "add a related fact" action on a saved fact). Grouped facts inherit the lead's chapter and can be about other entities. The "This chapter" list shows them under their lead.
- Fact tags (with a duplicate check).
- No helper text on the form: labels, errors, duplicate warnings, the template preview, and the Subject and About lists' "3 more" line only.
- A "This chapter" list of logged facts with possible-duplicate flags.
- Phone-first: the save button within thumb reach, typeahead opens as a full-screen sheet on phones, 44px targets.
- Save failures queue locally and retry, with a visible unsynced indicator. Full offline mode is not required. A save the database refuses (rather than one that didn't get through) is listed at the top with the reason, and stays on the device until it's retried or discarded.
- Half-filled forms are kept on the device, so a reload doesn't lose them.
- Coming back to the page picks up what was logged on the other device.
- While no book has any chapters, the screens ask for the first one.
- A New subject screen for adding entities without logging a fact: name (with a warning when the name is already used or close to one), type, an optional sub-type (shown only for a type that has them), and a private label and notes. A new subject is revealed in the chapter at the top of the screen. A "This chapter" list shows the subjects that first appear in that chapter, newest first, each with a way to log a fact about it.
- Optional later: a quick-entry shorthand bar (`@Carl stat Strength 10`).

## Cleanup tools

Each part is built front end only first, and connected to Supabase once Justin approves it:

1. **Search, subject pages, and editing.** Search finds subjects (by name, type, private label, or notes) and facts. A subject's page shows its details and every fact that involves it, in story order. Facts can be edited from there, from Search, and from "This chapter" on the entry form. The Edit fact dialog can also move a fact to another chapter, mark it as replacing an older one (supersede), or delete it. A subject that isn't in any fact can be deleted.
2. **Books and chapters:** the Books screen releases a book (or takes it back), and inserts, renames, moves, and deletes chapters. A chapter is moved by picking the one it goes after. Adding or renaming one can renumber every chapter after it, for when one was skipped while logging. A chapter can be deleted only while nothing is logged in it. Books themselves are added, renamed, and reordered in the Supabase dashboard.
3. **Merging** subjects, and renaming and merging taxonomy terms.
4. **Needs attention** (`fact_issues`), and viewing and restoring history.

Reference mockup (desktop): the design canvas "DCC companion — fact entry tool." It's a starting point, not a spec: it predates the schema (its draft/verified states don't exist, and it has no template preview or grouped facts), and it uses real character names that must not carry into the code. Screenshots of the approved UI go in `/design`.

## Phase plan

- **Phase 0. Setup:** repo, SvelteKit app, Netlify deploy, Supabase project, single-user login (email and password, sign-ups off), RLS so only Justin writes. Fill in the Commands section of `CLAUDE.md`.
- **Phase 1. Schema:** migrations for everything above, the history trigger, `pg_trgm` and seed taxonomy. Justin enters the DCC book and chapter lists himself. Write gating-logic tests with fictional fixtures.
- **Phase 2. Design gate:** folded into Phase 3. Justin doesn't design the authoring screens himself; Claude builds them with his guidance (see `CLAUDE.md` rule 7).
- **Phase 3. Entry form,** in two steps:
  - **3a. UI (front end only):** Claude builds the entry form in SvelteKit, starting from the reference mockup and iterating with Justin's guidance on phone and desktop. Mock data only, using fictional placeholders (hard rule 2). No Supabase reads or writes. Ends when Justin approves the UI.
  - **3b. Wiring:** connect the approved UI to Supabase: load taxonomy, entities and chapters; save facts, new entities, Kinds and tags; the local save queue with retry and the unsynced indicator. Tests for the save queue. UI changes in this step are limited to what the real data needs.
- **Phase 4. Cleanup tools:** search, entity timeline page, edit, a list of facts that need attention (`fact_issues`), release a book, merge entities, rename and merge taxonomy terms, insert, rename, and reorder chapters, view and restore history.
- **Phase 5. Book 1 pilot:** Justin logs Book 1. Collect friction points and revise the schema and UI before continuing.
- **Phase 6. Backups:** a scheduled export (SQL and CSV) to a place Justin controls.
- **Phase 7. Reader prototype (web):** position picker, entity card, growing bio, relationships, stat chart, all gated. Justin designs these screens himself. No reader UI code until he approves his design.
  - **Layouts by entity type.** Each entity type gets the layout that suits it. A Character opens as a character sheet in the style of a classic tabletop RPG sheet: a header (name, level, race, class, and status), stats, equipment, spells and skills, achievements and titles, allies and groups, and personality and backstory. Other types get their own layouts (for example, a smaller card for Items), and types without one get the plain fact list. Which layout a type uses is set in the data, not in code.
  - **Sheet sections come from Kind settings.** Each Kind gets a setting that says which sheet section it feeds and whether the section shows the latest value (Level, Stat) or a running list (Item gained minus Item lost). A running list adds up quantities and shows how many are left (gained 5, lost 3: 2 left), and drops anything that reaches zero. The app never finds a section's facts by Kind name. This setting is a Phase 7 migration, added once the design shows which sections exist.
  - **No empty slots.** A section, field, or stat box appears only once a visible fact fills it. A blank "Class" field would tell a reader a class is coming.
  - **Original look.** The sheet borrows the genre, not any published game's sheet layout or art.
- **Phase 8. Native app decision:** based on the prototype, decide between a native app and an installable web app.

## Open decisions

- Chapter structure details for each DCC book (prologues, interludes, numbering), confirmed by Justin.
- Whether entity tags are needed after all (decided no for now; revisit after the Book 1 pilot).
- Whether "see related" will also be derived automatically (shared facts or tags) on top of the explicit links.
- Illustrations: Justin's own artwork per entity (no cover art or official illustrations). Storage via Supabase Storage if needed.
- Rights and permissions from the author or publisher, before any public release.
- Holding back new facts in a released book (deferred until a book is released, or after the Book 1 pilot): a "Released / Not released" toggle next to the book and chapter on the entry form. It starts on "Released" and keeps whatever Justin last set, saved with his account. "Not released" would hold back new facts, names and type reveals from readers. Needs a flag on those three tables and a matching check in the gating functions. Still open: whether edits to public facts are held too, and how held items go public.
- Side works and reader gating (decided 2026-12-05): a side work's facts, names, and types count only if the reader has marked that side book as read. Readers pick side books one by one, so they can read one side story and its sequel but skip another. Still open: whether to group a side book with its sequels (a "side series") so readers can pick the whole group at once. A side work that runs alongside a main book, rather than between two, gets a single slot as an approximation.

## Ideas (maybe later)

Not planned and not in any phase. Nothing here should shape the schema or the screens until Justin decides to do it.

- **Known kill count (reader app):** a running total of a character's kills up to the reader's position. It's only as good as the logging, so it depends on Justin recording kills meticulously. He isn't sure he wants to go that deep, at least not at first.
  - It's called "known" because it counts only logged kills, and only from facts the reader can see (gating rules 5 and 7).
  - Logging it would take a new Kind with the killer as the subject, the mob or boss as the About entity, and a quantity. The starting Kinds don't record who did the killing: "Status change" has no About entity.
  - Kills in chapters logged before that Kind exists would have to be added by going back through those chapters.
