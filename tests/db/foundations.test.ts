// Checks migration 1 (foundations): fuzzy matching is installed, updated_at
// stays current, and every new row, update and delete is recorded in
// audit_log in order, with the right grouping and access rules.
//
// The tests use a made-up table, "placeholder_things", created here only.

import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite, Transaction } from '@electric-sql/pglite';
import { asAnon, asUser, createAdmin, createTestDb, createUser } from './harness';

type AuditRow = {
	table_name: string;
	row_id: string;
	operation: string;
	old_row: { id: string; label: string } | null;
	change_group_id: string;
	changed_by: string | null;
};

let db: PGlite;
let adminId: string;
let otherUserId: string;

beforeAll(async () => {
	db = await createTestDb();
	adminId = await createAdmin(db);
	otherUserId = await createUser(db, 'reader@example.test');

	await db.exec(`
		create table public.placeholder_things (
			id uuid primary key default gen_random_uuid(),
			label text not null,
			created_at timestamptz not null default now(),
			updated_at timestamptz not null default now()
		);
		select private.track_changes('public.placeholder_things');
		grant select, insert, update, delete on public.placeholder_things to authenticated;
	`);
});

/** Adds a placeholder row (outside any test transaction) and returns its id. */
async function addThing(label: string): Promise<string> {
	const { rows } = await db.query<{ id: string }>(
		'insert into public.placeholder_things (label) values ($1) returning id',
		[label]
	);
	return rows[0].id;
}

async function historyFor(tx: Transaction | PGlite, rowId: string): Promise<AuditRow[]> {
	const { rows } = await tx.query<AuditRow>(
		'select * from public.audit_log where row_id = $1 order by id',
		[rowId]
	);
	return rows;
}

/** Like historyFor, but leaves out the row's creation: only updates and deletes. */
async function changesFor(tx: Transaction | PGlite, rowId: string): Promise<AuditRow[]> {
	return (await historyFor(tx, rowId)).filter((row) => row.operation !== 'INSERT');
}

describe('pg_trgm', () => {
	it('is installed in the extensions schema', async () => {
		const { rows } = await db.query<{ schema: string }>(
			`select n.nspname as schema from pg_extension e
			 join pg_namespace n on n.oid = e.extnamespace where e.extname = 'pg_trgm'`
		);
		expect(rows[0].schema).toBe('extensions');
		const sim = await db.query<{ s: number }>(
			"select extensions.similarity('Test Character', 'Test Charcter') as s"
		);
		expect(sim.rows[0].s).toBeGreaterThan(0.5);
	});
});

describe('updated_at', () => {
	it('changes when a row is updated', async () => {
		const id = await addThing('[Item A]');
		await db.query(
			"update public.placeholder_things set updated_at = now() - interval '1 day' where id = $1",
			[id]
		);
		const before = await db.query<{ updated_at: Date }>(
			'select updated_at from public.placeholder_things where id = $1',
			[id]
		);
		await db.query(
			"update public.placeholder_things set label = '[Item A, renamed]' where id = $1",
			[id]
		);
		const after = await db.query<{ updated_at: Date }>(
			'select updated_at from public.placeholder_things where id = $1',
			[id]
		);
		expect(after.rows[0].updated_at.getTime()).toBeGreaterThan(before.rows[0].updated_at.getTime());
	});
});

describe('audit_log', () => {
	it('records a new row, with who added it', async () => {
		const history = await asUser(db, adminId, async (tx) => {
			const { rows } = await tx.query<{ id: string }>(
				"insert into public.placeholder_things (label) values ('[Item K]') returning id"
			);
			return historyFor(tx, rows[0].id);
		});
		expect(history).toHaveLength(1);
		expect(history[0].operation).toBe('INSERT');
		expect(history[0].row_id).toBeTruthy();
		expect(history[0].old_row).toBeNull();
		expect(history[0].changed_by).toBe(adminId);
	});

	it('records an action that adds one row and changes another as one group, in order', async () => {
		// The shape of a merge or a Subject type change: one action, several steps,
		// some of them new rows. Undo needs all of them, last to first.
		const existing = await addThing('[Item L]');
		let added = '';
		await db.transaction(async (tx) => {
			await tx.query("update public.placeholder_things set label = '[Item L2]' where id = $1", [
				existing
			]);
			const { rows } = await tx.query<{ id: string }>(
				"insert into public.placeholder_things (label) values ('[Item M]') returning id"
			);
			added = rows[0].id;
		});
		const { rows } = await db.query<AuditRow>(
			`select * from public.audit_log
			 where change_group_id = (select change_group_id from public.audit_log
			                          where row_id = $1 and operation = 'INSERT')
			 order by id`,
			[added]
		);
		expect(rows.map((row) => [row.operation, row.row_id])).toEqual([
			['UPDATE', existing],
			['INSERT', added]
		]);
	});
	it('records the old row on update, with who made the change', async () => {
		const id = await addThing('[Item B]');
		const history = await asUser(db, adminId, async (tx) => {
			await tx.query("update public.placeholder_things set label = '[Item B2]' where id = $1", [
				id
			]);
			return changesFor(tx, id);
		});
		expect(history).toHaveLength(1);
		expect(history[0].table_name).toBe('placeholder_things');
		expect(history[0].operation).toBe('UPDATE');
		expect(history[0].old_row.label).toBe('[Item B]');
		expect(history[0].changed_by).toBe(adminId);
	});

	it('records the old row on delete', async () => {
		const id = await addThing('[Item C]');
		const history = await asUser(db, adminId, async (tx) => {
			await tx.query('delete from public.placeholder_things where id = $1', [id]);
			return changesFor(tx, id);
		});
		expect(history).toHaveLength(1);
		expect(history[0].operation).toBe('DELETE');
		expect(history[0].old_row.label).toBe('[Item C]');
	});

	it('skips saves that change nothing', async () => {
		const id = await addThing('[Item D]');
		await db.query("update public.placeholder_things set label = '[Item D]' where id = $1", [id]);
		expect(await changesFor(db, id)).toHaveLength(0);
	});

	it('gives every change in one transaction the same group', async () => {
		const first = await addThing('[Item E]');
		const second = await addThing('[Item F]');
		await db.transaction(async (tx) => {
			await tx.query("update public.placeholder_things set label = '[Item E2]' where id = $1", [
				first
			]);
			await tx.query('delete from public.placeholder_things where id = $1', [second]);
		});
		const [a] = await changesFor(db, first);
		const [b] = await changesFor(db, second);
		expect(a.change_group_id).toBe(b.change_group_id);
	});

	it('keeps changes in the order they happened, even inside one transaction', async () => {
		// Undo must reverse an action's steps last-to-first. Every change in one
		// transaction gets the same created_at, so the order has to come from id.
		const id = await addThing('[Item J1]');
		await db.transaction(async (tx) => {
			for (const label of ['[Item J2]', '[Item J3]', '[Item J4]', '[Item J5]', '[Item J6]']) {
				await tx.query('update public.placeholder_things set label = $1 where id = $2', [
					label,
					id
				]);
			}
		});
		const history = await changesFor(db, id);
		expect(history.map((row) => row.old_row.label)).toEqual([
			'[Item J1]',
			'[Item J2]',
			'[Item J3]',
			'[Item J4]',
			'[Item J5]'
		]);
	});

	it('gives separate transactions different groups', async () => {
		const first = await addThing('[Item G]');
		const second = await addThing('[Item H]');
		await db.query("update public.placeholder_things set label = '[Item G2]' where id = $1", [
			first
		]);
		await db.query("update public.placeholder_things set label = '[Item H2]' where id = $1", [
			second
		]);
		const [a] = await changesFor(db, first);
		const [b] = await changesFor(db, second);
		expect(a.change_group_id).not.toBe(b.change_group_id);
	});

	it('uses a group ID set beforehand by a database function', async () => {
		const id = await addThing('[Item I]');
		const groupId = '00000000-0000-4000-8000-000000000001';
		await db.transaction(async (tx) => {
			await tx.query("select set_config('app.change_group_id', $1, true)", [groupId]);
			await tx.query("update public.placeholder_things set label = '[Item I2]' where id = $1", [
				id
			]);
		});
		const [row] = await changesFor(db, id);
		expect(row.change_group_id).toBe(groupId);
	});

	it('can be read by an admin', async () => {
		const rows = await asUser(db, adminId, async (tx) => {
			return (await tx.query('select * from public.audit_log')).rows;
		});
		expect(rows.length).toBeGreaterThan(0);
	});

	it('shows nothing to a signed-in user who is not an admin', async () => {
		const rows = await asUser(db, otherUserId, async (tx) => {
			return (await tx.query('select * from public.audit_log')).rows;
		});
		expect(rows).toHaveLength(0);
	});

	it('gives logged-out visitors no access', async () => {
		await expect(asAnon(db, (tx) => tx.query('select * from public.audit_log'))).rejects.toThrow(
			/permission denied/
		);
	});

	it('cannot be written to directly, even by an admin', async () => {
		const attempts = [
			`insert into public.audit_log (table_name, operation, change_group_id)
			 values ('placeholder_things', 'UPDATE', gen_random_uuid())`,
			"update public.audit_log set table_name = 'tampered'",
			'delete from public.audit_log'
		];
		for (const sql of attempts) {
			await expect(asUser(db, adminId, (tx) => tx.query(sql))).rejects.toThrow(/permission denied/);
		}
	});

	it('cannot have its helper functions called over the API', async () => {
		await expect(
			asUser(db, adminId, (tx) =>
				tx.query("select private.track_changes('public.placeholder_things')")
			)
		).rejects.toThrow(/permission denied/);
	});
});
