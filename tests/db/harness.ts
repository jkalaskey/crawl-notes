// Test harness: a throwaway Postgres (PGlite) with our real migrations applied.
//
// PGlite is Postgres compiled to run inside Node, so tests need no Docker and
// never touch the hosted Supabase project. Each call to createTestDb() starts
// a fresh, empty database in memory.
//
// PGlite's version is pinned (0.4.x = Postgres 17) to match the hosted
// Supabase project. Newer PGlite releases run newer Postgres, which would let
// tests pass on features production doesn't have. If the Supabase project is
// upgraded, upgrade PGlite to the matching Postgres version too.
//
// Supabase provides a few things a plain Postgres doesn't have: the anon and
// authenticated roles, the auth.users table and the auth.uid() function. The
// SUPABASE_STANDIN SQL below creates minimal versions of those, so our
// migrations and Row Level Security rules run here the same way they do on
// Supabase.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite, type Transaction } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';

const MIGRATIONS_DIR = join(import.meta.dirname, '../../supabase/migrations');

const SUPABASE_STANDIN = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;

  -- Supabase installs extensions into their own schema.
  create schema extensions;
  grant usage on schema extensions to anon, authenticated, service_role;

  create schema auth;
  grant usage on schema auth to anon, authenticated, service_role;
  create table auth.users (
    id uuid primary key,
    email text
  );

  -- Same idea as Supabase's auth.uid(): the user ID comes from the request's
  -- login token, which asUser() below fakes with a setting.
  create function auth.uid() returns uuid
  language sql stable
  as $$
    select nullif(
      nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub',
      ''
    )::uuid
  $$;

  grant usage on schema public to anon, authenticated, service_role;

  -- Like Supabase: new functions in public are callable by these roles
  -- unless a migration takes that away.
  alter default privileges in schema public
    grant execute on functions to anon, authenticated, service_role;
`;

/** A fresh in-memory database with every migration applied, in file-name order. */
export async function createTestDb(): Promise<PGlite> {
	const db = new PGlite({ extensions: { pg_trgm } });
	await db.exec(SUPABASE_STANDIN);

	const files = readdirSync(MIGRATIONS_DIR)
		.filter((name) => name.endsWith('.sql'))
		.sort();
	for (const file of files) {
		try {
			await db.exec(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
		} catch (error) {
			throw new Error(`Migration ${file} failed: ${(error as Error).message}`);
		}
	}
	return db;
}

/** Adds a fake login account and returns its ID. */
export async function createUser(db: PGlite, email: string): Promise<string> {
	const { rows } = await db.query<{ id: string }>(
		'insert into auth.users (id, email) values (gen_random_uuid(), $1) returning id',
		[email]
	);
	return rows[0].id;
}

/** Adds a fake login account and makes it an admin. Returns its ID. */
export async function createAdmin(db: PGlite, email = 'admin@example.test'): Promise<string> {
	const id = await createUser(db, email);
	await db.query('insert into public.admins (user_id) values ($1)', [id]);
	return id;
}

/**
 * Runs `fn` as a signed-in user, the way a request from the app would arrive:
 * as the "authenticated" role, so Row Level Security applies. Everything is
 * rolled back afterwards, so tests don't affect each other.
 */
export async function asUser<T>(
	db: PGlite,
	userId: string,
	fn: (tx: Transaction) => Promise<T>
): Promise<T> {
	return runAs(db, 'authenticated', JSON.stringify({ sub: userId, role: 'authenticated' }), fn);
}

/** Runs `fn` as a logged-out visitor (the "anon" role). Rolled back afterwards. */
export async function asAnon<T>(db: PGlite, fn: (tx: Transaction) => Promise<T>): Promise<T> {
	return runAs(db, 'anon', JSON.stringify({ role: 'anon' }), fn);
}

async function runAs<T>(
	db: PGlite,
	role: string,
	claims: string,
	fn: (tx: Transaction) => Promise<T>
): Promise<T> {
	let result!: T;
	let failure: unknown;
	await db
		.transaction(async (tx) => {
			await tx.query("select set_config('request.jwt.claims', $1, true)", [claims]);
			await tx.exec(`set local role ${role}`);
			try {
				result = await fn(tx);
			} catch (error) {
				failure = error;
			}
			// Always undo, whether the test passed or failed.
			await tx.rollback();
		})
		.catch(() => {
			// PGlite reports the deliberate rollback as an error; ignore it.
		});
	if (failure) throw failure;
	return result;
}
