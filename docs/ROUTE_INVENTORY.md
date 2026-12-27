# MemSubs — Complete Route Inventory

**Page Routes:** `26` | **API Routes:** `60` | **Auth Callback:** `1`

---

## 1. Frontend Page Routes (26)

### Public & Auth (10)
| Current Next.js Route | Target React Router Path | Access |
| :--- | :--- | :--- |
| `/` | `/` | Public landing / redirect |
| `/login` | `/login` | Public (Business Admin login) |
| *(New in Phase 5)* | `/admin/login` | Public (Dedicated Super Admin login) |
| `/forgot-password` | `/forgot-password` | Public |
| `/reset-password` | `/reset-password` | Public (token required) |
| `/account-status` | `/account-status` | Authenticated suspended/inactive business |
| `/contact` | `/contact` | Public |
| `/privacy` | `/privacy` | Public |
| `/terms` | `/terms` | Public |
| `/a/[qr-token]` | `/a/:qrToken` | Public GPS QR attendance check-in |
| `/[username]` | `/:username` | Public business website (SSR meta injection via Express) |

### Super Admin Portal — 5 Sidebar Menus (8 Pages)
| Current Next.js Route | Target React Router Path | Role |
| :--- | :--- | :--- |
| `/super-admin` | `/super-admin` | `super_admin` |
| `/super-admin/businesses` | `/super-admin/businesses` | `super_admin` |
| `/super-admin/businesses/new` | `/super-admin/businesses/new` | `super_admin` |
| `/super-admin/businesses/[id]` | `/super-admin/businesses/:id` | `super_admin` |
| `/super-admin/businesses/[id]/edit` | `/super-admin/businesses/:id/edit` | `super_admin` |
| `/super-admin/payments` | `/super-admin/payments` | `super_admin` |
| `/super-admin/renewals` | `/super-admin/renewals` | `super_admin` |
| `/super-admin/settings` | `/super-admin/settings` | `super_admin` |

### Business Admin Portal — 5 Sidebar Menus (8 Pages)
| Current Next.js Route | Target React Router Path | Role |
| :--- | :--- | :--- |
| `/business` | `/business` | `business_admin` |
| `/business/members` | `/business/members` | `business_admin` |
| `/business/members/new` | `/business/members/new` | `business_admin` |
| `/business/members/[id]` | `/business/members/:id` | `business_admin` |
| `/business/leads` | `/business/leads` | `business_admin` (gated by `leads_management_enabled`) |
| `/business/renewals-payments` | `/business/renewals-payments` | `business_admin` |
| `/business/reports` | `/business/reports` | `business_admin` |
| `/business/settings` | `/business/settings` | `business_admin` |

---

## 2. Backend API Routes (60 Existing + New Phase 11/12/14 Endpoints)

### Auth APIs (`7` existing + `/api/auth/me` session check for SPA)
- `POST /api/auth/login`
- `POST /api/auth/logout`
- `POST /api/auth/change-password`
- `POST /api/auth/forgot-password`
- `POST /api/auth/reset-password`
- `POST /api/auth/dev-login` (dev only)
- `POST /api/auth/dev-logout` (dev only)
- *(New)* `GET /api/auth/me` — returns authenticated user + role + business context for React Router guards

### Super Admin APIs (`16` existing)
- `GET /api/admin/overview`
- `GET, POST /api/admin/businesses`
- `GET /api/admin/businesses/check-username`
- `GET, PATCH, DELETE /api/admin/businesses/:id`
- `POST /api/admin/businesses/:id/archive`
- `POST /api/admin/businesses/:id/restore`
- `POST /api/admin/businesses/:id/reset-password`
- `GET, DELETE /api/admin/businesses/:id/members`
- `GET, POST /api/admin/payments`
- `GET, POST /api/admin/renewals`
- `GET, POST, PATCH /api/admin/saas-plans`
- `GET, PATCH /api/admin/settings`
- `GET, POST /api/admin/announcements`
- `PATCH, DELETE /api/admin/announcements/:id`
- `POST /api/admin/exports/generate`
- `GET /api/admin/exports/history`
- *(New Phase 14)* `GET, PATCH /api/admin/closure-requests`, `POST /api/admin/closure-requests/:id/decision`

### Business Admin APIs (`32` existing)
- `GET, POST /api/business/members`
- `GET, PATCH /api/business/members/:id`
- `POST /api/business/members/:id/archive`
- `POST /api/business/members/:id/restore`
- `POST /api/business/members/:id/operations`
- `POST /api/business/members/:id/pause`
- `GET, POST, DELETE /api/business/members/:id/photo`
- `GET, POST, PATCH /api/business/plans`
- `GET, PATCH /api/business/profile`
- `GET, PATCH /api/business/templates`
- `GET, POST /api/business/attendance`
- `PATCH /api/business/attendance/:id`
- `GET, POST /api/business/attendance/qr-token`
- `GET, PATCH /api/business/public-enquiry`
- `GET, POST /api/business/public-enquiry/leads`
- `PATCH, DELETE /api/business/public-enquiry/leads/:id`
- `POST /api/business/public-enquiry/leads/:id/convert`
- `GET, PATCH /api/business/public-website`
- `POST, DELETE /api/business/public-website/media`
- `GET /api/business/announcements`
- `POST /api/business/announcements/:id/dismiss`
- `POST /api/business/exports/generate`
- `GET /api/business/exports/history`
- `POST /api/business/reports/query`
- `POST /api/business/imports/parse`
- `POST /api/business/imports/validate`
- `POST /api/business/imports/commit`
- `GET /api/business/imports/history`
- `GET /api/business/imports/template`
- `GET /api/business/imports/:id/error-report`
- `GET /api/business/geocode`
- `GET /api/business/image-capabilities`
- *(New Phase 11)* `GET, POST /api/business/receipts`, `GET /api/business/receipts/:id/pdf`, `GET, PATCH /api/business/receipt-settings`
- *(New Phase 12)* `GET /api/business/birthdays/today`, `POST /api/business/birthdays/:memberId/action`
- *(New Phase 14)* `GET, POST /api/business/closure-request`, `POST /api/business/export/full-bundle`

### Shared & Public APIs (`5` existing)
- `GET, PATCH /api/notifications`
- `POST /api/client-errors`
- `POST /api/public/attendance/qr-checkin`
- `POST /api/public/enquiries`
- `GET /api/public/website-media/:businessId/:filename`
- *(New for SPA)* `GET /api/public/website/:username` & `GET /api/public/attendance/qr-info/:qrToken`
