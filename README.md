# Crawl Notes

A spoiler-free companion database for _Dungeon Crawler Carl_. See `PROJECT.md` for the brief and `CLAUDE.md` for working rules.

## One-time setup

You need Node.js 22.17 or newer.

1. **Install dependencies:** `npm install`
2. **Create the Supabase project** at supabase.com (New project). Save the database password in your password manager.
3. **Add your keys:** copy `.env.example` to `.env`, then paste in the Project URL and the publishable key from Project Settings → API Keys.
4. **Connect the CLI to your project:**
   - `npx supabase login` (opens a browser)
   - `npx supabase link --project-ref <ref>`. The ref is the code in your project URL, `https://<ref>.supabase.co`. It asks for the database password.
5. **Apply the migrations:** `npm run db:push`
6. **Turn off sign-ups:** Authentication → Sign In / Providers → turn off "Allow new users to sign up". Leave Email enabled.
7. **Create your account:** Authentication → Users → Add user → Create new user. Enter your email and a password, and tick "Auto Confirm User".
8. **Make yourself an admin.** In the SQL Editor, run:

   ```sql
   insert into public.admins (user_id)
   select id from auth.users where email = 'you@example.com';
   ```

9. **Try it:** `npm run dev`, open http://localhost:5173, and sign in. You land on the entry form. The home page (http://localhost:5173/) should say "Admin access: yes."

## Deploying (Netlify)

1. Push this repo to GitHub.
2. In Netlify: Add new site → Import an existing project → pick the repo. The build settings come from `netlify.toml`.
3. Site configuration → Environment variables: add `PUBLIC_SUPABASE_URL` and `PUBLIC_SUPABASE_PUBLISHABLE_KEY` (same values as `.env`), then redeploy.
4. In Supabase, Authentication → URL Configuration: set Site URL to your Netlify address.

Every push to `main` deploys automatically after that.

## Commands

| What                         | Command                    |
| ---------------------------- | -------------------------- |
| Dev server                   | `npm run dev`              |
| New migration                | `npm run db:new -- <name>` |
| Apply migrations to Supabase | `npm run db:push`          |
| Generate database types      | `npm run db:types`         |
| Type check                   | `npm run check`            |
| Tests                        | `npm test`                 |
| Format                       | `npm run format`           |
