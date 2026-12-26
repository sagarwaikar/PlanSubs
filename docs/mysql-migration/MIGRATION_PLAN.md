# MemSubs — MySQL Architecture & Migration Plan (`MIGRATION_PLAN.md`)

> **Phase:** Phase 2 Target Architecture & Staged Implementation Plan (Ready for Phase 5 Hosting Check & Approval before coding begins.)  
> **Non-Negotiable Safety Rule:** Existing Supabase code, env settings, and SQL migrations remain untouched until MySQL + Prisma implementation is complete, tested, and verified.

---

## 1. Target MySQL Technology Stack

| Layer | Choice | Rationale & Constraints |
|---|---|---|
| Framework | Next.js `16.4.6` App Router + TypeScript Strict (`strict: true`) | Unchanged (`cacheComponents`, 44+ API Route Handlers, `src/proxy.ts`). |
| Database | MySQL `8.0+` (or MariaDB `10.6+` — verify in Phase 5) | Replaces Supabase PostgreSQL; requires InnoDB + `utf8mb4_unicode_ci`. |
| ORM & Transactions | **Prisma ORM** (`prisma` + `@prisma/client`) | Type-safe queries, migrations, `prisma.$transaction` with row-level `FOR UPDATE`. |
| Authentication | Application-managed Auth (`users`, `sessions`, `password_reset_tokens`) | Replaces `@supabase/supabase-js`, `@supabase/ssr`, and Supabase Auth completely. |
| Password Hashing | **Argon2id** (`argon2`) *with shared-hosting ABI fallback review* (`crypto.scrypt` / `bcryptjs`) | Zero external paid auth service; constant-time verification (`timingSafeEqual`). |
| Member Photos | Private Server Disk Storage (`MEMSUBS_UPLOAD_DIR`) + `/api/business/members/[id]/photo` streaming | Replaces Supabase private `member-photos` bucket cleanly at zero external cost. *(Optional S3 adapter if deployed statelessly later.)* |
| Free Integrations | `qrcode`, `wa.me`, `papaparse`, `exceljs`, `leaflet` + OpenStreetMap + Nominatim | Unchanged; zero paid APIs introduced. |

---

## 2. Prisma / MySQL Schema Design Decisions

1. **IDs & Foreign Keys:**
   - All existing UUID PKs map to `String @id @db.Char(36)` (app-generated via `crypto.randomUUID()`), preserving existing UUID values during any PostgreSQL -> MySQL data export/import.
   - Maintain every existing `ON DELETE` semantic (`CASCADE` for tenant child tables; `RESTRICT` on `membership_pauses`, `member_attendance`, `member_attendance_audit_logs`, `saas_plans`, `membership_plans`; `SET NULL` on `renewed_into_id`, `import_job_id`, `converted_member_id`, actor user FKs).
2. **Auth & Session Tables (New):**
   - `User` (`users`): `id Char(36) PK`, `username VarChar(64) @unique`, `email VarChar(255) @unique`, `passwordHash VarChar(255)`, `fullName VarChar(160)`, `phone VarChar(32)?`, `role Enum('super_admin','business_admin')`, `businessId Char(36)?`, `lastLoginAt DateTime?`, `createdAt`, `updatedAt`.
   - `Session` (`sessions`): `id Char(36) PK`, `userId Char(36)`, `tokenHash Char(64) @unique`, `rememberMe Boolean`, `expiresAt DateTime`, `revokedAt DateTime?`, `createdAt`, `@@index([userId, revokedAt])`.
   - `PasswordResetToken` (`password_reset_tokens`): `id Char(36) PK`, `userId Char(36)`, `tokenHash Char(64) @unique`, `expiresAt DateTime`, `usedAt DateTime?`, `createdAt`.
   - `RateLimit` (`rate_limits`): `id BigInt @id @default(autoincrement())`, `scope VarChar(40)`, `rateKey VarChar(128)`, `createdAt DateTime @default(now())`, `@@index([scope, rateKey, createdAt])`.
3. **Partial & Functional Index Emulation in MySQL:**
   - `MembershipPause`: replace partial unique index `WHERE status = 'paused'` with nullable `activePauseMembershipId Char(36)? @unique` (populated with `membershipId` while `paused`, set `null` on `resume`).
   - `Notification`: replace `COALESCE(business_id, ...)` partial unique index with `businessScopeKey Char(36)` (`'platform'` for `super_admin`, `businessId` for `business_admin`) + `@@unique([recipientRole, businessScopeKey, dedupeKey])` (MySQL permits unlimited rows with `dedupeKey IS NULL`).
   - `Member` & `Lead` phone normalization: store indexed `phoneDigits VarChar(24)` alongside formatted `phone` for O(log N) lookup replacing PG `regexp_replace` functional index.
   - `Membership`: explicitly define `actionType VarChar(32)?` (fixing migration `20261208000000` schema anomaly).
   - Single `BusinessAdmin` per business: enforce inside `createAdminBusiness` transaction + `activeAdminBusinessId Char(36)? @unique` on `users`.
4. **JSON Columns (`Json` vs MariaDB `LONGTEXT`):**
   - Check target shared hosting DB version in **Phase 5**: MySQL 8.0+ natively supports `JSON` cleanly with Prisma `Json`; older MariaDB (`<10.7`) treats `JSON` as `LONGTEXT` alias (`utf8mb4_bin` check). Test `prisma migrate deploy` directly against target MySQL flavor before production cutover.

---

## 3. Centralized Data Access, Tenant Isolation & Financial Transactions

- **Single Prisma Client Singleton (`src/lib/db.ts`):** Handles Next.js dev hot-reload safely without exhausting shared hosting `max_connections` (`connection_limit=5` tunable via `DATABASE_URL`).
- **Central Auth (`src/lib/auth.ts`):** Replaces `src/lib/supabase/auth.ts`. `getAuthContext()`, `requireRole()`, `requireApiRole()`, `requireAnyApiRole()` verify the `HttpOnly` session cookie against MySQL `sessions` + `users` + `businesses` (`account_lifecycle_status`, `account_status`, `subscription_status`, start/end dates), honoring `session_timeout_days`.
- **Mandatory Tenant Guard Helpers (`src/lib/tenant-scope.ts`):** Every business repository function requires an authenticated `businessId` from `AuthContext`, uses `where: { id, businessId }` on reads/writes, and throws on cross-tenant mismatches.
- **ACID Transactions (`prisma.$transaction`) Replacing PG RPCs & Triggers:**
  1. `createMember` & `restoreMember` & `convertLead` & `commitMemberImport`: Lock `businesses` row (`SELECT id, member_limit_override, subscription_plan FROM businesses WHERE id = ? FOR UPDATE`), count non-archived `members`, enforce capacity (`MEMBER_CAPACITY_REACHED`), create member + membership + payment + audit log atomically.
  2. `renewMembership` / `planChange` & `recordPayment`: Lock `memberships` row (`FOR UPDATE`), verify `balance_amount`, update balance / mark previous membership `'renewed'`, insert new membership/payment + `activity_logs` atomically.
  3. `startMembershipPause` & `resumeMembershipPause`: Atomic row lock on `businesses`, `members`, `memberships`, `membership_pauses`; enforce pause rules & extend `end_date` / `grace_until_date` on resume cleanly.
  4. `submitPublicEnquiry`: Lock lead lookup for 60s deduplication, insert/append notes on `leads` + `public_enquiry_submissions` atomically.
  5. `createAdminBusiness` & `processAdminRenewal`: Atomic multi-table Super Admin writes (eliminating non-atomic partial rollbacks).

---

## 4. Staged Implementation Plan (After Phase 1, 2 & 5 Sign-off)

| Stage | Scope | Changes & Verification Gate |
|---|---|---|
| **Stage 1** | **Prisma Setup & MySQL Schema** | Add `prisma`, `@prisma/client`, schema covering all 26+ tables, `src/lib/db.ts`, database health/migration check, `prisma/seed.ts` (Super Admin + initial SaaS plans). Verify `prisma validate`, `tsc`, `eslint`. |
| **Stage 2** | **Application-Managed Auth, Sessions & Security** | Build MySQL auth (`users`, `sessions`, `password_reset_tokens`, `rate_limits`), replace `/api/auth/*`, `src/proxy.ts`, `/forgot-password`, `/reset-password`, Settings password changes (adding current-password verification + session revocation on reset/suspend/archive), and remove browser Supabase dependencies. Test login, logout, password reset, expiry, lockout, and role guards. |
| **Stage 3** | **Super Admin Portal & Platform Billing Migration** | Migrate `src/lib/admin-server.ts`, `/api/admin/**`, and platform exports (`export-server.ts`) from Supabase to Prisma + MySQL ACID transactions. Verify business CRUD, capacity overrides, SaaS plans, isolated SaaS payments, renewals, archive/restore, and reset-password. |
| **Stage 4** | **Business Core: Members, Plans, Renewals, Payments, Pause & Photos** | Migrate `/api/business/members/**`, `member-capacity-server.ts`, `membership-pause-server.ts`, member photo private disk storage (`/api/business/members/[id]/photo`), plus close the `localStorage`-only gap by adding `/api/business/plans` and `/api/business/templates`. Verify non-destructive renewals, partial payments, capacity concurrency, and tenant isolation. |
| **Stage 5** | **Leads, Public Enquiries, Attendance, Imports/Exports & Notifications** | Migrate `public-enquiry-server.ts`, unified `/api/business/leads` (manual + public + imported leads), `attendance-server.ts` (GPS geofence + audit logs), `import-server.ts`, `export-server.ts`, `reports/query`, and `notifications-server.ts` to Prisma + MySQL. Verify dedupe, GPS check-in, reports, imports/exports, and notifications. |
| **Stage 6** | **Supabase Package Removal & PostgreSQL->MySQL Data Migration Script** | Write non-destructive export/import migration script (`scripts/migrate-pg-to-mysql.ts`) preserving UUIDs/records; remove unused `@supabase/*` dependencies & legacy `src/lib/supabase/*` only after verification passes. Update `next.config.ts` CSP (`connect-src` / `img-src`). |
| **Stage 7** | **Shared Hosting Build & Full Acceptance Testing** | Execute `npm test`, `tsc --noEmit`, `eslint`, `npm run build`, live MySQL integration tests, tenant isolation verification, and shared-hosting compatibility check (Node runtime + startup + backups). |

---

## 5. Phase 5: Shared Hosting Compatibility Pre-Flight Requirements

> **CRITICAL ARCHITECTURAL GATE (Must be checked BEFORE finalizing dependencies like `argon2` vs `bcryptjs` or deployment scripts):**

Next.js `16.4.6` full-stack applications require a **persistent Node.js runtime (`next start`)**. Shared hosting accounts that ONLY support PHP/Apache **cannot** execute Next.js App Router API routes, server-side sessions, Prisma ORM, or `exceljs` — and MemSubs cannot be exported as static HTML (`output: 'export'`) because authentication, member billing transactions, GPS verification, and multi-tenant isolation must run on the server.

### Questions & Checks Required for Your Shared Hosting Environment:
1. **Node.js Support & Version:** Does your hosting panel (e.g., Hostinger hPanel / cPanel **"Setup Node.js App"**) support **Node.js 20.x or 22.x** with an always-running Node process?
2. **Available RAM & Build Environment:** Many shared hosting containers limit memory to `512 MB–1 GB`. Running `next build` on-server may run out of memory; if so, you can build cleanly in CI / locally (matching Linux target or standalone build) or upgrade build limits — and note `.next` builds created on Windows do **not** run on Linux if native binaries (`argon2`, Prisma Query Engine) differ!
3. **Password Hasher Native Binary Risk (`argon2` vs `bcryptjs` / Node `scrypt`):**
   - `argon2` requires compiling or downloading a Linux C++ `.node` binary matching the shared host's OS/GLIBC (which often fails on shared hosting without C++ build tools or mismatched GLIBC).
   - Pure Node `crypto.scrypt` (zero native dependencies, already used in `src/lib/admin-server.ts`) or `bcryptjs` runs reliably on **100%** of shared Linux Node hosts, while `argon2` requires verifying Linux ABI compatibility (or Linux CI build).
4. **MySQL Version & Connection Limits:** Confirm **MySQL 8.0+** vs **MariaDB 10.x** version, localhost socket vs TCP host (`127.0.0.1:3306`), remote/local DB privileges, and `max_user_connections` (shared hosts commonly cap connections at `15–25`, so Prisma `connection_limit` should be kept low, e.g. `5`).
5. **Writable Private Directory for Photos:** Confirm a persistent folder outside `public/` (e.g. `../memsubs-uploads`) is writable on the shared host so member photos survive deployments.

### Smallest Practical Alternative If Shared Hosting Does NOT Support Node.js 20+:
If your shared hosting only supports **PHP + MySQL** (no Node.js application runner):
- Do **not** convert MemSubs to PHP/Laravel silently.
- Keep your **MySQL database** on your hosting/external DB (if remote MySQL access is enabled) or use a low-cost **Node.js host / Ubuntu KVM VPS** (like Hostinger VPS, already documented in `docs/DEPLOYMENT_GUIDE.md`) for the Next.js Node server, keeping your domain on your existing hosting DNS!
