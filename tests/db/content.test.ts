// Checks migration 4 (content): entities, names, type reveals, facts, fact
// tags, merges, fact order, and the fact_issues view. Placeholder content
// only, never anything from the books. Kinds and types come from the
// starting taxonomy, looked up by name.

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

async function one<T = { id: string }>(tx: Transaction, sql: string, params: unknown[] = []) {
	return (await tx.query<T>(sql, params)).rows[0];
}

async function idOf(tx: Transaction, table: 'kinds' | 'entity_types' | 'tags', name: string) {
	return (await one(tx, `select id from public.${table} where name = $1`, [name])).id;
}

/** A series with two books: Book A (chapters 1 and 2) and Book B (chapter 1). */
async function world(tx: Transaction, slug = 'test-series') {
	const seriesId = (
		await one(
			tx,
			"insert into public.series (title, slug) values ('Test Series', $1) returning id",
			[slug]
		)
	).id;
	const book = async (order: number, title: string) =>
		(
			await one(
				tx,
				'insert into public.books (series_id, number, reading_order, title) values ($1, $2, $2, $3) returning id',
				[seriesId, order, title]
			)
		).id;
	const chapter = async (bookId: string, order: number) =>
		(
			await one(
				tx,
				'insert into public.chapters (book_id, sort_order, label) values ($1, $2, $3) returning id',
				[bookId, order, String(order)]
			)
		).id;
	const bookA = await book(1, '[Book A]');
	const bookB = await book(2, '[Book B]');
	return {
		seriesId,
		a1: await chapter(bookA, 1),
		a2: await chapter(bookA, 2),
		b1: await chapter(bookB, 1)
	};
}

/** Adds an entity with a display name and, optionally, a type, both at a chapter. */
async function entity(
	tx: Transaction,
	seriesId: string,
	name: string,
	chapterId: string,
	typeName?: string
) {
	const id = (
		await one(tx, 'insert into public.entities (series_id) values ($1) returning id', [seriesId])
	).id;
	await tx.query(
		`insert into public.entity_names (entity_id, name, revealed_at_chapter_id, is_display_name, name_type_id)
		 values ($1, $2, $3, true, (select id from public.name_types where name = 'Name'))`,
		[id, name, chapterId]
	);
	if (typeName) {
		await tx.query(
			'insert into public.entity_type_reveals (entity_id, entity_type_id, revealed_at_chapter_id) values ($1, $2, $3)',
			[id, await idOf(tx, 'entity_types', typeName), chapterId]
		);
	}
	return id;
}

type FactInput = {
	entityId: string;
	chapterId: string;
	kind?: string;
	body?: string;
	relatedEntityId?: string | null;
	relationshipTypeId?: string | null;
	valueNumber?: number | null;
	valueText?: string | null;
	supersedes?: string | null;
	quantity?: number | null;
};

/** Adds a fact (Kind "Description" unless given) and returns its ID and order. */
async function fact(tx: Transaction, input: FactInput) {
	return one<{ id: string; sequence: number }>(
		tx,
		`insert into public.facts
		   (entity_id, kind_id, related_entity_id, relationship_type_id, body,
		    value_number, value_text, revealed_at_chapter_id, supersedes_fact_id, quantity)
		 values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
		 returning id, sequence`,
		[
			input.entityId,
			await idOf(tx, 'kinds', input.kind ?? 'Description'),
			input.relatedEntityId ?? null,
			input.relationshipTypeId ?? null,
			input.body ?? '[Placeholder fact]',
			input.valueNumber ?? null,
			input.valueText ?? null,
			input.chapterId,
			input.supersedes ?? null,
			input.quantity ?? null
		]
	);
}

async function issuesFor(tx: Transaction, factId: string) {
	const { rows } = await tx.query<{ issue: string }>(
		'select issue from public.fact_issues where fact_id = $1 order by issue',
		[factId]
	);
	return rows.map((row) => row.issue);
}

/** Runs fn as the admin, rolled back afterwards. */
function asAdmin<T>(fn: (tx: Transaction) => Promise<T>) {
	return asUser(db, adminId, fn);
}

describe('entities, names and types', () => {
	it('lets an admin add an entity with a name, a type and a fact', async () => {
		const count = await asAdmin(async (tx) => {
			const w = await world(tx);
			const subject = await entity(tx, w.seriesId, '[Character A]', w.a1, 'Character');
			await fact(tx, { entityId: subject, chapterId: w.a1 });
			return (await one<{ n: number }>(tx, 'select count(*)::int as n from public.facts')).n;
		});
		expect(count).toBe(1);
	});

	it('allows one display name per entity, and shared names across entities', async () => {
		await expect(
			asAdmin(async (tx) => {
				const w = await world(tx);
				const id = await entity(tx, w.seriesId, '[Character A]', w.a1);
				await tx.query(
					`insert into public.entity_names (entity_id, name, revealed_at_chapter_id, is_display_name, name_type_id)
					 values ($1, '[Alias A]', $2, true, (select id from public.name_types where name = 'Name'))`,
					[id, w.a2]
				);
			})
		).rejects.toThrow(/entity_names_one_display_name_key/);

		const names = await asAdmin(async (tx) => {
			const w = await world(tx);
			await entity(tx, w.seriesId, '[Same Name]', w.a1);
			await entity(tx, w.seriesId, '[Same Name]', w.a1);
			return (await tx.query("select * from public.entity_names where name = '[Same Name]'")).rows
				.length;
		});
		expect(names).toBe(2);
	});

	it('allows one type reveal per entity per chapter', async () => {
		await expect(
			asAdmin(async (tx) => {
				const w = await world(tx);
				const id = await entity(tx, w.seriesId, '[Character A]', w.a1, 'Character');
				await tx.query(
					'insert into public.entity_type_reveals (entity_id, entity_type_id, revealed_at_chapter_id) values ($1, $2, $3)',
					[id, await idOf(tx, 'entity_types', 'Mob'), w.a1]
				);
			})
		).rejects.toThrow(/entity_type_reveals_entity_chapter_key/);
	});

	it('takes an optional sub-type, which must belong to the revealed type', async () => {
		const reveal = (
			tx: Transaction,
			entityId: string,
			type: string,
			subtype: string | null,
			chapter: string
		) =>
			tx.query(
				`insert into public.entity_type_reveals
				   (entity_id, entity_type_id, entity_subtype_id, revealed_at_chapter_id)
				 values ($1, $2, $3, $4)`,
				[entityId, type, subtype, chapter]
			);
		const addSubtype = async (tx: Transaction, typeName: string) =>
			(
				await one(
					tx,
					"insert into public.entity_subtypes (entity_type_id, name) values ($1, '[Subtype A]') returning id",
					[await idOf(tx, 'entity_types', typeName)]
				)
			).id;

		// Its own type's sub-type, then a later reveal with none: both fine.
		const saved = await asAdmin(async (tx) => {
			const w = await world(tx);
			const id = await entity(tx, w.seriesId, '[Character A]', w.a1);
			const subtype = await addSubtype(tx, 'Character');
			await reveal(tx, id, await idOf(tx, 'entity_types', 'Character'), subtype, w.a1);
			await reveal(tx, id, await idOf(tx, 'entity_types', 'Character'), null, w.a2);
			return (await tx.query('select * from public.entity_type_reveals where entity_id = $1', [id]))
				.rows.length;
		});
		expect(saved).toBe(2);

		// Another type's sub-type: refused.
		await expect(
			asAdmin(async (tx) => {
				const w = await world(tx);
				const id = await entity(tx, w.seriesId, '[Item A]', w.a1);
				const subtype = await addSubtype(tx, 'Character');
				await reveal(tx, id, await idOf(tx, 'entity_types', 'Item'), subtype, w.a1);
			})
		).rejects.toThrow(/entity_type_reveals_subtype_fkey/);

		// A sub-type in use can't be deleted.
		await expect(
			asAdmin(async (tx) => {
				const w = await world(tx);
				const id = await entity(tx, w.seriesId, '[Character B]', w.a1);
				const subtype = await addSubtype(tx, 'Character');
				await reveal(tx, id, await idOf(tx, 'entity_types', 'Character'), subtype, w.a1);
				await tx.query('delete from public.entity_subtypes where id = $1', [subtype]);
			})
		).rejects.toThrow(/entity_type_reveals_subtype_fkey/);
	});

	it('requires a name type on every name', async () => {
		await expect(
			asAdmin(async (tx) => {
				const w = await world(tx);
				const id = await entity(tx, w.seriesId, '[Character A]', w.a1);
				await tx.query(
					"insert into public.entity_names (entity_id, name, revealed_at_chapter_id) values ($1, '[Alias A]', $2)",
					[id, w.a1]
				);
			})
		).rejects.toThrow(/name_type_id/);
	});

	it('refuses blank names and blank internal names', async () => {
		await expect(
			asAdmin(async (tx) => {
				const w = await world(tx);
				await entity(tx, w.seriesId, '   ', w.a1);
			})
		).rejects.toThrow(/check constraint/);
		await expect(
			asAdmin(async (tx) => {
				const w = await world(tx);
				await tx.query("insert into public.entities (series_id, internal_name) values ($1, '  ')", [
					w.seriesId
				]);
			})
		).rejects.toThrow(/check constraint/);
	});
});

describe('facts: rules about one row', () => {
	const cases: [string, (ids: { a: string; b: string }) => Partial<FactInput>, RegExp][] = [
		[
			'About entity is the subject',
			({ a }) => ({ relatedEntityId: a }),
			/facts_related_entity_not_subject/
		],
		[
			'relationship type without an About entity',
			() => ({ relationshipTypeId: 'REL' }),
			/facts_relationship_needs_related_entity/
		],
		['both value fields filled', () => ({ valueNumber: 1, valueText: '[x]' }), /facts_one_value/],
		['blank body', () => ({ body: '  ' }), /check constraint/]
	];

	for (const [label, build, error] of cases) {
		it(`refuses: ${label}`, async () => {
			await expect(
				asAdmin(async (tx) => {
					const w = await world(tx);
					const a = await entity(tx, w.seriesId, '[Character A]', w.a1);
					const b = await entity(tx, w.seriesId, '[Character B]', w.a1);
					const input = build({ a, b });
					if (input.relationshipTypeId === 'REL') {
						input.relationshipTypeId = (
							await one(tx, "select id from public.relationship_types where name = 'allied with'")
						).id;
					}
					await fact(tx, { entityId: a, chapterId: w.a1, ...input });
				})
			).rejects.toThrow(error);
		});
	}

	it('refuses a quantity below 1', async () => {
		await expect(
			asAdmin(async (tx) => {
				const w = await world(tx);
				const a = await entity(tx, w.seriesId, '[Mob A]', w.a1, 'Mob');
				await fact(tx, { entityId: a, chapterId: w.a1, kind: 'Appears', quantity: 0 });
			})
		).rejects.toThrow(/facts_quantity_check/);
	});

	it('refuses a fact that supersedes itself', async () => {
		await expect(
			asAdmin(async (tx) => {
				const w = await world(tx);
				const a = await entity(tx, w.seriesId, '[Character A]', w.a1);
				const f = await fact(tx, { entityId: a, chapterId: w.a1 });
				await tx.query('update public.facts set supersedes_fact_id = id where id = $1', [f.id]);
			})
		).rejects.toThrow(/facts_not_superseding_itself/);
	});
});

describe('fact order within a chapter', () => {
	it('puts each new fact at the end of its chapter, across entities', async () => {
		const orders = await asAdmin(async (tx) => {
			const w = await world(tx);
			const a = await entity(tx, w.seriesId, '[Character A]', w.a1);
			const b = await entity(tx, w.seriesId, '[Character B]', w.a1);
			return [
				(await fact(tx, { entityId: a, chapterId: w.a1 })).sequence,
				(await fact(tx, { entityId: b, chapterId: w.a1 })).sequence,
				(await fact(tx, { entityId: a, chapterId: w.a1 })).sequence,
				(await fact(tx, { entityId: a, chapterId: w.a2 })).sequence
			];
		});
		expect(orders).toEqual([1, 2, 3, 1]);
	});

	it('moves a fact to the end of its new chapter', async () => {
		const order = await asAdmin(async (tx) => {
			const w = await world(tx);
			const a = await entity(tx, w.seriesId, '[Character A]', w.a1);
			await fact(tx, { entityId: a, chapterId: w.a2 });
			await fact(tx, { entityId: a, chapterId: w.a2 });
			const moving = await fact(tx, { entityId: a, chapterId: w.a1 });
			return (
				await one<{ sequence: number }>(
					tx,
					'update public.facts set revealed_at_chapter_id = $2 where id = $1 returning sequence',
					[moving.id, w.a2]
				)
			).sequence;
		});
		expect(order).toBe(3);
	});

	it('lets two facts swap places inside one save', async () => {
		const bodies = await asAdmin(async (tx) => {
			const w = await world(tx);
			const a = await entity(tx, w.seriesId, '[Character A]', w.a1);
			const first = await fact(tx, { entityId: a, chapterId: w.a1, body: '[First]' });
			const second = await fact(tx, { entityId: a, chapterId: w.a1, body: '[Second]' });
			await tx.exec('set constraints all deferred');
			await tx.query('update public.facts set sequence = 2 where id = $1', [first.id]);
			await tx.query('update public.facts set sequence = 1 where id = $1', [second.id]);
			await tx.exec('set constraints all immediate');
			const { rows } = await tx.query<{ body: string }>(
				'select body from public.facts order by sequence'
			);
			return rows.map((row) => row.body);
		});
		expect(bodies).toEqual(['[Second]', '[First]']);
	});
});

describe('deleting', () => {
	it('refuses to delete taxonomy terms, chapters and entities that are in use', async () => {
		const attempts: [string, (tx: Transaction, ids: Record<string, string>) => Promise<unknown>][] =
			[
				['kind', (tx) => tx.query("delete from public.kinds where name = 'Description'")],
				[
					'entity type',
					(tx) => tx.query("delete from public.entity_types where name = 'Character'")
				],
				['tag', (tx, ids) => tx.query('delete from public.tags where id = $1', [ids.tag])],
				[
					'chapter',
					(tx, ids) => tx.query('delete from public.chapters where id = $1', [ids.chapter])
				],
				[
					'entity',
					(tx, ids) => tx.query('delete from public.entities where id = $1', [ids.entity])
				],
				[
					'superseded fact',
					(tx, ids) => tx.query('delete from public.facts where id = $1', [ids.older])
				]
			];
		for (const [label, attempt] of attempts) {
			await expect(
				asAdmin(async (tx) => {
					const w = await world(tx);
					const a = await entity(tx, w.seriesId, '[Character A]', w.a1, 'Character');
					const older = await fact(tx, { entityId: a, chapterId: w.a1 });
					const newer = await fact(tx, { entityId: a, chapterId: w.a2, supersedes: older.id });
					const tag = (
						await one(tx, "insert into public.tags (name) values ('[Tag A]') returning id")
					).id;
					await tx.query('insert into public.fact_tags (fact_id, tag_id) values ($1, $2)', [
						newer.id,
						tag
					]);
					await attempt(tx, { tag, chapter: w.a1, entity: a, older: older.id });
				}),
				label
			).rejects.toThrow(/foreign key/);
		}
	});

	it('removes a deleted fact’s tag links and type reveal with it, in the history', async () => {
		const result = await asAdmin(async (tx) => {
			const w = await world(tx);
			const a = await entity(tx, w.seriesId, '[Character A]', w.a1, 'Character');
			const change = await fact(tx, { entityId: a, chapterId: w.a2, kind: 'Subject type change' });
			const reveal = (
				await one(
					tx,
					`insert into public.entity_type_reveals (entity_id, entity_type_id, revealed_at_chapter_id, fact_id)
					 values ($1, $2, $3, $4) returning id`,
					[a, await idOf(tx, 'entity_types', 'Mob'), w.a2, change.id]
				)
			).id;
			const tag = (await one(tx, "insert into public.tags (name) values ('[Tag A]') returning id"))
				.id;
			await tx.query('insert into public.fact_tags (fact_id, tag_id) values ($1, $2)', [
				change.id,
				tag
			]);

			await tx.query('delete from public.facts where id = $1', [change.id]);

			const left = await one<{ reveals: number; links: number }>(
				tx,
				`select (select count(*)::int from public.entity_type_reveals where id = $1) as reveals,
				        (select count(*)::int from public.fact_tags where fact_id = $2) as links`,
				[reveal, change.id]
			);
			const { rows } = await tx.query<{ table_name: string }>(
				"select table_name from public.audit_log where operation = 'DELETE' order by id"
			);
			return { ...left, deleted: rows.map((row) => row.table_name).sort() };
		});
		expect(result).toEqual({
			reveals: 0,
			links: 0,
			deleted: ['entity_type_reveals', 'fact_tags', 'facts']
		});
	});
});

describe('merges', () => {
	it('redirects a save that points at a merged entity', async () => {
		const result = await asAdmin(async (tx) => {
			const w = await world(tx);
			const keep = await entity(tx, w.seriesId, '[Character A]', w.a1);
			const dup = await entity(tx, w.seriesId, '[Character A, again]', w.a1);
			const other = await entity(tx, w.seriesId, '[Item A]', w.a1);
			await tx.query('update public.entities set merged_into_entity_id = $1 where id = $2', [
				keep,
				dup
			]);
			// A fact queued before the merge, still pointing at the duplicate.
			const late = await fact(tx, { entityId: dup, chapterId: w.a2 });
			const about = await fact(tx, {
				entityId: other,
				chapterId: w.a2,
				kind: 'Item gained',
				relatedEntityId: dup
			});
			const { rows } = await tx.query<{ entity_id: string; related_entity_id: string | null }>(
				'select entity_id, related_entity_id from public.facts where id = any($1) order by sequence',
				[[late.id, about.id]]
			);
			return rows.map((row) => [row.entity_id === keep, row.related_entity_id === keep]);
		});
		expect(result).toEqual([
			[true, false],
			[false, true]
		]);
	});

	it('follows a chain of merges to the end', async () => {
		const pointsAtFirst = await asAdmin(async (tx) => {
			const w = await world(tx);
			const first = await entity(tx, w.seriesId, '[A]', w.a1);
			const second = await entity(tx, w.seriesId, '[B]', w.a1);
			const third = await entity(tx, w.seriesId, '[C]', w.a1);
			await tx.query('update public.entities set merged_into_entity_id = $1 where id = $2', [
				second,
				third
			]);
			await tx.query('update public.entities set merged_into_entity_id = $1 where id = $2', [
				first,
				second
			]);
			const f = await fact(tx, { entityId: third, chapterId: w.a1 });
			return (
				(
					await one<{ entity_id: string }>(tx, 'select entity_id from public.facts where id = $1', [
						f.id
					])
				).entity_id === first
			);
		});
		expect(pointsAtFirst).toBe(true);
	});

	it('refuses a merge that loops back, and a merge across series', async () => {
		await expect(
			asAdmin(async (tx) => {
				const w = await world(tx);
				const a = await entity(tx, w.seriesId, '[A]', w.a1);
				const b = await entity(tx, w.seriesId, '[B]', w.a1);
				await tx.query('update public.entities set merged_into_entity_id = $1 where id = $2', [
					a,
					b
				]);
				await tx.query('update public.entities set merged_into_entity_id = $1 where id = $2', [
					b,
					a
				]);
			})
		).rejects.toThrow(/merged into itself/);

		await expect(
			asAdmin(async (tx) => {
				const w = await world(tx);
				const other = await world(tx, 'other-series');
				const a = await entity(tx, w.seriesId, '[A]', w.a1);
				const b = await entity(tx, other.seriesId, '[B]', other.a1);
				await tx.query('update public.entities set merged_into_entity_id = $1 where id = $2', [
					a,
					b
				]);
			})
		).rejects.toThrow(/same series/);
	});
});

describe('fact_issues', () => {
	it('lists nothing for facts that fit their Kind', async () => {
		const issues = await asAdmin(async (tx) => {
			const w = await world(tx);
			const a = await entity(tx, w.seriesId, '[Character A]', w.a1, 'Character');
			const stat = await entity(tx, w.seriesId, '[Stat A]', w.a1, 'Stat');
			const f = await fact(tx, {
				entityId: a,
				chapterId: w.a1,
				kind: 'Stat',
				relatedEntityId: stat,
				valueNumber: 10
			});
			return issuesFor(tx, f.id);
		});
		expect(issues).toEqual([]);
	});

	it('flags missing, unexpected and wrongly typed values and About entities', async () => {
		const issues = await asAdmin(async (tx) => {
			const w = await world(tx);
			const a = await entity(tx, w.seriesId, '[Character A]', w.a1, 'Character');
			const b = await entity(tx, w.seriesId, '[Character B]', w.a1, 'Character');
			return {
				// Stat needs a number and a Stat entity.
				statEmpty: await issuesFor(
					tx,
					(await fact(tx, { entityId: a, chapterId: w.a1, kind: 'Stat' })).id
				),
				statWrong: await issuesFor(
					tx,
					(
						await fact(tx, {
							entityId: a,
							chapterId: w.a1,
							kind: 'Stat',
							relatedEntityId: b,
							valueText: '[ten]'
						})
					).id
				),
				// Description has no value field and no About picker.
				descriptionExtra: await issuesFor(
					tx,
					(await fact(tx, { entityId: a, chapterId: w.a1, relatedEntityId: b, valueNumber: 1 })).id
				)
			};
		});
		expect(issues).toEqual({
			statEmpty: ['about_missing', 'value_missing'],
			statWrong: ['about_type_not_allowed', 'value_wrong_type'],
			descriptionExtra: ['about_not_expected', 'value_not_expected']
		});
	});

	it('flags a quantity only on a Kind that doesn’t use one', async () => {
		const issues = await asAdmin(async (tx) => {
			const w = await world(tx);
			const a = await entity(tx, w.seriesId, '[Mob A]', w.a1, 'Mob');
			const add = async (kind: string) =>
				issuesFor(tx, (await fact(tx, { entityId: a, chapterId: w.a1, kind, quantity: 5 })).id);
			return { appears: await add('Appears'), description: await add('Description') };
		});
		expect(issues).toEqual({ appears: [], description: ['quantity_not_expected'] });
	});

	it('flags relationship types the Kind doesn’t expect, or lacks', async () => {
		const issues = await asAdmin(async (tx) => {
			const w = await world(tx);
			const a = await entity(tx, w.seriesId, '[Character A]', w.a1);
			const b = await entity(tx, w.seriesId, '[Character B]', w.a1);
			const allied = (
				await one(tx, "select id from public.relationship_types where name = 'allied with'")
			).id;
			return {
				missing: await issuesFor(
					tx,
					(
						await fact(tx, {
							entityId: a,
							chapterId: w.a1,
							kind: 'Relationship starts',
							relatedEntityId: b
						})
					).id
				),
				extra: await issuesFor(
					tx,
					(
						await fact(tx, {
							entityId: a,
							chapterId: w.a1,
							kind: 'Item gained',
							relatedEntityId: b,
							relationshipTypeId: allied
						})
					).id
				)
			};
		});
		// Item gained also only allows Item entities as About.
		expect(issues).toEqual({
			missing: ['relationship_missing'],
			extra: ['about_type_not_allowed', 'relationship_not_expected']
		});
	});

	it('judges types by the newest type reveal', async () => {
		const issues = await asAdmin(async (tx) => {
			const w = await world(tx);
			const a = await entity(tx, w.seriesId, '[Character A]', w.a1, 'Character');
			// Starts as a Character, later revealed to be an Item.
			const thing = await entity(tx, w.seriesId, '[Thing A]', w.a1, 'Character');
			await tx.query(
				'insert into public.entity_type_reveals (entity_id, entity_type_id, revealed_at_chapter_id) values ($1, $2, $3)',
				[thing, await idOf(tx, 'entity_types', 'Item'), w.b1]
			);
			// Narrow Description to Characters only.
			await tx.query(
				'insert into public.kind_entity_types (kind_id, entity_type_id) values ($1, $2)',
				[await idOf(tx, 'kinds', 'Description'), await idOf(tx, 'entity_types', 'Character')]
			);
			return {
				itemGained: await issuesFor(
					tx,
					(
						await fact(tx, {
							entityId: a,
							chapterId: w.a1,
							kind: 'Item gained',
							relatedEntityId: thing
						})
					).id
				),
				description: await issuesFor(tx, (await fact(tx, { entityId: thing, chapterId: w.a1 })).id)
			};
		});
		expect(issues).toEqual({ itemGained: [], description: ['kind_not_for_type'] });
	});

	it('flags a Subject type change with no type reveal, or one that doesn’t match', async () => {
		const issues = await asAdmin(async (tx) => {
			const w = await world(tx);
			const a = await entity(tx, w.seriesId, '[Character A]', w.a1, 'Character');
			const lonely = await fact(tx, { entityId: a, chapterId: w.a2, kind: 'Subject type change' });
			const mismatched = await fact(tx, { entityId: a, chapterId: w.a2, kind: 'Subject type change' });
			await tx.query(
				`insert into public.entity_type_reveals (entity_id, entity_type_id, revealed_at_chapter_id, fact_id)
				 values ($1, $2, $3, $4)`,
				[a, await idOf(tx, 'entity_types', 'Mob'), w.b1, mismatched.id]
			);
			return {
				lonely: await issuesFor(tx, lonely.id),
				mismatched: await issuesFor(tx, mismatched.id)
			};
		});
		expect(issues).toEqual({
			lonely: ['type_change_not_recorded'],
			mismatched: ['type_reveal_mismatch']
		});
	});

	it('flags a New name with no name recorded, or one that doesn’t match', async () => {
		const issues = await asAdmin(async (tx) => {
			const w = await world(tx);
			const a = await entity(tx, w.seriesId, '[Character A]', w.a1);
			const lonely = await fact(tx, { entityId: a, chapterId: w.a2, kind: 'New name' });
			const mismatched = await fact(tx, { entityId: a, chapterId: w.a2, kind: 'New name' });
			const fine = await fact(tx, { entityId: a, chapterId: w.a2, kind: 'New name' });
			const addName = (factId: string, chapterId: string) =>
				tx.query(
					`insert into public.entity_names (entity_id, name, revealed_at_chapter_id, name_type_id, fact_id)
					 values ($1, '[Nickname A]', $2, (select id from public.name_types where name = 'Nickname'), $3)`,
					[a, chapterId, factId]
				);
			await addName(mismatched.id, w.b1);
			await addName(fine.id, w.a2);
			return {
				lonely: await issuesFor(tx, lonely.id),
				mismatched: await issuesFor(tx, mismatched.id),
				fine: await issuesFor(tx, fine.id)
			};
		});
		expect(issues).toEqual({
			lonely: ['name_not_recorded'],
			mismatched: ['name_mismatch'],
			fine: []
		});
	});

	it('removes a name with the New name fact that recorded it', async () => {
		const left = await asAdmin(async (tx) => {
			const w = await world(tx);
			const a = await entity(tx, w.seriesId, '[Character A]', w.a1);
			const f = await fact(tx, { entityId: a, chapterId: w.a2, kind: 'New name' });
			await tx.query(
				`insert into public.entity_names (entity_id, name, revealed_at_chapter_id, name_type_id, fact_id)
				 values ($1, '[Nickname A]', $2, (select id from public.name_types where name = 'Nickname'), $3)`,
				[a, w.a2, f.id]
			);
			await tx.query('delete from public.facts where id = $1', [f.id]);
			return (await tx.query("select * from public.entity_names where name = '[Nickname A]'")).rows
				.length;
		});
		expect(left).toBe(0);
	});

	it('flags a fact that replaces a later one', async () => {
		const issues = await asAdmin(async (tx) => {
			const w = await world(tx);
			const a = await entity(tx, w.seriesId, '[Character A]', w.a1);
			const later = await fact(tx, { entityId: a, chapterId: w.b1 });
			const earlier = await fact(tx, { entityId: a, chapterId: w.a1, supersedes: later.id });
			const fine = await fact(tx, { entityId: a, chapterId: w.b1, supersedes: earlier.id });
			return { earlier: await issuesFor(tx, earlier.id), fine: await issuesFor(tx, fine.id) };
		});
		expect(issues).toEqual({ earlier: ['supersedes_later_fact'], fine: [] });
	});

	it('flags a fact filed at a chapter from another series', async () => {
		const issues = await asAdmin(async (tx) => {
			const w = await world(tx);
			const other = await world(tx, 'other-series');
			const a = await entity(tx, w.seriesId, '[Character A]', w.a1);
			return issuesFor(tx, (await fact(tx, { entityId: a, chapterId: other.a1 })).id);
		});
		expect(issues).toEqual(['wrong_series']);
	});
});

describe('history', () => {
	it('records new names, type reveals, facts and tag links', async () => {
		const tables = await asAdmin(async (tx) => {
			const w = await world(tx);
			const a = await entity(tx, w.seriesId, '[Character A]', w.a1, 'Character');
			const f = await fact(tx, { entityId: a, chapterId: w.a1 });
			const tag = (await one(tx, "insert into public.tags (name) values ('[Tag A]') returning id"))
				.id;
			await tx.query('insert into public.fact_tags (fact_id, tag_id) values ($1, $2)', [f.id, tag]);
			const { rows } = await tx.query<{ table_name: string }>(
				`select distinct table_name from public.audit_log
				 where table_name in ('entities', 'entity_names', 'entity_type_reveals', 'facts', 'fact_tags')
				 order by table_name`
			);
			return rows.map((row) => row.table_name);
		});
		expect(tables).toEqual([
			'entities',
			'entity_names',
			'entity_type_reveals',
			'fact_tags',
			'facts'
		]);
	});
});

describe('access', () => {
	const tables = [
		'entities',
		'entity_names',
		'entity_type_reveals',
		'facts',
		'fact_tags',
		'fact_issues'
	];

	// Content added by the database owner, in a released book, then each
	// kind of visitor tries to see it.
	beforeAll(async () => {
		await db.transaction(async (tx) => {
			const w = await world(tx, 'access-test');
			await tx.query('update public.books set is_released = true where series_id = $1', [
				w.seriesId
			]);
			const a = await entity(tx, w.seriesId, '[Character A]', w.a1, 'Character');
			await fact(tx, { entityId: a, chapterId: w.a1, kind: 'Stat' });
		});
	});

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
			asUser(db, otherUserId, async (tx) => {
				const series = (await one(tx, "select id from public.series where slug = 'access-test'"))
					?.id;
				await tx.query('insert into public.entities (series_id) values ($1)', [
					series ?? '00000000-0000-4000-8000-000000000000'
				]);
			})
		).rejects.toThrow(/row-level security/);
	});

	// fact_issues reads through chapter_positions, which also follows the
	// asker's rules, so the test above passes even if one view loses the
	// setting. Check both views have it.
	it('runs every view with the asker’s access rules', async () => {
		const { rows } = await db.query<{ relname: string }>(
			`select relname from pg_class
			 where relkind = 'v' and relnamespace = 'public'::regnamespace
			   and not coalesce('security_invoker=true' = any (reloptions), false)`
		);
		expect(rows).toEqual([]);
	});

	it('gives logged-out visitors no access at all', async () => {
		for (const table of tables) {
			await expect(
				asAnon(db, (tx) => tx.query(`select * from public.${table}`)),
				table
			).rejects.toThrow(/permission denied/);
		}
	});

	it('shows an admin the content and its issues', async () => {
		const counts = await asAdmin(async (tx) =>
			one<{ facts: number; issues: number }>(
				tx,
				`select (select count(*)::int from public.facts) as facts,
				        (select count(*)::int from public.fact_issues) as issues`
			)
		);
		expect(counts).toEqual({ facts: 1, issues: 2 });
	});
});
