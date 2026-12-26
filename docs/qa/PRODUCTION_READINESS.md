# MemSubs — Production Readiness Assessment

**Date:** 2026-12-12  
**Verdict:** **CONDITIONAL GO** — Ready for staging/production deployment after executing the live MySQL cutover and browser visual smoke checks on the target host.

---

## 1. Acceptance Criteria Checklist

| Criterion | Status | Evidence |
|---|---|---|
| Production build succeeds | **PASS** | `npm run build` (Next.js `16.4.6` Turbopack, 62/62 pages) |
| TypeScript strict checks pass | **PASS** | `npx tsc --noEmit` (0 errors) |
| ESLint passes | **PASS** | `npx eslint src tests prisma/seed.ts scripts` (0 errors; 9 pre-existing UI warnings) |
| Prisma schema & baseline migration valid | **PASS** | `npx prisma validate` + `prisma/migrations/20261212000000_init_mysql/migration.sql` |
| Automated unit & integration tests pass | **PASS** | `npm test` (**20/20 files, 83/83 tests passed**) |
| Authentication works without Supabase | **PASS** | Zero `@supabase/*` dependencies; live HTTP E2E verified for both portals |
| Multi-tenant & payment isolation verified | **PASS** | 41/41 private API routes guarded; cross-tenant & `saas_payments` vs `member_payments` isolation tested |
| Non-destructive renewals & partial payments | **PASS** | Verified in `tests/mysql-business-stage4.test.ts` and `tests/qa-comprehensive.test.ts` |
| UPI QR, WhatsApp, Import/Export verified | **PASS** | Verified in `tests/qa-comprehensive.test.ts`, `tests/import-and-dob.test.ts`, `tests/mysql-stage5.test.ts` |
| Exact 5+5 main sidebar menus preserved | **PASS** | Verified in `business-sidebar.tsx` and `super-admin-sidebar.tsx` |
| Live MySQL daemon connection | **BLOCKED** | No local MySQL server installed; must run on staging/target MySQL `8.0+` |
| Live Chrome visual/mobile viewport pass | **BLOCKED** | Chrome DevTools port unavailable locally; verify on staging URL |

---

## 2. Performance Findings

- Production Turbopack build compiles in ~12s with 62 static/PPR routes and clean server/client boundaries.
- Member capacity counts use single grouped SQL queries (`prisma.member.groupBy`) rather than loading full member rows.
- Rate-limit counters auto-prune expired entries inside each window check to keep `rate_limits` compact.
- 9 pre-existing `@next/next/no-img-element` / unused-var ESLint warnings remain in untouched legacy UI files (non-blocking).

---

## 3. Production Deployment Recommendations

1. **Hosting Selection:** Deploy on a Node.js `20.9+` runtime (cPanel/Hostinger Node.js App with Passenger, or a 2 GB RAM Linux VPS with PM2 + Nginx HTTPS + MySQL `8.0+`). Do **not** deploy to PHP-only shared hosting without Node.js support.
2. **Pre-Launch Staging Smoke Test (Required to clear the 2 blocked checks):**
   - Set production env vars from `.env.example` (`DATABASE_URL`, `MEMSUBS_SESSION_SECRET`, `MEMSUBS_RATE_LIMIT_SALT`, `MEMSUBS_UPLOAD_DIR`, `MEMSUBS_ENABLE_DEMO_AUTH=false`).
   - Run `npx prisma migrate deploy` and `npx tsx prisma/seed.ts`.
   - Test real Super Admin & Business Admin login, member creation, renewal, partial payment, QR attendance GPS check-in on a real mobile browser over HTTPS, and mobile viewport layout (`390px`).
3. **Server-Side Backups:** Configure daily `mysqldump --single-transaction --routines --triggers` + `tar` backup of `MEMSUBS_UPLOAD_DIR` as documented in `docs/mysql-migration/HOSTING_AND_DEPLOYMENT.md`.
