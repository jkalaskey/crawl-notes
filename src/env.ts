// The settings the app reads from the environment (.env locally, Netlify's
// environment variables when deployed). SvelteKit checks they exist at startup.
import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
	PUBLIC_SUPABASE_URL: {
		// "public" means browser code may read it. That's safe: the URL and the
		// publishable key are meant to be public, and Row Level Security does the protecting.
		public: true,
		description: 'Your Supabase project URL (Project Settings → API).'
	},
	PUBLIC_SUPABASE_PUBLISHABLE_KEY: {
		public: true,
		description: 'The publishable key, starts with sb_publishable_ (Project Settings → API Keys).'
	}
});
