# Imla Farm Management System

Run `npm install` and `npm run dev` to start the app at `http://127.0.0.1:5174`.

The development server opens a local workspace on loopback when Supabase Auth is unconfigured. Production farm pages require sign-in. Protected pages and writes also require an active Imla session, which locks after 10 minutes without user interaction.

In Settings, download a JSON backup to preserve records, settings, and batch links. Restore it to replace the current workspace, or export CSV for spreadsheet use. Each records view also exports its filtered results.

## Connect Supabase Auth

1. Copy `.env.example` to `.env` and add the project URL and publishable key from Supabase, then restart SvelteKit.
2. Enable email and password sign-in. Set the Auth Site URL to `http://127.0.0.1:5174` for local development and use the app's HTTPS URL in production.
3. In Auth URL Configuration, allow the app's confirmation route with query parameters. For local development add `http://127.0.0.1:5174/auth/confirm**`. Add the equivalent URL for production.
4. Use the confirmation URL from Supabase's email templates for the PKCE flow. The callback also accepts a token hash with `type=email` for confirmation or `type=recovery` for password reset if you configure token-hash templates.

Use the same hostname when requesting and opening PKCE email links. See the [Supabase password auth guide](https://supabase.com/docs/guides/auth/passwords?framework=sveltekit).

## Apply the farm schema

Set `SUPABASE_DB_URL` in `.env` to the project's direct Postgres or session pooler connection string. If its certificate requires the Supabase database CA, download it from the project's Database Settings and set `SUPABASE_DB_CA_FILE` to its path. Run `npm run db:migrate`.

The migration adds `farmapp_workspaces` and `farmapp_records` and checks their access rules. Imla uses the existing Supabase user ID for ownership and the signed-in user's session for database requests. The database connection string is only needed for migrations.

Configured workspaces save to Supabase. For an empty Supabase workspace, Settings offers to copy earlier records from the current browser. The browser copy remains available as a backup.

Backups from before the Imla rebrand can still be restored.

## Vercel production setup

1. Import the GitHub repository as a SvelteKit project. Use Node.js 22 and the default `npm run build` command. The Vercel adapter generates the SSR deployment output.
2. Set `PUBLIC_SUPABASE_URL`, `PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and a private `IMLA_SESSION_SECRET` in the Vercel environment. Generate the session secret with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Use a separate secret in each environment and keep it stable across instances of that environment. Database credentials are only needed where migrations run.
3. Add the HTTPS deployment origin as the Supabase Auth Site URL and allow its `/auth/confirm**` redirect. Allow an exact preview origin if you want to test email links there.
4. On the deployed HTTPS URL, check sign-in, a save and reload, sign-out, and a session left idle for 10 minutes. Check the same workflow on a phone, including opening a record and dismissing a dialog.

## Staff access and recovery

Farm access requires an enabled staff entry and a valid email-and-password session. The database enforces ten minutes of inactivity for each Imla session using the Supabase session ID. Existing workspace owners are enrolled in the staff list during migration. Each approved account owns its own workspace.

1. In Supabase, use Auth **Invite user** and add the invited user's UUID to `farmapp_private.staff` through an administrator connection. For an existing Auth user who has no workspace, approve their UUID in the same way. Review the automatically approved workspace owners before rollout.
2. For password setup, configure the Supabase invite email template to target `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite`.
3. On a dedicated Imla Auth project, disable **Allow new users to sign up** and review permitted redirect URLs, recovery email delivery, rate limits, and provider-side password safeguards. If the project is shared, coordinate any project-wide changes with its other owners. The Imla staff list and idle deadline apply exclusively to Imla.
4. Revoke access by setting the staff row's `enabled` field to false.

The private PostgreSQL audit table `farmapp_private.audit_events` records who changed or deleted farm records and settings, when, and the old and new values. Access is restricted to database administrators. Include this table in retention and backup policies and treat its contents as sensitive farm data.

### Release and recovery checks

- Run `npm run check`, `npm test`, and `npm run build`. The same checks run on pushes and pull requests.
- Run `npm run db:rehearse-recovery` with the production database CA configured. It captures a consistent read-only copy of Imla's tables, restores it into disposable PostgreSQL, checks the restored contents, and applies pending migrations there. It prints counts only and retains no snapshot file.
- Rehearse recovery from a retained Supabase backup into a separate project as well. Confirm staff sign-in, data access, record counts, audit history, and sample reports before declaring recovery ready. Review backup retention and recovery objectives with the production owner.
- Roll out migrations and the corresponding app build together during a maintenance window. The new database rules require staff onboarding and fresh sign-in. Confirm invitation, ordinary sign-in, recovery, and idle expiry with a staging staff account before switching production traffic.
