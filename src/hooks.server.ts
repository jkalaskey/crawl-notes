// Runs on the server for every page request, before the page loads.
// 1. Creates a Supabase connection that knows who is signed in (from cookies).
// 2. Sends anyone who isn't signed in to /login.
import { createServerClient } from '@supabase/ssr';
import { redirect } from '@sveltejs/kit';
import { sequence, type Handle } from '@sveltejs/kit/hooks';
import { PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_PUBLISHABLE_KEY } from '$app/env/public';
import { isPublicPath } from '#lib/auth.ts';
import type { Database } from '#lib/database.types.ts';

const supabase: Handle = async ({ event, resolve }) => {
	event.locals.supabase = createServerClient<Database>(
		PUBLIC_SUPABASE_URL,
		PUBLIC_SUPABASE_PUBLISHABLE_KEY,
		{
			// Supabase keeps the sign-in in cookies. These two functions let it read and write them.
			cookies: {
				getAll: () => event.cookies.getAll(),
				setAll: (cookiesToSet, headers) => {
					for (const { name, value, options } of cookiesToSet) {
						event.cookies.set(name, value, { ...options, path: '/' });
					}
					// Tells browsers and caches not to store pages that carry sign-in cookies.
					event.setHeaders(headers);
				}
			}
		}
	);

	// getClaims() checks the sign-in token's signature, so a forged cookie is rejected.
	const { data } = await event.locals.supabase.auth.getClaims();
	event.locals.user = data?.claims
		? { id: data.claims.sub, email: data.claims.email ?? null }
		: null;

	return resolve(event, {
		// Supabase needs these headers passed through during server rendering.
		filterSerializedResponseHeaders: (name) =>
			name === 'content-range' || name === 'x-supabase-api-version'
	});
};

const authGuard: Handle = async ({ event, resolve }) => {
	if (!event.locals.user && !isPublicPath(event.url.pathname)) redirect(303, '/login');
	if (event.locals.user && event.url.pathname === '/login') redirect(303, '/entry');

	return resolve(event);
};

export const handle = sequence(supabase, authGuard);
