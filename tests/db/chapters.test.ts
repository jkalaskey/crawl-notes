// Checks the functions the Books screen calls (migration 17,
// chapter_functions): releasing a book, and inserting, renaming, moving, and
// renumbering chapters. Placeholder content only, never anything from the books.

import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite, Transaction } from '@electric-sql/pglite';
import { asAnon, asUser, createAdmin, createTestDb, createUser } from './harness';
import { call, count, idOf, rows, uuid, world } from './helpers';

let db: PGlite;
let adminId: string;
let otherUserId: string;

beforeAll(async () => {
	db = await createTestDb();
	adminId = await createAdmin(db);
	otherUserId = await createUser(db, 'reader@example.test');
});

const asAdmin = <T>(fn: (tx: Transaction) => Promise<T>) => asUser(db, adminId, fn);

/** A book with chapters 1 to 5 and an "Interlude" after 3. Returns their ids by label. */
async function book(tx: Transaction) {
	const w = await world(tx);
	const ids: Record<string, string> = { '1': w.c1, '2': w.c2 };
	for (const label of ['3', 'Interlude', '4', '5']) {
		ids[label] = uuid();
		await call(tx, 'add_chapter', { p_id: ids[label], p_book_id: w.bookId, p_label: label });
	}
	return { ...w, ids };
}

const labels = async (tx: Transaction) =>
	(await rows<{ label: string }>(tx, 'select label from public.chapters order by sort_order')).map(
		(c) => c.label
	);

/** Expects a call to be refused, and carries on as if it never happened. */
async function refused(
	tx: Transaction,
	fn: string,
	args: Record<string, unknown>,
	message: RegExp
) {
	await tx.exec('savepoint before_call');
	await expect(call(tx, fn, args)).rejects.toThrow(message);
	await tx.exec('rollback to savepoint before_call');
}

describe('who can call them', () => {
	it('is closed to logged-out visitors', async () => {
		const calls: [string, Record<string, unknown>][] = [
			['set_book_released', { p_id: uuid(), p_is_released: true }],
			['insert_chapter', { p_id: uuid(), p_book_id: uuid(), p_label: '1' }],
			['update_chapter', { p_id: uuid(), p_label: '1' }]
		];
		for (const [fn, args] of calls) {
			await expect(asAnon(db, (tx) => call(tx, fn, args))).rejects.toThrow(/permission denied/);
		}
	});

	it('changes nothing for a signed-in user who is not an admin', async () => {
		const result = await asAdmin(async (tx) => {
			const { bookId, ids } = await book(tx);
			const become = (id: string) =>
				tx.query("select set_config('request.jwt.claims', $1, true)", [
					JSON.stringify({ sub: id, role: 'authenticated' })
				]);
			await become(otherUserId);
			await refused(tx, 'set_book_released', { p_id: bookId, p_is_released: true }, /no longer/);
			await refused(
				tx,
				'insert_chapter',
				{ p_id: uuid(), p_book_id: bookId, p_label: '9' },
				/no longer/
			);
			await refused(tx, 'update_chapter', { p_id: ids['1'], p_label: '9' }, /deleted/);
			await become(adminId);
			return {
				labels: await labels(tx),
				books: await rows(tx, 'select is_released from public.books')
			};
		});
		expect(result.labels).toEqual(['1', '2', '3', 'Interlude', '4', '5']);
		expect(result.books).toEqual([{ is_released: false }]);
	});
});

describe('releasing a book', () => {
	it('turns it on and off, and says when the book is gone', async () => {
		const result = await asAdmin(async (tx) => {
			const { bookId } = await world(tx);
			const released = async (on: boolean) => {
				await call(tx, 'set_book_released', { p_id: bookId, p_is_released: on });
				return (await rows<{ is_released: boolean }>(tx, 'select is_released from public.books'))[0]
					.is_released;
			};
			const seen = [await released(true), await released(true), await released(false)];
			await refused(tx, 'set_book_released', { p_id: uuid(), p_is_released: true }, /no longer/);
			return seen;
		});
		expect(result).toEqual([true, true, false]);
	});
});

describe('inserting a chapter', () => {
	it('puts it after another chapter, or first, and can run twice', async () => {
		const result = await asAdmin(async (tx) => {
			const { bookId, ids } = await book(tx);
			const args = {
				p_id: uuid(),
				p_book_id: bookId,
				p_label: ' [Middle] ',
				p_after_id: ids['2']
			};
			await call(tx, 'insert_chapter', args);
			await call(tx, 'insert_chapter', args);
			await call(tx, 'insert_chapter', { p_id: uuid(), p_book_id: bookId, p_label: 'Prologue' });
			return labels(tx);
		});
		expect(result).toEqual(['Prologue', '1', '2', '[Middle]', '3', 'Interlude', '4', '5']);
	});

	it('works in a book with no chapters, and leaves other books alone', async () => {
		const result = await asAdmin(async (tx) => {
			const w = await book(tx);
			const [other] = await rows<{ id: string }>(
				tx,
				"insert into public.books (series_id, number, reading_order, title) values ($1, 2, 2, '[Book B]') returning id",
				[w.seriesId]
			);
			await call(tx, 'insert_chapter', { p_id: uuid(), p_book_id: other.id, p_label: '1' });
			await refused(
				tx,
				'insert_chapter',
				{ p_id: uuid(), p_book_id: other.id, p_label: '2', p_after_id: w.ids['3'] },
				/goes after no longer exists/
			);
			return rows(
				tx,
				'select book_id, count(*)::int as n from public.chapters group by 1 order by 2'
			);
		});
		expect(result.map((r) => r.n)).toEqual([1, 6]);
	});

	it('answers with the other device’s chapter when it already added the same one', async () => {
		const result = await asAdmin(async (tx) => {
			const { bookId, ids } = await book(tx);
			const args = { p_id: uuid(), p_book_id: bookId, p_label: 'interlude', p_after_id: ids['1'] };
			return { id: await call(tx, 'insert_chapter', args), ids, labels: await labels(tx) };
		});
		expect(result.id).toBe(result.ids['Interlude']);
		expect(result.labels).toEqual(['1', '2', '3', 'Interlude', '4', '5']);
	});

	it('makes room for a skipped number, and facts stay in their chapter', async () => {
		const result = await asAdmin(async (tx) => {
			const w = await book(tx);
			const fact = uuid();
			await call(tx, 'save_fact', {
				p_id: fact,
				p_entity_id: w.subject,
				p_kind_id: await idOf(tx, 'kinds', 'Description'),
				p_chapter_id: w.ids['3'],
				p_body: '[Placeholder fact]'
			});
			const args = {
				p_id: uuid(),
				p_book_id: w.bookId,
				p_label: '3',
				p_after_id: w.ids['2'],
				p_renumber: true
			};
			await call(tx, 'insert_chapter', args);
			await call(tx, 'insert_chapter', args);
			const [home] = await rows(
				tx,
				'select c.id, c.label from public.facts f join public.chapters c on c.id = f.revealed_at_chapter_id'
			);
			const [groups] = await rows(
				tx,
				"select count(distinct change_group_id)::int as n from public.audit_log where table_name = 'chapters'"
			);
			return { labels: await labels(tx), home, groups, was: w.ids['3'] };
		});
		expect(result.labels).toEqual(['1', '2', '3', '4', 'Interlude', '5', '6']);
		expect(result.home).toEqual({ id: result.was, label: '4' });
		expect(result.groups).toEqual({ n: 1 });
	});

	it('is refused when its number belongs to a chapter before it', async () => {
		const result = await asAdmin(async (tx) => {
			const { bookId, ids } = await book(tx);
			const args = { p_id: uuid(), p_book_id: bookId, p_label: '2', p_after_id: ids['4'] };
			await refused(tx, 'insert_chapter', { ...args, p_renumber: true }, /already has that/);
			return labels(tx);
		});
		expect(result).toEqual(['1', '2', '3', 'Interlude', '4', '5']);
	});
});

describe('changing a chapter', () => {
	it('renames and moves it, and can run twice without changing anything more', async () => {
		const result = await asAdmin(async (tx) => {
			const { ids } = await book(tx);
			const args = { p_id: ids['Interlude'], p_label: ' [Named] ', p_after_id: ids['1'] };
			await call(tx, 'update_chapter', args);
			const middle = await labels(tx);
			const before = await count(tx, 'audit_log');
			await call(tx, 'update_chapter', args);
			const extra = (await count(tx, 'audit_log')) - before;
			await call(tx, 'update_chapter', { p_id: ids['5'], p_label: '5' });
			return { middle, extra, first: await labels(tx) };
		});
		expect(result.middle).toEqual(['1', '[Named]', '2', '3', '4', '5']);
		expect(result.extra).toBe(0);
		expect(result.first).toEqual(['5', '1', '[Named]', '2', '3', '4']);
	});

	it('renumbers the chapters after it, up or down, only once', async () => {
		const result = await asAdmin(async (tx) => {
			const { ids } = await book(tx);
			const change = async (label: string) => {
				const args = { p_id: ids['3'], p_label: label, p_after_id: ids['2'], p_renumber: true };
				await call(tx, 'update_chapter', args);
				await call(tx, 'update_chapter', args);
				return labels(tx);
			};
			return [await change('4'), await change('3')];
		});
		expect(result).toEqual([
			['1', '2', '4', 'Interlude', '5', '6'],
			['1', '2', '3', 'Interlude', '4', '5']
		]);
	});

	it('is refused, with nothing changed, when two chapters would share a number', async () => {
		const result = await asAdmin(async (tx) => {
			const { ids } = await book(tx);
			const args = { p_id: ids['4'], p_label: '2', p_after_id: ids['1'] };
			await refused(tx, 'update_chapter', args, /already has that/);
			await refused(
				tx,
				'update_chapter',
				{ p_id: ids['4'], p_label: '3', p_after_id: ids['3'], p_renumber: true },
				/same number/
			);
			await refused(
				tx,
				'update_chapter',
				{ p_id: ids['4'], p_label: '4', p_after_id: uuid() },
				/goes after no longer exists/
			);
			await refused(tx, 'update_chapter', { p_id: uuid(), p_label: '9' }, /deleted/);
			return labels(tx);
		});
		expect(result).toEqual(['1', '2', '3', 'Interlude', '4', '5']);
	});
});
