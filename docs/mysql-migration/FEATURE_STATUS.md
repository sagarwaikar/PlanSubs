# MemSubs — Feature Status Audit (`FEATURE_STATUS.md`)

> **Phase:** Phase 1 Read-Only Functional Audit  
> **Note on "Local Fallback":** All API-backed features store to Supabase PostgreSQL when configured, and fall back to `.memsubs-local-data/*.json` (or `localStorage` via `DataStore` for member snapshots) during local development without Supabase.

---

## 1. Super Admin Portal (Exactly 5 Main Sidebar Items)

| Sidebar Item / Route | UI Features, Tabs & Dialogs | Current DB Status | Persistence Notes |
|---|---|---|---|
| **1. Dashboard** (`/super-admin`) | Platform KPIs, revenue & onboarding charts, alert banners, quick onboard modal (`OnboardBusinessDialog`), `ExportDialog` | **Fully DB-Backed** | Reads `GET /api/admin/overview` (`admin-server.ts`) -> Supabase (`businesses`, `saas_plans`, `saas_subscriptions`, `saas_payments`, `activity_logs`) or `.memsubs-local-data/admin-store.json`. Never uses `localStorage`. |
| **2. Businesses** (`/super-admin/businesses`, `/new`, `/[id]`, `/[id]/edit`) | Search/filter directory, dedicated onboarding page, Business Details tabs (Overview, Subscriptions, Payments, Capacity, Attendance/QR, Features, Reset Password), capacity override, feature toggles, soft-archive/restore, edit | **Fully DB-Backed** | Uses `GET/POST /api/admin/businesses`, `GET/PATCH /api/admin/businesses/[id]`, `/archive`, `/restore`, `/reset-password`. Uses `getBusinessesCapacityMap()` (`member-capacity-server.ts`) and `platform_business_lifecycle_audit`. |
| **3. Payments** (`/super-admin/payments`) | SaaS revenue ledger, record platform payment, mark completed/pending/failed, invoice filtering, export | **Fully DB-Backed** | Strictly isolated from member payments. Uses `GET/POST/PATCH /api/admin/payments` -> `saas_payments` & `saas_subscriptions`. *(Minor quirk: `extendDays` parameter works in local store fallback and is ignored in Supabase branch of `recordAdminPayment`.)* |
| **4. Renewals** (`/super-admin/renewals`) | Upcoming/expired business licenses, non-destructive renewal / plan change (`renewed_into_id`), WhatsApp renewal alert (`wa.me`) | **Fully DB-Backed** | Uses `GET/POST /api/admin/renewals` -> `saas_subscriptions`, `businesses`, `saas_payments`. |
| **5. Settings** (`/super-admin/settings`) | Platform general settings, WhatsApp renewal template, SaaS Plans CRUD (price, cycle, max members / Unlimited), Change Password, Activity Logs | **Partially DB-Backed (Supabase Browser Auth Coupling)** | Platform settings & SaaS plans persist cleanly via `/api/admin/settings` and `/api/admin/saas-plans`. Password update (`line 270`) calls browser `createClient().auth.updateUser(...)` directly, which must move to a server endpoint in MySQL. |

---

## 2. Business Admin Portal (Exactly 5 Main Sidebar Items)

| Sidebar Item / Route | UI Features, Tabs & Dialogs | Current DB Status | Persistence Notes |
|---|---|---|---|
| **1. Dashboard** (`/business`) | KPI summary cards, compact Member Capacity indicator, due renewals & pending follow-ups, `QuickAttendanceBar`, WhatsApp reminders, Quick Add Lead dialog, Reports link | **Partially DB-Backed** | Capacity, attendance, and member metrics read from Supabase via `/api/business/members` & `/api/business/attendance`. **Gap:** Quick Add Lead (`business/page.tsx:237`) calls `DataStore.addLead()`, saving only to browser `localStorage`. |
| **2. Members** (`/business/members`, `/new`, `/[id]`) | Search/filter directory (Active & Archived), Add Member full page, Member Photo upload/preview, Member Profile tabs (Overview, Memberships, Payments, Follow-ups, `MemberAttendanceTab`), Edit, Renew/Plan Change, Collect Payment, Pause/Resume, Archive/Restore, WhatsApp | **Fully DB-Backed** | `useDataStore()` calls `/api/business/members`, `/[id]`, `/archive`, `/restore`, `/operations`, `/pause`, `/photo`. *(Minor quirk: Attendance logging calls `logActivity` into `localStorage`, while `member_attendance` & `member_attendance_audit_logs` persist cleanly in Supabase.)* |
| **3. Leads** (`/business/leads`) | Pipeline status tabs, search/filter, Add Lead dialog, Edit/Status update, WhatsApp follow-up, Convert to Member (`POST .../convert`) | **Partially DB-Backed (`Hybrid` / Broken Manual Flow)** | Public enquiries (`source === "public_enquiry_form"`) load from `GET /api/business/public-enquiry/leads` and update via `PATCH /leads/[id]`. **Gaps:** (1) Manual `addLead` / non-public `updateLead` / `updateLeadStatus` save only to `localStorage`; converting a manual lead fails (`404`) in DB mode. (2) `listBusinessPublicEnquiryLeads` filters `.eq("source", "public_enquiry_form")`, so Excel/CSV imported leads are hidden on reload. (3) `deleteLead` is not implemented. |
| **4. Renewals & Payments** (`/business/renewals-payments`) | Summary KPI cards, 3 tabs (`Payments` default, `Renewals`, `Transaction Ledger`), search/status filters, UPI QR display, Record Payment, Renew Membership, `PaymentRenewalAnalytics`, WhatsApp alerts, `ExportDialog` / `DataImportWizard` | **Fully DB-Backed** | Strictly isolated from `saas_payments`. Mutations call `/api/business/members/[id]/operations` (renewals & partial/full payments with CAS balance checks). Analytics, filters, and ledger compute from DB snapshot. |
| **5. Settings** (`/business/settings`) | Profile & UPI QR/ID, Brand Theme & Logo, GPS Attendance Location Map (`AttendanceLocationPicker`) & Static QR Poster, Pause & Grace rules, Public Enquiry config, **Membership Plans CRUD**, **WhatsApp Templates**, Change Password, Bulk Import/Export, Client CSV Backups | **Partially DB-Backed (`localStorage`-Only Gaps)** | Profile/branding/location/pause/grace save via `PATCH /api/business/profile`; QR token regenerates via `POST /api/business/attendance/qr-token`; Public Enquiry saves via `PATCH /api/business/public-enquiry`. **Gaps:** (1) `addMembershipPlan` & `updateMembershipPlan` write ONLY to `localStorage` (no `/api/business/plans` route — overwritten on next DB snapshot sync!). (2) `updateTemplate` writes ONLY to `localStorage` despite `message_templates` table existing in SQL! (3) Client CSV backups read browser store instead of `/api/business/exports/generate`. (4) Change Password calls browser `supabase.auth.updateUser`. |
| **Secondary: Reports Center** (`/business/reports`) | Paginated business reports (`members_combined`, `renewals_combined`, `payments_combined`, `attendance_combined`, `leads_combined`) + export triggers | **Fully DB-Backed** | Server-side querying via `POST /api/business/reports/query` and workbook generation via `POST /api/business/exports/generate`. *(Hidden from sidebar intentionally to keep 5 items.)* |

---

## 3. Shared Header & Public Features

| Feature / Route | Purpose | Current DB Status | Persistence Notes |
|---|---|---|---|
| **Notification Bell & History** (`PlatformHeader`, `NotificationBell`, `NotificationHistoryDialog`) | Role-separated Business Admin (5 types) & Super Admin (6 types) alerts, unread badge, Mark as Read, Mark All as Read, paginated History (`All`/`Unread`) | **Fully DB-Backed** | `GET/PATCH /api/notifications` + `notifications-server.ts` + SQL table `notifications` (or `.memsubs-local-data/notifications.json`). *(Note: Local-mode `operations/route.ts:82` checks `operation === "renew"` instead of `"renewal"` — minor bug to fix during migration.)* |
| **Public QR Attendance** (`/a/[qr-token]`) | Static QR check-in with phone, PIN (Member ID / DOB last 4 digits), strict 100 m geofence & <= 30 m GPS accuracy | **Fully DB-Backed** | `POST /api/public/attendance/qr-checkin` -> `attendance-server.ts` -> `member_attendance` & `member_attendance_audit_logs`. |
| **Public Enquiry Form** (`/e/[business-slug]`) | Branded lead capture with configured service options, social links, honeypot, rate limiting | **Fully DB-Backed** | `POST /api/public/enquiries` -> `submit_public_enquiry` RPC -> `leads` & `public_enquiry_submissions`. |
| **Auth Pages** (`/login`, `/forgot-password`, `/reset-password`, `/auth/callback`, `/account-status`) | Username/password login, recovery, account suspension/expiry/archive screen | **Supabase Auth + Local Dev Hybrid** | `/login` uses `POST /api/auth/login`; `/forgot-password`, `/reset-password`, `/auth/callback` use Supabase Auth directly and must be migrated to MySQL app auth. |

---

## 4. Recommended Scope Alignment During MySQL Migration
To satisfy *"Preserve all existing working functionality"* AND *"Do not replace real functionality with mock data"*:
- All **currently DB-backed modules** retain 100% parity under Prisma + MySQL.
- The **3 existing `localStorage`-only Business Settings / CRM gaps** (`membership_plans` CRUD API, `message_templates` CRUD API, and unified `leads` CRUD API including manual/imported leads) should be wired cleanly into MySQL via `/api/business/plans`, `/api/business/templates`, and `/api/business/leads` during migration so Business Admin changes persist reliably across browsers without altering UI layouts or sidebars.
