# Changelog

All notable changes to MemSubs should be documented in this file.

## Format for Future Entries

```markdown
## [YYYY-MM-DD] — Short Summary
### Added
- ...
### Changed
- ...
### Fixed
- ...
### Security / Database
- ...
```

---

## [2026-12-23] — Attendance GPS Location Persistence & QR Copy Fixes

### Fixed
- Fixed `saveLocalBusinessBranding` in `src/lib/business-branding-server.ts` so omitted (`undefined`) fields in partial `PATCH /api/business/profile` requests no longer overwrite existing persisted fields (preventing Save Profile from wiping saved Attendance GPS coordinates, and preventing Save Business Location from wiping saved profile overrides in local dev mode).
- Cleared stale `attendance_location_address` in `src/app/business/settings/page.tsx` whenever coordinates are updated via Device GPS, map click/pin drag, or manual coordinate entry so mismatched addresses are not kept.
- Relaxed `QR_ATTENDANCE_MAX_ACCURACY_METRES` from `30 m` to `100 m` in `src/lib/attendance-gps.ts` (keeping the `100 m` check-in radius) so real indoor smartphone GPS fixes (`35–75 m`) succeed while coarse desktop/IP readings (`> 100 m`) remain blocked.
- Guarded **Use Current Device Location** in `src/app/business/settings/page.tsx` to reject low-accuracy device readings (`> 100 m`, e.g., `10,000 m` laptop IP location) and prompt the Business Admin to use **Search Map**, drag the pin, or enter coordinates manually.
- Updated GPS validation messages (`src/lib/attendance-gps.ts`), map search placeholder (`src/components/business/attendance-location-picker.tsx`), and QR desk poster notice (`src/components/business/qr-attendance-poster-card.tsx`) to use business-agnostic wording and accurately describe 100 m GPS verification.
- Added an always-visible scannable QR code section to `src/app/a/[qr-token]/qr-checkin-form.tsx` so reception screens/desktops always display a phone-scannable QR code regardless of desktop GPS state.
- Added **Active Members** count and **Most Popular** badge to Membership Plan cards in `src/app/business/settings/page.tsx` via `getMembershipPlanUsage` in `src/lib/utils.ts` (covered in `tests/membership-plan-description.test.ts`), and added **Active Businesses** count (with `Unused` badge when `0`) to Super Admin **SaaS Plans & Pricing** cards (`src/app/super-admin/settings/page.tsx`, `src/app/api/admin/settings/route.ts`).
- Simplified member payment recording options to **UPI / QR Code** and **Cash** (`src/lib/payment-options.ts`, `src/components/super-admin/business-details-view.tsx`, `src/components/members/member-profile-view.tsx`, `src/app/business/leads/page.tsx`, `src/app/business/renewals-payments/page.tsx`), removing unused Card/NEFT toggles and unintegrated `Razorpay` dropdown options while keeping all historical payment records and schema fields intact for future gateway integration.
- Grouped **Sample Import Templates** (`Members`, `Leads`, `Payments` `.xlsx` downloads) inside Business Settings → **Templates** alongside **WhatsApp Reminder Templates**, and cleaned up **Account & Logs** by replacing the redundant client-side **Quick Data Exports (CSV)** buttons with a clean **Open Reports & Exports →** shortcut to `/business/reports` (`src/app/business/settings/page.tsx`).
- Simplified headers consistently across **Members Directory** (`src/app/business/members/page.tsx`), **Leads & Inquiries** (`src/app/business/leads/page.tsx`), and **Renewals & Payments** (`src/app/business/renewals-payments/page.tsx`): removed the inline **View Charts** toggle on Renewals & Payments and grouped **Export (Excel / CSV)** and **Import** into a compact **More** dropdown next to each page's primary action button.
- Upgraded **Reports & Downloads** (`src/app/business/reports/page.tsx`) with a polished hub (`PageHeader`, 4-KPI summary strip, colour-coded report cards with live record counts, Super Admin feature gating for Attendance/Leads), simplified Payments method filter (`UPI / QR Code` & `Cash`), `Paused` status filter for Members Report, and embedded visual charts inside each report sub-page (Member Status donut + Members by Plan bar chart, `PaymentRenewalAnalytics` in Payments Report, Renewal Pipeline donut, Leads Funnel + Source charts, and Today's Attendance snapshot).
- Embedded inline `QuickAttendanceBar` (`embedded` mode in `src/components/members/quick-attendance-bar.tsx`) directly inside the **Today's Attendance Summary** card on the Business Dashboard (`src/app/business/page.tsx`) when Manual Attendance is enabled, removed the redundant **Show Desk QR** modal/button from the Dashboard home screen, and removed the duplicate `QuickAttendanceBar` card from the Members Directory (`src/app/business/members/page.tsx`).
- Implemented Central **System Announcement Banner** (Super Admin → Business Admin):
  - Additive Prisma models `SystemAnnouncement` (`system_announcements`) & `SystemAnnouncementDismissal` (`system_announcement_dismissals`) and SQL migration `prisma/migrations/20261223205500_system_announcements/migration.sql`.
  - Shared validation, `Asia/Kolkata` IST schedule helpers, and MySQL/local-fallback persistence in `src/lib/system-announcements.ts` and `src/lib/system-announcements-server.ts`.
  - Super Admin APIs (`GET`/`POST /api/admin/announcements`, `PATCH /api/admin/announcements/[id]`) and Business Admin APIs (`GET /api/business/announcements`, `POST /api/business/announcements/[id]/dismiss`).
  - Super Admin **System Announcements** management tab (`src/components/super-admin/system-announcements-panel.tsx`) inside `src/app/super-admin/settings/page.tsx` with draft/schedule/publish/end/cancel lifecycle, audience targeting (`All` or `Selected businesses`), and live banner preview.
  - Business Admin top notification banner (`src/components/business/system-announcement-banner.tsx`) mounted in `src/app/business/layout.tsx` with blue/amber/red visual styles, per-user dismissal, update re-display, and compact accessible pill for dismissed maintenance notices.
  - Automated test suite `tests/system-announcements.test.ts`.
- Added regression coverage in `tests/attendance-location-workflow.test.ts` and updated assertions in `tests/attendance-gps.test.ts` and `tests/mysql-stage5.test.ts`.

---

## [2026-12-22] — Optional Public Business Website & Super Admin-Controlled Public Username

### Added
- Additive Prisma schema fields & SQL migration (`prisma/migrations/20261222170000_public_website_and_username/migration.sql`): `public_website_enabled` (default `false`), `public_username` (`@unique`), `public_website_published` (default `false`), `public_page_mode` (default `'enquiry_only'`), and `public_website_config` (`JSON`).
- Shared validation & server services: `src/lib/public-website.ts` and `src/lib/public-website-server.ts` (reserved route protection, URL XSS sanitization, alias redirects for previous usernames).
- Super Admin Feature Access **Public Website** toggle and exclusive **Public Username & URL** manager in `src/components/super-admin/business-details-view.tsx`, backed by `GET /api/admin/businesses/check-username` and `PATCH /api/admin/businesses/[id]`.
- Business Admin **Public Website & Public URL** settings panel (`src/components/settings/public-website-settings-panel.tsx` inside Settings → Features, shown only when enabled by Super Admin), backed by `GET`/`PATCH /api/business/public-website`, `POST`/`DELETE /api/business/public-website/media`, and `GET /api/public/website-media/[businessId]/[filename]`.
- Universal responsive one-page website template (`src/components/public/public-business-website.tsx`), moved `PublicEnquiryForm` to `src/components/public/public-enquiry-form.tsx`, root username route (`src/app/[username]/page.tsx`) with strict 2-flag permission matrix (`public_website_enabled && public_website_published`) and SEO/Open Graph metadata; removed legacy `/e/[business-slug]` route, duplicate `Public Enquiry Form` Super Admin sub-toggle, and `Full Website / Enquiry Form Only` mode selector.
- Added configurable business-specific **Contact & Enquiry Form** settings (`heading`, `description`, `submit_label`, optional `Email` / `Interested In` / `Message` toggles, per-business `Interested In` dropdown options with add/edit/reorder/delete, and live form preview) inside `src/components/settings/public-website-settings-panel.tsx`.
- Enforced server-side email & business-specific dropdown option validation and automatic backend `source: "public_website"` Lead Source assignment in `src/lib/mysql-leads-server.ts`, `src/lib/public-enquiry-server.ts`, and `src/app/business/leads/page.tsx`.
- Automated test suite `tests/public-website.test.ts`.

---

## [2026-12-22] — Multiline Membership Plan Descriptions & Member Profile UX

### Changed
- Upgraded Create/Edit Membership Plan modal (`src/app/business/settings/page.tsx`) with a **Duration Unit** selector (`Days`, `Weeks`, `Months`, `Years`, `Custom (Days)` — converting cleanly to `duration_days` with zero DB migration), business-currency-aware **Price** label & formatting (`₹` / `INR` default), and a 5-row multiline `<textarea>` (`Description / Plan Benefits`, max 1,000 characters, optional, live character counter) supporting bullet points and paragraph spacing.
- Updated `POST /api/business/plans` and `mysqlSaveMembershipPlan` to accept up to 1,000 characters and preserve line breaks while storing empty/whitespace descriptions as `null`.
- Updated plan description displays across Settings plan cards, Add Member plan preview, Member Profile Current Membership card, and Renew / Change Plan modal with `whitespace-pre-line` (and filtered inactive plans out of the Renew/Change Plan selector while preserving historical records).
- Moved **Renew** to the Member Profile top header, moved **Edit Profile** into **More Actions**, fixed `overflow-visible` clipping on the Member Profile header card, and fixed `Dialog` focus-stealing on keystrokes in `src/components/ui/dialog.tsx`.

### Added
- Unit test suite `tests/membership-plan-description.test.ts`.

---

## [2026-12-22] — Authentication & Password Reset Improvements

### Added
- Optional SMTP password reset email delivery (`src/lib/email-server.ts` using `nodemailer` and `SMTP_*` env vars documented in `.env.example`).
- Bare 10-digit mobile number login matching for Business Admins (`8600872507` resolves to `W8600872507`) in `src/lib/mysql-auth-server.ts`.
- Additional unit tests in `tests/mysql-auth-stage2.test.ts` covering mobile number login, Super Admin business password reset session revocation, mocked SMTP reset email delivery, and expired reset token rejection.

### Changed
- `POST /api/auth/forgot-password` now sends a single-use 15-minute reset link via SMTP when configured (falling back to `platform_settings.general_settings.super_admin_email` for bootstrap Super Admin accounts) while keeping an enumeration-safe generic response.
- Updated `src/components/auth/login-form.tsx` identifier label/placeholder to include mobile number.

---

## [2026-12-22] — Automatic Image Optimisation with Hosting-Compatible Fallbacks

### Added
- Server-side runtime image capability detector (`src/lib/image-capabilities-server.ts`) and authenticated `GET /api/business/image-capabilities` endpoint that probe optional `sharp` and verify actual HEIC/HEVC decoding at runtime without assuming HEIC support.
- Shared server image optimizer (`src/lib/image-optimizer-server.ts`) for `member_photo` (`800×800` max, aspect ratio preserved, `200×200` thumbnail) and `business_logo` (`600×600` max, aspect ratio & transparency preserved), with magic-byte validation, dimension-bomb limits, UUID filenames, and EXIF/GPS metadata stripping on both `sharp` and pure-TS fallback paths.
- Shared browser pre-processor (`src/lib/image-upload-client.ts`) using lazy-loaded `heic2any` for iPhone HEIC/HEIF conversion and `<canvas>` resizing with clear JPG fallback messages.
- Automated unit test suite `tests/image-optimization.test.ts`.

### Changed
- Updated `src/app/api/business/members/[id]/photo/route.ts` to use the shared optimizer, store/clean up thumbnails, and support `GET ?variant=thumb`.
- Updated `src/components/members/member-photo-picker.tsx`, `src/lib/brand-themes.ts`, and `src/components/settings/business-branding-panel.tsx` to use the shared upload pipeline and accept HEIC/HEIF files.

---

## [2026-12-22] — Complete Codebase Documentation Created

### Added
- Created canonical documentation suite verified against the existing codebase:
  - `README.md` (updated with verified stack, roles, structure, commands, and doc links)
  - `AGENTS.md` (preserved framework Next.js rules; added architecture, security, financial, testing, and mandatory documentation-sync rules)
  - `.env.example` (aligned strictly to `process.env.*` variables referenced in code)
  - `docs/ARCHITECTURE.md` (system, frontend, backend, API, auth, multi-tenant, database, and feature-permission architecture)
  - `docs/FLOWS.md` (11 verified Mermaid workflow diagrams)
  - `docs/DEPLOY.md` (existing vs. recommended deployment guide)
  - `docs/BACKUP.md` (existing vs. recommended backup & recovery guide)
  - `docs/TESTING.md` (existing Vitest suites, commands, and coverage gaps)
  - `docs/CHANGELOG.md` (initial baseline entry)
