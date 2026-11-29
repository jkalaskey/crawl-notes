// Type definitions shared across the app.
// See https://svelte.dev/docs/kit/types#app.d.ts
import type { SupabaseClient } from '@supabase/supabase-js';

declare global {
	namespace App {
		// Values hooks.server.ts attaches to every request.
		interface Locals {
			supabase: SupabaseClient;
			user: { id: string; email: string | null } | null;
		}
		// interface Error {}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
