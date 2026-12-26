# MemSubs — Membership & Renewal Manager (SaaS)

MemSubs is a multi-tenant membership, renewal, payment, lead, and attendance management SaaS built for small membership-based businesses — including gyms, fitness studios, coaching classes, libraries, and academies.

---

## What MemSubs Does

- **Multi-Tenant Business Administration:** Each business operates in an isolated workspace with its own members, membership plans, renewals, payment ledger, leads, public enquiry form, WhatsApp templates, branding, and attendance records.
- **Super Admin Platform Console:** Platform administrators manage tenant businesses, SaaS subscription plans, platform billing/invoices, renewals, member capacity limits, and per-business feature permissions.
- **Strict Financial Isolation:** Platform subscription payments (`saas_payments`) and tenant member payments (`member_payments`) are stored in separate tables and managed through separate portals and APIs.
- **Zero-Cost Operational Tools:** Client-side UPI QR generation (`qrcode`), click-to-chat WhatsApp reminders (`wa.me`), CSV/Excel import & export (`papaparse`, `exceljs`), and OpenStreetMap location picking (`leaflet`).
- **Non-Destructive History:** Renewals, pauses, and soft archives preserve prior membership periods, payment transactions, and audit logs.

---

## Technology Stack

Verified from `package.json`, `prisma/schema.prisma`, and `next.config.ts`:

- **Framework:** Next.js `16.4.6` (App Router, Turbopack, `cacheComponents: true`)
- **UI Library:** React `19.3.0`, Tailwind CSS v4 (`@tailwindcss/turbopack`), Lucide React (`lucide-react`), `motion` (`motion/react`), `sonner`, `canvas-confetti`
- **Language:** TypeScript `^5` (strict mode)
- **Database & ORM:** MySQL (`8.0+` / MariaDB `10.6+`) with Prisma ORM `^6.19.3` (`26` models in `prisma/schema.prisma`)
- **Authentication:** Application-managed auth (`scrypt` salted password hashing, revocable MySQL `sessions`, `HttpOnly` cookies, HMAC-signed dev fallback when `DATABASE_URL` is absent)
- **Integrations:** `qrcode`, `papaparse`, `exceljs`, `leaflet` / `react-leaflet`
- **Testing:** Vitest `^4.1.12`

---

## Roles & Main Modules

Both portals strictly maintain **5 main sidebar menus**:

### Super Admin (`/super-admin`)
1. **Dashboard** (`/super-admin`) — Platform KPIs, SaaS revenue summary, subscription status, and quick SaaS payment logging (`src/app/super-admin/page.tsx`).
2. **Businesses** (`/super-admin/businesses`) — Create, view, edit, suspend, archive/restore businesses, reset Business Admin passwords, control per-business feature flags, and DPDP member erasure (`src/app/super-admin/businesses/`).
3. **Payments** (`/super-admin/payments`) — Platform SaaS subscription invoices, status updates, receipts, and exports (`src/app/super-admin/payments/page.tsx`).
4. **Renewals** (`/super-admin/renewals`) — Upcoming/expired SaaS subscriptions, plan renewals, and history (`src/app/super-admin/renewals/page.tsx`).
5. **Settings** (`/super-admin/settings`) — SaaS subscription plans, platform defaults, global feature toggles, and audit logs (`src/app/super-admin/settings/page.tsx`).

### Business Admin (`/business`)
1. **Dashboard** (`/business`) — Time-of-day greeting, member/renewal/dues/collection KPIs, quick actions, attendance summary, and onboarding checklist (`src/app/business/page.tsx`).
2. **Members** (`/business/members`) — Member directory, add/edit member, member profile, pause/resume, archive/restore, manual check-in, and CSV/Excel import/export (`src/app/business/members/`).
3. **Leads** (`/business/leads`) — Walk-in and public enquiry leads pipeline, follow-ups, WhatsApp outreach, and lead-to-member conversion (`src/app/business/leads/page.tsx`). Hidden when disabled by Super Admin.
4. **Renewals & Payments** (`/business/renewals-payments`) — Expiring/expired renewals, pending balance collection, partial payments, UPI QR, receipts, and transaction ledger (`src/app/business/renewals-payments/page.tsx`).
5. **Settings** (`/business/settings`) — Business profile, UPI & branding, feature settings, membership plans, WhatsApp templates, public enquiry form settings, import/export history, and activity logs (`src/app/business/settings/page.tsx`).

Additional pages: Reports (`/business/reports`), Public QR Attendance (`/a/[qr-token]`), Public Enquiry Form (`/e/[business-slug]`), Auth (`/login`, `/forgot-password`, `/reset-password`, `/account-status`), Legal & Support (`/privacy`, `/terms`, `/contact`).

---

## Project Structure

```text
├── prisma/
│   ├── schema.prisma                         # 26 MySQL models & composite indexes
│   ├── seed.ts                               # Initial SaaS plans, platform settings & Super Admin bootstrap
│   └── migrations/                           # SQL migrations (init, public enquiry flag, perf indexes)
├── scripts/
│   ├── migrate-supabase-to-mysql.ts          # Legacy PostgreSQL/Supabase JSON -> MySQL migration CLI
│   └── seed-perf-test.ts                     # Safety-gated 5,000-member test database seeder
├── src/
│   ├── proxy.ts                              # Request-level session & role redirect guard
│   ├── app/                                  # App Router pages (26) & API routes (51)
│   ├── components/                           # Reusable UI, layout, branding, member, import/export & settings components
│   ├── lib/                                  # Prisma client, MySQL server modules, auth, security, financials, GPS & utils
│   └── types/                                # Strict TypeScript domain models
├── tests/                                    # 23 Vitest automated test suites
└── docs/                                     # Architecture, flows, deployment, backup, testing & changelog docs
```

---

## Prerequisites

- **Node.js:** `20+` (**To confirm** exact target host runtime; `@types/node: ^20` is configured in `package.json`)
- **npm:** `10+`
- **Database:** MySQL `8.0+` or MariaDB `10.6+` (for production and live DB testing)

---

## Installation & Setup

### 1. Install Dependencies
```bash
npm install
```
*(Runs `prisma generate` automatically via `postinstall` in `package.json`.)*

### 2. Configure Environment Variables
Copy `.env.example` to `.env.local` (for local development) or configure environment variables on your server. Never commit real `.env*` files.

See [.env.example](.env.example) for all verified environment variables.

### 3. Database Setup (MySQL)
```bash
npx prisma generate
npx prisma migrate deploy
npx tsx prisma/seed.ts
```

---

## Verified Commands (`package.json`)

| Command | Purpose |
|---|---|
| `npm run dev` | Start Next.js development server (`next dev`) on `http://localhost:3000` |
| `npm run build` | Compile production bundle and run TypeScript check (`next build`) |
| `npm run start` | Start production Next.js server (`next start`) |
| `npm run lint` | Run ESLint (`eslint`) |
| `npm test` | Run all Vitest suites (`vitest run`) |
| `npx tsc --noEmit` | Run strict TypeScript type-checking without emitting files |
| `npx prisma validate` | Validate `prisma/schema.prisma` syntax (requires `DATABASE_URL` env var) |
| `npx prisma generate` | Regenerate Prisma Client into `node_modules/@prisma/client` |

---

## Documentation Index

- [AGENTS.md](AGENTS.md) — Engineering guidelines, security rules, and documentation maintenance policy for developers and AI agents
- [.env.example](.env.example) — Verified environment variables with safe placeholders
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — System, frontend, backend, database, multi-tenant, and feature-permission architecture
- [docs/FLOWS.md](docs/FLOWS.md) — Verified Mermaid diagrams for core user and system workflows
- [docs/DEPLOY.md](docs/DEPLOY.md) — Runtime requirements, build steps, deployment checklist, and hosting considerations
- [docs/BACKUP.md](docs/BACKUP.md) — Database, uploads, source code, and environment backup & restoration procedures
- [docs/TESTING.md](docs/TESTING.md) — Vitest setup, test suites, commands, and coverage gaps
- [docs/CHANGELOG.md](docs/CHANGELOG.md) — Documentation and release change history
