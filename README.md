# Membership & Renewal Manager (SaaS)

> A modern, simple, purpose-built multi-tenant SaaS application designed for local small businesses (gyms, tuition classes, reading rooms, yoga centres, dance academies, sports academies) to manage customers, memberships, payments, renewals, and follow-ups.

---

## 🚀 Key Highlights & Architectural Principles

- **Strict UI Structure (Zero Cognitive Overload)**:
  - **Super Admin**: Exactly 5 main sidebar menus (`Dashboard`, `Businesses`, `Payments`, `Renewals`, `Settings`).
  - **Business Admin**: Exactly 5 main sidebar menus (`Dashboard`, `Members`, `Leads`, `Renewals & Payments`, `Settings`).
  - All secondary capabilities (activity logs, imports/exports, payment recording) are organized inside contextual tabs and slide-over drawers.
- **Absolute Payment Isolation**:
  - **SaaS Platform Subscriptions**: Invoices and fees paid by business owners to the Super Admin.
  - **Member Business Payments**: Membership fees paid by customers to individual businesses.
  - Distinct schemas, tables, and interfaces.
- **Zero-Cost & Free-Tier First**:
  - **Client-Side Dynamic UPI QR**: Instant high-resolution QR rendering using standard `upi://pay` protocol (no merchant gateway fees).
  - **WhatsApp Click-to-Chat**: Direct `wa.me` links with customizable parameter tokens (no paid BSP/Meta API costs).
  - **Client-Side CSV/Excel Import & Export**: Fast PapaParse integration with zero server compute costs.
  - Compatible with Supabase Free Tier + Vercel Hobby Free Tier.
- **Non-Destructive History**:
  - Membership renewals preserve all past records and transactions while spawning a new active period.

---

## 🛠 Technology Stack

- **Framework**: Next.js 16 (App Router) with Turbopack
- **Language**: TypeScript (Strict mode)
- **Styling**: Tailwind CSS v4 & custom accessible shadcn-style components
- **Database**: Supabase PostgreSQL with Row Level Security (RLS)
- **Authentication**: Supabase Auth (JWT + Role-based access)
- **Zero-Cost Integrations**: Dynamic UPI QR (`qrcode`), WhatsApp Web (`wa.me`), Client-side CSV (`papaparse`)
- **Icons**: Lucide React

---

## 📂 Project Structure

```
├── supabase/
│   └── migrations/
│       └── 20261111000000_init_schema.sql  # Complete PostgreSQL schema with RLS & indexes
├── src/
│   ├── app/
│   │   ├── page.tsx                        # Public landing page & dual portal launcher
│   │   ├── business/                       # Business Admin Portal (Exactly 5 Menus)
│   │   │   ├── layout.tsx
│   │   │   ├── page.tsx                    # 1. Dashboard
│   │   │   ├── members/page.tsx            # 2. Members (Tabs, Import/Export, History)
│   │   │   ├── leads/page.tsx              # 3. Leads (Pipeline, 1-Click Convert, WhatsApp)
│   │   │   ├── renewals-payments/page.tsx  # 4. Renewals & Payments (UPI QR Terminal, Ledger)
│   │   │   └── settings/page.tsx           # 5. Settings (Profile, Plans, Templates, Audit Logs)
│   │   └── super-admin/                    # Super Admin Portal (Exactly 5 Menus)
│   │       ├── layout.tsx
│   │       ├── page.tsx                    # 1. Dashboard (MRR, Health Metrics)
│   │       ├── businesses/page.tsx         # 2. Businesses (Tenant Registry & Status)
│   │       ├── payments/page.tsx           # 3. Payments (SaaS Subscription Fees Only)
│   │       ├── renewals/page.tsx           # 4. Renewals (Business SaaS License Expiries)
│   │       └── settings/page.tsx           # 5. Settings (SaaS Tiers, Global Logs)
│   ├── components/
│   │   ├── layout/
│   │   │   ├── platform-header.tsx         # Header with quick business & role switchers
│   │   │   ├── business-sidebar.tsx        # Business sidebar (5 menus only)
│   │   │   └── super-admin-sidebar.tsx     # Super Admin sidebar (5 menus only)
│   │   └── ui/                             # Sleek accessible UI components
│   │       ├── button.tsx
│   │       ├── card.tsx
│   │       ├── badge.tsx
│   │       ├── dialog.tsx
│   │       ├── input.tsx
│   │       ├── tabs.tsx
│   │       ├── table.tsx
│   │       └── qr-code.tsx                 # Client canvas dynamic QR generator
│   ├── lib/
│   │   ├── data-store.ts                   # Resilient interactive state engine & seed data
│   │   ├── use-store.ts                    # Real-time reactive React hook
│   │   ├── utils.ts                        # Currency, date, WhatsApp, and UPI link utilities
│   │   └── supabase/client.ts              # Supabase browser client wrapper
│   └── types/
│       └── index.ts                        # Strict TypeScript models & business rules
└── .env.example                            # Supabase and optional gateway environment keys
```

---

## 🏃 Quick Start Guide

### 1. Install Dependencies
```bash
npm install
```

### 2. Run the Development Server
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) in your browser.

### 3. Build for Production
```bash
npm run build
npm run start
```

---

## 🗄 Supabase Setup & Free-Tier Database Deployment

1. Create a free project at [supabase.com](https://supabase.com).
2. Go to the **SQL Editor** in your Supabase project dashboard.
3. Open `supabase/migrations/20261111000000_init_schema.sql` from this repository, paste its contents, and click **Run**.
4. Retrieve your `Project URL` and `anon public` key from **Project Settings > API**.
5. Create `.env.local` in your project root:
   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key-here
   ```

---

## 📱 Zero-Cost Feature Mechanics

1. **Dynamic Client-Side UPI QR**:
   - Generates string: `upi://pay?pa={upi_id}&pn={business_name}&am={amount}&cu=INR`
   - Rendered straight onto an HTML5 canvas inside the client browser. No merchant transaction fees or API charges.
2. **WhatsApp Direct Follow-ups**:
   - Deep-linked via `https://wa.me/{phone}?text={encoded_message}`.
   - Front-desk staff can send pre-filled renewal reminders and receipts directly via WhatsApp Web or native WhatsApp mobile app with 1 click. Zero BSP API cost.
3. **In-Browser CSV Export & Import**:
   - Uses `papaparse` to parse and format spreadsheets entirely inside the browser. Zero server memory consumption.

---

## 📄 License
MIT. Free for commercial deployment.
