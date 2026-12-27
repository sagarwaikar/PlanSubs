# MemSubs — Existing Database Audit

**Database Engine:** MySQL 8.x (InnoDB, UTF8MB4)  
**ORM:** Prisma `^6.19.3` (`prisma/schema.prisma`)  
**Total Models:** `28`  
**Existing Migrations (`prisma/migrations/`):**
1. `20261212000000_init_mysql` — Core 26 tables + MySQL auth tables
2. `20261221000000_public_enquiry_feature_enabled` — Super Admin enquiry feature toggle
3. `20261222000000_perf_composite_indexes` — Multi-tenant composite query indexes
4. `20261222170000_public_website_and_username` — Public website config & Super Admin username
5. `20261223205500_system_announcements` — Central system announcements & per-user dismissals

---

## 1. Existing Models by Domain (28 Tables)

### Auth & Security (4)
- `users` (`User`) — `id`, `username` (unique), `email` (unique), `password_hash`, `role` (`super_admin` | `business_admin`), `business_id`, `active_admin_business_id` (unique surrogate for 1 active admin/business), `last_login_at`.
- `sessions` (`Session`) — `user_id`, `token_hash` (unique SHA-256), `remember_me`, `expires_at`, `revoked_at`.
- `password_reset_tokens` (`PasswordResetToken`) — `user_id`, `token_hash` (unique), `expires_at`, `used_at`.
- `rate_limits` (`RateLimit`) — `scope`, `rate_key`, `created_at`.

### Tenant Root & Platform Settings (3)
- `businesses` (`Business`) — Tenant root containing profile, UPI/QR config, subscription summary, member limit override, brand theme JSON, GPS coordinates (`Decimal(9,6)`), feature flags (`attendance_enabled`, `qr_attendance_enabled`, `manual_attendance_enabled`, `membership_pause_enabled`, `grace_period_enabled`, `leads_management_enabled`, `public_enquiry_feature_enabled`, `public_website_enabled`, `public_website_published`), `public_username` (unique), and soft-archive/restore audit columns.
- `platform_settings` (`PlatformSetting`) — Key-value JSON platform config.
- `platform_business_lifecycle_audit` (`PlatformBusinessLifecycleAudit`) — Archive/restore/erasure audit trail.

### Platform SaaS Billing — Strictly Isolated from Member Fees (3)
- `saas_plans` (`SaasPlan`) — `name`, `price` (`Decimal(10,2)`), `billing_cycle`, `duration_days`, `max_members`, `max_staff`, `features` JSON.
- `saas_subscriptions` (`SaasSubscription`) — `business_id`, `saas_plan_id`, `start_date`, `current_period_end`, `billing_amount` (`Decimal(10,2)`), `status`, `action_type`, `renewed_into_id`.
- `saas_payments` (`SaasPayment`) — `subscription_id`, `business_id`, `amount` (`Decimal(10,2)`), `payment_method`, `reference_no`, `invoice_number` (unique), `status`, `paid_at`.

### Tenant Members, Plans, Renewals, Payments & Pauses (6)
- `membership_plans` (`MembershipPlan`) — `business_id`, `name`, `duration_days`, `price` (`Decimal(10,2)`), `grace_period_days`, `description`, `is_active`.
- `members` (`Member`) — `business_id`, `member_code` (unique per business), `full_name`, `phone`, `phone_digits`, `email`, `gender`, **`date_of_birth` (`@db.Date` — already exists, reuse for Birthday Reminders!)**, `join_date`, `status`, `lifecycle_status`, `photo_url`, `photo_storage_path`, emergency contact, `import_job_id`.
- `memberships` (`Membership`) — `business_id`, `member_id`, `plan_id`, `start_date`, `end_date`, `grace_until_date`, `plan_fee`, `discount`, `final_amount`, `paid_amount`, `balance_amount` (all `Decimal(10,2)`), `status`, `action_type`, `renewed_into_id`, `data_source`.
- `member_payments` (`MemberPayment`) — `business_id`, `membership_id`, `member_id`, `amount` (`Decimal(10,2)`), `payment_mode`, `transaction_ref`, `status`, `data_source`, `paid_at`.
- `membership_pauses` (`MembershipPause`) — `business_id`, `member_id`, `membership_id`, `active_pause_membership_id` (unique surrogate), `pause_start_date`, `expected_resume_date`, `actual_resume_date`, `paused_days`, original/adjusted dates.
- `member_followups` (`MemberFollowup`) — `business_id`, `member_id`, `note`, `followup_date`, `status`, `recorded_by_user_id`.

### Leads, Public Enquiries & Templates (3)
- `leads` (`Lead`) — `business_id`, `full_name`, `phone`, `phone_digits`, `email`, `source`, `status`, `interested_plan_id`, `interested_service`, `next_followup_date`, `latest_enquiry_at`, `converted_member_id`, `notes`.
- `public_enquiry_submissions` (`PublicEnquirySubmission`) — Raw submission log linked to `leads`.
- `message_templates` (`MessageTemplate`) — `business_id`, `template_key` (unique per business), `title`, `content`, `is_default`.

### Attendance & GPS Audits (3)
- `member_attendance` (`MemberAttendance`) — Unique `(business_id, member_id, attendance_date)`, check-in/out timestamps, `source` (`manual` | `qr`), GPS distance/accuracy/verification status.
- `member_attendance_audit_logs` (`MemberAttendanceAuditLog`) — Immutable attendance edit trail.
- `business_location_audit` (`BusinessLocationAudit`) — GPS coordinate change audit.

### Operations, Imports, Exports, Notifications & Announcements (6)
- `activity_logs` (`ActivityLog`) — Business & platform activity feed.
- `import_jobs` (`ImportJob`) — Idempotent CSV/Excel import tracking + error report JSON.
- `export_logs` (`ExportLog`) — Super Admin & Business export audit history.
- `notifications` (`Notification`) — Unified role + business scoped notifications with `dedupe_key`.
- `system_announcements` (`SystemAnnouncement`) — Super Admin system-wide / targeted banners.
- `system_announcement_dismissals` (`SystemAnnouncementDismissal`) — Per-user dismissal tracking.

---

## 2. Additive Schema Extensions Needed for New Features (Zero Destructive Changes)

All existing `28` tables are **already MySQL 8 compatible** and will be preserved untouched. Only additive columns/tables will be introduced in later phases:

1. **Feature Access Flags on `businesses`:**
   - `payment_receipt_enabled` (`Boolean @default(false)`)
   - `birthday_reminders_enabled` (`Boolean @default(false)`) — Super Admin entitlement
   - `birthday_reminders_active` (`Boolean @default(false)`) — Business Admin on/off toggle
   - `receipt_branding` (`Json?`) — Receipt branding overrides (footer, signature, brand colour, website)
2. **Branded A5 Payment Receipts (`payment_receipts`):**
   - Immutable receipt snapshot per `member_payment_id` (`receipt_number` unique per business, `snapshot_json`, `issued_at`, `issued_by_user_id`).
3. **Birthday Reminder Tracking (`birthday_reminder_logs`):**
   - `(business_id, member_id, birthday_date)` unique occurrence, `status` (`pending` | `sent` | `dismissed`), `sent_at`, `dismissed_at`, `acted_by_user_id`.
4. **Business Exit & Closure (`business_closure_requests`):**
   - `business_id`, `status` (`requested` | `approved` | `rejected` | `export_window` | `scheduled_deletion` | `completed` | `cancelled`), `reason`, `export_window_ends_at`, `scheduled_deletion_at`, `reviewed_by_user_id`, `reviewed_at`, `review_notes`.
5. **Performance Index Addition:**
   - `@@index([businessId, createdAt])` on `member_attendance_audit_logs`.

---

## 3. Data Protection & Backup Status

- **Current Local Dev Environment:** No live MySQL database is connected in `.env.local` (`DATABASE_URL` is unset; dev uses `.memsubs-local-data/`).
- **Staging/Production MySQL (`memsubs.plansubs.com`):** Database is remote on cPanel; never run `prisma migrate reset` or destructive SQL against it. Before applying any new additive migration to staging/production, take a `mysqldump` backup and test restore on an isolated `memsubs_test` database (documented in `docs/DATABASE_BACKUP_AND_RECOVERY.md`).
