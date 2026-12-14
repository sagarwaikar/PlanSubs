# WAIKORA — Security Audit (`SECURITY_AUDIT.md`)

> **Phase:** Phase 1 Read-Only Security Audit (Complements existing `docs/SECURITY_AUDIT.md` with full current-state findings across all 44 API routes, 22 migrations, and MySQL migration security controls.)

---

## 1. Existing Security Strengths to Preserve
1. **Authentication & Fail-Closed Guards:** Every `/api/admin/*` route enforces `requireApiRole("super_admin")`, every `/api/business/*` route enforces `requireApiRole("business_admin")`, `/api/notifications` enforces `requireAnyApiRole(...)`, and SSR layouts enforce `requireRole(...)`. `src/proxy.ts` gates `/business/*`, `/super-admin/*`, and `/account-status`.
2. **Tenant Isolation on APIs:** Business APIs resolve `businessId` exclusively from `auth.context.businessId` (ignoring/rejecting mismatched client `businessId` parameters with `403`, e.g., `attendance/route.ts`).
3. **CSRF, Body Limits & No-Store Caching:** All state-changing routes validate same-origin via `verifySameOriginRequest()`, enforce chunked-body-safe byte limits via `readJsonBodyWithLimit()`, and return `Cache-Control: private, no-store, max-age=0`.
4. **Input & File Safety:** Strict HTTPS/raster base64 image allowlist (`validateSafeImageUrl`), open-redirect protection (`validateSafeRedirectPath` blocking `/\evil.com`), `.xlsx` zip-bomb directory caps, formula-injection escaping, safe `logAndBuildSafeError` redaction (`WK-ERR-*`), and fail-closed public rate limiting on `/api/public/enquiries` and `/api/public/attendance/qr-checkin`.
5. **GPS Attendance Integrity:** Authoritative server-side Haversine verification (100 m radius, <= 30 m reported accuracy) using opaque static QR tokens (`attendance_qr_token`), excluding archived/paused/expired members, with `business_location_audit` trail.

---

## 2. Current Security Gaps & Migration Risks Identified

### A. Gaps Observed in Existing Codebase
1. **`src/proxy.ts` Missing `archived` Business Check:** `proxy.ts:69-88` selects `account_status`, `subscription_status`, `subscription_start_date`, `subscription_end_date` from `businesses`, omitting `account_lifecycle_status === "archived"`. (Blocked downstream by `requireRole`/`requireApiRole` in `auth.ts`, but proxy should match consistently.)
2. **Missing `allowLocalFallback()` Checks on Several Server Paths:**
   - `members/route.ts` (`POST`), `members/[id]/route.ts` (`PATCH`), `members/[id]/operations/route.ts` (`POST`), `members/[id]/pause/route.ts` (`POST`), `leads/[id]/convert/route.ts` (`POST`), `export-server.ts` (`loadBusinessDataForExport`), `attendance-server.ts`, and `public-enquiry-server.ts` fall back to local files/responses if `createSupabaseAdminClient()` is null or on query errors without checking `allowLocalFallback()`.
   - `reports/query/route.ts:62-70` accepts client-supplied `body.localData` as a fallback if the DB loader throws an exception.
3. **Non-Atomic Multi-Table Writes (No SQL Transactions):**
   - `createAdminBusiness`, `processAdminRenewal`, `POST /api/business/members`, `operations` (`renew` & `record_payment`), `convert`, and `commitBusinessImport` execute sequential PostgREST calls with manual compensating deletes/updates rather than atomic `BEGIN ... COMMIT` transactions.
4. **Password Change / Reset Gaps:**
   - `business/settings` and `super-admin/settings` password change flows (`supabase.auth.updateUser`) do not verify the user's current password on the server, and `resetAdminBusinessPassword` does not revoke existing active sessions of the affected Business Admin.
   - `SuperAdminSettings.session_timeout_days` (`1..90`) is stored in `platform_settings` but ignored by auth cookies.
5. **Single-Process Memory Locks & Rate Limiters:**
   - `withBusinessCapacityLock` (`member-capacity-server.ts`), `localAttempts` (`login`), `devLoginAttempts` (`dev-login`), and Nominatim geocoding throttle (`geocode/route.ts`) are per-Node-process Maps and would not coordinate across multiple workers/processes.
6. **Optional Origin Check Gap:** `verifySameOriginRequest` returns `ok: true` when both `Origin` and `Referer` headers are absent because `requireOriginInProd` is not enabled by callers.

### B. Security Requirements Introduced by Moving from Supabase to MySQL
Because MySQL **does not have PostgreSQL Row Level Security (RLS)** or Supabase Auth:

1. **Mandatory Server-Side Tenant Scoping (Replacing RLS):**
   - Every MySQL/Prisma query touching a tenant table **must** originate inside an authenticated server handler/service receiving `ctx.businessId` from `requireApiRole("business_admin")` — **never** from client request parameters.
   - Every `findUnique`/`update`/`delete` on tenant-owned tables (`members`, `memberships`, `member_payments`, `membership_plans`, `membership_pauses`, `member_followups`, `leads`, `member_attendance`, `import_jobs`, `export_logs`, `notifications`) must scope via `where: { id, business_id: ctx.businessId }` (`updateMany`/`deleteMany` or composite unique `(business_id, id)`), and cross-table FKs (e.g. `membership_id -> member_id -> business_id`, `plan_id -> business_id`) must be verified inside transactions before writes.
2. **Payment & Financial Integrity:**
   - Strictly separate `saas_plans`/`saas_subscriptions`/`saas_payments` (Super Admin only) from `membership_plans`/`memberships`/`member_payments` (Business Admin scoped).
   - Enforce `member_payments` and `member_attendance_audit_logs` immutability at the application repository layer (expose create/read methods only; prohibit tenant updates/deletes).
   - Replace CAS HTTP updates in `record_payment` / `renew` / `capacity` with MySQL `SELECT ... FOR UPDATE` inside `prisma.$transaction`.
3. **Application-Managed Authentication & Password Security:**
   - Hash passwords using **Argon2id** (preferred when supported by target Node hosting OS, or **`bcryptjs` / Node `crypto.scrypt` fallback** with high work factor if native Argon2 binaries fail on shared hosting — *must verify shared host ABI before build*).
   - Store sessions server-side in MySQL `sessions` using SHA-256 hash of a 256-bit cryptographically random cookie token (`HttpOnly`, `SameSite=Lax`, `Secure` in production), honored against `session_timeout_days`.
   - Enforce live checks on every request (revoke/block if `users` or `businesses` is `archived`, `suspended`, `expired`, or `not_started`).
   - Revoke all active user sessions immediately upon password reset (`Super Admin` reset or `/api/auth/reset-password` or `/api/auth/change-password`), business suspension, or archival.
4. **Database Rate Limiting & Brute-Force Protection:**
   - Move login rate limits (per IP + per account), QR check-in rate limits (per IP + per phone), and public enquiry rate limits (per IP) into an ACID MySQL `rate_limits` table failing **closed (`503`)** on database failure for public endpoints.
5. **Authenticated File Access (`member-photos`):**
   - Never store uploaded member photos inside `public/`. Store outside the web root (`WAIKORA_UPLOAD_DIR`), validate magic bytes + size (`<= 1 MiB`) + MIME (`jpeg`/`png`/`webp`), and stream files through `GET /api/business/members/[id]/photo` only after verifying `business_id === ctx.businessId` and path prefix `${businessId}/${memberId}/`.
