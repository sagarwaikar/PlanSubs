# WAIKORA — Supabase & PostgreSQL Security Architecture

## 1. Migration Inventory (11 Repeatable Migrations)
All schema changes live in `supabase/migrations/` and are strictly additive:
1. `20261111000000_init_schema.sql` — Core tables (`businesses`, `profiles`, `saas_plans`, `saas_subscriptions`, `saas_payments`, `membership_plans`, `members`, `memberships`, `member_payments`, `leads`, `message_templates`, `activity_logs`) + RLS enabled.
2. `20261118000000_auth_business_accounts.sql` — Tenant/role helpers (`current_business_id`, `is_super_admin`, `business_access_is_active`), business account status & subscription gating.
3. `20261119000000_public_business_enquiries.sql` — `public_enquiry_submissions`, `public_enquiry_rate_limits`, public enquiry RPCs.
4. `20261120000000_username_auth_mvp.sql` — Username login support + `profiles_update_service_only`.
5. `20261128000000_member_profile_and_attendance.sql` — `member_attendance` (`UNIQUE (business_id, member_id, attendance_date)`), `member_attendance_audit_logs`, `member_followups`.
6. `20261128010000_public_enquiry_enhancements.sql` — Repeat-enquiry deduplication & submission logging.
7. `20261128020000_super_admin_and_qr_attendance.sql` — `platform_settings`, `qr_attendance_rate_limits`, QR tokens & `consume_qr_attendance_rate_limit`.
8. `20261129000000_business_brand_theme.sql` — Brand theme column.
9. `20261130000000_member_lead_imports.sql` — `import_jobs` + idempotency key constraint.
10. `20261130010000_export_logs_and_payment_import.sql` — `export_logs` + historical payment import metadata.
11. `20261206000000_production_security_hardening.sql` — Production hardening:
    - Drops orphaned `public.get_current_business_id()` and locks `SET search_path = public` on trigger functions.
    - Makes `activity_logs` and `member_payments` append-only for `business_admin` (removes `UPDATE`/`DELETE` policies).
    - Enforces cross-tenant parent-FK ownership `EXISTS` checks in RLS for `memberships`, `member_payments`, `leads`, and `member_attendance_audit_logs`.
    - Tightens `public_enquiry_submissions` RLS (`TO authenticated` + `business_access_is_active()`).
    - Makes `import_jobs` and `export_logs` `SELECT`-only for authenticated business admins (server-only writes via `service_role`).
    - Adds `auth_rate_limits` table + `consume_auth_rate_limit` RPC.
    - Adds composite rate-limit indexes, `members(business_id, phone)` index, non-negative/date `CHECK` constraints (`NOT VALID`), and non-destructive `trg_members_dob_not_future`.
    - Upgrades `submit_public_enquiry` with `pg_advisory_xact_lock`, `+91` phone normalization, dynamic business timezone, bounded notes, and preservation of staff-set `interested_service`.

## 2. Supabase Dashboard Pre-Launch Verification
1. **Security Advisor:** Open Supabase Dashboard -> Database -> Security Advisor after applying all 11 migrations. Confirm **0 errors** (all tables have RLS enabled, no mutable `search_path` warnings on `SECURITY DEFINER` functions).
2. **SSL Enforcement:** Enable **Enforce SSL on incoming connections** under Project Settings -> Database.
3. **Authentication Settings:**
   - Disable public email signups (`enable_signup = false` — matches `supabase/config.toml`).
   - Enable minimum password length (>= 10 characters) and leaked password protection (HaveIBeenPwned check).
   - Set **Site URL** to `https://app.yourdomain.com` and restrict **Redirect URLs** strictly to `https://app.yourdomain.com/auth/callback`.
   - Configure custom SMTP (e.g., Postmark / Resend / AWS SES) for reliable password reset emails.
4. **PostgREST `max_rows`:** For tenants exceeding 1,000 members, either raise PostgREST `db_max_rows` cautiously or implement keyset pagination in `loadBusinessValidationContext` and `loadBusinessDataForExport`.
5. **Service-Role Key Discipline:** `SUPABASE_SERVICE_ROLE_KEY` is only read inside `src/lib/supabase/admin.ts` (`import "server-only"`) and never exposed to browser bundles or reused as an HMAC secret.
