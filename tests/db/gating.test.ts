// Checks migration 5 (spoiler gating): the reader functions against every
// rule in "Spoiler gating rules" (PROJECT.md), plus side stories, merges,
// and access. One fictional series, built once:
//
//   reading order  book                        released   chapters
//   1              Book 1                      yes        b1c1, b1c2
//   2              [Side Story A] (no number)  yes        sc1
//   3              [Side Story B] (no number)  yes        sbc1
//   4              Book 2                      yes        b2c1
//   5              Book 3                      no         b3c1
//
// Placeholder content only, never anything from the books.

import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite, Transaction } from '@electric-sql/pglite';
import { asAnon, asUser, createAdmin, createTestDb, createUser } from './harness';

let db: PGlite;
let adminId: string;
let readerId: string;

// Fixed IDs so the expectations below read like the table above.
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const CH = { b1c1: id(11), b1c2: id(12), sc1: id(21), sbc1: id(22), b2c1: id(31), b3c1: id(41) };
const SIDE_A = id(3);
const SIDE_B = id(6);
const ENT = {
	hero: id(101),
	item: id(102),
	hidden: id(103),
	sider: id(104),
	nameless: id(105),
	duplicate: id(106)
};
const SUBTYPE = id(301);
const FACT = {
	heroDesc: id(201),
	believed: id(202),
	nameless: id(203),
	gain: id(204),
	lose: id(205),
	correction: id(206),
	ally: id(207),
	side: id(208),
	sideB: id(211),
	sider: id(209),
	hidden: id(210)
};

beforeAll(async () => {
	db = await createTestDb();
	adminId = await createAdmin(db);
	readerId = await createUser(db, 'reader@example.test');

	// Added by the database owner, the way Justin's entries will exist.
	await db.exec(`
		insert into public.series (id, title, slug) values ('${id(1)}', 'Test Series', 'gating-test');
		insert into public.books (id, series_id, number, reading_order, title, is_side_story, is_released) values
			('${id(2)}', '${id(1)}', 1,    1, '[Book 1]',     false, true),
			('${id(3)}', '${id(1)}', null, 2, '[Side Story A]', true,  true),
			('${id(6)}', '${id(1)}', null, 3, '[Side Story B]', true,  true),
			('${id(4)}', '${id(1)}', 2,    4, '[Book 2]',       false, true),
			('${id(5)}', '${id(1)}', 3,    5, '[Book 3]',       false, false);
		insert into public.chapters (id, book_id, sort_order, label) values
			('${CH.b1c1}', '${id(2)}', 1, '1'),
			('${CH.b1c2}', '${id(2)}', 2, '2'),
			('${CH.sc1}',  '${id(3)}', 1, '1'),
			('${CH.sbc1}', '${id(6)}', 1, '1'),
			('${CH.b2c1}', '${id(4)}', 1, '1'),
			('${CH.b3c1}', '${id(5)}', 1, '1');

		insert into public.entities (id, series_id, internal_name, notes) values
			('${ENT.hero}',      '${id(1)}', '[Internal label]', '[Private note]'),
			('${ENT.item}',      '${id(1)}', null, null),
			('${ENT.hidden}',    '${id(1)}', null, null),
			('${ENT.sider}',     '${id(1)}', null, null),
			('${ENT.nameless}',  '${id(1)}', null, null),
			('${ENT.duplicate}', '${id(1)}', null, null);

		insert into public.entity_names (entity_id, name, revealed_at_chapter_id, is_display_name, name_type_id)
		select v.*, t.id from (values
			('${ENT.hero}'::uuid, '[Hero]',          '${CH.b1c1}'::uuid, true),
			('${ENT.hero}',      '[Secret Name]',    '${CH.b2c1}', false),
			('${ENT.item}',      '[Item X]',         '${CH.b1c2}', true),
			('${ENT.hidden}',    '[Hidden One]',     '${CH.b3c1}', true),
			('${ENT.sider}',     '[Side Character]', '${CH.sc1}',  true),
			('${ENT.nameless}',  '[Late Name]',      '${CH.b2c1}', true),
			('${ENT.duplicate}', '[Old Duplicate]',  '${CH.b1c1}', true)
		) as v (entity_id, name, chapter_id, is_display_name)
		cross join public.name_types t where t.name = 'Name';

		-- Merged after its name was added (saves after a merge are redirected).
		update public.entities set merged_into_entity_id = '${ENT.hero}' where id = '${ENT.duplicate}';

		insert into public.entity_type_reveals (entity_id, entity_type_id, revealed_at_chapter_id)
		select e, t.id, c from (values
			('${ENT.hero}'::uuid, 'Character', '${CH.b1c1}'::uuid),
			('${ENT.hero}',       'Mob',   '${CH.b2c1}'),
			('${ENT.item}',       'Item',      '${CH.b1c2}')
		) as v (e, type_name, c)
		join public.entity_types t on t.name = v.type_name;

		-- The hero's sub-type is revealed a chapter after the type, and the
		-- type change in Book 2 comes without one.
		insert into public.entity_subtypes (id, entity_type_id, name)
		select '${SUBTYPE}', id, '[Subtype A]' from public.entity_types where name = 'Character';
		insert into public.entity_type_reveals
		  (entity_id, entity_type_id, entity_subtype_id, revealed_at_chapter_id)
		select '${ENT.hero}', entity_type_id, id, '${CH.b1c2}'
		from public.entity_subtypes where id = '${SUBTYPE}';
	`);

	// Facts in the order they'd be logged, so each chapter's order is set.
	const facts: [string, string, string, string, string | null, string | null][] = [
		[FACT.heroDesc, ENT.hero, 'Description', CH.b1c1, null, null],
		[FACT.believed, ENT.hero, 'Description', CH.b1c1, null, null],
		[FACT.nameless, ENT.nameless, 'Description', CH.b1c1, null, null],
		[FACT.gain, ENT.hero, 'Item gained', CH.b1c2, ENT.item, null],
		[FACT.side, ENT.hero, 'Description', CH.sc1, null, null],
		[FACT.sider, ENT.sider, 'Description', CH.sc1, null, null],
		[FACT.sideB, ENT.hero, 'Description', CH.sbc1, null, null],
		[FACT.lose, ENT.hero, 'Item lost', CH.b2c1, ENT.item, null],
		[FACT.correction, ENT.hero, 'Description', CH.b2c1, null, FACT.believed],
		[FACT.ally, ENT.hero, 'Relationship starts', CH.b2c1, ENT.hidden, null],
		[FACT.hidden, ENT.hidden, 'Description', CH.b3c1, null, null]
	];
	for (const [factId, entityId, kind, chapterId, related, supersedes] of facts) {
		await db.query(
			`insert into public.facts
			   (id, entity_id, kind_id, related_entity_id, relationship_type_id, body,
			    revealed_at_chapter_id, supersedes_fact_id)
			 select $1, $2, k.id, $4,
			        case when $4::uuid is not null and k.needs_relationship_type
			             then (select id from public.relationship_types where name = 'allied with') end,
			        '[Placeholder fact]', $5, $6
			 from public.kinds k where k.name = $3`,
			[factId, entityId, kind, related, chapterId, supersedes]
		);
	}
});

/** A list of IDs in Postgres's text form, {a,b}, which PGlite passes reliably. */
const pgList = (ids: string[]) => `{${ids.join(',')}}`;

type FactRow = {
	fact_id: string;
	related_entity_id: string | null;
	kind_name: string;
	quantity: number | null;
	supersedes_fact_id: string | null;
	superseded_by_fact_id: string | null;
};

async function factsAt(chapter: string, sideBooks: string[] = [], tx: PGlite | Transaction = db) {
	const { rows } = await tx.query<FactRow>('select * from public.reader_facts($1, $2)', [
		chapter,
		pgList(sideBooks)
	]);
	return rows;
}

async function factIdsAt(chapter: string, sideBooks: string[] = [], tx: PGlite | Transaction = db) {
	return (await factsAt(chapter, sideBooks, tx)).map((row) => row.fact_id);
}

type EntityRow = {
	entity_id: string;
	name: string | null;
	entity_type_name: string | null;
	entity_subtype_name: string | null;
};

async function entitiesAt(
	chapter: string,
	sideBooks: string[] = [],
	tx: PGlite | Transaction = db
) {
	const { rows } = await tx.query<EntityRow>(
		'select * from public.reader_entities($1, $2) order by entity_id',
		[chapter, pgList(sideBooks)]
	);
	return rows;
}

async function search(chapter: string, query: string, sideBooks: string[] = []) {
	const { rows } = await db.query<{ entity_id: string; name: string; matched_name: string }>(
		'select * from public.reader_search($1, $2, $3)',
		[chapter, query, pgList(sideBooks)]
	);
	return rows;
}

describe('rule 1: only reached chapters of released books', () => {
	it('shows facts up to the reader’s chapter, in story order', async () => {
		expect(await factIdsAt(CH.b1c1)).toEqual([FACT.heroDesc, FACT.believed, FACT.nameless]);
		expect(await factIdsAt(CH.b1c2)).toEqual([
			FACT.heroDesc,
			FACT.believed,
			FACT.nameless,
			FACT.gain
		]);
	});

	it('shows nothing from an unreleased book, even to a reader placed inside it', async () => {
		const atBook2 = await factIdsAt(CH.b2c1);
		expect(await factIdsAt(CH.b3c1)).toEqual(atBook2);
		expect(atBook2).not.toContain(FACT.hidden);
	});

	it('shows it once the book is released', async () => {
		const ids = await db.transaction(async (tx) => {
			await tx.query('update public.books set is_released = true where id = $1', [id(5)]);
			const result = await factIdsAt(CH.b3c1, [], tx);
			await tx.rollback();
			return result;
		});
		expect(ids).toContain(FACT.hidden);
	});

	it('returns nothing for a chapter that doesn’t exist', async () => {
		expect(await factIdsAt(id(999))).toEqual([]);
		expect(await entitiesAt(id(999))).toEqual([]);
	});
});

describe('rule 2: entities appear once a name or fact is reached', () => {
	it('shows only entities with something visible', async () => {
		expect((await entitiesAt(CH.b1c1)).map((row) => row.entity_id)).toEqual([
			ENT.hero,
			ENT.nameless
		]);
		expect((await entitiesAt(CH.b1c2)).map((row) => row.entity_id)).toEqual([
			ENT.hero,
			ENT.item,
			ENT.nameless
		]);
	});

	it('never lists a merged entity', async () => {
		const ids = (await entitiesAt(CH.b2c1)).map((row) => row.entity_id);
		expect(ids).not.toContain(ENT.duplicate);
	});
});

describe('rule 3: newest visible name, type and sub-type', () => {
	it('shows the name, type and sub-type the reader has reached', async () => {
		const at = async (chapter: string) =>
			(await entitiesAt(chapter)).map((row) => [
				row.entity_id,
				row.name,
				row.entity_type_name,
				row.entity_subtype_name
			]);
		expect(await at(CH.b1c1)).toEqual([
			// The sub-type isn't revealed until the next chapter.
			[ENT.hero, '[Hero]', 'Character', null],
			[ENT.nameless, null, null, null]
		]);
		expect(await at(CH.b1c2)).toEqual([
			[ENT.hero, '[Hero]', 'Character', '[Subtype A]'],
			[ENT.item, '[Item X]', 'Item', null],
			// Seen in a fact before its name or any type is revealed.
			[ENT.nameless, null, null, null]
		]);
		expect(await at(CH.b2c1)).toEqual([
			// A newer type reveal without a sub-type replaces the old sub-type too.
			[ENT.hero, '[Secret Name]', 'Mob', null],
			[ENT.item, '[Item X]', 'Item', null],
			[ENT.nameless, '[Late Name]', null, null]
		]);
	});

	it('never returns Justin’s internal label or notes', async () => {
		const { rows } = await db.query('select * from public.reader_entities($1)', [CH.b2c1]);
		expect(Object.keys(rows[0]).sort()).toEqual([
			'entity_id',
			'entity_subtype_id',
			'entity_subtype_name',
			'entity_type_id',
			'entity_type_name',
			'name'
		]);
		expect(JSON.stringify(rows)).not.toMatch(/Internal label|Private note/);
	});
});

describe('rule 3: nicknames', () => {
	/** Adds a nickname, runs fn, and rolls back. */
	async function withNickname<T>(
		entityId: string,
		chapterId: string,
		fn: (tx: Transaction) => Promise<T>
	) {
		return db.transaction(async (tx) => {
			await tx.query(
				`insert into public.entity_names (entity_id, name, revealed_at_chapter_id, name_type_id)
				 select $1, '[Nickname]', $2, id from public.name_types where name = 'Nickname'`,
				[entityId, chapterId]
			);
			const result = await fn(tx);
			await tx.rollback();
			return result;
		});
	}

	const shownName = async (tx: Transaction, chapter: string, entityId: string) =>
		(await entitiesAt(chapter, [], tx)).find((row) => row.entity_id === entityId)?.name;

	it('never replaces the main name, even when it’s newer', async () => {
		expect(await withNickname(ENT.hero, CH.b1c2, (tx) => shownName(tx, CH.b1c2, ENT.hero))).toBe(
			'[Hero]'
		);
	});

	it('shows a subject first met by its nickname by that nickname, until a main name is reached', async () => {
		// [Late Name] is revealed in Book 2.
		const names = await withNickname(ENT.nameless, CH.b1c1, async (tx) => [
			await shownName(tx, CH.b1c2, ENT.nameless),
			await shownName(tx, CH.b2c1, ENT.nameless)
		]);
		expect(names).toEqual(['[Nickname]', '[Late Name]']);
	});

	it('lists every name the reader has reached, with its type, and nothing later', async () => {
		const at = (chapter: string) =>
			withNickname(ENT.hero, CH.b1c2, async (tx) => {
				const { rows } = await tx.query<{ name: string; name_type_name: string }>(
					'select * from public.reader_names($1) where entity_id = $2',
					[chapter, ENT.hero]
				);
				return rows.map((row) => [row.name, row.name_type_name]);
			});
		expect(await at(CH.b1c1)).toEqual([['[Hero]', 'Name']]);
		expect(await at(CH.b2c1)).toEqual([
			['[Hero]', 'Name'],
			['[Nickname]', 'Nickname'],
			['[Secret Name]', 'Name']
		]);
	});

	it('lists no names for entities the reader can’t see', async () => {
		const { rows } = await db.query('select * from public.reader_names($1) where entity_id = $2', [
			CH.b2c1,
			ENT.hidden
		]);
		expect(rows).toEqual([]);
	});
});

describe('rule 4: facts that point at another entity need both visible', () => {
	it('hides a relationship with an entity the reader hasn’t met', async () => {
		expect(await factIdsAt(CH.b2c1)).not.toContain(FACT.ally);
	});

	it('shows it once the other entity is visible', async () => {
		const ids = await db.transaction(async (tx) => {
			await tx.query('update public.books set is_released = true where id = $1', [id(5)]);
			const result = await factIdsAt(CH.b3c1, [], tx);
			await tx.rollback();
			return result;
		});
		expect(ids).toContain(FACT.ally);
	});

	it('hides "gains an item" until the item itself is revealed', async () => {
		const ids = await db.transaction(async (tx) => {
			// Move the item's name and type to Book 2: the gain in Book 1
			// would reveal the item early, so it waits.
			await tx.query(
				'update public.entity_names set revealed_at_chapter_id = $2 where entity_id = $1',
				[ENT.item, CH.b2c1]
			);
			await tx.query(
				'update public.entity_type_reveals set revealed_at_chapter_id = $2 where entity_id = $1',
				[ENT.item, CH.b2c1]
			);
			const result = await factIdsAt(CH.b1c2, [], tx);
			await tx.rollback();
			return result;
		});
		expect(ids).not.toContain(FACT.gain);
	});
});

describe('rule 5: derived state comes from visible facts only', () => {
	// What the app will do for an inventory: gains minus losses, per item.
	// No quantity counts as one.
	async function totalsAt(chapter: string, tx: PGlite | Transaction = db) {
		const tally = new Map<string, number>();
		for (const row of await factsAt(chapter, [], tx)) {
			if (!row.related_entity_id) continue;
			const change = { 'Item gained': 1, 'Item lost': -1 }[row.kind_name] ?? 0;
			const before = tally.get(row.related_entity_id) ?? 0;
			tally.set(row.related_entity_id, before + change * (row.quantity ?? 1));
		}
		return tally;
	}

	async function inventoryAt(chapter: string) {
		return [...(await totalsAt(chapter))].filter(([, count]) => count > 0).map(([item]) => item);
	}

	it('adds up quantities: 5 gained and 3 lost leaves 2, once the loss is reached', async () => {
		const totals = await db.transaction(async (tx) => {
			await tx.query('update public.facts set quantity = 5 where id = $1', [FACT.gain]);
			await tx.query('update public.facts set quantity = 3 where id = $1', [FACT.lose]);
			const result = {
				beforeLoss: (await totalsAt(CH.b1c2, tx)).get(ENT.item),
				afterLoss: (await totalsAt(CH.b2c1, tx)).get(ENT.item)
			};
			await tx.rollback();
			return result;
		});
		expect(totals).toEqual({ beforeLoss: 5, afterLoss: 2 });
	});

	it('has the item after gaining it, and not after losing it', async () => {
		expect(await inventoryAt(CH.b1c1)).toEqual([]);
		expect(await inventoryAt(CH.b1c2)).toEqual([ENT.item]);
		expect(await inventoryAt(CH.b2c1)).toEqual([]);
	});
});

describe('rule 6: replaced facts', () => {
	it('shows the older fact normally until the newer one is reached', async () => {
		const before = (await factsAt(CH.b1c2)).find((row) => row.fact_id === FACT.believed);
		expect(before?.superseded_by_fact_id).toBeNull();

		const after = await factsAt(CH.b2c1);
		expect(after.find((row) => row.fact_id === FACT.believed)?.superseded_by_fact_id).toBe(
			FACT.correction
		);
		expect(after.find((row) => row.fact_id === FACT.correction)?.supersedes_fact_id).toBe(
			FACT.believed
		);
	});
});

describe('rule 7: search never reveals hidden names', () => {
	it('finds a secret name only once it’s revealed', async () => {
		expect(await search(CH.b1c2, '[secret')).toEqual([]);
		expect(await search(CH.b2c1, '[secret')).toEqual([
			{ entity_id: ENT.hero, name: '[Secret Name]', matched_name: '[Secret Name]' }
		]);
	});

	it('finds an entity by an older name, showing its current one', async () => {
		expect(await search(CH.b2c1, 'hero')).toEqual([
			{ entity_id: ENT.hero, name: '[Secret Name]', matched_name: '[Hero]' }
		]);
	});

	it('never finds unreleased, unreached, or merged entities', async () => {
		expect(await search(CH.b3c1, 'hidden')).toEqual([]);
		expect(await search(CH.b1c1, 'item')).toEqual([]);
		expect(await search(CH.b2c1, 'duplicate')).toEqual([]);
	});

	it('returns nothing for an empty search', async () => {
		expect(await search(CH.b2c1, '   ')).toEqual([]);
	});
});

describe('side stories', () => {
	it('leaves them all out by default', async () => {
		const ids = await factIdsAt(CH.b2c1);
		for (const fact of [FACT.side, FACT.sider, FACT.sideB]) expect(ids).not.toContain(fact);
		expect((await entitiesAt(CH.b2c1)).map((row) => row.entity_id)).not.toContain(ENT.sider);
		expect(await search(CH.b2c1, 'side character')).toEqual([]);
	});

	it('counts only the side books the reader has read', async () => {
		// Read Side Story A, skipped B.
		const onlyA = await factIdsAt(CH.b2c1, [SIDE_A]);
		expect(onlyA).toContain(FACT.side);
		expect(onlyA).toContain(FACT.sider);
		expect(onlyA).not.toContain(FACT.sideB);
		expect((await entitiesAt(CH.b2c1, [SIDE_A])).map((row) => row.entity_id)).toContain(ENT.sider);
		expect((await search(CH.b2c1, 'side character', [SIDE_A])).map((row) => row.entity_id)).toEqual(
			[ENT.sider]
		);

		// Read B, skipped A.
		const onlyB = await factIdsAt(CH.b2c1, [SIDE_B]);
		expect(onlyB).toContain(FACT.sideB);
		expect(onlyB).not.toContain(FACT.side);
		expect(await search(CH.b2c1, 'side character', [SIDE_B])).toEqual([]);

		const both = await factIdsAt(CH.b2c1, [SIDE_A, SIDE_B]);
		for (const fact of [FACT.side, FACT.sider, FACT.sideB]) expect(both).toContain(fact);
	});

	it('only counts side books the reader has passed', async () => {
		expect(await factIdsAt(CH.b1c2, [SIDE_A])).not.toContain(FACT.side);
	});

	it('never counts a book because it’s on the list: it must be a released side book', async () => {
		const ids = await db.transaction(async (tx) => {
			await tx.query('update public.books set is_released = false where id = $1', [SIDE_A]);
			// Book 3 is a main book: listing it doesn't unlock it.
			const result = await factIdsAt(CH.b3c1, [SIDE_A, id(5)], tx);
			await tx.rollback();
			return result;
		});
		expect(ids).not.toContain(FACT.side);
		expect(ids).not.toContain(FACT.hidden);
	});
});

describe('access', () => {
	const calls = [
		`select * from public.reader_facts('${CH.b2c1}')`,
		`select * from public.reader_entities('${CH.b2c1}')`,
		`select * from public.reader_search('${CH.b2c1}', 'hero')`,
		`select * from public.reader_names('${CH.b2c1}')`
	];

	it('is closed to logged-out visitors and signed-in users until the reader phase', async () => {
		for (const sql of calls) {
			await expect(
				asAnon(db, (tx) => tx.query(sql)),
				sql
			).rejects.toThrow(/permission denied/);
			await expect(
				asUser(db, readerId, (tx) => tx.query(sql)),
				sql
			).rejects.toThrow(/permission denied/);
			await expect(
				asUser(db, adminId, (tx) => tx.query(sql)),
				sql
			).rejects.toThrow(/permission denied/);
		}
	});

	it('keeps the private building blocks closed too', async () => {
		await expect(
			asAnon(db, (tx) => tx.query(`select * from private.reader_chapters('${CH.b2c1}', '{}')`))
		).rejects.toThrow(/permission denied/);
	});
});
