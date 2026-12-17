# MemSubs — Membership & Renewal Manager (SaaS)

> A lightweight, multi-tenant SaaS application designed for small membership-based businesses (gyms, fitness studios, coaching classes, libraries, academies) to manage members, memberships, renewals, payments, leads, and GPS-verified QR attendance.

---

## Key Highlights & Architectural Principles

- **Strict UI Structure (Zero Cognitive Overload)**:
  - **Super Admin**: Exactly 5 main sidebar menus (`Dashboard`, `Businesses`, `Payments`, `Renewals`, `Settings`).
  - **Business Admin**: Exactly 5 main sidebar menus (`Dashboard`, `Members`, `Leads`, `Renewals & Payments`, `Settings`).
- **Absolute Payment Isolation**:
  - **SaaS Platform Subscriptions (`saas_payments`)**: Invoices and fees paid by business owners to the Super Admin.
  - **Member Business Payments (`member_payments`)**: Membership fees paid by customers to individual businesses.
- **Zero-Cost & Free-Tier First**:
  - **Client-Side UPI QR**: Static business UPI QR and `upi://pay` links without merchant gateway fees.
  - **WhatsApp Click-to-Chat**: Direct `wa.me` links with customizable templates (no paid BSP/Meta API costs).
  - **CSV/Excel Import & Export**: PapaParse + ExcelJS with idempotent import history.
- **Non-Destructive History**:
  - Membership renewals and pauses preserve all past membership periods and payment transactions.

---

## Technology Stack

- **Framework**: Next.js 16 (App Router) with Turbopack
- **Language**: TypeScript (Strict mode)
- **Styling**: Tailwind CSS v4 & custom accessible UI components
- **Database**: MySQL (`8.0+` / MariaDB `10.6+`) with **Prisma ORM (`^6.19.3`)**
- **Authentication**: Application-managed authentication (`scrypt` password hashing, server-side revocable MySQL `sessions`, `HttpOnly` cookies, role & tenant isolation)
- **Zero-Cost Integrations**: UPI QR (`qrcode`), WhatsApp Web (`wa.me`), CSV/Excel (`papaparse`, `exceljs`), OpenStreetMap (`leaflet`)
- **Icons**: Lucide React

---

## Project Structure

```
├── prisma/
│   ├── schema.prisma                         # Complete 26-model MySQL schema
│   ├── seed.ts                               # Initial SaaS plans, platform settings & Super Admin bootstrap
│   └── migrations/
│       └── 20261212000000_init_mysql/        # Baseline MySQL SQL migration
├── scripts/
│   └── migrate-supabase-to-mysql.ts          # Idempotent PostgreSQL/Supabase JSON -> MySQL migration & verify CLI
├── docs/
│   ├── mysql-migration/                      # Architecture audits & HOSTING_AND_DEPLOYMENT.md
│   └── qa/                                   # QA, Security, Database, Bug Fix & Production Readiness reports
├── src/
│   ├── app/
│   │   ├── business/                         # Business Admin Portal (5 main menus)
│   │   ├── super-admin/                      # Super Admin Portal (5 main menus)
│   │   ├── a/[qr-token]/                     # Public Member QR Attendance Check-In (100m GPS / 30m accuracy)
│   │   ├── e/[business-slug]/                # Branded Public Enquiry Form
│   │   └── api/                              # Authenticated & rate-limited App Router API routes
│   ├── components/                           # Reusable UI, layout, branding, attendance & settings components
│   ├── lib/                                  # Prisma client, MySQL server modules, auth, capacity, GPS & utils
│   └── types/                                # Strict TypeScript domain models
└── .env.example                              # MySQL, session secret, upload dir & seed env template
```

---

## Quick Start Guide

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env` (or `.env.local`) and set your MySQL `DATABASE_URL` and secrets:

```env
NEXT_PUBLIC_APP_URL=http://localhost:3000
DATABASE_URL=mysql://DB_USER:DB_PASSWORD@127.0.0.1:3306/memsubs_prod
MEMSUBS_SESSION_SECRET=<64-char-random-hex>
MEMSUBS_RATE_LIMIT_SALT=<64-char-random-hex>
MEMSUBS_UPLOAD_DIR=/var/www/memsubs/uploads
MEMSUBS_ENABLE_DEMO_AUTH=false

# Used once by `npx tsx prisma/seed.ts` to create the initial Super Admin
MEMSUBS_BOOTSTRAP_ADMIN_USERNAME=admin
MEMSUBS_BOOTSTRAP_ADMIN_PASSWORD=YourStrongPassword!2026
```

### 3. Setup MySQL Database & Seed Super Admin
```bash
npx prisma generate
npx prisma migrate deploy
npx tsx prisma/seed.ts
```

### 4. Run Locally or Build for Production
```bash
# Development
npm run dev

# Production
npm run build
npm run start
```

Open [http://localhost:3000/login](http://localhost:3000/login) to sign in.

For full VPS / Node.js hosting, PostgreSQL-to-MySQL data migration, and daily `mysqldump` backup instructions, see [docs/mysql-migration/HOSTING_AND_DEPLOYMENT.md](docs/mysql-migration/HOSTING_AND_DEPLOYMENT.md).

---

## License
MIT. Free for commercial deployment.
