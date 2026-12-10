# CLAUDE.md

Working title: **Crawl Notes**. A spoiler-free companion database for the _Dungeon Crawler Carl_ series. Justin re-reads the books and logs facts by book and chapter. The facts later feed a reader app that only shows what a reader has reached.

The full brief, schema and phase plan are in `PROJECT.md`. Read it before starting any phase.

## Who you're working with

- Justin is a lead UX/product designer. He's fluent in HTML and CSS and new to databases and backend code.
- When you write anything beyond HTML/CSS (JavaScript, SQL, config, migrations), explain what it does in plain language: a short note in your reply, plus brief comments in the code where it isn't obvious.
- Keep markup and styles readable and editable by him. Prefer plain CSS (custom properties, no utility-class soup) and components that read like HTML.
- Be direct. If a request will cause problems later, say so and propose an alternative before building.

## Stack

- **App:** SvelteKit (templates are close to plain HTML), deployed to **Netlify** (`@sveltejs/adapter-netlify`).
- **Database + auth:** **Supabase** (Postgres). Use the Supabase CLI. Every schema change is a migration file in `supabase/migrations/`. Never change the schema only through the dashboard.
- **Types:** generate TypeScript types from the database after each migration (`supabase gen types`).
- Secrets live in `.env` (never committed) and Netlify environment variables. Keep `.env.example` up to date.

## Hard rules

1. **No AI-written book content.** Never generate, suggest, auto-complete, summarize or "seed" facts, names, descriptions or any other content about the DCC books. This includes content from your own training data and from fan wikis. Every fact in the database is typed by Justin. You help with code only.
2. **No real DCC content in test or seed data.** Fixtures, demos and tests use clearly fictional placeholders ("Test Character", "[Item A]"). This protects against spoilers and keeps the human-made promise true.
3. **No book text stored verbatim.** Facts are paraphrased by Justin. The `ref` field holds a page or location, not quotes.
4. **Taxonomy lives in tables, never in code.** Entity types, Kinds, relationship types and tags must be addable from the UI. Don't hardcode them as enums or arrays in the app.
5. **Spoiler safety is a correctness requirement.** Any query that serves facts, names, relationships or entities to a reader must be gated by position. See "Spoiler gating rules" in `PROJECT.md`. Write tests for the gating logic.
6. **Row Level Security on every table.** Only Justin's account can write. No public read until the reader phase, and then only content from released books.
7. **Design approval gate.**
   - **Reader screens:** Justin designs them. Don't build or restyle one until he has approved its design. If a phase needs one that hasn't been approved, stop and ask, or propose a wireframe in markdown first.
   - **Authoring screens** (entry form, cleanup tools): Claude builds them in code with Justin's guidance. Build them front end only with mock data first, and don't connect one to the database until Justin approves its UI.
8. **Never lose a fact.** If a save fails (no signal, server error), keep the entry locally and retry. Show an unsynced indicator until it goes through.

## How to work

- Work one phase at a time from `PROJECT.md`. At the end of a phase, summarize what was built, what Justin should test, and any open questions.
- Small, reviewable commits with clear messages.
- Mobile and desktop have the **same features**. Build every screen to work on a phone first, then let it widen for desktop. Touch targets at least 44px.
- Accessibility matters: real labels, keyboard support, visible focus, 4.5:1 contrast.
- When unsure about the data model, ask instead of guessing. The schema is the hardest thing to change later.

## Commands

Requires Node.js 22.17+. There's no local Supabase stack (no Docker), so migrations go straight to the hosted project. Review each one before pushing.

- Dev server: `npm run dev`
- New migration: `npm run db:new -- <name>`
- Apply migrations: `npm run db:push` (to the linked Supabase project)
- Generate types: `npm run db:types` (writes `src/lib/database.types.ts`)
- Type check: `npm run check`
- Tests: `npm test`
- Deploy: push to `main`; Netlify builds from `netlify.toml`.
