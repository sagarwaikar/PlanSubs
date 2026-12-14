# WAIKORA — Authentication & Authorization Audit (`AUTHENTICATION_AUDIT.md`)

> **Phase:** Phase 1 Read-Only Authentication Audit  
> **Scope:** `src/app/api/auth/*`, `src/proxy.ts`, `src/lib/supabase/*`, `src/lib/dev-auth.ts`, `src/lib/auth-username.ts`, `src/app/{login,forgot-password,reset-password,auth/callback,account-status}/*`, and `PlatformHeader`.

---

## 1. Current Authentication Architecture

WAIKORA uses **two authentication mechanisms** depending on environment configuration:

### A. Production Path — Supabase Auth + `public.profiles` + SSR Cookies
1. **Sign-In (`POST /api/auth/login` in `src/app/api/auth/login/route.ts`):**
   - Validates same-origin (`verifySameOriginRequest`), rate-limits by IP (15/min) and identifier (20/5min) via `consume_auth_rate_limit` PostgreSQL RPC, and reads JSON up to 4,096 bytes.
   - If the identifier has no `@` (username login — standard for WAIKORA), queries `public.profiles` via `admin.from("profiles").select(...).ilike("username", escapeIlikePattern(lower))` to resolve the internal auth email (`admin@auth.waikora.local` or `w<10-digit-mobile>@auth.waikora.local`).
   - Calls `supabase.auth.signInWithPassword({ email, password })` via `createServerSupabaseClient()`, setting Supabase SSR session cookies (`sb-*-auth-token`).
   - Verifies the user has a valid `public.profiles` row with `role IN ('super_admin', 'business_admin')` and non-null `business_id` for `business_admin`.
   - Rejects `archived` businesses (`403` + `signOut()`).
   - Writes `waikora-remember` (`"1"` or `"0"`, non-HttpOnly) and clears `waikora-auth-session` so Supabase SSR is authoritative.
2. **Browser-Side Password Flows (Directly Coupled to `@supabase/ssr`):**
   - `src/app/forgot-password/page.tsx`: Calls `createClient().auth.resetPasswordForEmail(...)` from the browser.
   - `src/app/auth/callback/route.ts`: Handles Supabase PKCE `code` (`exchangeCodeForSession`) and OTP `token_hash` (`verifyOtp`), validating `next` with `validateSafeRedirectPath()`.
   - `src/app/reset-password/page.tsx`: Enforces `>= 10` chars in browser UI and calls `createClient().auth.updateUser({ password })`.
   - `src/app/business/settings/page.tsx` & `src/app/super-admin/settings/page.tsx`: Enforce `>= 8` chars and call `createClient().auth.updateUser({ password })` directly from browser.
   - `src/components/layout/platform-header.tsx`: Calls `POST /api/auth/logout` AND browser `createClient()?.auth.signOut()`, then clears `localStorage` (`membership_renewal_saas_store_v1`).
3. **Admin User Lifecycle (`src/lib/admin-server.ts`):**
   - `createAdminBusiness()`: Generates `username = W<10-digit-mobile>` (`src/lib/auth-username.ts`), maps to `w<digits>@auth.waikora.local`, calls `admin.auth.admin.createUser({ email_confirm: true, password })`, and upserts `public.profiles` (rolling back `deleteUser` + business delete if profile link fails).
   - `resetAdminBusinessPassword()`: Calls `admin.auth.admin.updateUserById(profile.id, { password })`.
   - `getAdminBusinessDetails()`: Calls `admin.auth.admin.getUserById()` solely to display `last_sign_in_at`.

### B. Development / Local Fallback Path — Signed HMAC Cookies
- Implemented in `src/lib/dev-auth.ts` (`AUTH_SESSION_COOKIE = "waikora-auth-session"`).
- `isDevAuthEnabled()` returns `false` in production when Supabase is configured, and `false` by default in production unless `WAIKORA_ENABLE_DEMO_AUTH === "true"` without Supabase.
- `serializeSession()` signs `SessionData` JSON with HMAC-SHA256 using `WAIKORA_SESSION_SECRET` (fails closed in production if `< 32` chars).
- Local businesses created in `.waikora-local-data/admin-store.json` hash passwords using salted `scrypt` (`crypto.scryptSync` + `timingSafeEqual`).

---

## 2. Request Protection & Authorization Layers

### `src/proxy.ts` (Next.js 16 Proxy Middleware)
- Matches `["/business/:path*", "/super-admin/:path*", "/account-status"]`.
- Verifies Supabase SSR `supabase.auth.getUser()`, loads `profiles(role, business_id)`, enforces portal boundaries (`/super-admin` vs `/business`), and checks `businesses` status (`suspended`, `expired`, `not_started`).
- **Observed Gap:** `proxy.ts` selects `account_status, subscription_status, subscription_start_date, subscription_end_date` but omits `account_lifecycle_status === "archived"` (whereas `src/lib/supabase/auth.ts` checks it).

### Server Layout & API Guards (`src/lib/supabase/auth.ts`)
- `getAuthContext({ includeCapacity })`: Validates user/profile + full `businesses` metadata (including feature toggles, pause/grace settings, branding, timezone).
- `requireRole(role)`: Calls `connection()` (Next.js 16 Cache Components requirement) -> redirects unauthenticated users to `/login` and blocked `business_admin` accounts (`archived`, `suspended`, `expired`, `not_started`) to `/account-status`.
- `requireApiRole(role)` / `requireAnyApiRole(roles)`: Enforces role + active business checks on API routes (`401` / `403`, `private, no-store`), defaulting `includeCapacity: false` to keep polling/API calls lightweight.

---

## 3. Target MySQL Application-Managed Auth Requirements

Replacing Supabase Auth completely requires migrating all of the above cleanly:

1. **Database Tables (`users`, `sessions`, `password_reset_tokens`):**
   - `users`: canonical `id` (`CHAR(36)`), `username` (`UNIQUE`), `email`, `password_hash` (`Argon2id` or `bcryptjs` depending on native binary support on shared host), `role` (`super_admin` | `business_admin`), `business_id` (`FK -> businesses`), `full_name`, `phone`, `token_version` / session linkage, `last_login_at`, `created_at`.
   - `sessions`: server-side revocable session store (`id`, `user_id`, `token_hash` SHA-256 of high-entropy 32-byte random cookie secret, `expires_at`, `revoked_at`, `remember_me`, `created_at`).
   - `password_reset_tokens`: SHA-256 hashed single-use expiring tokens (`user_id`, `token_hash`, `expires_at`, `used_at`, `created_at`).
2. **Replace All 5 Browser Supabase Clients & `/auth/callback`:**
   - Remove `src/lib/supabase/{client,server,admin}.ts`.
   - Add server endpoints: `POST /api/auth/forgot-password` (SMTP/optional email transport OR clear instructions to contact Super Admin when SMTP is unconfigured; zero paid services), `POST /api/auth/reset-password` (validates reset token, enforces unified password policy >= 8 or >= 10 chars, updates `password_hash`, **revokes all existing sessions**), and `POST /api/auth/change-password` (verifies `currentPassword` + updates hash + revokes other sessions — fixing current missing current-password verification!).
   - `POST /api/admin/businesses/[id]/reset-password` updates `users.password_hash` and revokes existing sessions for that Business Admin immediately.
3. **Runtime Compatibility for `src/proxy.ts`:**
   - Verify Next.js 16 `proxy.ts` session checks cleanly without requiring Edge-incompatible TCP pools (in Next.js 16, proxy runs Node.js runtime by default or can verify signed session cookie format quickly while `getAuthContext()` / `requireRole()` / `requireApiRole()` perform authoritative MySQL `sessions` lookup + live business suspension/archive/expiry checks on every request!).
4. **Honoring `session_timeout_days`:**
   - Wire `platform_settings.general_settings.session_timeout_days` (`1..90`) directly into session expiration calculation rather than hardcoding 30d/400d.
5. **Bootstrap Super Admin Seeding:**
   - Replace manual Supabase Dashboard user creation + SQL `UPDATE profiles` with an idempotent CLI/seed command (`prisma/seed.ts` or setup script reading `WAIKORA_BOOTSTRAP_ADMIN_PASSWORD` or secure prompt) creating the initial `super_admin` user (`username: "admin"`) safely with hashed password.
