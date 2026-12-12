// Handles the sign-in form. Runs on the server, so the password never touches
// browser JavaScript; it goes straight from the form to Supabase.
import { fail, redirect } from '@sveltejs/kit';
import type { Actions } from './$types';

export const actions: Actions = {
	default: async ({ request, locals }) => {
		const form = await request.formData();
		const email = String(form.get('email') ?? '').trim();
		const password = String(form.get('password') ?? '');

		if (!email || !password) {
			return fail(400, { email, message: 'Enter your email and password.' });
		}

		const { error } = await locals.supabase.auth.signInWithPassword({ email, password });

		if (error) {
			// Same message for a wrong email or a wrong password, so the form
			// doesn't reveal which accounts exist.
			return fail(400, { email, message: 'That email and password don’t match.' });
		}

		redirect(303, '/entry');
	}
};
