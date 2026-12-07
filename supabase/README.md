# Supabase setup

## 1. Configure the Angular runtime

Copy `public/supabase-config.example.json` to `public/supabase-config.json` and set:

```json
{
  "url": "https://YOUR_PROJECT_REF.supabase.co",
  "publishableKey": "sb_publishable_..."
}
```

`public/supabase-config.json` is ignored by git. The publishable key is intended for browser clients and is safe only with the RLS policies in the migration. Never put a `service_role` or `sb_secret_` key in this Angular app. For deployment, provide the same runtime JSON through the host's config injection and do not check it into source control.

## 2. Apply the database migration

Install/use the Supabase CLI, authenticate, link the intended project, then run:

```powershell
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push
```

For SQL Editor setup, run the complete `migrations/202612010001_portfolio_schema.sql` file first. It is safe to re-run: tables and indexes are guarded, seed rows are conflict-safe, and named policies/triggers are replaced with the same definitions. It creates the private `portfolio-assets` bucket and its policies as well as all portfolio tables, indexes, triggers, and RLS rules. Next run `setup/verify_portfolio_schema.sql`. It must finish with the “Portfolio schema, RLS, administrator authorization, and Storage policies are present.” result. If it raises an exception, stop and resolve that migration error before administrator provisioning.

## 3. Create and authorize the administrator

After schema verification, create the administrator under **Authentication > Users**. Set `target_user_id` in [`setup/authorize_initial_admin.sql`](setup/authorize_initial_admin.sql) to that Auth user's **UUID**, then run the script in SQL Editor. It verifies the Auth user exists and inserts the UUID into `public.admin_users`. The database allows only one administrator row; if another UUID is already registered, inspect and replace that row using SQL Editor before provisioning the intended account.

The app checks that the authenticated session UUID matches the `admin_users.user_id` row. A missing row denies access; a database query error is reported separately so a database issue is not mistaken for an unlisted user. The table has no client-side insert policy: only a trusted Dashboard SQL Editor operator can provision the administrator. Normal clients use the same login page, but never receive admin access without the exact UUID allowlist match.

## Contact messages

Apply `migrations/202612050001_contact_messaging_security.sql` after the initial schema migration. The app includes client registration, login, password reset, confirmation resend, and verified-client contact submissions. Enable email sign-ups and email confirmations under **Authentication > Providers > Email**, and set the production **Site URL** plus exact callback and password-reset redirect URLs under **Authentication > URL Configuration**. The local `supabase/config.toml` contains localhost URLs only; the live project's Auth provider settings cannot be verified from this repository. Do not treat the form as production-ready until both migrations and the contact-security checks have been verified against the intended project.

The migration keeps the `public.admin_users` allowlist for admin operations, adds distinct `client` and `admin` message origins, verifies client ownership and email against the Auth session in RLS, and creates the private `contact-attachments` bucket with owner/admin read access. `contact_attachment_matches()` confirms that the exact Storage object exists in the client's UUID folder and that Storage's recorded `metadata.mimetype` and `metadata.size` match the message. This validates Storage metadata only; it does not inspect the file's binary contents or prove that the file's actual format matches its declared MIME type. Existing records are retained. The bucket limit is 15 MiB and accepted types are PDF, DOC, DOCX, PNG, and JPEG. Review `setup/contact_messaging_security_checks.sql` against the intended Supabase project before applying the migration; after a staging upload, that script displays the Storage system metadata keys relied upon by the helper. The migration is designed to constrain this feature even if additional permissive policies exist.

## 4. Run locally

```powershell
npm.cmd install
npm.cmd start
```

Without `public/supabase-config.json`, public pages render without backend data and the admin route redirects to the setup-aware login screen. No local mock records are substituted. The contact form requires a signed-in, email-verified client; unverified and signed-out visitors are directed through the existing authentication flow.

## Security notes

- Browser code uses only the Supabase URL and publishable key.
- RLS is enabled for every application table. Message inserts require a verified authenticated client and bind the sender email and owner UUID to the Auth session, or require the existing administrator allowlist for admin-origin records. Message reads and updates are administrator-only.
- Storage is private. Anonymous reads are permitted only for media metadata marked both public and published; portfolio asset writes require the administrator allowlist. Contact attachments are readable only by their message owner or an allowlisted administrator.
- Authenticated authorization is enforced by PostgreSQL policies as well as the Angular route guard. The guard is a usability boundary, not the security boundary.
- Contact form abuse throttling/CAPTCHA is not included. Add an Edge Function or other server-side abuse control before high-traffic launch.
