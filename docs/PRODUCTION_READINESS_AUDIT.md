# MemSubs — Final Production Readiness Audit & Release Gate Report

**Audit & Remediation Date:** 2026-12-06
**Stack:** Next.js `16.4.6` (App Router, Turbopack), React `19.3.0`, TypeScript `5`, Tailwind CSS `4.3.3`, Supabase SSR/JS + PostgreSQL, ExcelJS, PapaParse, QRCode, Ubuntu 24.04 LTS + Nginx + PM2.

---

## 1. Release Decision

> **RELEASE DECISION: `READY FOR STAGING`**

**Rationale (Strictly Evidence-Based):**
All critical authentication, session signing/expiration, RBAC separation, DOM XSS, QR rate-limiting/verification, open-redirect, upload OOM/zip-bomb, formula-injection, RLS/SQL hardening, security-header, error-boundary, and critical dependency fixes have been implemented in the repository and verified (`tsc --noEmit`: 0 errors, `eslint`: 0 errors/warnings, `vitest`: 20/20 passed, live HTTP security suite: 23/23 passed, `next build`: 49/49 routes).

Per the Release Gate criteria, MemSubs is **not** marked `READY FOR PRODUCTION` yet because the following mandatory production prerequisites require live staging/infrastructure execution and one remaining frontend persistence migration:
1. **Frontend Business Operational Persistence (`CRIT-07` partial):** `localStorage` shared-PC PII leakage and quota crashes are fixed, but interactive Business Admin CRUD screens (Members, Renewals/Payments, Plans, Manual Leads) still persist via browser `localStorage` (`src/lib/data-store.ts`) rather than end-to-end Supabase CRUD APIs.
2. **Live Staging & Infrastructure Verification Not Yet Executed:** Production Supabase env vars are not yet provisioned; all 11 migrations must be applied and verified in Supabase Security Advisor; HTTPS/Certbot, Sentry DSN, staging DB backup restore, physical mobile testing, and VPS rollback drill must be executed on the Ubuntu 24.04 LTS staging/prod host.

---

## 2. Executive Metrics Summary

| Metric | Count / Status |
|---|---|
| **Total Issues Identified (Phase 1–2)** | **48** (9 Critical, 15 High, 14 Medium, 10 Low/Info) |
| **Critical Issues Fixed** | **8 fully fixed, 1 partially mitigated (`CRIT-07` — localStorage safety & logout purge fixed; full frontend CRUD-to-Supabase migration remains a release blocker)** |
| **High Issues Fixed** | **14 fixed, 1 partially remaining (`HIGH-15` — `papaparse` removed from mobile QR route; monolithic client component splitting deferred as non-blocking tech debt)** |
| **Medium Issues Remaining** | **4 remaining** (UI table pagination / PostgREST `>1,000`-row keyset pagination, full multi-sheet CSV note, remaining non-critical API routes' `allowLocalFallback` audit, `attendance_qr_token` layout RSC payload trim) |
| **Low / Info Issues Remaining** | **5 remaining** (7 `window.open` `noopener`, `setTimeout` unmount refs, `Inter` font via `next/font/google` + `next/image`, `/reset-password` initial recovery session check, 10-char password policy alignment) |
| **Tests Executed** | **43 automated tests** (20 Vitest + 23 Live HTTP Security) + 4 build/static gates |
| **Tests Passed / Failed** | **43 passed, 0 failed** (4/4 static/build gates passed) |
| **Dependency Vulnerabilities (`npm audit`)** | **0 Critical, 0 High, 7 Moderate** (all 7 are non-reachable `exceljs@4.4.0` transitives: `glob`, `uuid`; down from 15 total / 1 Critical) |
| **Database Security Status** | **Hardened in Migration `20261206000000`** — pending execution & Security Advisor check on live Supabase |
| **Authentication Status** | **Hardened & Verified** — fail-closed `MEMSUBS_SESSION_SECRET`, signed `iat`/`exp`, revocable Supabase SSR sessions in prod, DB-backed login rate limit, salted `scrypt` local hash |
| **Authorization Status** | **Hardened & Verified** — all 26 admin/business APIs enforce `requireApiRole()`, `DELETE /api/business/attendance/[id]` gated, cross-role `403` verified, live DB suspension check in `proxy.ts` |
| **QR Attendance Security Status** | **Hardened & Verified** — RPC param mismatch fixed & fail-closed, Member ID / DOB verification replaces weak phone-suffix PIN, PII enumeration removed, `api.qrserver.com` leak removed |
| **File Import/Export Security Status** | **Hardened & Verified** — pre-buffer `5 MB` limit, `.xlsx` zip-bomb uncompressed size cap (`25 MB` / 250 entries), formula injection neutralized across templates, error reports & client/server exports |
| **VPS Configuration Status** | **Prepared** (`deploy/nginx/memsubs.conf`, `deploy/ecosystem.config.cjs`, `deploy/deploy.sh`, `deploy/rollback.sh`) — pending installation on Ubuntu 24.04 LTS |
| **Backup & Restore Status** | **Documented** (`docs/DATABASE_BACKUP_AND_RECOVERY.md`) — pending first staging restore test |
| **Monitoring Status** | **Error Boundaries & Safe Correlation Logging Built** (`global-error.tsx`, `error.tsx`, `WK-ERR-*`) — pending Sentry DSN & Uptime/VPS alerts |

---

## 3. Master Findings & Verification Table

| Finding | Severity | File / Location | Impact | Fix Applied | Verification |
|---|---|---|---|---|---|
| **CRIT-01:** Hardcoded fallback HMAC secret & `SUPABASE_SERVICE_ROLE_KEY` reuse | CRITICAL | `src/lib/dev-auth.ts` | Arbitrary `super_admin` cookie forgery | Fail closed in prod if `MEMSUBS_SESSION_SECRET` (<32 chars) unset; removed key reuse | Vitest (`session-and-auth.test.ts`) + Live 401 test |
| **CRIT-02:** Stateless session cookies lack `exp` & revocation | CRITICAL | `src/lib/dev-auth.ts`, `src/app/api/auth/login/route.ts` | Indefinite session reuse after logout/reset | Added verified `iat`/`exp` claims; Supabase logins no longer mint stateless dev cookie | Vitest expired-token test |
| **CRIT-03:** Suspension bypass & prod fallback to demo `biz-1` | CRITICAL | `src/proxy.ts`, `src/lib/supabase/auth.ts` | Suspended tenants retain access; expired sessions map to `biz-1` | Supabase verified FIRST in `proxy.ts`; `getActiveSession()` disabled in prod when Supabase configured | Vitest + `tsc` + code review |
| **CRIT-04:** QR rate-limit RPC param mismatch & fail-open | CRITICAL | `src/lib/attendance-server.ts`, `supabase/migrations/20261128020000` | Unlimited unauthenticated QR check-in requests in prod | Fixed RPC params (`p_rate_key`, `p_max_attempts`, `p_window_minutes`), fail-closed `503`, enforced Supabase phone lockout | `tsc` + `eslint` + code audit |
| **CRIT-05:** Weak QR PIN (last 4 digits of phone) + PII enumeration | CRITICAL | `src/lib/attendance-server.ts`, `src/app/a/[qr-token]/qr-checkin-form.tsx` | Remote attendance forgery & member phone/name enumeration | Replaced with Member ID (`EF-101`) / DOB verification; removed `memberName` on `409` | Live HTTP test (`401` on `0001`, `201`/`409` on `EF-101`, no `memberName` on `409`) |
| **CRIT-06:** Stored/DOM XSS via `win.document.write()` (2 places) | CRITICAL | `src/app/business/renewals-payments/page.tsx`, `src/components/business/qr-attendance-poster-card.tsx` | Arbitrary JS execution in authenticated Business Admin origin | Replaced raw HTML interpolation with safe DOM `createElement` + `textContent` | `tsc` + `eslint` + `next build` |
| **CRIT-07:** Core business CRUD in `localStorage` + shared-PC PII + quota crash | CRITICAL | `src/lib/data-store.ts`, `src/components/layout/platform-header.tsx`, `src/app/account-status/page.tsx` | Data loss across devices; shared-PC cross-tenant PII; `QuotaExceededError` crash | **Partial:** Wrapped `setItem` in `try/catch` + added `store.clearPersistedStorage()` on sign-out. **Remaining blocker:** Full frontend CRUD-to-Supabase persistence | `tsc` + `eslint` + `next build` |
| **CRIT-08:** Unsalted SHA-256 local admin password hash | CRITICAL | `src/lib/admin-server.ts` | Fast offline brute-force if local JSON leaked | Upgraded to per-user salted `crypto.scryptSync` + `timingSafeEqual` | Live Super Admin login verified |
| **CRIT-09:** Critical `cross-spawn` dependency CVE | CRITICAL | `package-lock.json` | Windows command/argument injection in dev tooling | Executed safe non-breaking `npm audit fix` | `npm audit`: **0 Critical, 0 High** |
| **HIGH-01:** Open redirect via `/\evil.com` in `/auth/callback` | HIGH | `src/app/auth/callback/route.ts`, `src/lib/security.ts` | Post-auth phishing redirect | `validateSafeRedirectPath()` rejects `\` and verifies `resolved.origin === base.origin` | Vitest + Live `/auth/callback?next=/%5Cevil.com` test |
| **HIGH-02:** Silent fallback to local JSON on Supabase errors | HIGH | `src/lib/security.ts`, `src/lib/attendance-server.ts`, `src/lib/public-enquiry-server.ts` | Demo data leaks / false `200 OK` on DB outages | Added `allowLocalFallback()` (strictly `false` whenever Supabase is configured) | `tsc` + code review |
| **HIGH-03:** Hardcoded demo creds & 1-click UI in prod bundle | HIGH | `src/app/login/page.tsx`, `src/components/auth/login-form.tsx`, `src/app/forgot-password/page.tsx`, `src/lib/dev-auth.ts` | Demo login buttons & creds exposed in prod; `admin123` accepted even when overridden | Gated demo UI via Server Component `isDevAuthEnabled()`; removed hardcoded creds from `forgot-password`; enforced custom env admin password | Vitest + Live HTTP `401` on `admin123` |
| **HIGH-04:** Profile-less Supabase user defaults to `business_admin` | HIGH | `src/app/api/auth/login/route.ts` | Unauthorized workspace access / `biz-1` fallback | Rejects login (`403`) & signs out if no valid `profiles` row exists | `tsc` + `eslint` |
| **HIGH-05:** QR token leaked to `api.qrserver.com` + demo fallback | HIGH | `src/components/business/qr-attendance-poster-card.tsx`, `src/lib/attendance-server.ts` | Third-party token logging; demo tokens active in prod | Generated QR locally with `QRCode.toDataURL()`; gated local token lookup behind `allowLocalFallback()` | `tsc` + `next build` |
| **HIGH-06/07/08:** RLS cross-tenant FKs, mutable audit/payments, orphaned `SECURITY DEFINER` fn | HIGH | `supabase/migrations/20261206000000_production_security_hardening.sql` | Cross-tenant FK tampering, erased audit/payment logs, Security Advisor error | Additive migration drops `get_current_business_id()`, adds FK ownership checks, append-only audit/payment RLS, locks `import_jobs`/`export_logs` writes | SQL reviewed; pending staging push |
| **HIGH-09:** Pre-buffer upload OOM & `.xlsx` zip-bomb | HIGH | `src/app/api/business/imports/parse/route.ts`, `src/lib/import-server.ts` | Node.js OOM crash via oversized upload or zip bomb | Pre-buffer `file.size` & `Content-Length` check + ZIP central-directory `25 MB`/250-entry guard | `tsc` + `next build` |
| **HIGH-10:** Formula injection in templates, error reports & client CSVs | HIGH | `src/lib/import-engine.ts`, `src/lib/import-server.ts`, `src/lib/attendance-utils.ts`, `src/app/business/settings/page.tsx` | Excel/LibreOffice formula execution | Hardened `sanitizeSpreadsheetCell` + applied to XLSX templates, error report headers, and client CSV/XLS exports | Vitest (`import-and-dob.test.ts`) |
| **HIGH-12:** Spoofable IP headers, unbounded login Map, chunked body bypass | HIGH | `src/lib/security.ts`, `src/app/api/auth/login/route.ts`, `qr-checkin/route.ts`, `public/enquiries/route.ts` | Brute-force & memory leak DoS | Added DB-backed `consume_auth_rate_limit` + bounded Map + `readJsonBodyWithLimit` + Nginx `$remote_addr` `X-Real-IP` | Vitest (`413` chunked) + Live HTTP `413` test |
| **HIGH-13:** Unbounded `phone` input on Public Enquiries | HIGH | `src/lib/public-enquiry-server.ts` | Multi-KB garbage stored in `leads.phone` | Enforced `<= 25` chars & `/^[+\d\s().-]+$/` allowlist | Live HTTP `400` test |
| **HIGH-14:** Zero error boundaries or loading states | HIGH | `src/app/{global-error,error,not-found}.tsx`, `business/{error,loading}.tsx`, `super-admin/{error,loading}.tsx` | Unhandled route crashes with no recovery UX | Added root & segment error/loading/404 boundaries + `logAndBuildSafeError` (`WK-ERR-*`) | `next build` (49/49 routes) |
| **HIGH-15:** `papaparse` bundled into mobile QR route | HIGH | `src/lib/attendance-utils.ts` | Unnecessary client JS on mobile QR check-in page | Removed `papaparse` import from `attendance-utils.ts` via zero-dependency RFC-4180 CSV serializer | `tsc` + `next build` |
| **MED-01/02:** Missing HTTP security headers & API `no-store` | MEDIUM | `next.config.ts`, `src/lib/security.ts` | Clickjacking, MIME sniffing, private API caching | Configured CSP, HSTS, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Cache-Control: private, no-store` | Live HTTP headers verified |
| **MED-03–08,13,14:** `ilike` wildcards, `photo_url` allowlist, raw error leaks, partial settings wipe, `NaN` amounts, cross-tenant lead member check, invalid timestamps | MEDIUM | `src/app/api/business/members/**`, `attendance/**`, `public-enquiry/leads/[id]`, `admin/{settings,payments,renewals,saas-plans}`, `export-server.ts` | Input validation bypasses, settings wipe, 500 crashes | Hardened all endpoints with strict validators, `noStoreJson`, `verifySameOriginRequest`, `logAndBuildSafeError` | Vitest + Live HTTP tests (`23/23`) |
| **LOW-01/02/03/05/07:** Logout `secure` flag, `DELETE` auth, UPI encoding, `.gitignore`, duplicate enquiry fetch | LOW | `logout/route.ts`, `dev-logout/route.ts`, `attendance/[id]/route.ts`, `utils.ts`, `.gitignore`, `e/[business-slug]/page.tsx` | Minor cookie/UX/perf gaps | All 5 fixed cleanly | Vitest + Live HTTP tests |

---

## 4. Remaining Deployment Blockers Before Production Go-Live

1. **Migrate remaining Business Admin frontend CRUD (`src/lib/data-store.ts`) to Supabase APIs** so multi-device business operations do not depend on browser `localStorage` (`CRIT-07`).
2. **Provision Production Environment Variables** in `/var/www/memsubs/shared/.env.production` (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `MEMSUBS_SESSION_SECRET`, `MEMSUBS_RATE_LIMIT_SALT`, `MEMSUBS_ENABLE_DEMO_AUTH=false`, `NEXT_PUBLIC_APP_URL`).
3. **Push all 11 SQL migrations** to production Supabase and verify **0 Security Advisor errors**, **Enforce SSL**, and Auth redirect URLs (`docs/SUPABASE_SECURITY.md`).
4. **Execute Staging Backup Restore Test** (`docs/DATABASE_BACKUP_AND_RECOVERY.md`) and confirm RPO/RTO.
5. **Provision Ubuntu 24.04 LTS VPS** with `deploy/nginx/memsubs.conf`, Certbot HTTPS, UFW firewall, PM2 (`deploy/ecosystem.config.cjs`), and run a live `deploy/rollback.sh` drill.
6. **Configure Sentry DSN + Uptime Monitoring** and complete physical iOS/Android mobile testing (QR scan, Member Profile header & photo lightbox, Excel import/export).
