# MemSubs Architecture

This document describes the verified architecture of the MemSubs application based on the current codebase.

---

## 1. High-Level System Architecture

MemSubs is a monolithic Next.js 16 (App Router) full-stack SaaS application backed by MySQL via Prisma ORM (`prisma/schema.prisma`, `src/lib/db.ts`).

```mermaid
flowchart TD
    Browser["Web Browser (Desktop / Mobile)"]
    Proxy["Request Proxy Guard (src/proxy.ts)"]
    Pages["Next.js App Router Pages (src/app/)"]
    APIs["API Route Handlers (src/app/api/)"]
    Services["Server Domain Modules (src/lib/mysql-*-server.ts)"]
    Prisma["Prisma ORM Client (src/lib/db.ts)"]
    MySQL[("MySQL Database (26 Tables)")]
    Uploads["Private File Storage (MEMSUBS_UPLOAD_DIR)"]

    Browser --> Proxy
    Proxy --> Pages
    Browser --> APIs
    Pages --> Services
    APIs --> Services
    Services --> Prisma
    Prisma --> MySQL
    Services --> Uploads
```

- **Server Actions (`"use server"`):** Not present. All client mutations call App Router API routes under `src/app/api/`.
- **Local Dev Fallback:** When `DATABASE_URL` is absent in non-production environments, server modules fall back to local JSON storage under `.memsubs-local-data/` (`src/lib/security.ts` `allowLocalFallback()`). Production fails closed if `DATABASE_URL` or `MEMSUBS_SESSION_SECRET` is missing.

---

## 2. Frontend Architecture

- **Framework & Styling:** Next.js `16.4.6`, React `19.3.0`, Tailwind CSS v4 (`src/app/globals.css`), `lucide-react` icons, `motion/react` animations (`src/components/ui/motion-primitives.tsx`), `sonner` toasts (`src/app/layout.tsx`), and lazy-loaded `canvas-confetti` (`src/lib/celebrate.ts`).
- **Portal Layouts:**
  - `src/app/super-admin/layout.tsx` — Server-side `requireRole("super_admin")`, renders collapsible `SuperAdminSidebar` (`src/components/layout/super-admin-sidebar.tsx`, 5 menus) and `PlatformHeader`.
  - `src/app/business/layout.tsx` — Server-side `requireRole("business_admin")`, wraps children in `BusinessScopeProvider` (`src/lib/business-scope.tsx`) and `BusinessThemeScope` (`src/components/business/business-theme-scope.tsx`), renders collapsible `BusinessSidebar` (`src/components/layout/business-sidebar.tsx`, 5 menus) and `PlatformHeader`.
- **Client State:** Business Admin pages share client state via `src/lib/use-store.ts` (`useDataStore`), hydrated from `/api/business/members` and scoped to the signed-in business.
- **Bundle Optimizations:** Heavy dialogs (`DataImportWizard`, `ExportDialog`, `ReportsCenterDialog`) are dynamically loaded with `next/dynamic({ ssr: false })`; `leaflet` CSS is scoped to `src/components/business/attendance-location-picker.tsx`; `canvas-confetti` and `papaparse` are imported lazily on action.
- **Error & Loading Boundaries:** Root (`src/app/error.tsx`, `src/app/global-error.tsx`, `src/app/not-found.tsx`, `src/app/loading.tsx`) and portal-level (`src/app/business/{error,loading}.tsx`, `src/app/super-admin/{error,loading}.tsx`). Client errors report redacted metadata to `POST /api/client-errors` via `src/lib/error-logger.ts`.

---

## 3. Backend & API Architecture

All `51` API route handlers reside under `src/app/api/` and follow a consistent defense-in-depth pattern:

1. **CSRF / Origin check:** Every `POST`, `PATCH`, `PUT`, and `DELETE` handler calls `verifySameOriginRequest(request)` (`src/lib/security.ts`).
2. **Authentication & RBAC:**
   - `/api/admin/**` (`13` route files) → `requireApiRole("super_admin")` (`src/lib/supabase/auth.ts`).
   - `/api/business/**` (`27` route files) → `requireApiRole("business_admin")` + active/non-archived/non-expired business check.
   - `/api/notifications` → `requireAnyApiRole(["super_admin", "business_admin"])` scoped strictly to server session role and `businessId`.
   - `/api/public/**` (`2` route files) → Unauthenticated, rate-limited, honeypot-protected, and gated by business status and Super Admin feature flags.
3. **Payload & Error Safety:** `readJsonBodyWithLimit` enforces byte caps; `logAndBuildSafeError` redacts Bearer/JWT secrets and returns `WK-ERR-*` IDs; `noStoreJson` sets `Cache-Control: private, no-store, max-age=0`.
4. **Domain Server Modules (`src/lib/`):**
   - `mysql-auth-server.ts` — `scrypt` hashing, login, revocable sessions, password change/reset.
   - `mysql-admin-server.ts` & `admin-server.ts` — Business lifecycle, SaaS plans, SaaS payments, SaaS renewals, platform settings.
   - `mysql-business-server.ts` — Member CRUD, renewals, partial payments, pause/resume, archive/restore, plans, templates.
   - `mysql-attendance-server.ts` & `attendance-gps.ts` — Manual & GPS-verified QR check-in (100 m radius, 100 m accuracy).
   - `mysql-leads-server.ts` & `public-enquiry-server.ts` — Public enquiry form, leads CRUD, lead-to-member conversion.
   - `mysql-import-server.ts`, `import-engine.ts`, `export-server.ts` — CSV/Excel parsing, validation, idempotent commits, and formula-sanitized exports.
   - `member-financials.ts` — Authoritative multi-term balance and renewal calculations.

---

## 4. Authentication & Multi-Tenant Architecture

- **Primary Auth (MySQL):** `POST /api/auth/login` (`src/app/api/auth/login/route.ts`) verifies credentials with `scrypt` + `timingSafeEqual` (plus dummy hash verification for unknown accounts), creates a SHA-256 hashed session token row in `sessions`, and sets `HttpOnly`, `SameSite=Lax`, `Secure` (in production) cookie `memsubs_session` (`src/lib/mysql-auth-server.ts`).
- **Request Guard:** `src/proxy.ts` intercepts `/business/:path*`, `/super-admin/:path*`, and `/account-status`, redirecting unauthenticated or expired sessions to `/login`, cross-role access to the user's own portal, and suspended/archived/expired businesses to `/account-status`.
- **Tenant Isolation:** Every business-owned table carries a `business_id` foreign key (`prisma/schema.prisma`). Business APIs always derive `businessId` from `auth.context.businessId` on the server and never trust tenant IDs supplied by the client.
- **Payment Isolation:** Platform billing (`saas_plans`, `saas_subscriptions`, `saas_payments`) is completely separate from tenant billing (`membership_plans`, `memberships`, `member_payments`).

---

## 5. Database Entities & Relationships

Verified against `prisma/schema.prisma` (`26` models):

```mermaid
erDiagram
    Business ||--o{ User : has
    Business ||--o{ SaasSubscription : subscribes
    Business ||--o{ SaasPayment : pays_platform
    SaasPlan ||--o{ SaasSubscription : defines
    Business ||--o{ MembershipPlan : offers
    Business ||--o{ Member : manages
    Member ||--o{ Membership : holds
    MembershipPlan ||--o{ Membership : templates
    Membership ||--o{ MemberPayment : collects
    Membership ||--o{ MembershipPause : pauses
    Business ||--o{ Lead : captures
    Lead ||--o{ PublicEnquirySubmission : logs
    Member ||--o{ MemberAttendance : records
    User ||--o{ Session : authenticates
```

- **Auth & Security (`4`):** `User`, `Session`, `PasswordResetToken`, `RateLimit`
- **Platform / Super Admin (`6`):** `Business`, `PlatformSetting`, `PlatformBusinessLifecycleAudit`, `SaasPlan`, `SaasSubscription`, `SaasPayment`
- **Tenant Members & Finance (`6`):** `MembershipPlan`, `Member`, `Membership`, `MemberPayment`, `MembershipPause`, `MemberFollowup`
- **Leads & Comms (`3`):** `Lead`, `PublicEnquirySubmission`, `MessageTemplate`
- **Attendance & Location (`3`):** `MemberAttendance`, `MemberAttendanceAuditLog`, `BusinessLocationAudit`
- **Operations & Audit (`4`):** `ActivityLog`, `ImportJob`, `ExportLog`, `Notification`

---

## 6. Business-Level Feature Permissions

Super Admin controls per-business feature availability (`businesses` table in `prisma/schema.prisma`, managed in `src/components/super-admin/business-details-view.tsx` via `PATCH /api/admin/businesses/[id]`):

| Feature Flag | Owner | Scope / Dependency |
|---|---|---|
| `attendance_enabled` | Super Admin | Master switch for the Attendance module |
| `manual_attendance_enabled` | Super Admin | Sub-feature under `attendance_enabled` |
| `qr_attendance_enabled` | Super Admin | Sub-feature under `attendance_enabled` (requires GPS location) |
| `membership_pause_enabled` | Super Admin | Allows Business Admin to configure and use pause/resume |
| `grace_period_enabled` | Super Admin | Allows Business Admin to configure grace period days |
| `leads_management_enabled` | Super Admin | Master switch for Leads & Public Enquiry |
| `public_enquiry_feature_enabled` | Super Admin | Sub-feature under `leads_management_enabled` (blocks Business Admin override when false) |
| `public_enquiry_enabled` | Business Admin | Opens/closes `/e/[business-slug]` (effective only when both Super Admin flags above are true) |
| `payment_options` | Super Admin | Controls enabled payment methods (`upi_enabled`, `cash_enabled`, `card_enabled`, `bank_transfer_enabled`) via `src/lib/payment-options-server.ts` |

---

## 7. File Storage & Third-Party Integrations

- **Private Member Photos & Image Optimization:**
  - Stored outside `public/` in `MEMSUBS_UPLOAD_DIR` (defaults to `.memsubs-local-data/member-photos` when unset) and served through authenticated `GET /api/business/members/[id]/photo` (supports `?variant=thumb` with fallback to the main image) in `src/app/api/business/members/[id]/photo/route.ts`. Both main and thumbnail files are unlinked on replacement/deletion, and photos are cleaned up after DB commit during Super Admin DPDP erasure (`src/app/api/admin/businesses/[id]/members/route.ts`).
  - Shared hosting-compatible optimization pipeline: server capability detection (`src/lib/image-capabilities-server.ts`, exposed via `GET /api/business/image-capabilities`) probes optional `sharp` and actual HEIC/HEVC decoding at runtime without assuming HEIC support. Server optimization (`src/lib/image-optimizer-server.ts`) enforces MIME, magic bytes, dimension limits, UUID filenames, and EXIF/GPS metadata stripping (both via `sharp` and pure-TS JPEG fallback) for `member_photo` (`800×800` + `200×200` thumbnail) and `business_logo` (`600×600`, preserving transparency). Client pre-processing (`src/lib/image-upload-client.ts`) lazily loads `heic2any` for iPhone HEIC/HEIF conversion and `<canvas>` resizing with clear JPG fallback messaging.
- **Zero-Cost Integrations:**
  - **UPI QR:** Generated client-side via `qrcode` (`src/components/ui/qr-code.tsx`) using `upi://pay` URIs; no payment gateway SDK is integrated.
  - **WhatsApp:** `https://wa.me/...` deep links constructed in `src/lib/utils.ts` (`buildWhatsAppLink`).
  - **CSV / Excel:** `papaparse` and `exceljs` with spreadsheet formula-injection sanitization.
  - **Maps / Geocoding:** OpenStreetMap via `leaflet` / `react-leaflet` (`src/components/business/attendance-location-picker.tsx`) and `/api/business/geocode`.
  - **Outbound Email (Optional SMTP):** `nodemailer` via `src/lib/email-server.ts` (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`) used exclusively for Super Admin password reset emails in `POST /api/auth/forgot-password`. OTP and external payment gateways are **Not present**.
