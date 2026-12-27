# MemSubs — Phased Migration Plan (Next.js → React + Vite + Express.js)

**Safe Migration Branch:** `react-express-migration` (branched from verified `memsub21` commit `fa764f7`).  
**Core Principle:** Preserve all existing working business logic, MySQL 8 Prisma schema, security guarantees, and UI design while cleanly separating `frontend/` (React + Vite) and `backend/` (Express.js + Prisma) and completing all target SaaS features.

---

## Target Directory Structure

```text
memsubs/
├── frontend/          # React 19 + Vite + TypeScript (strict) + Tailwind CSS v4 + React Router + TanStack Query
│   ├── src/
│   │   ├── components/
│   │   ├── layouts/
│   │   ├── pages/
│   │   ├── features/
│   │   ├── hooks/
│   │   ├── services/
│   │   ├── routes/
│   │   ├── context/
│   │   ├── types/
│   │   └── utils/
│   ├── index.html
│   └── vite.config.ts
├── backend/           # Express.js + TypeScript + Prisma + MySQL 8 + Zod + Argon2id
│   ├── src/
│   │   ├── config/
│   │   ├── controllers/
│   │   ├── services/
│   │   ├── routes/
│   │   ├── middleware/
│   │   ├── validators/
│   │   ├── utils/
│   │   ├── types/
│   │   └── app.ts
│   └── prisma/        # Symlinked or synced with root prisma/schema.prisma
├── shared/
│   └── types/         # Shared domain & API contract types
├── docs/              # Audit, migration, deployment, backup & status documentation
└── package.json       # Root workspaces & concurrent dev/build/test scripts
```

*(Note: During Phases 3–13, existing `src/` Next.js files remain intact as reference until every replacement route in `frontend/` and `backend/` is verified.)*

---

## 16-Phase Controlled Execution Sequence

| Phase | Scope | Verification Gate |
| :--- | :--- | :--- |
| **Phase 1** | Complete Existing Application Audit & create 6 `docs/` files | All 6 docs verified against codebase (**Done**) |
| **Phase 2** | Git migration checkpoint branch (`react-express-migration`) & backup verification | Clean branch off `memsub21` (**Done**) |
| **Phase 3** | Project Foundation: `frontend/` (Vite + React + Tailwind v4 + React Router) + `backend/` (Express + TS + Prisma) + `shared/types/` + root dev/build scripts | Frontend `/api/health` roundtrip to Express + `tsc` PASS |
| **Phase 4** | MySQL & Prisma Database Alignment: wire `backend/` to `prisma/schema.prisma`, add additive migration for new feature columns/tables (`payment_receipts`, `birthday_reminder_logs`, `business_closure_requests`) | `prisma validate` + `prisma generate` PASS |
| **Phase 5** | Authentication & Sessions: Express auth routes (`/api/auth/*`, `/api/auth/me`), Argon2id hashing (with `scrypt` backwards-compat), HTTP-only cookies, CSRF, rate limiting, `/login` + `/admin/login` | Auth unit/integration tests PASS |
| **Phase 6** | Multi-Tenant Security Middleware: `requireAuth`, `requireRole`, `requireFeature`, session-derived `businessId`, two-tenant isolation tests (Business A vs Business B) | Tenant isolation tests PASS |
| **Phase 7** | Migrate Super Admin Panel (all 5 menus: Dashboard, Businesses, Payments, Renewals, Settings + Announcements) | Super Admin API & UI verification PASS |
| **Phase 8** | Migrate Business Admin Panel Shell & Dashboard (5 menus, KPIs, Attendance widget, Announcement Banner, Notification Bell) | Business Dashboard verification PASS |
| **Phase 9** | Migrate Members, Attendance (Manual + GPS QR), Leads & Membership Plans modules | CRUD + conversion + GPS tests PASS |
| **Phase 10** | Migrate Renewals & Payments (Renewals, Payments, Transaction Ledger, Reports, Import/Export) | Authoritative balance & export tests PASS |
| **Phase 11** | Implement **Branded A5 Payment Receipt** (`payment_receipt` feature flag, A5 PDF via `pdfkit`, immutable snapshot, Print/PDF/WhatsApp/Native Share) | PDF generation + snapshot immutability tests PASS |
| **Phase 12** | Implement **Birthday Reminders** (`birthday_reminders` flag, reuse `Member.date_of_birth`, login popup, WhatsApp `wa.me`, per-day sent/dismissed tracking, notification bell) | Timezone + leap-year + dedupe tests PASS |
| **Phase 13** | Migrate Feature Access, Notifications & Public Website (`/:username` with Express SEO meta injection & preview mode) | Published/unpublished/preview tests PASS |
| **Phase 14** | Implement **Business Exit & Data Export** (full export bundle + ZIP attachments, Business closure request, Super Admin review/approve/reject/export-window/schedule-deletion) | Closure lifecycle & tenant isolation tests PASS |
| **Phase 15** | Complete QA & Security Testing (`tsc`, `eslint`, `prisma validate`, Vitest unit/integration/API tests, live browser QA across viewports) | All automated + browser checks PASS |
| **Phase 16** | Production Deployment Prep (VPS Nginx + PM2 + Let's Encrypt + cPanel Node build + Backup/Restore runbook + `README.md` update) | Clean production build PASS |

---

## Recovery & Rollback Guarantee

- The working Next.js 16 application remains untouched on branch `memsub21` (`fa764f7`).
- No destructive database migrations or `prisma migrate reset` will ever be run.
- Each phase is committed cleanly on `react-express-migration` only after its verification gate passes.
