<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

---

# MemSubs Agent & Developer Guidelines

## Mandatory Documentation Rule

> Whenever application code, database schema, API, business logic, configuration, deployment process or user-facing functionality changes, check the impact on the documentation and update README.md, AGENTS.md or the docs files in the same change. Document only verified changes.

---

## Project Overview & Stack

MemSubs is a multi-tenant membership and renewal management SaaS for gyms, coaching classes, libraries, studios, and academies.

- **Framework:** Next.js `16.4.6` (App Router, Turbopack, `cacheComponents: true` in `next.config.ts`). Request-level middleware lives in `src/proxy.ts` (not legacy `middleware.ts`).
- **Language:** TypeScript `^5` (strict mode).
- **Styling & UI:** Tailwind CSS v4, custom shadcn-style components in `src/components/ui/`, `lucide-react`, `motion/react`, `sonner`, and lazy-loaded `canvas-confetti`.
- **Database & ORM:** MySQL + Prisma `^6.19.3` (`prisma/schema.prisma`, `src/lib/db.ts`).
- **Backend Pattern:** App Router API route handlers in `src/app/api/**/route.ts` (`60` route files). Server Actions (`"use server"`) are **Not present**.
- **Testing:** Vitest `^4.1.12` (`tests/*.test.ts`).

---

## Folder Structure

- `src/app/super-admin/` — Super Admin portal (strictly **5** sidebar menus).
- `src/app/business/` — Business Admin portal (strictly **5** sidebar menus).
- `src/app/a/[qr-token]/` — Public GPS-verified QR attendance check-in.
- `src/app/[username]/` — Public one-page business website & embedded enquiry form (Super Admin-assigned username, gated by `public_website_enabled && public_website_published`).
- `src/app/api/admin/` — Super Admin APIs (`13` route files).
- `src/app/api/business/` — Business Admin APIs (`28` route files).
- `src/app/api/auth/` — Authentication APIs (`7` route files).
- `src/app/api/public/` — Unauthenticated public endpoints (`2` route files).
- `src/lib/` — Server services (`mysql-*-server.ts`, `admin-server.ts`, `security.ts`, `member-financials.ts`, `attendance-gps.ts`) and client store (`use-store.ts`).
- `src/components/` — Reusable UI primitives (`ui/`), layouts (`layout/`), and domain views.

---

## Coding Conventions

- Keep UI wording **business-agnostic** (gyms, coaching classes, libraries, studios, academies) — avoid gym-only copy in shared components.
- Keep **exactly 5 main sidebar menus** in `src/components/layout/super-admin-sidebar.tsx` and `src/components/layout/business-sidebar.tsx`.
- Reuse existing UI primitives (`PageHeader`, `StatCard`, `Table` with `embedded` inside cards, `Tabs`, `Dialog`, `EmptyState`, `PaginationBar`, `MotionFadeIn`, `AnimatedNumber`) instead of duplicating styles.
- Lazy-load heavy client libraries (`canvas-confetti`, `papaparse`, `leaflet`, import/export dialogs) with dynamic imports so they stay out of initial page bundles.
- Always honor `prefers-reduced-motion` for animations.

---

## Database & ORM Rules

- All schema changes belong in `prisma/schema.prisma` with additive SQL migrations in `prisma/migrations/`. Never run destructive migrations against production data.
- Keep Prisma queries scoped to `businessId` on every tenant table (`members`, `memberships`, `member_payments`, `leads`, `member_attendance`, etc.).
- Use Prisma parameterized queries. Any `SELECT ... FOR UPDATE` row locks (`src/lib/mysql-business-server.ts`, `src/lib/mysql-leads-server.ts`) must use bound `?` parameters only.
- Validate schema changes with `npx prisma validate` (using a placeholder `DATABASE_URL` if no local DB is running) and regenerate the client with `npx prisma generate`.

---

## Authentication, Authorisation & Multi-Tenant Security

- **Server-side enforcement is mandatory:** Never rely on hiding UI menus alone.
- **Page guards:** `src/proxy.ts` enforces session and role redirects for `/business/:path*`, `/super-admin/:path*`, and `/account-status`. `src/app/super-admin/layout.tsx` and `src/app/business/layout.tsx` also enforce `requireRole(...)`.
- **API guards:**
  - Every `/api/admin/**` handler MUST call `requireApiRole("super_admin")`.
  - Every `/api/business/**` handler MUST call `requireApiRole("business_admin")` and scope every read/write to `auth.context.businessId` (never trust a `businessId` from the request body or query).
  - Every mutating handler (`POST`, `PATCH`, `PUT`, `DELETE`) MUST call `verifySameOriginRequest(request)` from `src/lib/security.ts`.
- **Feature permissions:** Enforce Super Admin feature flags on the server (e.g., `leads_management_enabled`, `public_enquiry_feature_enabled`, `attendance_enabled`, `qr_attendance_enabled`, `membership_pause_enabled`, `grace_period_enabled`).
- **Secrets & logs:** Never commit `.env*` files or log tokens/passwords. Use `logAndBuildSafeError` in `src/lib/security.ts` to redact secrets and emit `WK-ERR-*` IDs.

---

## Financial Logic Precautions

- **Strict SaaS vs. Member payment separation:** Platform fees (`saas_payments`) and member fees (`member_payments`) must never be mixed in queries, dashboards, receipts, or exports.
- **Authoritative balance calculation:** Reuse `getMemberAuthoritativeFinancialTotals` and `calculateRenewalBalanceSummary` in `src/lib/member-financials.ts` (and `src/components/members/renewal-balance-summary.tsx`) so Member Profile, Renewals & Payments, and Renew modals always show identical dues.
- **Non-destructive history:** Renewals and pauses create new records; never overwrite or delete historical memberships or payments.
- **Concurrency:** Payment, renewal, and capacity-checked member creation operations use `FOR UPDATE` locks inside `prisma.$transaction` (`src/lib/mysql-business-server.ts`).

---

## Testing Requirements & Areas Needing Special Care

- Run `npx tsc --noEmit`, `npm run lint`, and targeted `npx vitest run --no-file-parallelism <file>` after changes (use `--no-file-parallelism` on Windows if CPU contention causes worker timeouts).
- Never run tests or seed scripts against a production database. `scripts/seed-perf-test.ts` requires `MEMSUBS_ALLOW_PERF_SEED=1` and a database name containing `test`.
- **High-risk areas requiring extra care:**
  - `src/proxy.ts`, `src/lib/supabase/auth.ts`, and `src/lib/mysql-auth-server.ts` (session cookies, expiry, role redirects).
  - `src/lib/mysql-business-server.ts` and `src/lib/member-financials.ts` (partial payments, renewals, balance allocation).
  - `src/app/api/admin/businesses/[id]/members/route.ts` (DPDP permanent erasure and photo file cleanup).
  - `src/lib/attendance-gps.ts` and `src/lib/mysql-attendance-server.ts` (100 m radius / 100 m GPS accuracy enforcement).
  - `src/lib/public-enquiry-server.ts` and `src/lib/mysql-leads-server.ts` (public rate limits and Super Admin permission gating).
