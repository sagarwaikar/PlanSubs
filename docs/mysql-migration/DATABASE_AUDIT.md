# WAIKORA — PostgreSQL Database & MySQL Schema Audit (`DATABASE_AUDIT.md`)

> **Phase:** Phase 1 Read-Only Database Audit  
> **Source Audited:** `supabase/config.toml` and all 22 SQL migration files in `supabase/migrations/` (`20261111000000` through `20261214000000`).

---

## 1. Chronological Migration Inventory (22 Files)

1. `20261111000000_init_schema.sql` — Core SaaS & Business tables, base triggers/helpers, initial RLS.
2. `20261118000000_auth_business_accounts.sql` — Business lifecycle/admin identity fields, single-admin-per-business partial unique index, `profiles` link, `handle_new_auth_user()`, updated RLS helpers.
3. `20261119000000_public_business_enquiries.sql` — Public enquiry config columns on `businesses`, `public_enquiry_submissions`, `public_enquiry_rate_limits`, slug trigger, `submit_public_enquiry`, rate-limit RPC.
4. `20261120000000_username_auth_mvp.sql` — `profiles.username` (`NOT NULL`), lowercase index, updated `handle_new_auth_user()`.
5. `20261128000000_member_profile_and_attendance.sql` — Member profile columns, `member_attendance`, `member_attendance_audit_logs`, `member_followups`, composite tenant FKs (`fk_*_same_business`), `updated_at` triggers.
6. `20261128010000_public_enquiry_enhancements.sql` — `businesses.public_enquiry_options`, `leads.interested_service`, `leads.latest_enquiry_at`, deduplicated public enquiry updates.
7. `20261128020000_super_admin_and_qr_attendance.sql` — `platform_settings`, `qr_attendance_rate_limits`, `saas_plans`/`saas_subscriptions`/`saas_payments` extensions, QR attendance token trigger.
8. `20261129000000_business_brand_theme.sql` — `businesses.brand_theme` JSONB column.
9. `20261130000000_member_lead_imports.sql` — `import_jobs`, `import_job_id` & provenance (`data_source`) columns, normalized phone functional indexes.
10. `20261130010000_export_logs_and_payment_import.sql` — `export_logs`, payment import provenance columns.
11. `20261206000000_production_security_hardening.sql` — `auth_rate_limits`, `consume_auth_rate_limit`, pinned `search_path`, cross-tenant FK RLS fixes, immutable `member_payments`/`activity_logs` updates/deletes, DOB future trigger, check constraints.
12. `20261208000000_member_photo_storage_and_statuses.sql` — `storage.buckets` (`member-photos`, private, 1 MiB limit), `members.photo_storage_path`, status `upcoming` checks.
13. `20261209000000_membership_pause.sql` — `membership_pauses`, pause settings JSONB on `businesses`, `start_membership_pause` & `resume_membership_pause` atomic RPCs.
14. `20261210000000_business_grace_period.sql` — `businesses.grace_period_enabled`, `grace_period_enabled_at`, `grace_period_days` (1–90).
15. `20261210010000_leads_management_feature.sql` — `businesses.leads_management_enabled`, decoupled `submit_public_enquiry` RPC.
16. `20261211000000_business_lifecycle.sql` — Soft-archive/restore columns on `businesses`, `platform_business_lifecycle_audit`, updated `business_access_is_active()`.
17. `20261211010000_member_archive.sql` — `members.lifecycle_status`, `archived_at`, `archived_by_name`, `businesses.upi_qr_url`.
18. `20261211020000_gps_attendance_verification.sql` — `businesses` attendance lat/lng/accuracy/updated_at, `business_location_audit`, `member_attendance` GPS verification fields.
19. `20261211030000_social_links.sql` — `instagram_url`, `facebook_url`, `google_business_url` on `businesses`.
20. `20261212000000_member_capacity_and_overrides.sql` — Nullable `saas_plans.max_members` (Unlimited), `businesses.member_limit_override`, `businesses.attendance_location_address`, `get_business_member_counts()`, `enforce_business_member_capacity_on_insert()` trigger.
21. `20261213000000_fix_location_audit_rls.sql` — Fixes broken `business_location_audit` RLS reference to dropped `get_current_business_id()`.
22. `20261214000000_notifications.sql` — Multi-tenant `notifications` table, partial deduplication unique index, RLS policies.

---

## 2. Complete Table Inventory (26 `public.*` Tables + `auth.*` & `storage.*`)

| Group | Table | Primary Key | Key Foreign Keys (`ON DELETE`) | Purpose & Notes |
|---|---|---|---|---|
| **Auth & Platform** | `businesses` | `id` (`UUID`) | Self-contained tenant root | Stores branding, UPI details, location GPS, feature toggles, lifecycle (`active/suspended/archived`), plan & expiry dates, `member_limit_override`. |
| | `profiles` | `id` (`UUID`) | `id -> auth.users(id) CASCADE`, `business_id -> businesses(id) SET NULL` | Stores `role` (`super_admin` \| `business_admin`), `username` (`NOT NULL`), `email`, `full_name`, `phone`. Partial unique index enforces max 1 `business_admin` per business. |
| | `platform_settings` | `key` (`TEXT`) | None | Key-value `JSONB` store (`general_settings`, etc.). |
| | `platform_business_lifecycle_audit` | `id` (`UUID`) | No FK on `business_id` / `actor_user_id` | Survives hard deletion of a business; records `soft_delete`, `restore`, hard delete events. |
| | `auth_rate_limits` | `id` (`BIGSERIAL`) | None | Sliding-window rate-limit entries for `/api/auth/login`. |
| **SaaS Billing** *(Platform Isolated)* | `saas_plans` | `id` (`UUID`) | None | `price >= 0`, `billing_cycle`, nullable `max_members` (null = Unlimited), `duration_days`, `features` `JSONB`. |
| | `saas_subscriptions` | `id` (`UUID`) | `business_id -> businesses(id) CASCADE`, `saas_plan_id -> saas_plans(id) RESTRICT`, `renewed_into_id -> self SET NULL` | Non-destructive SaaS license history (`action_type`: `initial`/`renewal`/`plan_change`, `status = 'renewed'`). |
| | `saas_payments` | `id` (`UUID`) | `subscription_id -> saas_subscriptions(id) CASCADE`, `business_id -> businesses(id) CASCADE` | `invoice_number UNIQUE`, `amount > 0`, `payment_method`, `status`. |
| **Tenant Core** | `membership_plans` | `id` (`UUID`) | `business_id -> businesses(id) CASCADE` | Business-defined plans (`duration_days > 0`, `price >= 0`). |
| | `members` | `id` (`UUID`) | `business_id -> businesses(id) CASCADE`, `import_job_id -> import_jobs(id) SET NULL` | Unique `(business_id, member_code)` and `(business_id, id)`. Supports `lifecycle_status` (`active` \| `archived`). |
| | `memberships` | `id` (`UUID`) | `business_id -> businesses(id) CASCADE`, `member_id -> members(id) CASCADE`, `plan_id -> membership_plans(id) RESTRICT`, `renewed_into_id -> self SET NULL`, `import_job_id -> import_jobs(id) SET NULL` | Non-destructive renewal ledger (`plan_fee`, `discount`, `final_amount`, `paid_amount`, `balance_amount`, `data_source`, `status`). |
| | `member_payments` | `id` (`UUID`) | `business_id -> businesses(id) CASCADE`, `membership_id -> memberships(id) CASCADE`, `member_id -> members(id) CASCADE`, `import_job_id -> import_jobs(id) SET NULL` | Customer->Business receipts (`amount > 0`, `payment_mode`, `status`, `data_source`). Append-only for business admins via RLS. |
| | `membership_pauses` | `id` (`UUID`) | `business_id -> businesses CASCADE`, `member_id -> members RESTRICT`, `membership_id -> memberships RESTRICT`, `paused_by_user_id`/`resumed_by_user_id -> profiles SET NULL` | Freeze periods; partial unique index limits 1 active `'paused'` row per membership. |
| | `member_followups` | `id` (`UUID`) | `business_id -> businesses CASCADE`, `(business_id, member_id) -> members CASCADE`, `recorded_by_user_id -> auth.users SET NULL` | Member follow-up notes & due dates. |
| **Leads & Enquiries** | `leads` | `id` (`UUID`) | `business_id -> businesses CASCADE`, `interested_plan_id -> membership_plans SET NULL`, `converted_member_id -> members SET NULL`, `import_job_id -> import_jobs SET NULL` | CRM leads from walk-ins, Excel imports, or `public_enquiry_form`. |
| | `public_enquiry_submissions` | `id` (`UUID`) | `business_id -> businesses CASCADE`, `lead_id -> leads CASCADE` | Submission log with `consent_at`. |
| | `public_enquiry_rate_limits` | *(No PK)* | None | Rate-limit buckets for `/api/public/enquiries`. |
| **Attendance** | `member_attendance` | `id` (`UUID`) | `business_id -> businesses CASCADE`, `(business_id, member_id) -> members RESTRICT`, `recorded_by/updated_by -> auth.users SET NULL` | Unique `(business_id, member_id, attendance_date)`; stores `source` (`manual`/`qr`) and GPS distance/accuracy verification metadata. |
| | `member_attendance_audit_logs` | `id` (`UUID`) | `business_id -> businesses CASCADE`, `attendance_id -> member_attendance RESTRICT`, `(business_id, member_id) -> members RESTRICT`, `performed_by_user_id -> auth.users SET NULL` | Append-only check-in/out/correction trail. |
| | `business_location_audit` | `id` (`UUID`) | `business_id -> businesses CASCADE`, `actor_user_id -> auth.users SET NULL` | Tracks changes to gym attendance latitude/longitude. |
| | `qr_attendance_rate_limits` | *(No PK)* | None | Rate-limit buckets for QR check-ins. |
| **Ops, Logs & Alerts** | `message_templates` | `id` (`UUID`) | `business_id -> businesses CASCADE` | Unique `(business_id, template_key)`. |
| | `activity_logs` | `id` (`UUID`) | `business_id -> businesses CASCADE` (nullable) | Platform & tenant audit log (`entity_id` UUID NOT NULL). |
| | `import_jobs` | `id` (`UUID`) | `business_id -> businesses CASCADE`, `imported_by_user_id -> auth.users SET NULL` | Unique `(business_id, idempotency_key)`, `column_mapping` & `error_report` `JSONB`. |
| | `export_logs` | `id` (`UUID`) | `business_id -> businesses CASCADE` (nullable), `exported_by_user_id -> auth.users SET NULL` | `CHECK` ties `scope = 'business'` to non-null `business_id`. |
| | `notifications` | `id` (`UUID`) | `business_id -> businesses CASCADE` (nullable) | Role-separated alerts (`super_admin` vs `business_admin`), partial unique dedupe index. |
| **Supabase Auth/Storage** | `auth.users` & `storage.buckets` | Managed by Supabase | Referenced by `profiles` & user actor FKs | `member-photos` bucket (`public=FALSE`, 1 MiB limit, JPEG/PNG/WebP). Must be migrated to MySQL `users` + local/S3 storage. |

---

## 3. PostgreSQL Schema Anomalies Discovered

1. **`memberships.action_type` constraint without `ADD COLUMN` (`20261208000000`):** Migration `20261208000000` runs `ALTER TABLE public.memberships ADD CONSTRAINT memberships_action_type_check CHECK (action_type IN (...))`, while no prior migration explicitly executes `ALTER TABLE public.memberships ADD COLUMN action_type` (only `saas_subscriptions` received `action_type`, though TypeScript `Membership` defines `action_type?`). **Fix in Prisma/MySQL:** Define `action_type` (`VARCHAR(32)` nullable / default `'initial'`) explicitly on `Membership`.
2. **Function signature mismatch (`20261206000000`):** `ALTER FUNCTION public.make_business_enquiry_slug(TEXT)` references a 1-arg signature while `20261119000000` defines a 0-arg trigger function. Irrelevant in MySQL since slug logic moves cleanly to TypeScript.
3. **Dropped unique index comment (`20261206000000`):** Drops `profiles_username_unique` (which enforced unique usernames) while leaving `profiles_username_lookup_idx`. **Fix in Prisma/MySQL:** Enforce `@unique` on `users.username` natively in MySQL (`utf8mb4_unicode_ci` or lowercase normalized column).
4. **Tables missing Primary Keys (`public_enquiry_rate_limits`, `qr_attendance_rate_limits`):** MySQL InnoDB tables perform poorly or fail under replication/Prisma without a primary key. **Fix in Prisma/MySQL:** Consolidate into a single `RateLimit` table with `id BIGINT AUTO_INCREMENT PRIMARY KEY` (or composite `(scope, rate_key)` counter with `window_start`, `count`).

---

## 4. PostgreSQL Features Requiring MySQL + Prisma Alternatives

| PostgreSQL / Supabase Feature | Current Usage | MySQL 8.0 / MariaDB + Prisma Strategy |
|---|---|---|
| **`auth.users` + `on_auth_user_created` Trigger** | Auto-populates `profiles` on Supabase Auth insert; stores password hashes & `last_sign_in_at` | Unified `users` table (`id CHAR(36) PK`, `username UNIQUE`, `email`, `password_hash`, `role`, `business_id`, `full_name`, `phone`, `last_login_at`, `created_at`) + `sessions` + `password_reset_tokens`. |
| **Row Level Security (`USING` / `WITH CHECK`)** | 26 tables enforce tenant & Super Admin isolation in SQL via `current_business_id()`, `is_super_admin()`, `business_access_is_active()` | MySQL has no native RLS. Because all current backend code already uses `createSupabaseAdminClient()` (bypassing RLS), tenant isolation lives in centralized server auth guards (`requireApiRole`) + Prisma repository helpers enforcing `business_id` on every query/update/delete. |
| **Partial Unique Indexes (`WHERE ...`)** | 1. `profiles(business_id) WHERE role='business_admin' AND business_id IS NOT NULL`<br>2. `membership_pauses(membership_id) WHERE status='paused'`<br>3. `notifications(role, COALESCE(business_id,...), dedupe_key) WHERE dedupe_key IS NOT NULL` | MySQL does not support partial indexes:<br>1. Enforce in transaction + optional generated/null-safe unique column (`active_pause_membership_id CHAR(36) NULL UNIQUE`, set `NULL` on resume!).<br>2. For `notifications`: add `business_scope_key CHAR(36) NOT NULL` (`'platform'` for super_admin, `business_id` for business_admin) + `UNIQUE (recipient_role, business_scope_key, dedupe_key)` (MySQL allows multiple NULL `dedupe_key`s!). |
| **Functional Indexes (`regexp_replace`, `lower()`)** | `lower(username)`, normalized phone digits on `members` & `leads` | Store normalized `phone_digits` (`VARCHAR(20)`) with standard composite index `(business_id, phone_digits)`; MySQL `utf8mb4_0900_ai_ci` / `utf8mb4_unicode_ci` handles case-insensitive `username`. |
| **`pg_advisory_xact_lock` + `FOR UPDATE` Triggers/RPCs** | Member capacity trigger (`enforce_business_member_capacity_on_insert`), `start_membership_pause`, `resume_membership_pause`, `submit_public_enquiry`, rate limits | Interactive `prisma.$transaction(async (tx) => { ... })` using row-level `SELECT ... FOR UPDATE` on `businesses` / `memberships` / `leads`, removing trigger dependency and fixing current non-atomic multi-step HTTP writes! |
| **`UUID` / `JSONB` / `TIMESTAMPTZ` / `NUMERIC`** | Used across all tables | Prisma maps `UUID -> @db.Char(36)` (app-generated `crypto.randomUUID()`), `JSONB -> Json` (native MySQL `JSON` — Note: older MariaDB `< 10.2.7` or strict JSON checks need `JSON`/`LONGTEXT` verification in Phase 5), `TIMESTAMPTZ -> DateTime @db.DateTime(3)`, `DATE -> @db.Date`, `NUMERIC(p,s) -> @db.Decimal(p,s)`. |
| **`Supabase Storage` (`member-photos`)** | Private bucket (`1 MiB`, MIME restricted) + `createSignedUrl` | Authenticated filesystem storage (`WAIKORA_UPLOAD_DIR` outside `public/`) + `GET /api/business/members/[id]/photo` streaming after `business_id` session validation (or S3-compatible optional driver). |
