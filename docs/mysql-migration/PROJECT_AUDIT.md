# MemSubs — Complete Project Audit (`PROJECT_AUDIT.md`)

> **Phase:** Phase 1 Read-Only Application Audit (No application source, config, or schema files were modified during this audit.)  
> **Project:** MemSubs — Membership & Renewal Manager SaaS  
> **Repository Root:** `c:\Users\HP EliteBook\Desktop\wow`

---

## 1. Technology Stack & Configuration

### Dependencies (`package.json`)
| Category | Package / Version | Actual Role in MemSubs |
|---|---|---|
| Framework | `next` (`16.4.6`, Turbopack), `react` (`19.3.0`), `react-dom` (`19.3.0`) | App Router SSR/PPR pages, 44 API Route Handlers, `src/proxy.ts` request guard |
| Language & Tooling | `typescript` (`^5`), `eslint` (`^9`), `eslint-config-next` (`16.4.6`), `vitest` (`^4.1.12`) | Strict TypeScript checking (`strict: true`), ESLint Flat Config, 13 Vitest suites (60 tests) |
| Styling & UI | `tailwindcss` (`4.3.3`), `@tailwindcss/turbopack` (`4.3.3`), `class-variance-authority` (`^0.7.1`), `clsx` (`^2.1.1`), `tailwind-merge` (`^3.7.0`), `lucide-react` (`^1.72.0`) | Custom UI primitives (`button`, `card`, `dialog`, `input`, `table`, `tabs`, `badge`, `analytics-charts`) |
| Database & Auth *(Current)* | `@supabase/supabase-js` (`^2.119.0`), `@supabase/ssr` (`^0.12.7`) | PostgreSQL queries via `service_role` admin client (`src/lib/supabase/admin.ts`), SSR/browser Supabase Auth (`server.ts`, `client.ts`) |
| Document Processing | `exceljs` (`^4.4.0`), `papaparse` (`^5.7.0`) | Server `.xlsx` & `.csv` imports/exports (`import-server.ts`, `export-server.ts`), client CSV backups (`business/settings`) |
| Maps & QR Codes | `leaflet` (`^1.9.4`), `react-leaflet` (`^5.0.0`), `qrcode` (`^1.5.4`) | Client-side QR rendering (`qr-code.tsx`, `qr-attendance-poster-card.tsx`), OpenStreetMap gym location picker (`attendance-location-picker.tsx`) |

### Next.js & Build Configuration (`next.config.ts`, `tsconfig.json`, `vitest.config.ts`)
- **`next.config.ts`:**
  - `poweredByHeader: false`, `cacheComponents: true`, `partialPrefetching: true`, custom `@tailwindcss/turbopack` rule.
  - Security headers on `/(.*)` including `Content-Security-Policy` (`connect-src` currently references `NEXT_PUBLIC_SUPABASE_URL` & `wss://*.supabase.co`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy` (`geolocation=(self)`), `Strict-Transport-Security` (production).
  - `Cache-Control: private, no-store, max-age=0` headers on `/api/admin/:path*`, `/api/business/:path*`, `/api/auth/:path*`.
- **`tsconfig.json`:** `strict: true`, `noEmit: true`, `@/* -> ./src/*`.
- **`vitest.config.ts`:** `environment: "node"`, `fileParallelism: false`, includes `tests/**/*.test.ts`.

---

## 2. Application Architecture & Directory Structure

```text
src/
├── proxy.ts                      # Next.js 16 request proxy guarding /business/*, /super-admin/*, /account-status
├── types/index.ts                # Shared TypeScript interfaces for Businesses, Members, Memberships, Payments, Leads, Attendance, Imports, Exports, Notifications
├── app/
│   ├── page.tsx                  # Root entry redirect/landing
│   ├── login/page.tsx            # Sign-in page (passes server-evaluated isDevAuthEnabled flag to LoginForm)
│   ├── forgot-password/          # Supabase browser resetPasswordForEmail UI
│   ├── reset-password/           # Supabase browser updateUser password UI
│   ├── auth/callback/route.ts    # Supabase PKCE code / OTP token_hash callback
│   ├── account-status/page.tsx   # Suspended / archived / expired / not_started lockout view
│   ├── a/[qr-token]/             # Public QR + strict GPS member self check-in
│   ├── e/[business-slug]/        # Public business lead/enquiry submission page
│   ├── super-admin/              # 8 pages under Super Admin portal (5 main sidebar items)
│   ├── business/                 # 8 pages under Business Admin portal (5 main sidebar items)
│   └── api/                      # 44 API route handlers: auth (4), admin (12), business (25), notifications (1), public (2)
├── components/                   # 39 reusable UI & domain components (auth, business, exports, imports, layout, members, reports, settings, super-admin, ui)
└── lib/
    ├── supabase/                 # auth.ts (getAuthContext, requireRole, requireApiRole, requireAnyApiRole), admin.ts, server.ts, client.ts
    ├── *-server.ts               # Domain server engines (admin, attendance, business-branding, business-features, export, import, member-capacity, membership-pause, notifications, public-enquiry)
    ├── data-store.ts             # Browser localStorage store + demo seeds (key: membership_renewal_saas_store_v1)
    ├── use-store.ts              # React hook bridging API/Supabase member snapshots & mutations with DataStore localStorage state
    ├── use-attendance.ts         # API-only React hook for attendance records & audit logs
    ├── security.ts               # CSRF (verifySameOriginRequest), bounded JSON parser, rate-limit HMAC hashing, image URL validation, error sanitization
    ├── dev-auth.ts               # HMAC-SHA256 fallback cookie + dev/demo account gates (isDevAuthEnabled)
    └── auth-username.ts          # Username normalization, W+<10-digit mobile> generation, @auth.memsubs.local internal mapping
```

---

## 3. Portals & Navigation Rules (Verified)

Both portals strictly enforce **5 main sidebar navigation items** (desktop sidebars + mobile drawer in `src/components/layout/platform-header.tsx`):

- **Super Admin Sidebar (`src/components/layout/super-admin-sidebar.tsx`):**
  1. `Dashboard` (`/super-admin`)
  2. `Businesses` (`/super-admin/businesses`)
  3. `Payments` (`/super-admin/payments`)
  4. `Renewals` (`/super-admin/renewals`)
  5. `Settings` (`/super-admin/settings`)
  *(Detail/edit/onboarding routes `/super-admin/businesses/new`, `/super-admin/businesses/[id]`, `/super-admin/businesses/[id]/edit` live under `Businesses`.)*

- **Business Admin Sidebar (`src/components/layout/business-sidebar.tsx`):**
  1. `Dashboard` (`/business`)
  2. `Members` (`/business/members`)
  3. `Leads` (`/business/leads` — hidden if `leads_management_enabled === false`)
  4. `Renewals & Payments` (`/business/renewals-payments`)
  5. `Settings` (`/business/settings`)
  *(Dedicated sub-routes `/business/members/new`, `/business/members/[id]`, and `/business/reports` open via in-page links without adding extra sidebar items.)*

- **Shared Header (`src/components/layout/platform-header.tsx`):**
  - Renders `<NotificationBell />` (`NotificationHistoryDialog`) and `Sign out` cleanly for both portals without touching the 5-item sidebars.

---

## 4. Database Communication & Hybrid Persistence Patterns

1. **Pure API + Supabase (with `.memsubs-local-data/*.json` dev fallback):**
   - Super Admin portal (`/api/admin/**` + `admin-server.ts`, `export-server.ts`)
   - Notifications (`/api/notifications` + `notifications-server.ts`)
   - Attendance & GPS verification (`/api/business/attendance/**`, `/api/public/attendance/qr-checkin` + `attendance-server.ts`)
   - Public Enquiry & Public Leads (`/api/business/public-enquiry/**`, `/api/public/enquiries` + `public-enquiry-server.ts`)
   - Bulk Imports & Exports (`/api/business/imports/**`, `/api/business/exports/**`, `/api/business/reports/query`)
   - Business Profile, Location Coordinates, Branding & QR Token (`/api/business/profile`)
2. **Synchronized DB Snapshot + `DataStore` (`use-store.ts`):**
   - Member CRUD (`members/route.ts`, `members/[id]/route.ts`), Archive/Restore (`archive/route.ts`, `restore/route.ts`), Renewals/Plan Changes/Payments/Follow-ups (`operations/route.ts`), Membership Pause/Resume (`pause/route.ts`), Member Photos (`photo/route.ts`), and Lead Conversion (`convert/route.ts`).
   - In Supabase mode (`mode === "database"`), `GET /api/business/members` pulls up to 10,000 rows per entity into `DataStore` for reactive client UI; mutations hit `/api/business/*` first, then refresh the snapshot. When Supabase is unconfigured (`mode === "local"`), state remains in browser `localStorage`.
3. **`localStorage`-Only Gaps Discovered (`FEATURE_STATUS.md`):**
   - Business Membership Plans CRUD (`addMembershipPlan`, `updateMembershipPlan` in `business/settings`), Business WhatsApp Templates (`updateTemplate` in `business/settings`), Manual Leads (`addLead`, non-public `updateLead`/`updateLeadStatus`), and client-side Settings CSV Backups currently write/read only `DataStore` (`localStorage`) without API persistence.

---

## 5. Free-Tier Integrations Preserved

- **UPI QR Display:** Static business `upi_qr_url` image display & client-side `upi://pay?...` deep links (`src/lib/utils.ts`).
- **Attendance QR Generation:** Client-side canvas & DataURL generation using `qrcode` (`qr-code.tsx`, `qr-attendance-poster-card.tsx`).
- **WhatsApp Reminders:** Zero-cost `https://wa.me/...` click-to-chat deep links (`buildWhatsAppLink`).
- **Map & Geocoding:** OpenStreetMap tiles via `leaflet`/`react-leaflet` + rate-limited Nominatim proxy (`/api/business/geocode`).
- **Spreadsheet I/O:** Server-side `exceljs` + `papaparse` and client-side `papaparse` CSV downloads.
