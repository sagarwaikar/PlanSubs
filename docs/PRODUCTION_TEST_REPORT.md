# WAIKORA — Production Test Report

**Execution Date:** 2026-12-06
**Environment:** Local Next.js `16.4.6` (Node.js 20, Windows 11 dev environment, local fallback mode — no production credentials used)

---

## 1. Automated Verification Summary

| Suite / Gate | Command | Executed | Passed | Failed | Notes |
|---|---|---:|---:|---:|---|
| **Next.js Route Typegen** | `npx next typegen` | 1 | 1 | 0 | All route context types generated cleanly |
| **TypeScript Strict Check** | `npx tsc --noEmit` | 1 | 1 | 0 | 0 TypeScript errors across all 128+ files |
| **ESLint Full Codebase** | `npm run lint` | 1 | 1 | 0 | 0 errors, 0 warnings across entire repo |
| **Vitest Security & Unit Suite** | `npm test` (`vitest run`) | 20 | 20 | 0 | 3 test files (`security.test.ts`, `session-and-auth.test.ts`, `import-and-dob.test.ts`), 1.11s |
| **Production Build** | `npm run build` | 49 routes | 49 | 0 | Compiled & prerendered cleanly with Turbopack |
| **Live HTTP Security Integration** | `node scratch/test-prod-security.mjs` | 23 | 23 | 0 | Verified against running server on `http://localhost:3000` |
| **Dependency Audit** | `npm audit` / `npm audit --omit=dev` | 1 | 1 | 0* | 0 Critical, 0 High, 7 Moderate (`exceljs@4.4.0` transitives only; down from 15 / 1 Critical) |
| **Total Automated Assertions** | | **43 tests + 4 build/static gates** | **43 + 4** | **0** | |

---

## 2. Detailed Test Coverage Executed

### A. Vitest Unit & Security Suite (`20/20` Passed)
- **`tests/session-and-auth.test.ts` (6/6 passed):**
  1. Valid HMAC-SHA256 signed session serialization & deserialization with `iat`/`exp` claims.
  2. Tampered role payload (`business_admin` -> `super_admin`) & forged/unsigned cookie rejection.
  3. Expired token rejection even when HMAC signature is valid.
  4. Fail-closed production check: throws when `WAIKORA_SESSION_SECRET` is missing in `NODE_ENV=production` (never falls back to `SUPABASE_SERVICE_ROLE_KEY`).
  5. `isDevAuthEnabled()` forced `false` in production whenever Supabase is configured, even if `WAIKORA_ENABLE_DEMO_AUTH=true`.
  6. Hardcoded weak `admin123`/`admin` passwords rejected when custom `WAIKORA_DEV_ADMIN_PASSWORD` is configured.
- **`tests/security.test.ts` (9/9 passed):**
  1. Open redirect blocking (`//evil.com`, `/\evil.com`, `https://evil.com`, CRLF control chars).
  2. PostgREST `ILIKE` wildcard escaping (`%`, `_`, `\`).
  3. Strict image URL allowlist (`https://` + base64 PNG/JPEG/WebP; blocks SVG, `javascript:`, `http://`, >1.5M chars).
  4. HTML special-character escaping (`escapeHtml`).
  5. Strict calendar date validation (accepts leap `2024-02-29`, rejects `2026-02-29`, `2026-02-31`, `2026-99-99`).
  6. Chunked-body-safe JSON byte-limit enforcement (`413`) without trusting `Content-Length`.
  7. Constant-time string comparison (`timingSafeStringEqual`).
  8. UPI `vpa` & `transactionRef` URL encoding (`generateUPILink`).
  9. Session secret non-hardcoded policy assertion.
- **`tests/import-and-dob.test.ts` (5/5 passed):**
  1. Valid optional/past/today DOB acceptance.
  2. Tomorrow and far-future DOB rejection with exact message `"Date of birth cannot be in the future."`.
  3. Non-destructive flagging of legacy future DOB records (`isFutureDateOfBirth`).
  4. Spreadsheet formula injection neutralization across `=`, `+`, `-`, `@`, `|`, leading whitespace, and `\n`.
  5. Excel/CSV member import validation accepting valid past DOB rows and rejecting future DOB rows.

### B. Live HTTP Security Integration Suite (`23/23` Passed)
1. Security headers verified on `/login`: `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `X-Powered-By` absent.
2. Forged HMAC session cookie rejected (`401`) on `/api/admin/overview`.
3. Business Admin login succeeds (`200`), sets `HttpOnly` cookie, and `/api/business/attendance` returns `Cache-Control: private, no-store, max-age=0`.
4. Cross-role isolation: Business Admin blocked (`403`) from `/api/admin/settings`.
5. Unauthenticated `DELETE /api/business/attendance/att-1` returns `401` (auth checked before `405`).
6. `POST /api/business/members` rejects future DOB (`400`, exact error message); `PATCH /api/business/members/mem-1` rejects non-HTTPS `photo_url` (`400`).
7. Weak hardcoded `admin123` rejected (`401`) when custom `WAIKORA_DEV_ADMIN_PASSWORD` is configured; configured Super Admin login succeeds (`200`).
8. `POST /api/admin/payments` rejects `NaN` amount (`400`).
9. Partial `PATCH /api/admin/settings` updates `default_trial_days` while preserving omitted `platform_name`.
10. QR Check-in rejects weak last-4-digits-of-phone PIN (`401`), accepts valid Member ID `EF-101`, and returns `409` on duplicate same-day check-in **without** leaking `memberName` PII.
11. Public Enquiry rejects oversized non-phone string (`400`) and oversized payload (`413`).
12. `/auth/callback?next=/%5Cevil.com` blocks backslash open redirect (redirects safely without `evil.com`).
13. `POST /api/auth/logout` clears cookies cleanly (`200`).

---

## 3. Tests Pending Staging / Live Infrastructure Execution
The following tests were **not** executed locally and MUST be completed in the isolated staging environment before production launch:
- Live Supabase PostgreSQL RLS cross-tenant penetration test (`anon`, Tenant A vs Tenant B, suspended tenant, PostgREST direct mutations).
- Live Supabase concurrent QR check-in race test (`23505` unique constraint) and DB-backed `consume_auth_rate_limit` / `consume_qr_attendance_rate_limit` RPC load verification.
- Physical iOS Safari & Android Chrome mobile responsiveness & camera QR scan test.
- Staging encrypted DB backup & restore verification (`docs/DATABASE_BACKUP_AND_RECOVERY.md`).
- Staging HTTPS/Certbot renewal dry-run & `deploy/rollback.sh` drill on Ubuntu 24.04 LTS.
