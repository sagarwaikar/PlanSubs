# MemSubs Testing Guide

This document describes the verified testing setup in the codebase, separating **Existing** tests from **Recommended (not implemented)** coverage.

---

## Existing

### 1. Testing Framework & Structure
- **Framework:** Vitest `^4.1.12` (`package.json`, `vitest.config.ts`).
- **Test Directory:** `tests/` (`24` `*.test.ts` files).
- **Commands (verified in `package.json`):**
  - `npm test` — Runs `vitest run` across all test files.
  - `npx vitest run --no-file-parallelism <file>` — Recommended on Windows to avoid CPU worker timeouts when running many files.
  - `npx tsc --noEmit` — Strict TypeScript check.
  - `npm run lint` — ESLint check.
  - `npm run build` — Production build + TypeScript compilation check.

### 2. Existing Test Suites (`24` Files in `tests/`)
- **Authentication, Sessions & RBAC:**
  - `tests/auth-and-rbac-security.test.ts` — Login, wrong password, logout, session expiry/tampering, `proxy()` redirects, and `401`/`403` enforcement across all 22 Super Admin API handlers.
  - `tests/mysql-auth-stage2.test.ts` — `scrypt` hashing, MySQL session lifecycle, password change, sibling session revocation, single-use reset tokens.
  - `tests/session-and-auth.test.ts` — HMAC-SHA256 signed cookie verification, expiry, and production fail-closed checks.
  - `tests/security.test.ts` — Same-origin CSRF checks, calendar date validation, rate-limit hashing, error redaction.
  - `tests/api-security-phase-a.test.ts` — Restore capacity enforcement and API security checks.
  - `tests/error-logging.test.ts` — `POST /api/client-errors` secret redaction (`Bearer`/`JWT`) and cross-origin rejection.
- **Feature Access & Multi-Tenant Permissions:**
  - `tests/public-enquiry-feature-access.test.ts` — `leads_management_enabled` and `public_enquiry_feature_enabled` server enforcement, public form gating, data preservation, and tenant isolation.
- **Financial & Membership Logic:**
  - `tests/member-financials.test.ts` — Multi-term outstanding balances, renewal balance summary, partial payments.
  - `tests/membership-pause.test.ts`, `tests/membership-grace-period.test.ts`, `tests/member-capacity.test.ts`, `tests/member-directory-sorting.test.ts`, `tests/member-photo.test.ts`, `tests/image-optimization.test.ts`.
- **Attendance & GPS:**
  - `tests/attendance-gps.test.ts`, `tests/attendance-location-workflow.test.ts`.
- **Imports, Notifications & MySQL Stage Suites:**
  - `tests/import-and-dob.test.ts`, `tests/notifications-phase-b.test.ts`, `tests/qa-comprehensive.test.ts`, `tests/mysql-schema-stage1.test.ts`, `tests/mysql-admin-stage3.test.ts`, `tests/mysql-business-stage4.test.ts`, `tests/mysql-stage5.test.ts`, `tests/mysql-stage6-migration.test.ts`.
- **Performance Test Seeder:** `scripts/seed-perf-test.ts` (seeds 5,000 members into an isolated database whose name contains `test` when `MEMSUBS_ALLOW_PERF_SEED=1`).

### 3. Coverage Gaps Observed
- **End-to-End (E2E) Browser Automation (Playwright / Cypress):** **Not present** in `package.json`. Responsive and visual checks are currently performed manually or via interactive browser sessions.
- **Live MySQL Integration CI:** Current automated test suites mock Prisma in-memory; running integration tests against a real MySQL server requires provisioning a separate `memsubs_test` database (**To confirm** in CI).

---

## Recommended (not implemented)

- **Dedicated Test MySQL Instance:** Configure an isolated MySQL test database (`memsubs_test`) in CI to run `prisma migrate deploy`, `scripts/seed-perf-test.ts`, and real SQL `EXPLAIN` query benchmarks.
- **Playwright E2E Suite:** Add automated browser E2E tests covering login, Super Admin & Business Admin portals, member creation, renewal, partial payment, QR check-in, public enquiry submission, and responsive viewports (`390px`, `768px`, `1440px`).
- **Automated CI Gate:** Run `npx tsc --noEmit`, `npm run lint`, `npm test`, and `npm run build` automatically on every pull request.
