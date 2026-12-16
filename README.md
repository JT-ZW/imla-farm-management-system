# Imla Farm Management System

Run `npm install` and `npm run dev` to start the app at `http://127.0.0.1:5173`.

The app opens an empty personal workspace on loopback when Supabase Auth is unconfigured. Use the same browser and hostname to access the same local records. Once Supabase Auth is configured, farm pages require sign-in.

In Settings, download a JSON backup to preserve records, settings, and batch links. Restore it to replace the current workspace, or export CSV for spreadsheet use. Each records view also exports its filtered results.

## Connect Supabase Auth

1. Copy `.env.example` to `.env` and add the project URL and publishable key from Supabase, then restart SvelteKit.
2. Enable email and password sign-in. Set the Auth Site URL to `http://127.0.0.1:5173` for local development and use the app's HTTPS URL in production.
3. In Auth URL Configuration, allow the app's confirmation route with query parameters. For local development add `http://127.0.0.1:5173/auth/confirm**`. Add the equivalent URL for production.
4. Use the confirmation URL from Supabase's email templates for the PKCE flow. The callback also accepts a token hash with `type=email` for confirmation or `type=recovery` for password reset if you configure token-hash templates.

Use the same hostname when requesting and opening PKCE email links. See the [Supabase password auth guide](https://supabase.com/docs/guides/auth/passwords?framework=sveltekit).

## Apply the farm schema

Set `SUPABASE_DB_URL` in `.env` to the project's direct Postgres or session pooler connection string. If its certificate requires the Supabase database CA, download it from the project's Database Settings and set `SUPABASE_DB_CA_FILE` to its path. Run `npm run db:migrate`.

The migration adds `farmapp_workspaces` and `farmapp_records` and checks their access rules. Imla uses the existing Supabase user ID for ownership and the signed-in user's session for database requests. The database connection string is only needed for migrations.

Configured workspaces save to Supabase. For an empty Supabase workspace, Settings offers to copy earlier records from the current browser. The browser copy remains available as a backup.

Backups from before the Imla rebrand can still be restored.
