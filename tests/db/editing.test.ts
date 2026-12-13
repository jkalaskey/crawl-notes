// Checks the functions the cleanup screens call (migration 16,
// edit_functions): editing and deleting facts and subjects. Placeholder
// content only, never anything from the books.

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

type World = Awaited<ReturnType<typeof world>>;
type Args = Record<string, unknown> & { p_id: string };

/** Saves a plain Description fact in chapter 2, unless told otherwise. Returns its inputs. */
async function saveFact(tx: Transaction, w: World, more: Record<string, unknown> = {}) {
	const args: Args = {
		p_id: uuid(),
		p_entity_id: w.subject,
		p_kind_id: await idOf(tx, 'kinds', 'Description'),
		p_chapter_id: w.c2,
		p_body: '[Placeholder fact]',
		...more
	};
	await call(tx, 'save_fact', args);
	return args;
}

/** Saves a "Subject type change" fact. */
const changeType = async (tx: Transaction, w: World, chapter: string, type: string) =>
	saveFact(tx, w, {
		p_kind_id: await idOf(tx, 'kinds', 'Subject type change'),
		p_chapter_id: chapter,
		p_new_type_id: await idOf(tx, 'entity_types', type)
	});

/** Expects a call to be refused, and carries on as if it never happened. */
async function refused(tx: Transaction, fn: string, args: Args, message: RegExp) {
	await tx.exec('savepoint before_call');
	await expect(call(tx, fn, args)).rejects.toThrow(message);
	await tx.exec('rollback to savepoint before_call');
}

const typesOf = (tx: Transaction, entityId: string) =>
	rows(
		tx,
		`select t.name, c.label as chapter, r.fact_id from public.entity_type_reveals r
		 join public.entity_types t on t.id = r.entity_type_id
		 join public.chapters c on c.id = r.revealed_at_chapter_id
		 where r.entity_id = $1 order by c.sort_order`,
		[entityId]
	);

const namesOf = (tx: Transaction, entityId: string) =>
	rows(
		tx,
		`select n.name, c.label as chapter, n.is_display_name as shown from public.entity_names n
		 join public.chapters c on c.id = n.revealed_at_chapter_id
		 where n.entity_id = $1 order by c.sort_order, n.is_display_name desc`,
		[entityId]
	);

/** Another subject, first appearing in chapter 1. */
async function addSubject(tx: Transaction, w: World, name: string) {
	const id = uuid();
	await call(tx, 'save_entity', {
		p_id: id,
		p_name: name,
		p_entity_type_id: w.character,
		p_chapter_id: w.c1
	});
	return id;
}

describe('access', () => {
	it('is closed to logged-out visitors', async () => {
		for (const fn of ['delete_fact', 'delete_entity']) {
			await expect(asAnon(db, (tx) => call(tx, fn, { p_id: uuid() }))).rejects.toThrow(
				/permission denied/
			);
		}
	});

	it('changes nothing for a signed-in user who is not an admin', async () => {
		const left = await asAdmin(async (tx) => {
			const w = await world(tx);
			const fact = await saveFact(tx, w);
			const empty = await addSubject(tx, w, '[Character B]');
			const become = (id: string) =>
				tx.query("select set_config('request.jwt.claims', $1, true)", [
					JSON.stringify({ sub: id, role: 'authenticated' })
				]);
			await become(otherUserId);
			await call(tx, 'delete_fact', { p_id: fact.p_id });
			await call(tx, 'delete_entity', { p_id: empty });
			await refused(tx, 'update_fact', { ...fact, p_body: '[Changed]' }, /deleted/);
			await become(adminId);
			return {
				facts: await rows(tx, 'select body from public.facts'),
				entities: await count(tx, 'entities')
			};
		});
		expect(left).toEqual({ facts: [{ body: '[Placeholder fact]' }], entities: 2 });
	});
});

describe('editing a fact', () => {
	it('saves every field and the tags, and changes nothing when retried', async () => {
		const result = await asAdmin(async (tx) => {
			const w = await world(tx);
			const tags = [uuid(), uuid(), uuid()];
			for (const [i, id] of tags.entries()) {
				await call(tx, 'add_tag', { p_id: id, p_name: `[Tag ${i}]` });
			}
			const older = await saveFact(tx, w);
			const fact = await saveFact(tx, w, { p_tag_ids: [tags[0], tags[1]] });
			const edit = {
				...fact,
				p_kind_id: await idOf(tx, 'kinds', 'Trait'),
				p_body: '[Better wording]',
				p_supersedes_fact_id: older.p_id,
				p_tag_ids: [tags[1], tags[2]]
			};
			const before = await count(tx, 'audit_log');
			await call(tx, 'update_fact', edit);
			const changes = (await count(tx, 'audit_log')) - before;
			await call(tx, 'update_fact', edit);
			return {
				older,
				tags,
				changes,
				again: (await count(tx, 'audit_log')) - before,
				fact: (
					await rows(
						tx,
						`select f.body, k.name as kind, f.supersedes_fact_id, f.sequence,
						        array(select t.tag_id from public.fact_tags t where t.fact_id = f.id) as tags
						 from public.facts f join public.kinds k on k.id = f.kind_id where f.id = $1`,
						[fact.p_id]
					)
				)[0] as { tags: string[] }
			};
		});
		expect(result.fact).toMatchObject({
			body: '[Better wording]',
			kind: 'Trait',
			supersedes_fact_id: result.older.p_id,
			sequence: 2
		});
		expect(result.fact.tags.toSorted()).toEqual([result.tags[1], result.tags[2]].toSorted());
		expect(result.changes).toBe(3); // the fact, a tag added, and a tag removed
		expect(result.again).toBe(3); // the retry changed nothing
	});

	it('empties fields that are left out', async () => {
		const row = await asAdmin(async (tx) => {
			const w = await world(tx);
			const item = await addSubject(tx, w, '[Item A]');
			const fact = await saveFact(tx, w, { p_related_entity_id: item, p_quantity: 5 });
			const {
				p_related_entity_id: _,
				p_quantity: __,
				...rest
			} = fact as Args & {
				p_related_entity_id: string;
				p_quantity: number;
			};
			await call(tx, 'update_fact', rest as Args);
			return (await rows(tx, 'select related_entity_id, quantity from public.facts'))[0];
		});
		expect(row).toEqual({ related_entity_id: null, quantity: null });
	});

	it('moves a lead to the end of another chapter, with its group in the same order', async () => {
		const list = await asAdmin(async (tx) => {
			const w = await world(tx);
			await saveFact(tx, w, { p_chapter_id: w.c1, p_body: '[Already there]' });
			const lead = await saveFact(tx, w, { p_body: '[Lead]' });
			const group = [];
			for (const p_body of ['[First]', '[Second]', '[Third]']) {
				group.push(await saveFact(tx, w, { p_body, p_parent_fact_id: lead.p_id }));
			}
			// Editing one changes where Postgres stores it. The order has to hold.
			await call(tx, 'update_fact', { ...group[0], p_body: '[First, edited]' });
			await call(tx, 'update_fact', { ...lead, p_chapter_id: w.c1 });
			return rows<{ body: string; sequence: number }>(
				tx,
				'select body, sequence from public.facts where revealed_at_chapter_id = $1 order by sequence',
				[w.c1]
			);
		});
		expect(list).toEqual([
			{ body: '[Already there]', sequence: 1 },
			{ body: '[Lead]', sequence: 2 },
			{ body: '[First, edited]', sequence: 3 },
			{ body: '[Second]', sequence: 4 },
			{ body: '[Third]', sequence: 5 }
		]);
	});

	it('takes a fact out of its group and moves it', async () => {
		const row = await asAdmin(async (tx) => {
			const w = await world(tx);
			const lead = await saveFact(tx, w);
			const child = await saveFact(tx, w, { p_parent_fact_id: lead.p_id });
			await call(tx, 'update_fact', { ...child, p_parent_fact_id: null, p_chapter_id: w.c1 });
			return (
				await rows(
					tx,
					'select parent_fact_id, revealed_at_chapter_id = $2 as moved from public.facts where id = $1',
					[child.p_id, w.c1]
				)
			)[0];
		});
		expect(row).toEqual({ parent_fact_id: null, moved: true });
	});

	it('refuses to edit a fact that is gone', async () => {
		await asAdmin(async (tx) => {
			const w = await world(tx);
			const fact = await saveFact(tx, w);
			await call(tx, 'delete_fact', { p_id: fact.p_id });
			await refused(tx, 'update_fact', fact, /deleted on another device/);
		});
		expect.hasAssertions();
	});

	it('corrects, moves, and drops the name a "New name" fact recorded', async () => {
		const result = await asAdmin(async (tx) => {
			const w = await world(tx);
			const other = await addSubject(tx, w, '[Character B]');
			const fact = await saveFact(tx, w, {
				p_kind_id: await idOf(tx, 'kinds', 'New name'),
				p_new_name: '[Nickname A]',
				p_new_name_type_id: await idOf(tx, 'name_types', 'Nickname')
			});
			// Make it the name shown, to check that it doesn't take over elsewhere.
			const shown = {
				p_id: w.subject,
				p_name_id: w.subject,
				p_name: '[Character A]',
				p_chapter_id: w.c1
			};
			await call(tx, 'update_entity', { ...shown, p_display_name_id: fact.p_id });

			await call(tx, 'update_fact', { ...fact, p_new_name: '[Nickname B]', p_chapter_id: w.c1 });
			const corrected = await namesOf(tx, w.subject);
			await call(tx, 'update_fact', { ...fact, p_entity_id: other });
			const given = await namesOf(tx, other);
			const {
				p_new_name: _,
				p_new_name_type_id: __,
				...plain
			} = fact as Args & {
				p_new_name: string;
				p_new_name_type_id: string;
			};
			await call(tx, 'update_fact', {
				...plain,
				p_id: fact.p_id,
				p_kind_id: await idOf(tx, 'kinds', 'Trait')
			});
			return { corrected, given, names: await count(tx, 'entity_names') };
		});
		expect(result.corrected).toEqual([
			{ name: '[Nickname B]', chapter: '1', shown: true },
			{ name: '[Character A]', chapter: '1', shown: false }
		]);
		expect(result.given).toEqual([
			{ name: '[Character B]', chapter: '1', shown: true },
			{ name: '[Nickname A]', chapter: '2', shown: false }
		]);
		expect(result.names).toBe(2); // only the two first names are left
	});

	it('corrects and drops the type a "Subject type change" fact recorded', async () => {
		const result = await asAdmin(async (tx) => {
			const w = await world(tx);
			const fact = await changeType(tx, w, w.c2, 'Boss');
			await call(tx, 'update_fact', {
				...fact,
				p_new_type_id: await idOf(tx, 'entity_types', 'Mob')
			});
			const corrected = await typesOf(tx, w.subject);
			await call(tx, 'update_fact', {
				...fact,
				p_kind_id: await idOf(tx, 'kinds', 'Trait'),
				p_new_type_id: null
			});
			return { fact, corrected, dropped: await typesOf(tx, w.subject) };
		});
		const first = { name: 'Character', chapter: '1', fact_id: null };
		expect(result.corrected).toEqual([
			first,
			{ name: 'Mob', chapter: '2', fact_id: result.fact.p_id }
		]);
		expect(result.dropped).toEqual([first]);
	});
});

describe('deleting a fact', () => {
	it('takes its tags and the name it recorded with it, and can run twice', async () => {
		const left = await asAdmin(async (tx) => {
			const w = await world(tx);
			const tag = uuid();
			await call(tx, 'add_tag', { p_id: tag, p_name: '[Tag A]' });
			const fact = await saveFact(tx, w, {
				p_kind_id: await idOf(tx, 'kinds', 'New name'),
				p_new_name: '[Nickname A]',
				p_new_name_type_id: await idOf(tx, 'name_types', 'Nickname'),
				p_tag_ids: [tag]
			});
			const ids = [
				await call(tx, 'delete_fact', { p_id: fact.p_id }),
				await call(tx, 'delete_fact', { p_id: fact.p_id })
			];
			return {
				answered: ids.every((id) => id === fact.p_id),
				facts: await count(tx, 'facts'),
				links: await count(tx, 'fact_tags'),
				names: await count(tx, 'entity_names')
			};
		});
		expect(left).toEqual({ answered: true, facts: 0, links: 0, names: 1 });
	});

	it('is refused while others are grouped under it, or a newer one replaces it', async () => {
		const left = await asAdmin(async (tx) => {
			const w = await world(tx);
			const lead = await saveFact(tx, w);
			const child = await saveFact(tx, w, { p_parent_fact_id: lead.p_id });
			await refused(tx, 'delete_fact', { p_id: lead.p_id }, /grouped under/);
			await call(tx, 'update_fact', {
				...child,
				p_parent_fact_id: null,
				p_supersedes_fact_id: lead.p_id
			});
			await refused(tx, 'delete_fact', { p_id: lead.p_id }, /newer fact replaces/);
			return count(tx, 'facts');
		});
		expect(left).toBe(2);
	});

	it('never leaves a subject without a type', async () => {
		const result = await asAdmin(async (tx) => {
			const w = await world(tx);
			// Logged where the subject first appears, so it replaces the first type.
			const first = await changeType(tx, w, w.c1, 'Mob');
			const later = await changeType(tx, w, w.c2, 'Boss');
			await call(tx, 'delete_fact', { p_id: later.p_id });
			const afterLater = await typesOf(tx, w.subject);
			await call(tx, 'delete_fact', { p_id: first.p_id });
			return { first, afterLater, afterBoth: await typesOf(tx, w.subject) };
		});
		expect(result.afterLater).toEqual([{ name: 'Mob', chapter: '1', fact_id: result.first.p_id }]);
		expect(result.afterBoth).toEqual([{ name: 'Mob', chapter: '1', fact_id: null }]);
	});
});

describe('editing a subject', () => {
	it('changes its first name, type, chapter, label, and notes', async () => {
		const result = await asAdmin(async (tx) => {
			const w = await world(tx);
			const args = {
				p_id: w.subject,
				p_name_id: w.subject, // a first name shares its subject's ID
				p_display_name_id: w.subject,
				p_name: ' [Character Z] ',
				p_chapter_id: w.c2,
				p_entity_type_id: await idOf(tx, 'entity_types', 'Item'),
				p_entity_subtype_id: await idOf(tx, 'entity_subtypes', 'Gear'),
				p_internal_name: '[private label]',
				p_notes: '[private notes]'
			};
			await call(tx, 'update_entity', args);
			await call(tx, 'update_entity', args);
			return {
				names: await namesOf(tx, w.subject),
				types: await typesOf(tx, w.subject),
				entity: (await rows(tx, 'select internal_name, notes from public.entities'))[0]
			};
		});
		expect(result.names).toEqual([{ name: '[Character Z]', chapter: '2', shown: true }]);
		expect(result.types).toEqual([{ name: 'Item', chapter: '2', fact_id: null }]);
		expect(result.entity).toEqual({
			internal_name: '[private label]',
			notes: '[private notes]'
		});
	});

	it('is refused when a fact already changes its type in the new chapter', async () => {
		const types = await asAdmin(async (tx) => {
			const w = await world(tx);
			await changeType(tx, w, w.c2, 'Boss');
			const args = {
				p_id: w.subject,
				p_name_id: w.subject,
				p_display_name_id: w.subject,
				p_name: '[Character A]',
				p_chapter_id: w.c2,
				p_entity_type_id: w.character
			};
			await refused(tx, 'update_entity', args, /already changes this subject’s type/);
			return typesOf(tx, w.subject);
		});
		expect(types).toHaveLength(2);
	});
});

describe('deleting a subject', () => {
	it('works only when no fact involves it, and can run twice', async () => {
		const result = await asAdmin(async (tx) => {
			const w = await world(tx);
			const item = await addSubject(tx, w, '[Item A]');
			const fact = await saveFact(tx, w, { p_related_entity_id: item });
			await refused(tx, 'delete_entity', { p_id: w.subject }, /facts that involve/);
			await refused(tx, 'delete_entity', { p_id: item }, /facts that involve/);
			await call(tx, 'delete_fact', { p_id: fact.p_id });
			await call(tx, 'delete_entity', { p_id: item });
			await call(tx, 'delete_entity', { p_id: item });
			return {
				subject: w.subject,
				left: await rows(tx, 'select id from public.entities'),
				names: await count(tx, 'entity_names'),
				types: await count(tx, 'entity_type_reveals')
			};
		});
		expect(result.left).toEqual([{ id: result.subject }]);
		expect(result.names).toBe(1);
		expect(result.types).toBe(1);
	});
});
