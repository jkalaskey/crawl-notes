// Checks the save functions the entry form calls (migration 15,
// save_functions). Each one must save everything or nothing, change nothing
// when it's retried, and refuse anyone who isn't an admin. Placeholder
// content only, never anything from the books.

import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite, Transaction } from '@electric-sql/pglite';
import { asAnon, asUser, createAdmin, createTestDb, createUser } from './harness';

let db: PGlite;
let adminId: string;
let otherUserId: string;

beforeAll(async () => {
	db = await createTestDb();
	adminId = await createAdmin(db);
	otherUserId = await createUser(db, 'reader@example.test');
});

const asAdmin = <T>(fn: (tx: Transaction) => Promise<T>) => asUser(db, adminId, fn);
const uuid = () => crypto.randomUUID();

async function rows<T = Record<string, unknown>>(
	tx: Transaction,
	sql: string,
	params: unknown[] = []
) {
	return (await tx.query<T>(sql, params)).rows;
}

const count = async (tx: Transaction, table: string) =>
	(await rows<{ n: number }>(tx, `select count(*)::int as n from public.${table}`))[0].n;

/** Calls a save function the way the app does: by name, with named inputs. */
async function call(tx: Transaction, fn: string, args: Record<string, unknown>) {
	const names = Object.keys(args);
	const list = names.map((name, i) => `${name} => $${i + 1}`).join(', ');
	const [row] = await rows<{ id: string | null }>(
		tx,
		`select public.${fn}(${list}) as id`,
		Object.values(args)
	);
	return row.id;
}

const idOf = async (tx: Transaction, table: string, name: string) =>
	(await rows<{ id: string }>(tx, `select id from public.${table} where name = $1`, [name]))[0].id;

/** One book with chapters 1 and 2, and a Character in chapter 1. */
async function world(tx: Transaction) {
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

describe('access', () => {
	it('refuses a signed-in user who is not an admin', async () => {
		for (const [fn, args] of [
			['add_tag', { p_id: uuid(), p_name: '[Tag A]' }],
			['set_current_chapter', { p_id: null }]
		] as const) {
			await expect(asUser(db, otherUserId, (tx) => call(tx, fn, args))).rejects.toThrow(
				/row-level security/
			);
		}
	});

	it('is closed to logged-out visitors', async () => {
		await expect(
			asAnon(db, (tx) => call(tx, 'add_tag', { p_id: uuid(), p_name: '[Tag A]' }))
		).rejects.toThrow(/permission denied/);
	});
});

describe('the current chapter', () => {
	it('keeps one row per author, and empties when the chapter is removed', async () => {
		const result = await asAdmin(async (tx) => {
			const w = await world(tx);
			const saved = () =>
				rows(tx, 'select current_chapter_id as id from public.author_settings').then((r) => r);
			await call(tx, 'set_current_chapter', { p_id: w.c1 });
			await call(tx, 'set_current_chapter', { p_id: w.c2 });
			const moved = await saved();
			await call(tx, 'remove_chapter', { p_id: w.c2 });
			return { c2: w.c2, moved, after: await saved() };
		});
		expect(result.moved).toEqual([{ id: result.c2 }]);
		expect(result.after).toEqual([{ id: null }]);
	});
});

describe('chapters', () => {
	it('adds at the end of the book, once, even when retried', async () => {
		const result = await asAdmin(async (tx) => {
			const w = await world(tx);
			const args = { p_id: uuid(), p_book_id: w.bookId, p_label: 'Interlude' };
			const first = await call(tx, 'add_chapter', args);
			const again = await call(tx, 'add_chapter', args);
			return {
				args,
				first,
				again,
				list: await rows(tx, 'select label, sort_order from public.chapters order by sort_order')
			};
		});
		expect(result.first).toBe(result.args.p_id);
		expect(result.again).toBe(result.args.p_id);
		expect(result.list).toEqual([
			{ label: '1', sort_order: 1 },
			{ label: '2', sort_order: 2 },
			{ label: 'Interlude', sort_order: 3 }
		]);
	});

	it('returns the chapter already there when the label is taken', async () => {
		const [found, expected] = await asAdmin(async (tx) => {
			const w = await world(tx);
			return [
				await call(tx, 'add_chapter', { p_id: uuid(), p_book_id: w.bookId, p_label: ' 2 ' }),
				w.c2
			];
		});
		expect(found).toBe(expected);
	});

	it('removes an empty chapter, and keeps one that something points at', async () => {
		const result = await asAdmin(async (tx) => {
			const w = await world(tx);
			return {
				w,
				used: await call(tx, 'remove_chapter', { p_id: w.c1 }),
				empty: await call(tx, 'remove_chapter', { p_id: w.c2 }),
				left: await rows(tx, 'select id from public.chapters')
			};
		});
		expect(result.used).toBeNull();
		expect(result.empty).toBe(result.w.c2);
		expect(result.left).toEqual([{ id: result.w.c1 }]);
	});
});

describe('taxonomy terms', () => {
	it.each([
		['add_tag', 'tags'],
		['add_entity_type', 'entity_types'],
		['add_name_type', 'name_types']
	])('%s adds once, and returns the existing term for a name in use', async (fn, table) => {
		const result = await asAdmin(async (tx) => {
			const before = await count(tx, table);
			const p_id = uuid();
			const ids = [
				await call(tx, fn, { p_id, p_name: '[Term A]' }),
				await call(tx, fn, { p_id, p_name: '[Term A]' }),
				await call(tx, fn, { p_id: uuid(), p_name: ' [term  a] ' })
			];
			return { p_id, ids, added: (await count(tx, table)) - before };
		});
		expect(result.ids).toEqual([result.p_id, result.p_id, result.p_id]);
		expect(result.added).toBe(1);
	});

	it('lets two types have a sub-type with the same name', async () => {
		const result = await asAdmin(async (tx) => {
			const add = async (type: string) =>
				call(tx, 'add_entity_subtype', {
					p_id: uuid(),
					p_entity_type_id: await idOf(tx, 'entity_types', type),
					p_name: '[Subtype A]'
				});
			return [await add('Spell'), await add('Skill'), await add('Spell')];
		});
		expect(result[0]).not.toBe(result[1]);
		expect(result[2]).toBe(result[0]);
	});
});

describe('Kinds', () => {
	const offeredFor = async (tx: Transaction, kindId: string) =>
		(
			await rows<{ name: string }>(
				tx,
				`select t.name from public.kind_entity_types k
				 join public.entity_types t on t.id = k.entity_type_id
				 where k.kind_id = $1 order by t.name`,
				[kindId]
			)
		).map((r) => r.name);

	it('adds a Kind for one type, and the same again on a retry', async () => {
		const result = await asAdmin(async (tx) => {
			const args = {
				p_id: uuid(),
				p_name: '[Kind A]',
				p_value_type: 'number',
				p_needs_related_entity: false,
				p_entity_type_id: await idOf(tx, 'entity_types', 'Item')
			};
			const ids = [await call(tx, 'add_kind', args), await call(tx, 'add_kind', args)];
			return { args, ids, types: await offeredFor(tx, args.p_id) };
		});
		expect(result.ids).toEqual([result.args.p_id, result.args.p_id]);
		expect(result.types).toEqual(['Item']);
	});

	it('offers the existing Kind for the type when the name is in use, without narrowing it', async () => {
		const result = await asAdmin(async (tx) => {
			const item = await idOf(tx, 'entity_types', 'Item');
			const spell = await idOf(tx, 'entity_types', 'Spell');
			const add = (p_name: string, p_entity_type_id: string) =>
				call(tx, 'add_kind', {
					p_id: uuid(),
					p_name,
					p_value_type: 'none',
					p_needs_related_entity: false,
					p_entity_type_id
				});
			const narrow = await add('[Kind A]', item);
			const same = await add('[kind a]', spell);
			const everywhere = await add('description', item);
			return {
				narrow,
				same,
				narrowTypes: await offeredFor(tx, narrow!),
				everywhereTypes: await offeredFor(tx, everywhere!)
			};
		});
		expect(result.same).toBe(result.narrow);
		expect(result.narrowTypes).toEqual(['Item', 'Spell']);
		expect(result.everywhereTypes).toEqual([]); // still every type
	});

	it('turns a Kind off and on for a type', async () => {
		const result = await asAdmin(async (tx) => {
			const p_id = await idOf(tx, 'kinds', 'Description');
			const p_entity_type_id = await idOf(tx, 'entity_types', 'Item');
			const total = await count(tx, 'entity_types');
			await call(tx, 'set_kind_for_type', { p_id, p_entity_type_id, p_on: false });
			const off = await offeredFor(tx, p_id);
			await call(tx, 'set_kind_for_type', { p_id, p_entity_type_id, p_on: true });
			return { total, off, on: await offeredFor(tx, p_id) };
		});
		expect(result.off).toHaveLength(result.total - 1);
		expect(result.off).not.toContain('Item');
		expect(result.on).toEqual([]); // back to every type
	});

	it("won't turn off the only type left, which would mean every type", async () => {
		const result = await asAdmin(async (tx) => {
			const item = await idOf(tx, 'entity_types', 'Item');
			const p_id = uuid();
			await call(tx, 'add_kind', {
				p_id,
				p_name: '[Kind A]',
				p_value_type: 'none',
				p_needs_related_entity: false,
				p_entity_type_id: item
			});
			const answer = await call(tx, 'set_kind_for_type', {
				p_id,
				p_entity_type_id: item,
				p_on: false
			});
			return { answer, types: await offeredFor(tx, p_id) };
		});
		expect(result).toEqual({ answer: null, types: ['Item'] });
	});
});

describe('subjects', () => {
	it('saves the subject, its main name and its type in one action, once', async () => {
		const result = await asAdmin(async (tx) => {
			const w = await world(tx);
			const args = {
				p_id: uuid(),
				p_name: ' [Item A] ',
				p_entity_type_id: await idOf(tx, 'entity_types', 'Item'),
				p_entity_subtype_id: await idOf(tx, 'entity_subtypes', 'Gear'),
				p_chapter_id: w.c2,
				p_internal_name: '[private label]',
				p_notes: '[private notes]'
			};
			await call(tx, 'save_entity', args);
			await call(tx, 'save_entity', args);
			return {
				w,
				args,
				rows: await rows(
					tx,
					`select e.series_id, e.internal_name, e.notes, n.name, n.is_display_name, nt.is_main_name,
					        n.revealed_at_chapter_id as name_at, r.revealed_at_chapter_id as type_at,
					        r.entity_subtype_id
					 from public.entities e
					 join public.entity_names n on n.entity_id = e.id
					 join public.name_types nt on nt.id = n.name_type_id
					 join public.entity_type_reveals r on r.entity_id = e.id
					 where e.id = $1`,
					[args.p_id]
				)
			};
		});
		expect(result.rows).toEqual([
			{
				series_id: result.w.seriesId,
				internal_name: '[private label]',
				notes: '[private notes]',
				name: '[Item A]',
				is_display_name: true,
				is_main_name: true,
				name_at: result.w.c2,
				type_at: result.w.c2,
				entity_subtype_id: result.args.p_entity_subtype_id
			}
		]);
	});

	it('refuses a chapter that is gone', async () => {
		await expect(
			asAdmin(async (tx) => {
				const w = await world(tx);
				await call(tx, 'save_entity', {
					p_id: uuid(),
					p_name: '[Item A]',
					p_entity_type_id: w.character,
					p_chapter_id: uuid()
				});
			})
		).rejects.toThrow(/no longer exists/);
	});
});

describe('facts', () => {
	/** A plain Description fact in chapter 2, unless told otherwise. */
	async function factArgs(
		tx: Transaction,
		w: Awaited<ReturnType<typeof world>>,
		more: Record<string, unknown> = {}
	) {
		return {
			p_id: uuid(),
			p_entity_id: w.subject,
			p_kind_id: await idOf(tx, 'kinds', 'Description'),
			p_chapter_id: w.c2,
			p_body: '[Placeholder fact]',
			...more
		};
	}

	it('saves a fact with its tags once, even when retried, as one action', async () => {
		const result = await asAdmin(async (tx) => {
			const w = await world(tx);
			const tags = [uuid(), uuid()];
			await call(tx, 'add_tag', { p_id: tags[0], p_name: '[Tag A]' });
			await call(tx, 'add_tag', { p_id: tags[1], p_name: '[Tag B]' });
			const args = await factArgs(tx, w, { p_tag_ids: [...tags, tags[0]] });
			const ids = [await call(tx, 'save_fact', args), await call(tx, 'save_fact', args)];
			return {
				args,
				ids,
				facts: await count(tx, 'facts'),
				links: await count(tx, 'fact_tags')
			};
		});
		expect(result.ids).toEqual([result.args.p_id, result.args.p_id]);
		expect(result.facts).toBe(1);
		expect(result.links).toBe(2);
	});

	it('saves nothing when part of it is refused', async () => {
		const facts = await asAdmin(async (tx) => {
			const w = await world(tx);
			const args = await factArgs(tx, w, { p_tag_ids: [uuid()] }); // no such tag
			await tx.exec('savepoint before_save');
			await expect(call(tx, 'save_fact', args)).rejects.toThrow(/foreign key/);
			await tx.exec('rollback to savepoint before_save');
			return count(tx, 'facts');
		});
		expect(facts).toBe(0);
	});

	it('puts facts in the order they arrive, and a grouped fact in its lead’s chapter', async () => {
		const result = await asAdmin(async (tx) => {
			const w = await world(tx);
			const lead = await factArgs(tx, w);
			await call(tx, 'save_fact', lead);
			await call(tx, 'save_fact', await factArgs(tx, w));
			// Sent with the wrong chapter on purpose.
			await call(
				tx,
				'save_fact',
				await factArgs(tx, w, { p_parent_fact_id: lead.p_id, p_chapter_id: w.c1 })
			);
			const list = await rows(
				tx,
				'select sequence, parent_fact_id is not null as grouped, revealed_at_chapter_id = $1 as here from public.facts order by sequence',
				[w.c2]
			);
			return list;
		});
		expect(result).toEqual([
			{ sequence: 1, grouped: false, here: true },
			{ sequence: 2, grouped: false, here: true },
			{ sequence: 3, grouped: true, here: true }
		]);
	});

	it('records the new name with a "New name" fact, without replacing the display name', async () => {
		const result = await asAdmin(async (tx) => {
			const w = await world(tx);
			const args = await factArgs(tx, w, {
				p_kind_id: await idOf(tx, 'kinds', 'New name'),
				p_new_name: '[Nickname A]',
				p_new_name_type_id: await idOf(tx, 'name_types', 'Nickname')
			});
			await call(tx, 'save_fact', args);
			return {
				args,
				names: await rows(
					tx,
					'select name, is_display_name, fact_id from public.entity_names order by created_at, is_display_name desc'
				),
				issues: await count(tx, 'fact_issues')
			};
		});
		expect(result.names).toEqual([
			{ name: '[Character A]', is_display_name: true, fact_id: null },
			{ name: '[Nickname A]', is_display_name: false, fact_id: result.args.p_id }
		]);
		expect(result.issues).toBe(0);
	});

	it('records the new type with a "Subject type change" fact, even in the chapter that set the first one', async () => {
		const result = await asAdmin(async (tx) => {
			const w = await world(tx);
			const kind = await idOf(tx, 'kinds', 'Subject type change');
			const change = async (chapter: string, type: string) =>
				call(
					tx,
					'save_fact',
					await factArgs(tx, w, {
						p_kind_id: kind,
						p_chapter_id: chapter,
						p_new_type_id: await idOf(tx, 'entity_types', type)
					})
				);
			await change(w.c2, 'Boss');
			await change(w.c1, 'Mob'); // the subject first appears in chapter 1
			return {
				types: await rows(
					tx,
					`select t.name, c.label from public.entity_type_reveals r
					 join public.entity_types t on t.id = r.entity_type_id
					 join public.chapters c on c.id = r.revealed_at_chapter_id order by c.sort_order`
				),
				issues: await count(tx, 'fact_issues')
			};
		});
		expect(result.types).toEqual([
			{ name: 'Mob', label: '1' },
			{ name: 'Boss', label: '2' }
		]);
		expect(result.issues).toBe(0);
	});
});
