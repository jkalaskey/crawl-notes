// Checks migration 3 (taxonomy): unique names ignoring case and spaces, the
// rules on Kinds and relationship types, the starting list, fuzzy matching,
// history and access. New terms here are placeholders like "[Type A]".

import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite, Transaction } from '@electric-sql/pglite';
import { asAnon, asUser, createAdmin, createTestDb, createUser } from './harness';

let db: PGlite;
let adminId: string;
let otherUserId: string;

const TABLES = [
	'entity_types',
	'entity_subtypes',
	'name_types',
	'kinds',
	'kind_entity_types',
	'kind_related_entity_types',
	'relationship_types',
	'tags'
];

beforeAll(async () => {
	db = await createTestDb();
	adminId = await createAdmin(db);
	otherUserId = await createUser(db, 'reader@example.test');
});

/** Runs SQL as the admin, rolled back afterwards. */
function asAdmin(sql: string, params: unknown[] = []) {
	return asUser(db, adminId, (tx) => tx.query(sql, params));
}

describe('normalize_name', () => {
	it('lowercases, squeezes runs of spaces and trims the ends', async () => {
		const { rows } = await db.query<{ n: string }>(
			"select private.normalize_name(E'  [Type\\t  A]  ') as n"
		);
		expect(rows[0].n).toBe('[type a]');
	});
});

describe('unique names', () => {
	it('refuses a name that only differs by case or spaces, in every list', async () => {
		const pairs: [string, string][] = [
			[
				"insert into public.entity_types (name) values ('[Type A]')",
				"insert into public.entity_types (name) values ('  [TYPE   a] ')"
			],
			[
				"insert into public.kinds (name) values ('[Kind A]')",
				"insert into public.kinds (name) values ('[kind a]')"
			],
			[
				"insert into public.name_types (name) values ('[Name Type A]')",
				"insert into public.name_types (name) values ('[name  type A]')"
			],
			[
				"insert into public.tags (name) values ('[Tag A]')",
				"insert into public.tags (name) values ('[tag  A]')"
			],
			[
				"insert into public.relationship_types (name, is_symmetric) values ('[Rel A]', true)",
				"insert into public.relationship_types (name, is_symmetric) values ('[REL A]', true)"
			]
		];
		for (const [first, second] of pairs) {
			await expect(
				asUser(db, adminId, async (tx) => {
					await tx.query(first);
					await tx.query(second);
				}),
				second
			).rejects.toThrow(/_name_key/);
		}
	});

	it('refuses blank names', async () => {
		for (const table of ['entity_types', 'kinds', 'tags']) {
			await expect(
				asAdmin(`insert into public.${table} (name) values ('   ')`),
				table
			).rejects.toThrow(/check constraint/);
		}
	});
});

describe('sub-types', () => {
	/** Adds a placeholder type and returns its ID. */
	async function newType(tx: Transaction, name: string) {
		return (
			await tx.query<{ id: string }>(
				'insert into public.entity_types (name) values ($1) returning id',
				[name]
			)
		).rows[0].id;
	}

	it('refuses a sub-type name used twice in one type, ignoring case and spaces', async () => {
		await expect(
			asUser(db, adminId, async (tx) => {
				const type = await newType(tx, '[Type S]');
				await tx.query(
					"insert into public.entity_subtypes (entity_type_id, name) values ($1, '[Subtype A]')",
					[type]
				);
				await tx.query(
					"insert into public.entity_subtypes (entity_type_id, name) values ($1, ' [subtype   a]')",
					[type]
				);
			})
		).rejects.toThrow(/entity_subtypes_name_key/);
	});

	it('allows the same sub-type name in two types', async () => {
		const count = await asUser(db, adminId, async (tx) => {
			for (const name of ['[Type T]', '[Type U]']) {
				await tx.query(
					"insert into public.entity_subtypes (entity_type_id, name) values ($1, '[Subtype A]')",
					[await newType(tx, name)]
				);
			}
			const { rows } = await tx.query(
				"select * from public.entity_subtypes where name = '[Subtype A]'"
			);
			return rows.length;
		});
		expect(count).toBe(2);
	});

	it('refuses a blank sub-type name', async () => {
		await expect(
			asUser(db, adminId, async (tx) => {
				await tx.query(
					"insert into public.entity_subtypes (entity_type_id, name) values ($1, '  ')",
					[await newType(tx, '[Type V]')]
				);
			})
		).rejects.toThrow(/check constraint/);
	});

	it('removes a type’s sub-types when an unused type is deleted', async () => {
		const remaining = await asUser(db, adminId, async (tx) => {
			const type = await newType(tx, '[Type W]');
			await tx.query(
				"insert into public.entity_subtypes (entity_type_id, name) values ($1, '[Subtype B]')",
				[type]
			);
			await tx.query('delete from public.entity_types where id = $1', [type]);
			const { rows } = await tx.query(
				'select * from public.entity_subtypes where entity_type_id = $1',
				[type]
			);
			return rows.length;
		});
		expect(remaining).toBe(0);
	});
});

describe('kinds', () => {
	it('refuses a required value on a Kind with no value field', async () => {
		await expect(
			asAdmin(
				"insert into public.kinds (name, value_type, value_required) values ('[Kind B]', 'none', true)"
			)
		).rejects.toThrow(/kinds_required_value_needs_type/);
	});

	it('refuses a value type outside none, number and text', async () => {
		await expect(
			asAdmin("insert into public.kinds (name, value_type) values ('[Kind C]', 'date')")
		).rejects.toThrow(/check constraint/);
	});

	it('refuses a relationship Kind without an About entity', async () => {
		await expect(
			asAdmin(
				"insert into public.kinds (name, needs_relationship_type, needs_related_entity) values ('[Kind D]', true, false)"
			)
		).rejects.toThrow(/kinds_relationship_needs_related_entity/);
	});

	it('allows only one "adds a name" Kind, which can’t also change the type', async () => {
		await expect(
			asAdmin("insert into public.kinds (name, adds_name) values ('[Kind G]', true)")
		).rejects.toThrow(/kinds_one_adds_name_key/);
		await expect(
			asAdmin('update public.kinds set adds_name = true where changes_entity_type')
		).rejects.toThrow(/kinds_one_job/);
	});

	it('allows only one "changes entity type" Kind', async () => {
		await expect(
			asAdmin("insert into public.kinds (name, changes_entity_type) values ('[Kind E]', true)")
		).rejects.toThrow(/kinds_one_type_change_key/);
	});

	it('links Kinds to types once per pair, and removes links with the Kind', async () => {
		const remaining = await asUser(db, adminId, async (tx) => {
			const kind = (
				await tx.query<{ id: string }>(
					"insert into public.kinds (name) values ('[Kind F]') returning id"
				)
			).rows[0].id;
			const type = (
				await tx.query<{ id: string }>(
					"insert into public.entity_types (name) values ('[Type F]') returning id"
				)
			).rows[0].id;
			await tx.query(
				'insert into public.kind_entity_types (kind_id, entity_type_id) values ($1, $2)',
				[kind, type]
			);
			await expect(
				tx.query('insert into public.kind_entity_types (kind_id, entity_type_id) values ($1, $2)', [
					kind,
					type
				])
			).rejects.toThrow(/kind_entity_types_pair_key/);
			return 'checked';
		});
		expect(remaining).toBe('checked');

		const linksLeft = await asUser(db, adminId, async (tx) => {
			const kind = (
				await tx.query<{ id: string }>(
					"insert into public.kinds (name) values ('[Kind G]') returning id"
				)
			).rows[0].id;
			const type = (
				await tx.query<{ id: string }>(
					"insert into public.entity_types (name) values ('[Type G]') returning id"
				)
			).rows[0].id;
			await tx.query(
				'insert into public.kind_related_entity_types (kind_id, entity_type_id) values ($1, $2)',
				[kind, type]
			);
			await tx.query('delete from public.kinds where id = $1', [kind]);
			return (
				await tx.query('select * from public.kind_related_entity_types where entity_type_id = $1', [
					type
				])
			).rows.length;
		});
		expect(linksLeft).toBe(0);
	});
});

describe('relationship types', () => {
	it('refuses an inverse on a symmetric type, and requires one otherwise', async () => {
		await expect(
			asAdmin(
				"insert into public.relationship_types (name, inverse_name, is_symmetric) values ('[Rel B]', '[Rel B back]', true)"
			)
		).rejects.toThrow(/relationship_types_inverse_matches_symmetry/);
		await expect(
			asAdmin(
				"insert into public.relationship_types (name, inverse_name, is_symmetric) values ('[Rel C]', null, false)"
			)
		).rejects.toThrow(/relationship_types_inverse_matches_symmetry/);
		await expect(
			asAdmin(
				"insert into public.relationship_types (name, inverse_name, is_symmetric) values ('[Rel D]', '  ', false)"
			)
		).rejects.toThrow(/relationship_types_inverse_matches_symmetry/);
	});
});

describe('starting list', () => {
	// Checks the shape of the seed from PROJECT.md, not its wording.
	it('has the expected number of terms', async () => {
		const { rows } = await db.query<Record<string, number>>(`
			select
				(select count(*)::int from public.entity_types) as entity_types,
				(select count(*)::int from public.entity_subtypes) as entity_subtypes,
				(select count(*)::int from public.name_types) as name_types,
				(select count(*)::int from public.kinds) as kinds,
				(select count(*)::int from public.relationship_types) as relationship_types,
				(select count(*)::int from public.kind_related_entity_types) as about_links,
				(select count(*)::int from public.kind_entity_types) as subject_links,
				(select count(*)::int from public.tags) as tags
		`);
		expect(rows[0]).toEqual({
			entity_types: 25,
			entity_subtypes: 16,
			name_types: 2,
			kinds: 20,
			relationship_types: 8,
			about_links: 14,
			subject_links: 0,
			tags: 0
		});
	});

	it('gives every Kind with About links the About picker', async () => {
		const { rows } = await db.query(`
			select k.name from public.kinds k
			where exists (select 1 from public.kind_related_entity_types r where r.kind_id = k.id)
			  and not k.needs_related_entity
		`);
		expect(rows).toEqual([]);
	});

	it('has exactly one Kind that changes the entity type, and one that adds a name', async () => {
		const { rows } = await db.query<{ type_change: number; new_name: number }>(`
			select
				(select count(*)::int from public.kinds where changes_entity_type) as type_change,
				(select count(*)::int from public.kinds where adds_name) as new_name
		`);
		expect(rows[0]).toEqual({ type_change: 1, new_name: 1 });
	});

	it('turns on quantities for items, loot boxes, and mobs', async () => {
		const names = async (sql: string) =>
			(await db.query<{ name: string }>(sql)).rows.map((row) => row.name);
		expect(
			await names('select name from public.entity_types where comes_in_multiples order by name')
		).toEqual(['Item', 'Loot box', 'Mob']);
		expect(await names('select name from public.kinds where has_quantity order by name')).toEqual([
			'Appears',
			'Item gained',
			'Item lost',
			'Status change'
		]);
	});

	it('has exactly one main name type', async () => {
		const { rows } = await db.query('select * from public.name_types where is_main_name');
		expect(rows).toHaveLength(1);
	});
});

describe('fuzzy matching', () => {
	it('finds a near-duplicate name', async () => {
		const match = await asUser(db, adminId, async (tx) => {
			await tx.query("insert into public.tags (name) values ('[Placeholder Tag]')");
			const { rows } = await tx.query<{ name: string }>(
				`select name from public.tags
				 where extensions.similarity(private.normalize_name(name), private.normalize_name($1)) > 0.4`,
				['[Placeholdr Tag]']
			);
			return rows.map((row) => row.name);
		});
		expect(match).toEqual(['[Placeholder Tag]']);
	});
});

describe('history', () => {
	it('records changes to taxonomy terms', async () => {
		const operations = await asUser(db, adminId, async (tx) => {
			const id = (
				await tx.query<{ id: string }>(
					"insert into public.tags (name) values ('[Tag H]') returning id"
				)
			).rows[0].id;
			await tx.query("update public.tags set name = '[Tag H, renamed]' where id = $1", [id]);
			const { rows } = await tx.query<{ operation: string }>(
				'select operation from public.audit_log where row_id = $1 order by id',
				[id]
			);
			return rows.map((row) => row.operation);
		});
		expect(operations).toEqual(['INSERT', 'UPDATE']);
	});
});

describe('access', () => {
	it('shows a signed-in non-admin nothing', async () => {
		for (const table of TABLES) {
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
				tx.query("insert into public.tags (name) values ('[Sneaky Tag]')")
			)
		).rejects.toThrow(/row-level security/);
	});

	it('gives logged-out visitors no access', async () => {
		for (const table of TABLES) {
			await expect(
				asAnon(db, (tx) => tx.query(`select * from public.${table}`)),
				table
			).rejects.toThrow(/permission denied/);
		}
	});

	it('shows an admin the starting list', async () => {
		const rows = await asUser(
			db,
			adminId,
			async (tx) => (await tx.query('select * from public.kinds')).rows
		);
		expect(rows).toHaveLength(20);
	});
});
