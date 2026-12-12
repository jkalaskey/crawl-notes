// Checks migration 6: sentence templates on Kinds (built when a fact is
// read) and grouped facts. Placeholder content only.
//
//   reading order  book                      released   chapters
//   1              Book 1                    yes        b1c1, b1c2
//   2              [Side Story] (no number)  yes        sc1
//   3              Book 2                    yes        b2c1

import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite, Transaction } from '@electric-sql/pglite';
import { asUser, createAdmin, createTestDb } from './harness';

let db: PGlite;
let adminId: string;

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const CH = { b1c1: id(11), b1c2: id(12), sc1: id(21), b2c1: id(31) };
const SIDE = id(3);
const ENT = { hero: id(101), dex: id(102), sword: id(103), ally: id(104) };

beforeAll(async () => {
	db = await createTestDb();
	adminId = await createAdmin(db);
	await db.exec(`
		insert into public.series (id, title, slug) values ('${id(1)}', 'Test Series', 'templates-test');
		insert into public.books (id, series_id, number, reading_order, title, is_side_story, is_released) values
			('${id(2)}', '${id(1)}', 1,    1, '[Book 1]',     false, true),
			('${id(3)}', '${id(1)}', null, 2, '[Side Story]', true,  true),
			('${id(4)}', '${id(1)}', 2,    3, '[Book 2]',     false, true);
		insert into public.chapters (id, book_id, sort_order, label) values
			('${CH.b1c1}', '${id(2)}', 1, '1'),
			('${CH.b1c2}', '${id(2)}', 2, '2'),
			('${CH.sc1}',  '${id(3)}', 1, '1'),
			('${CH.b2c1}', '${id(4)}', 1, '1');
		insert into public.entities (id, series_id) values
			('${ENT.hero}', '${id(1)}'), ('${ENT.dex}', '${id(1)}'),
			('${ENT.sword}', '${id(1)}'), ('${ENT.ally}', '${id(1)}');
		insert into public.entity_names (entity_id, name, revealed_at_chapter_id, is_display_name, name_type_id)
		select v.*, t.id from (values
			('${ENT.hero}'::uuid,  '[Hero]',   '${CH.b1c1}'::uuid, true),
			('${ENT.dex}',   '[Stat A]',       '${CH.b1c1}', true),
			('${ENT.ally}',  '[Ally]',         '${CH.b1c1}', true),
			-- The sword is known by a plain name first; its true name comes later.
			('${ENT.sword}', '[Plain Sword]',  '${CH.b1c1}', false),
			('${ENT.sword}', '[Secret Sword]', '${CH.b2c1}', true)
		) as v (entity_id, name, chapter_id, is_display_name)
		cross join public.name_types t where t.name = 'Name';
	`);
});

/** Adds a fact with no typed text (unless body is given) and returns its ID. */
async function fact(
	tx: PGlite | Transaction,
	input: {
		entityId?: string;
		kind: string;
		chapterId: string;
		about?: string | null;
		relationship?: string | null;
		number?: number | null;
		text?: string | null;
		body?: string | null;
		parent?: string | null;
		quantity?: number | null;
	}
) {
	const { rows } = await tx.query<{ id: string }>(
		`insert into public.facts
		   (entity_id, kind_id, related_entity_id, relationship_type_id, body,
		    value_number, value_text, revealed_at_chapter_id, parent_fact_id, quantity)
		 select $1, k.id, $3,
		        (select id from public.relationship_types where name = $4),
		        $5, $6, $7, $8, $9, $10
		 from public.kinds k where k.name = $2
		 returning id`,
		[
			input.entityId ?? ENT.hero,
			input.kind,
			input.about ?? null,
			input.relationship ?? null,
			input.body ?? null,
			input.number ?? null,
			input.text ?? null,
			input.chapterId,
			input.parent ?? null,
			input.quantity ?? null
		]
	);
	return rows[0].id;
}

async function authorText(tx: Transaction, factId: string) {
	const { rows } = await tx.query<{ text: string | null }>(
		'select text from public.fact_texts where fact_id = $1',
		[factId]
	);
	return rows[0].text;
}

/** Runs fn as the database owner (as the reader functions do), then undoes it. */
async function rolledBack<T>(fn: (tx: Transaction) => Promise<T>) {
	return db.transaction(async (tx) => {
		const result = await fn(tx);
		await tx.rollback();
		return result;
	});
}

async function readerTexts(tx: Transaction, chapter: string, sideBooks: string[] = []) {
	const { rows } = await tx.query<{ fact_id: string; text: string | null }>(
		'select fact_id, text from public.reader_facts($1, $2)',
		[chapter, `{${sideBooks.join(',')}}`]
	);
	return Object.fromEntries(rows.map((row) => [row.fact_id, row.text]));
}

describe('templates', () => {
	it('fills in the value: "Status change: Unconscious"', async () => {
		const text = await asUser(db, adminId, async (tx) =>
			authorText(
				tx,
				await fact(tx, { kind: 'Status change', chapterId: CH.b1c1, text: 'Unconscious' })
			)
		);
		expect(text).toBe('Status change: Unconscious');
	});

	it('uses typed text instead of the template when there is some', async () => {
		const text = await asUser(db, adminId, async (tx) =>
			authorText(
				tx,
				await fact(tx, {
					kind: 'Status change',
					chapterId: CH.b1c1,
					text: 'Unconscious',
					body: '[Typed sentence]'
				})
			)
		);
		expect(text).toBe('[Typed sentence]');
	});

	it('says "is", then "raises to", "lowers to" or "stays at", per stat', async () => {
		const texts = await asUser(db, adminId, async (tx) => {
			const stat = (chapterId: string, number: number) =>
				fact(tx, { kind: 'Stat', chapterId, about: ENT.dex, number });
			const ids = [
				await stat(CH.b1c1, 8),
				await stat(CH.b1c1, 10),
				await stat(CH.b1c2, 9.5),
				await stat(CH.b2c1, 9.5)
			];
			// A different subject's stat starts fresh.
			ids.push(
				await fact(tx, {
					entityId: ENT.ally,
					kind: 'Stat',
					chapterId: CH.b2c1,
					about: ENT.dex,
					number: 3
				})
			);
			return Promise.all(ids.map((factId) => authorText(tx, factId)));
		});
		expect(texts).toEqual([
			'Stat: [Stat A] is 8',
			'Stat: [Stat A] raises to 10',
			'Stat: [Stat A] lowers to 9.5',
			'Stat: [Stat A] stays at 9.5',
			'Stat: [Stat A] is 3'
		]);
	});

	it('shows whole numbers without trailing zeros', async () => {
		const text = await asUser(db, adminId, async (tx) =>
			authorText(tx, await fact(tx, { kind: 'Level', chapterId: CH.b1c1, number: 12.0 }))
		);
		expect(text).toBe('Level is 12');
	});

	it('fills in the relationship from the subject’s side', async () => {
		const text = await asUser(db, adminId, async (tx) =>
			authorText(
				tx,
				await fact(tx, {
					kind: 'Relationship starts',
					chapterId: CH.b1c1,
					about: ENT.ally,
					relationship: 'mentor of'
				})
			)
		);
		expect(text).toBe('Relationship starts: mentor of [Ally]');
	});

	it('follows template edits on facts already saved', async () => {
		const text = await asUser(db, adminId, async (tx) => {
			const factId = await fact(tx, { kind: 'Item gained', chapterId: CH.b1c1, about: ENT.sword });
			await tx.query(
				"update public.kinds set text_template = 'Picks up {about}' where name = 'Item gained'"
			);
			return authorText(tx, factId);
		});
		expect(text).toBe('Picks up [Secret Sword]');
	});

	it('shows the quantity only when there is more than one', async () => {
		const texts = await asUser(db, adminId, async (tx) => {
			const result = [];
			for (const quantity of [5, 1, null]) {
				const factId = await fact(tx, {
					kind: 'Item gained',
					chapterId: CH.b1c1,
					about: ENT.sword,
					quantity
				});
				result.push(await authorText(tx, factId));
			}
			return result;
		});
		expect(texts).toEqual([
			'Item gained: [Secret Sword] ×5',
			'Item gained: [Secret Sword]',
			'Item gained: [Secret Sword]'
		]);
	});

	it('shows the quantity after a status, for several mobs at once', async () => {
		const text = await asUser(db, adminId, async (tx) =>
			authorText(
				tx,
				await fact(tx, {
					kind: 'Status change',
					chapterId: CH.b1c1,
					text: '[Status A]',
					quantity: 3
				})
			)
		);
		expect(text).toBe('Status change: [Status A] ×3');
	});

	it('flags a fact with no text and no template', async () => {
		const issues = await asUser(db, adminId, async (tx) => {
			const factId = await fact(tx, { kind: 'Description', chapterId: CH.b1c1 });
			const { rows } = await tx.query<{ issue: string }>(
				'select issue from public.fact_issues where fact_id = $1',
				[factId]
			);
			return rows.map((row) => row.issue);
		});
		expect(issues).toEqual(['text_missing']);
	});

	it('still refuses blank typed text and blank templates', async () => {
		await expect(
			asUser(db, adminId, (tx) => fact(tx, { kind: 'Description', chapterId: CH.b1c1, body: '  ' }))
		).rejects.toThrow(/check constraint/);
		await expect(
			asUser(db, adminId, (tx) =>
				tx.query("update public.kinds set text_template = '  ' where name = 'Description'")
			)
		).rejects.toThrow(/check constraint/);
	});
});

describe('templates for readers', () => {
	it('uses only names the reader has reached', async () => {
		const texts = await rolledBack(async (tx) => {
			const factId = await fact(tx, { kind: 'Item gained', chapterId: CH.b1c1, about: ENT.sword });
			return {
				book1: (await readerTexts(tx, CH.b1c2))[factId],
				book2: (await readerTexts(tx, CH.b2c1))[factId]
			};
		});
		// The author sees "[Secret Sword]" from the start; a Book 1 reader must not.
		expect(texts).toEqual({
			book1: 'Item gained: [Plain Sword]',
			book2: 'Item gained: [Secret Sword]'
		});
	});

	it('compares with the previous value the reader has seen', async () => {
		const texts = await rolledBack(async (tx) => {
			await fact(tx, { kind: 'Stat', chapterId: CH.b1c1, about: ENT.dex, number: 8 });
			// Only in the side story.
			await fact(tx, { kind: 'Stat', chapterId: CH.sc1, about: ENT.dex, number: 12 });
			const later = await fact(tx, {
				kind: 'Stat',
				chapterId: CH.b2c1,
				about: ENT.dex,
				number: 10
			});
			return {
				skippedSide: (await readerTexts(tx, CH.b2c1))[later],
				readSide: (await readerTexts(tx, CH.b2c1, [SIDE]))[later]
			};
		});
		expect(texts).toEqual({
			skippedSide: 'Stat: [Stat A] raises to 10',
			readSide: 'Stat: [Stat A] lowers to 10'
		});
	});
});

describe('grouped facts', () => {
	it('puts a grouped fact in its lead fact’s chapter, and moves it with the lead', async () => {
		const chapters = await asUser(db, adminId, async (tx) => {
			const lead = await fact(tx, {
				kind: 'Description',
				chapterId: CH.b1c1,
				body: '[Hit by a spell]'
			});
			// Logged with the wrong chapter: it follows the lead anyway.
			const child = await fact(tx, {
				kind: 'Status change',
				chapterId: CH.b2c1,
				text: 'Unconscious',
				parent: lead
			});
			const chapterOf = async (factId: string) =>
				(
					await tx.query<{ c: string }>(
						'select revealed_at_chapter_id as c from public.facts where id = $1',
						[factId]
					)
				).rows[0].c;
			const before = await chapterOf(child);
			await tx.query('update public.facts set revealed_at_chapter_id = $2 where id = $1', [
				lead,
				CH.b1c2
			]);
			return [before, await chapterOf(child)];
		});
		expect(chapters).toEqual([CH.b1c1, CH.b1c2]);
	});

	it('allows only one level of grouping', async () => {
		await expect(
			asUser(db, adminId, async (tx) => {
				const lead = await fact(tx, { kind: 'Description', chapterId: CH.b1c1, body: '[Lead]' });
				const child = await fact(tx, {
					kind: 'Level',
					chapterId: CH.b1c1,
					number: 2,
					parent: lead
				});
				await fact(tx, { kind: 'Level', chapterId: CH.b1c1, number: 3, parent: child });
			})
		).rejects.toThrow(/one level deep/);

		await expect(
			asUser(db, adminId, async (tx) => {
				const lead = await fact(tx, { kind: 'Description', chapterId: CH.b1c1, body: '[Lead]' });
				await fact(tx, { kind: 'Level', chapterId: CH.b1c1, number: 2, parent: lead });
				// Putting a lead fact under another lead.
				const other = await fact(tx, { kind: 'Description', chapterId: CH.b1c1, body: '[Other]' });
				await tx.query('update public.facts set parent_fact_id = $1 where id = $2', [other, lead]);
			})
		).rejects.toThrow(/one level deep/);
	});

	it('refuses to delete a lead fact that still has grouped facts', async () => {
		await expect(
			asUser(db, adminId, async (tx) => {
				const lead = await fact(tx, { kind: 'Description', chapterId: CH.b1c1, body: '[Lead]' });
				await fact(tx, { kind: 'Level', chapterId: CH.b1c1, number: 2, parent: lead });
				await tx.query('delete from public.facts where id = $1', [lead]);
			})
		).rejects.toThrow(/foreign key/);
	});

	it('shows readers grouped facts right after their lead, even if logged later', async () => {
		const order = await rolledBack(async (tx) => {
			const lead = await fact(tx, {
				kind: 'Description',
				chapterId: CH.b1c1,
				body: '[Hit by a spell]'
			});
			await fact(tx, { kind: 'Description', chapterId: CH.b1c1, body: '[Something else]' });
			await fact(tx, {
				kind: 'Status change',
				chapterId: CH.b1c1,
				text: 'Unconscious',
				parent: lead
			});
			await fact(tx, {
				kind: 'Stat',
				chapterId: CH.b1c1,
				about: ENT.dex,
				number: 10,
				parent: lead
			});
			const { rows } = await tx.query<{ text: string; parent_fact_id: string | null }>(
				'select text, parent_fact_id from public.reader_facts($1)',
				[CH.b1c1]
			);
			return rows.map((row) => `${row.parent_fact_id ? '  ' : ''}${row.text}`);
		});
		expect(order).toEqual([
			'[Hit by a spell]',
			'  Status change: Unconscious',
			'  Stat: [Stat A] is 10',
			'[Something else]'
		]);
	});

	it('shows a grouped fact on its own while its lead is hidden', async () => {
		const parents = await rolledBack(async (tx) => {
			// The lead points at an entity the reader hasn't met yet, so it's hidden.
			const stranger = (
				await tx.query<{ id: string }>(
					'insert into public.entities (series_id) values ($1) returning id',
					[id(1)]
				)
			).rows[0].id;
			await tx.query(
				`insert into public.entity_names (entity_id, name, revealed_at_chapter_id, name_type_id)
				 values ($1, '[Stranger]', $2, (select id from public.name_types where name = 'Name'))`,
				[stranger, CH.b2c1]
			);
			const lead = await fact(tx, {
				kind: 'Relationship starts',
				chapterId: CH.b1c1,
				about: stranger,
				relationship: 'allied with'
			});
			await fact(tx, { kind: 'Level', chapterId: CH.b1c1, number: 2, parent: lead });
			const { rows } = await tx.query<{ text: string; parent_fact_id: string | null }>(
				'select text, parent_fact_id from public.reader_facts($1)',
				[CH.b1c2]
			);
			return rows;
		});
		expect(parents).toEqual([{ text: 'Level is 2', parent_fact_id: null }]);
	});
});
