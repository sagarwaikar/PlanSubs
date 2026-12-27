# MemSubs — Existing Project Audit

**Audit Date:** 2026-12-27  
**Baseline Git Checkpoint:** `memsub21` (`fa764f7`)  
**Migration Branch:** `react-express-migration`

---

## 1. Current Framework & Versions

| Layer | Technology | Verified Version | Notes |
| :--- | :--- | :--- | :--- |
| Framework | Next.js (App Router, Turbopack) | `16.4.6` | `cacheComponents: true` in `next.config.ts`; request middleware in `src/proxy.ts` |
| UI Library | React / React DOM | `19.3.0` | Strict TypeScript (`^5`) |
| Styling | Tailwind CSS v4 | `4.3.3` | Custom shadcn-style primitives in `src/components/ui/` |
| Icons & Motion | `lucide-react`, `motion`, `sonner` | `1.72.0` / `15.0.3` / `2.0.8` | Lazy-loaded `canvas-confetti`, `leaflet`, `papaparse` |
| Database & ORM | MySQL 8 + Prisma ORM | `6.19.3` | `28` models, `5` additive migrations in `prisma/migrations/` |
| Import / Export / QR | `papaparse`, `exceljs`, `qrcode` | `5.7.0` / `4.4.0` / `1.5.4` | Server-side ExcelJS generation + CSV parsing |
| Email | `nodemailer` | `10.6.10` | Optional outbound SMTP for Super Admin password resets |
| Testing | Vitest | `4.1.12` | `27` test files, `126/126` passing tests |
| Linting | ESLint | `^9` (`eslint-config-next 16.4.6`) | `0` errors, `10` warnings |

---

## 2. Architecture & Codebase Structure

- **Frontend (`src/app/`, `src/components/`):**
  - `26` App Router pages + `2` role-gated layouts (`src/app/super-admin/layout.tsx`, `src/app/business/layout.tsx`).
  - Both portals enforce **strictly 5 primary sidebar menus** (`src/components/layout/super-admin-sidebar.tsx` and `src/components/layout/business-sidebar.tsx`).
  - Client state & snapshot store in `src/lib/use-store.ts`, `src/lib/business-scope.tsx`, and `src/lib/use-attendance.ts`.
- **Backend (`src/app/api/`, `src/lib/*-server.ts`):**
  - `60` Next.js App Router API route handlers (`src/app/api/**/route.ts`). Zero Server Actions (`"use server"` not used).
  - Clean domain service layer already decoupled from Next.js routing:
    - `src/lib/mysql-auth-server.ts`, `src/lib/mysql-admin-server.ts`, `src/lib/mysql-business-server.ts`, `src/lib/mysql-leads-server.ts`, `src/lib/mysql-attendance-server.ts`, `src/lib/mysql-import-server.ts`
    - `src/lib/export-server.ts`, `src/lib/import-server.ts`, `src/lib/notifications-server.ts`, `src/lib/system-announcements-server.ts`, `src/lib/public-website-server.ts`, `src/lib/public-enquiry-server.ts`
    - `src/lib/security.ts`, `src/lib/rate-limit-server.ts`, `src/lib/password-hash.ts`, `src/lib/member-financials.ts`, `src/lib/attendance-gps.ts`
- **Legacy Supabase Wrappers:**
  - `src/lib/supabase/auth.ts` and `src/lib/supabase/admin.ts` are compatibility facades delegating to MySQL (`prisma`) + local JSON dev fallback (`.memsubs-local-data/` when `DATABASE_URL` is unset). No active PostgreSQL/Supabase database dependency exists in production.

---

## 3. Authentication, Authorisation & Security Audit

- **Session Auth:** Database-backed `sessions` table with SHA-256 hashed tokens in HTTP-only cookies (`memsubs_session`), `SameSite=Lax`, `Secure` in production, idle/remember-me expiry, and server-side revocation on logout/password reset.
- **Password Hashing:** Currently Node `crypto.scrypt` (`src/lib/password-hash.ts`). **Migration target:** Upgrade to **Argon2id** while keeping backwards-compatible `scrypt` verification + automatic re-hash on login so no existing accounts break.
- **RBAC & CSRF:** Verified `60/60` API routes enforce `requireApiRole(...)` (or explicit public rate-limiting) and `verifySameOriginRequest(request)` on mutations.
- **Multi-Tenant Isolation:** Every business API scopes queries to `auth.context.businessId` derived from the server session—never trusting client-supplied `businessId`.
- **Login Route Gap:** Currently both roles share `/login`. Migration adds dedicated `/admin/login` for Super Admin while retaining `/login` for Business Admin.

---

## 4. File Storage, Environment & Hosting Audit

- **Private File Storage:** Member photos and public website media are stored outside `public/` under `MEMSUBS_UPLOAD_DIR` (validated MIME/magic-byte checks, streamed via authenticated `/api/business/members/[id]/photo` or controlled `/api/public/website-media/[businessId]/[filename]`).
- **Environment Variables:** Verified in `.env.example` (`DATABASE_URL`, `MEMSUBS_SESSION_SECRET`, `MEMSUBS_RATE_LIMIT_SALT`, `MEMSUBS_UPLOAD_DIR`, `NEXT_PUBLIC_APP_URL`, `MEMSUBS_ENABLE_DEMO_AUTH`, optional `SMTP_*`).
- **Local Workspace DB State:** `.env.local` has no local `DATABASE_URL` configured (`false`); local dev currently uses `.memsubs-local-data/` JSON store. Live MySQL 8 schema (`85` SQL statements) has already been imported on cPanel (`memsubs.plansubs.com`).
- **Reason for Migration:** Next.js 16 build/runtime memory pressure on shared cPanel/low-RAM Node hosts and desire for a clean, decoupled **React + Vite + Express.js + MySQL 8 + Prisma** architecture suitable for single-VPS (Nginx + PM2 + Let's Encrypt) or lightweight Node hosting.
