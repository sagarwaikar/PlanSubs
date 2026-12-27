# MemSubs — Existing Features Audit

**Status Legend:** `Working` | `Partially Working` | `Not Implemented` | `Needs Verification`

---

## 1. Authentication & Security

| Feature | Current Status | Notes |
| :--- | :--- | :--- |
| Unified Login (`/login`) & Logout | **Working** | Session cookie + `sessions` table + rate limiting |
| Dedicated Super Admin Login (`/admin/login`) | **Not Implemented** | Currently shares `/login`; will be added in Phase 5 |
| Password Hashing (`scrypt`) | **Working** | Upgrade to **Argon2id** with `scrypt` backwards compatibility in Phase 5 |
| Change Password & Forgot/Reset Password | **Working** | Tokenized reset flow + optional SMTP |
| Multi-Tenant `businessId` Isolation | **Working** | Verified across all `60` API routes + Vitest suite |
| Same-Origin CSRF & Login Rate Limiting | **Working** | `src/lib/security.ts` + `rate_limits` table |

---

## 2. Super Admin Portal (Strictly 5 Sidebar Menus)

| Module / Feature | Current Status | Notes |
| :--- | :--- | :--- |
| 1. Dashboard (KPIs, MRR/ARR, Charts, Activity) | **Working** | Isolated from member collections; needs live UI check on MySQL |
| 2. Businesses (CRUD, Suspend, Reactivate, Archive/Restore, Reset Password) | **Working** | Full lifecycle + capacity override + DPDP member erasure |
| 2b. Business Feature Access Controls | **Working** | Controls attendance, QR, pause, grace, leads, public enquiry, public website |
| 3. Payments (SaaS Subscription Payments & Invoices) | **Working** | Strictly separated from `member_payments` |
| 4. Renewals (SaaS Subscription Renewals & Plan Changes) | **Working** | Non-destructive renewal chain |
| 5. Settings — SaaS Plans & Pricing (with Active Businesses count) | **Working** | Active count + Unused badge verified |
| 5b. Settings — Central System Announcements Banner | **Working** | Draft/Scheduled/Active/Completed/Cancelled + audience + dismissals |
| 5c. Settings — Platform Config & Audit Logs | **Working** | Export history + lifecycle audits |
| 5d. Super Admin Closure Requests Management | **Not Implemented** | Planned in Phase 14 |

---

## 3. Business Admin Portal (Strictly 5 Sidebar Menus)

| Module / Feature | Current Status | Notes |
| :--- | :--- | :--- |
| 1. Dashboard (KPIs, Today's Attendance, Quick Check-In, Charts, Action List) | **Working** | Authoritative balances aligned (`QA-003` fixed) |
| 2. Members Directory (CRUD, Profile, Plans, Photos, Archive/Restore) | **Working** | Existing `date_of_birth` field present on `Member` |
| 2b. Attendance (Manual + GPS-Verified QR Check-In `/a/[qr-token]`) | **Working** | 100 m radius / 100 m GPS accuracy + audit logs |
| 2c. Membership Pause & Grace Period | **Working** | Feature-flag gated via Super Admin |
| 3. Leads & Inquiries (CRUD, Follow-ups, Convert to Member, WhatsApp) | **Working** | Hydrates cleanly (`QA-002` fixed); public enquiries feed same Leads table |
| 4. Renewals & Payments (Renewals / Payments / Ledger tabs, Partial Payments) | **Working** | Authoritative balances + UPI/QR & Cash modes |
| 4b. Branded A5 Payment Receipt PDF (`payment_receipt` flag) | **Partially Working** | Basic print receipt popup exists; A5 PDF, immutable receipt snapshot, branding settings & feature flag planned in Phase 11 |
| 5. Settings (Profile, Plans, Features, Payment Methods, Templates, Account) | **Working** | WhatsApp templates + Excel sample templates |
| Reports & Downloads (`/business/reports`) | **Working** | Feature-flag gated (`QA-004` fixed) + inline SVG charts + Excel/CSV export |
| Bulk Import (CSV / Excel with Validation & Error Report) | **Working** | Members, Leads, Historical Payments |

---

## 4. Platform-Wide & New Features

| Feature | Current Status | Notes |
| :--- | :--- | :--- |
| Public One-Page Business Website (`/[username]`) | **Working** | 2-flag gate (`public_website_enabled && public_website_published`) + preview mode |
| Notification Bell & System Announcement Banner | **Working** | Unified `notifications` table + top banner in Business layout |
| Birthday Reminders (`birthday_reminders` flag + Login Popup + WhatsApp) | **Not Implemented** | Reuses `Member.date_of_birth`; planned in Phase 12 |
| Business Exit & Data Closure (ZIP Attachments + Closure Workflow) | **Partially Working** | Per-module Excel/CSV exports exist; closure requests, approval, export window, ZIP attachments & scheduled deletion planned in Phase 14 |
| Modular Payment Gateway Preparation (Razorpay-ready interface) | **Partially Working** | Manual UPI/QR & Cash active; modular gateway adapter interface preserved without live charges |
