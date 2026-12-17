# MemSubs — Security & Multi-Tenant Test Report

**Date:** 2026-12-12

---

## 1. API Route Authorization & CSRF Audit

All 49 route handlers under `src/app/api/**/route.ts` were audited:

- **41 / 41 Private API Routes** (`/api/admin/*`, `/api/business/*`, `/api/notifications`, `/api/auth/change-password`) enforce server-side `requireApiRole` or `requireAnyApiRole`.
- **100% of State-Mutating Routes** (`POST`, `PATCH`, `PUT`, `DELETE`) enforce `verifySameOriginRequest` CSRF origin checks (verified live: cross-origin `POST /api/auth/login` returned `403`).
- **Public Routes** (`/api/public/enquiries`, `/api/public/attendance/qr-checkin`, `/api/auth/login`, `/api/auth/forgot-password`, `/api/auth/reset-password`) enforce persistent rate limiting (`consumeMysqlRateLimit`) and strict input validation.

---

## 2. Authentication & Session Security

- **Zero Supabase Dependencies:** Confirmed `@supabase/ssr` and `@supabase/supabase-js` are removed from `package.json`.
- **Password Hashing:** `scrypt` (`N=16384, r=8, p=1`, random per-user salt, timing-safe verification) in `src/lib/password-hash.ts`. No plaintext passwords stored.
- **Revocable Server Sessions:** MySQL `sessions` table stores SHA-256 hashed session tokens; sessions are revoked on logout, suspension, archive, and password reset.
- **Production Dev-Auth Guard:** `isDevAuthEnabled()` returns `false` whenever `DATABASE_URL` is configured for MySQL (`mysql://` or `mysqls://`).
- **HTTP Security Headers (Verified Live on `/login`):**
  - `Content-Security-Policy` active with **zero `*.supabase.co` origins**.
  - `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=(self), browsing-topics=()`.
  - `X-Powered-By` disabled (`poweredByHeader: false`).
  - Private API routes return `Cache-Control: private, no-store, max-age=0`.

---

## 3. Multi-Tenant & Payment Isolation Verification

Verified across `tests/mysql-admin-stage3.test.ts`, `tests/mysql-business-stage4.test.ts`, `tests/mysql-stage5.test.ts`, `tests/mysql-stage6-migration.test.ts`, and `tests/qa-comprehensive.test.ts`:

- **Tenant Isolation (Business A vs Business B):**
  - All MySQL queries derive `businessId` exclusively from the authenticated server session (`AuthContext`), never trusting client-supplied `business_id` or `role`.
  - Cross-tenant member reads/edits, payment recording, attendance creation/correction (`403`), lead updates, and notification read mutations (`404`) are rejected server-side.
  - Cross-role portal access is blocked in both middleware (`307` redirect) and API handlers (`403`).
- **Payment Isolation:**
  - Platform subscription payments (`saas_payments`) and business customer payments (`member_payments`) remain strictly separated in schema, server queries, dashboards, and migration verification.

---

## 4. Security Findings Summary

| Severity | Count | Status |
|---|---:|---|
| Critical | 0 | None found |
| High | 0 | None found |
| Medium | 0 | None found |
| Low / Operational | 1 | Ensure `MEMSUBS_SESSION_SECRET` and `MEMSUBS_RATE_LIMIT_SALT` are set to 64-hex random secrets and `MEMSUBS_ENABLE_DEMO_AUTH=false` in production |
