// The browser's own connection to Supabase, for the authoring screens. It
// shares the sign-in cookies with the server (hooks.server.ts) and renews the
// sign-in by itself while a page is open. Row Level Security decides what it
// may read and write, the same as on the server.
import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_PUBLISHABLE_KEY } from '$app/env/public';
import type { Database } from '#lib/database.types.ts';

export function browserSupabase(): SupabaseClient<Database> {
	return createBrowserClient<Database>(PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_PUBLISHABLE_KEY);
}
