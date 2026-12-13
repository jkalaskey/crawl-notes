// Shorthands shared by the save and edit function tests. Placeholder content
// only, never anything from the books.

import type { Transaction } from '@electric-sql/pglite';

export const uuid = () => crypto.randomUUID();

export async function rows<T = Record<string, unknown>>(
	tx: Transaction,
	sql: string,
	params: unknown[] = []
) {
	return (await tx.query<T>(sql, params)).rows;
}

export const count = async (tx: Transaction, table: string) =>
	(await rows<{ n: number }>(tx, `select count(*)::int as n from public.${table}`))[0].n;

/** Calls a save function the way the app does: by name, with named inputs. */
export async function call(tx: Transaction, fn: string, args: Record<string, unknown>) {
	const names = Object.keys(args);
	const list = names.map((name, i) => `${name} => $${i + 1}`).join(', ');
	const [row] = await rows<{ id: string | null }>(
		tx,
		`select public.${fn}(${list}) as id`,
		Object.values(args)
	);
	return row.id;
}

export const idOf = async (tx: Transaction, table: string, name: string) =>
	(await rows<{ id: string }>(tx, `select id from public.${table} where name = $1`, [name]))[0].id;

/** One book with chapters 1 and 2, and a Character in chapter 1. */
export async function world(tx: Transaction) {
	const [series] = await rows<{ id: string }>(
		tx,
		"insert into public.series (title, slug) values ('Test Series', 'test-series') returning id"
	);
	const [book] = await rows<{ id: string }>(
		tx,
		"insert into public.books (series_id, number, reading_order, title) values ($1, 1, 1, '[Book A]') returning id",
		[series.id]
	);
	const c1 = uuid();
	const c2 = uuid();
	await call(tx, 'add_chapter', { p_id: c1, p_book_id: book.id, p_label: '1' });
	await call(tx, 'add_chapter', { p_id: c2, p_book_id: book.id, p_label: '2' });
	const character = await idOf(tx, 'entity_types', 'Character');
	const subject = uuid();
	await call(tx, 'save_entity', {
		p_id: subject,
		p_name: '[Character A]',
		p_entity_type_id: character,
		p_chapter_id: c1
	});
	return { seriesId: series.id, bookId: book.id, c1, c2, character, subject };
}
