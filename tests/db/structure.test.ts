// Checks migration 2 (structure): series, books, chapters and the
// chapter_positions view. Placeholder names only, never real book content.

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

/** Adds a book and returns its ID. A main book's number defaults to its reading order. */
async function addBook(
	tx: Transaction,
	seriesId: string,
	readingOrder: number,
	title: string,
	options: { number?: number | null; sideStory?: boolean } = {}
) {
	const number = options.number === undefined ? readingOrder : options.number;
	const { rows } = await tx.query<{ id: string }>(
		`insert into public.books (series_id, number, reading_order, title, is_side_story)
		 values ($1, $2, $3, $4, $5) returning id`,
		[seriesId, number, readingOrder, title, options.sideStory ?? false]
	);
	return rows[0].id;
}

/** Adds a placeholder series with one main book and returns their IDs. */
async function seriesWithBook(tx: Transaction, readingOrder = 1) {
	const series = await tx.query<{ id: string }>(
		"insert into public.series (title, slug) values ('Test Series', 'test-series') returning id"
	);
	const seriesId = series.rows[0].id;
	return { seriesId, bookId: await addBook(tx, seriesId, readingOrder, '[Book A]') };
}

async function addChapter(tx: Transaction, bookId: string, sortOrder: number, label: string) {
	const { rows } = await tx.query<{ id: string }>(
		'insert into public.chapters (book_id, sort_order, label) values ($1, $2, $3) returning id',
		[bookId, sortOrder, label]
	);
	return rows[0].id;
}

describe('series, books and chapters', () => {
	it('lets an admin build a series, a book and chapters', async () => {
		const count = await asUser(db, adminId, async (tx) => {
			const { bookId } = await seriesWithBook(tx);
			await addChapter(tx, bookId, 0, 'Prologue');
			await addChapter(tx, bookId, 1, '1');
			return (await tx.query<{ n: number }>('select count(*)::int as n from public.chapters'))
				.rows[0].n;
		});
		expect(count).toBe(2);
	});

	it('starts every book unreleased', async () => {
		const released = await asUser(db, adminId, async (tx) => {
			const { bookId } = await seriesWithBook(tx);
			return (
				await tx.query<{ is_released: boolean }>(
					'select is_released from public.books where id = $1',
					[bookId]
				)
			).rows[0].is_released;
		});
		expect(released).toBe(false);
	});

	it('refuses two books with the same number in a series', async () => {
		await expect(
			asUser(db, adminId, async (tx) => {
				const { seriesId } = await seriesWithBook(tx, 1);
				await addBook(tx, seriesId, 2, '[Book B]', { number: 1 });
			})
		).rejects.toThrow(/books_series_number_key/);
	});

	it('refuses two books in the same place in the reading order', async () => {
		await expect(
			asUser(db, adminId, async (tx) => {
				const { seriesId } = await seriesWithBook(tx, 1);
				await addBook(tx, seriesId, 1, '[Book B]', { number: 2 });
			})
		).rejects.toThrow(/books_series_reading_order_key/);
	});

	it('requires a number on a main book, but not on a side story', async () => {
		await expect(
			asUser(db, adminId, async (tx) => {
				const { seriesId } = await seriesWithBook(tx, 1);
				await addBook(tx, seriesId, 2, '[Book B]', { number: null });
			})
		).rejects.toThrow(/books_main_book_has_number/);

		const count = await asUser(db, adminId, async (tx) => {
			const { seriesId } = await seriesWithBook(tx, 1);
			// Two side stories without numbers don't clash with each other.
			await addBook(tx, seriesId, 2, '[Side Story A]', { number: null, sideStory: true });
			await addBook(tx, seriesId, 3, '[Side Story B]', { number: null, sideStory: true });
			return (await tx.query('select * from public.books where is_side_story')).rows.length;
		});
		expect(count).toBe(2);
	});

	it('lets two books swap places in the reading order inside one save', async () => {
		const order = await asUser(db, adminId, async (tx) => {
			const { seriesId, bookId: first } = await seriesWithBook(tx, 1);
			const second = await addBook(tx, seriesId, 2, '[Book B]');
			// What a "reorder books" action would do: check uniqueness at the end.
			await tx.exec('set constraints all deferred');
			await tx.query('update public.books set reading_order = 2 where id = $1', [first]);
			await tx.query('update public.books set reading_order = 1 where id = $1', [second]);
			await tx.exec('set constraints all immediate');
			const { rows } = await tx.query<{ title: string; reading_order: number }>(
				'select title, reading_order from public.books order by reading_order'
			);
			return rows.map((row) => `${row.reading_order}:${row.title}`);
		});
		expect(order).toEqual(['1:[Book B]', '2:[Book A]']);
	});

	it('refuses two chapters with the same label in a book, ignoring case and spaces', async () => {
		await expect(
			asUser(db, adminId, async (tx) => {
				const { bookId } = await seriesWithBook(tx);
				await addChapter(tx, bookId, 0, 'Prologue');
				await addChapter(tx, bookId, 1, '  prologue ');
			})
		).rejects.toThrow(/chapters_book_label_key/);
	});

	it('refuses two chapters in the same place in the order', async () => {
		await expect(
			asUser(db, adminId, async (tx) => {
				const { bookId } = await seriesWithBook(tx);
				await addChapter(tx, bookId, 1, '1');
				await addChapter(tx, bookId, 1, '2');
			})
		).rejects.toThrow(/chapters_book_sort_order_key/);
	});

	it('refuses a chapter order of 1000 or more, which would spill into the next book', async () => {
		await expect(
			asUser(db, adminId, async (tx) => {
				const { bookId } = await seriesWithBook(tx);
				await addChapter(tx, bookId, 1000, '[Chapter X]');
			})
		).rejects.toThrow(/check constraint/);
	});

	it('refuses blank titles and labels, and badly formed slugs', async () => {
		for (const sql of [
			"insert into public.series (title, slug) values ('   ', 'blank-title')",
			"insert into public.series (title, slug) values ('Test Series', 'Has Spaces')",
			"insert into public.series (title, slug) values ('Test Series', 'trailing-')"
		]) {
			await expect(asUser(db, adminId, (tx) => tx.query(sql))).rejects.toThrow(/check constraint/);
		}
		await expect(
			asUser(db, adminId, async (tx) => {
				const { bookId } = await seriesWithBook(tx);
				await addChapter(tx, bookId, 1, '  ');
			})
		).rejects.toThrow(/check constraint/);
	});

	it('refuses to delete a book that still has chapters', async () => {
		await expect(
			asUser(db, adminId, async (tx) => {
				const { bookId } = await seriesWithBook(tx);
				await addChapter(tx, bookId, 1, '1');
				await tx.query('delete from public.books where id = $1', [bookId]);
			})
		).rejects.toThrow(/foreign key/);
	});

	it('records changes in the history', async () => {
		const operations = await asUser(db, adminId, async (tx) => {
			const { bookId } = await seriesWithBook(tx);
			await tx.query("update public.books set title = '[Book A, renamed]' where id = $1", [bookId]);
			const { rows } = await tx.query<{ operation: string }>(
				'select operation from public.audit_log where row_id = $1 order by id',
				[bookId]
			);
			return rows.map((row) => row.operation);
		});
		expect(operations).toEqual(['INSERT', 'UPDATE']);
	});
});

describe('chapter_positions', () => {
	it('works out position as reading order × 1000 + chapter order', async () => {
		const positions = await asUser(db, adminId, async (tx) => {
			const { bookId } = await seriesWithBook(tx, 3);
			await addChapter(tx, bookId, 0, 'Prologue');
			await addChapter(tx, bookId, 12, '12');
			const { rows } = await tx.query<{ label: string; position: number }>(
				'select label, position from public.chapter_positions order by position'
			);
			return rows.map((row) => [row.label, row.position]);
		});
		expect(positions).toEqual([
			['Prologue', 3000],
			['12', 3012]
		]);
	});

	it('slots a side story between two books, moving later chapters without touching them', async () => {
		const positions = await asUser(db, adminId, async (tx) => {
			const { seriesId, bookId: bookOne } = await seriesWithBook(tx, 1);
			const bookTwo = await addBook(tx, seriesId, 2, '[Book B]');
			await addChapter(tx, bookOne, 1, '1');
			const laterChapter = await addChapter(tx, bookTwo, 1, '1');

			// Move Book 2 down one place, then put the side story in the gap.
			await tx.query('update public.books set reading_order = 3 where id = $1', [bookTwo]);
			const side = await addBook(tx, seriesId, 2, '[Side Story A]', {
				number: null,
				sideStory: true
			});
			await addChapter(tx, side, 1, '1');

			const { rows } = await tx.query<{
				chapter_id: string;
				book_number: number | null;
				is_side_story: boolean;
				position: number;
			}>(
				'select chapter_id, book_number, is_side_story, position from public.chapter_positions order by position'
			);
			return rows.map((row) => ({
				position: row.position,
				book: row.book_number,
				side: row.is_side_story,
				isLaterChapter: row.chapter_id === laterChapter
			}));
		});
		expect(positions).toEqual([
			{ position: 1001, book: 1, side: false, isLaterChapter: false },
			{ position: 2001, book: null, side: true, isLaterChapter: false },
			// Still labeled Book 2, now third in the reading order.
			{ position: 3001, book: 2, side: false, isLaterChapter: true }
		]);
	});

	it('keeps the position when only the book number label changes', async () => {
		const position = await asUser(db, adminId, async (tx) => {
			const { bookId } = await seriesWithBook(tx, 1);
			const chapterId = await addChapter(tx, bookId, 5, '5');
			await tx.query('update public.books set number = 7 where id = $1', [bookId]);
			const { rows } = await tx.query<{ position: number }>(
				'select position from public.chapter_positions where chapter_id = $1',
				[chapterId]
			);
			return rows[0].position;
		});
		expect(position).toBe(1005);
	});
});

describe('access', () => {
	// Rows added by the database owner (outside the app), then each kind of
	// visitor tries to see them.
	beforeAll(async () => {
		await db.exec(`
			insert into public.series (id, title, slug)
			  values ('00000000-0000-4000-8000-0000000000a1', 'Test Series', 'access-test');
			insert into public.books (id, series_id, number, reading_order, title, is_released)
			  values ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000a1', 1, 1, '[Book A]', true);
			insert into public.chapters (book_id, sort_order, label)
			  values ('00000000-0000-4000-8000-0000000000b1', 1, '1');
		`);
	});

	const tables = ['series', 'books', 'chapters', 'chapter_positions'];

	it('shows a signed-in non-admin nothing, even from a released book', async () => {
		for (const table of tables) {
			const rows = await asUser(
				db,
				otherUserId,
				async (tx) => (await tx.query(`select * from public.${table}`)).rows
			);
			expect(rows, table).toHaveLength(0);
		}
	});

	it('refuses writes from a signed-in non-admin', async () => {
		await expect(
			asUser(db, otherUserId, (tx) =>
				tx.query("insert into public.series (title, slug) values ('Test Series', 'sneaky')")
			)
		).rejects.toThrow(/row-level security/);
	});

	it('gives logged-out visitors no access at all', async () => {
		for (const table of tables) {
			await expect(
				asAnon(db, (tx) => tx.query(`select * from public.${table}`)),
				table
			).rejects.toThrow(/permission denied/);
		}
	});

	it('shows an admin everything', async () => {
		const rows = await asUser(
			db,
			adminId,
			async (tx) => (await tx.query('select * from public.chapter_positions')).rows
		);
		expect(rows.length).toBeGreaterThan(0);
	});
});
