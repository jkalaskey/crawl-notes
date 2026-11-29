// Home page data: who is signed in, and whether the database lists them as an admin.
// The admin check is a quick way to confirm the Phase 0 setup is wired up correctly.
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	// RLS only lets you see your own admin row, so this returns 1 row for Justin, 0 for anyone else.
	const { data, error } = await locals.supabase
		.from('admins')
		.select('user_id')
		.eq('user_id', locals.user!.id)
		.maybeSingle();

	return {
		email: locals.user!.email,
		isAdmin: !!data,
		dbError: error?.message ?? null
	};
};
