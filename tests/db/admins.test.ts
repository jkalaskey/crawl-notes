// Checks the Phase 0 access rules: who counts as an admin, and that nobody can
// change the admins table through the app.

import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asAnon, asUser, createAdmin, createTestDb, createUser } from './harness';

let db: PGlite;
let adminId: string;
let otherUserId: string;

beforeAll(async () => {
	db = await createTestDb();
	adminId = await createAdmin(db);
	otherUserId = await createUser(db, 'someone-else@example.test');
});

describe('admins', () => {
	it('says yes for an admin', async () => {
		const rows = await asUser(db, adminId, async (tx) => {
			return (await tx.query<{ ok: boolean }>('select private.is_admin() as ok')).rows;
		});
		expect(rows[0].ok).toBe(true);
	});

	it('says no for a signed-in user who is not an admin', async () => {
		const rows = await asUser(db, otherUserId, async (tx) => {
			return (await tx.query<{ ok: boolean }>('select private.is_admin() as ok')).rows;
		});
		expect(rows[0].ok).toBe(false);
	});

	it('lets a user see only their own admin row', async () => {
		const asAdmin = await asUser(db, adminId, async (tx) => {
			return (await tx.query('select * from public.admins')).rows;
		});
		const asOther = await asUser(db, otherUserId, async (tx) => {
			return (await tx.query('select * from public.admins')).rows;
		});
		expect(asAdmin).toHaveLength(1);
		expect(asOther).toHaveLength(0);
	});

	it('does not let even an admin add admins through the app', async () => {
		await expect(
			asUser(db, adminId, (tx) =>
				tx.query('insert into public.admins (user_id) values ($1)', [otherUserId])
			)
		).rejects.toThrow(/permission denied/);
	});

	it('gives logged-out visitors no access', async () => {
		await expect(asAnon(db, (tx) => tx.query('select * from public.admins'))).rejects.toThrow(
			/permission denied/
		);
	});
});
