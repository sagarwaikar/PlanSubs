# WAIKORA authentication setup

The app uses Supabase Auth for both roles. Business Admin accounts are created by the Super Admin invite flow; the app has no public registration route.

## Configure the app

Copy `.env.example` to `.env.local` and set:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (server-only; never add a `NEXT_PUBLIC_` prefix)
- `NEXT_PUBLIC_APP_URL` (the exact deployed origin, such as `https://app.example.com`)

The Supabase service role key is used only by server route handlers to invite users and manage business records. Keep it out of client code, source control, browser builds, and logs.

## Apply database security

Apply the SQL files in `supabase/migrations/` in timestamp order, using the Supabase CLI or the SQL Editor. The auth migration adds the business account and subscription fields, a primary Business Admin relationship, an Auth profile trigger, and tenant-aware RLS policies. Each Business Admin is linked to one business. Existing legacy staff profiles are retained but unlinked so they cannot sign in to a business account.

Set the Supabase Auth **Site URL** to the app origin and add the same origin plus `/auth/callback` to the allowed redirect URLs. Configure Supabase email delivery and the Invite User and Reset Password templates before creating production accounts.

Turn off **Allow new users to sign up** in the hosted project's Authentication settings. `supabase/config.toml` also disables signup for local Supabase projects; hosted dashboard settings are separate and must be set there.

## Provision the first Super Admin

1. Create the trusted Super Admin's email account from Supabase Dashboard → Authentication → Users. Do not add a public signup form or share a permanent password.
2. The migration's Auth trigger creates a least-privilege `business_admin` profile. In the SQL Editor, run the following with the Super Admin's actual email:

   ```sql
   UPDATE public.profiles
   SET role = 'super_admin', business_id = NULL
   WHERE lower(email) = lower('admin@example.com');
   ```

3. Verify exactly one row was updated. Store the account credentials in the organization's password manager.

The Super Admin role is not accepted from user metadata or browser requests. Changing roles requires trusted database access.

## Login and invitation flow

Super Admin signs in through `/login`. After authorization, the user is sent to the Super Admin console. Super Admin creates the business and its primary admin in one server workflow. WAIKORA creates the business, sends a Supabase invitation, and links the invited Auth user to that business. If invitation or linking fails, the new account and business record are rolled back. The invite link opens the shared password setup page; after setting a password, Business Admin signs in through the same `/login` route.

Password recovery uses Supabase's expiring recovery link. The public recovery page always displays the same success message so it does not reveal whether an email is registered.

## Current app data note

The existing membership and dashboard UI uses a browser-local demo store. The SQL schema already defines server tables and tenant RLS policies, and this auth work tightens those policies, but the existing membership pages have not yet been migrated from browser-local storage to Supabase queries. Do not treat local demo records as production tenant data. Supabase RLS protects requests made to the database; it cannot secure data stored only in a browser. Production use of existing member, lead, payment, and plan records requires migrating those pages to the RLS-protected database before loading real customer data.
