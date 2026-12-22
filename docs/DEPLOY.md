# MemSubs Deployment Guide

This guide documents only verified build, environment, and hosting requirements found in the codebase, separating **Existing** configuration from **Recommended (not implemented)** operational steps.

---

## Existing

### 1. Runtime & Software Requirements
- **Node.js:** `20+` (`@types/node: ^20` in `package.json`; exact production host Node version **To confirm**).
- **Database:** MySQL `8.0+` or MariaDB `10.6+` (`prisma/schema.prisma` uses `provider = "mysql"`).
- **Next.js Config (`next.config.ts`):**
  - `poweredByHeader: false`
  - `cacheComponents: true`
  - `partialPrefetching: true`
  - Production security headers: CSP (without `unsafe-eval`, with `upgrade-insecure-requests`), `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, and `Cache-Control: private, no-store` on `/api/admin/*`, `/api/business/*`, and `/api/auth/*`.

### 2. Required Production Environment Variables
Verified in `src/lib/db.ts`, `src/lib/mysql-auth-server.ts`, `src/lib/security.ts`, `src/app/api/business/members/[id]/photo/route.ts`, and `prisma/seed.ts`:

- `NODE_ENV=production`
- `NEXT_PUBLIC_APP_URL=https://<your-domain>`
- `DATABASE_URL=mysql://<user>:<password>@<host>:3306/<database>`
- `MEMSUBS_SESSION_SECRET` (minimum 32 random characters; production fails closed if missing)
- `MEMSUBS_RATE_LIMIT_SALT` (minimum 32 random characters)
- `MEMSUBS_UPLOAD_DIR` (writable private directory outside `public/` for member photos)
- `MEMSUBS_ENABLE_DEMO_AUTH=false`
- `MEMSUBS_BOOTSTRAP_ADMIN_USERNAME` and `MEMSUBS_BOOTSTRAP_ADMIN_PASSWORD` (used only for initial `npx tsx prisma/seed.ts`)

See [.env.example](../.env.example) for the complete verified list.

### 3. Build & Startup Process (`package.json`)
```bash
npm install
npx prisma generate
npx prisma migrate deploy
npx tsx prisma/seed.ts   # Run once on a fresh database to bootstrap Super Admin & default SaaS plans
npm run build
npm run start
```
*(Note: `postinstall` in `package.json` runs `prisma generate` automatically.)*

### 4. Known Hosting Limitations (Verified from Code)
- **Private Local Disk Uploads (`MEMSUBS_UPLOAD_DIR`):** Member photos are stored on local disk (`src/app/api/business/members/[id]/photo/route.ts`). Ephemeral/serverless filesystems (such as standard Vercel serverless functions) do **not** persist local disk uploads across deployments or instances. Persistent Node.js hosting (VPS / container with mounted volume) is required for durable photo uploads.
- **No Built-In Email / OTP Provider:** Password resets generate single-use tokens (`src/lib/mysql-auth-server.ts`), and Super Admin can reset Business Admin passwords directly, but SMTP / transactional email delivery is **Not present**.
- **MySQL Connection Required in Production:** Without `DATABASE_URL`, production requests fail closed rather than falling back to `.memsubs-local-data/`.

---

## Recommended (not implemented)

The following items are **not** automated inside this repository and should be configured on your hosting infrastructure (**To confirm** per target host):

- **Reverse Proxy & TLS/HTTPS:** Place Nginx, Caddy, or a managed load balancer in front of `next start` with automatic Let's Encrypt TLS certificates, HTTP → HTTPS redirection, and trusted `X-Forwarded-For` / `X-Forwarded-Proto` forwarding.
- **Process Manager:** Run `npm run start` under `systemd` or `pm2` with automatic restarts and log rotation.
- **File Permissions:** Restrict `MEMSUBS_UPLOAD_DIR` to `0750` owned by the Node.js service user (never inside `public/`).
- **CI/CD Pipeline:** Automated GitHub Actions workflow for lint, typecheck, tests, and build is **Not present**.
- **Post-Deployment Smoke Checklist:**
  1. Confirm `GET /login`, `/privacy`, `/terms`, `/contact` return `200`.
  2. Confirm unauthenticated `GET /super-admin` redirects to `/login` and `GET /api/admin/overview` returns `401`.
  3. Sign in as Super Admin and Business Admin; verify `Set-Cookie` includes `HttpOnly`, `Secure`, `SameSite=Lax`.
  4. Verify a Business Admin cannot access `/super-admin` (`307` → `/business`) or `/api/admin/*` (`403`).
  5. Test member creation, renewal, partial payment, photo upload, and CSV/Excel export.
  6. Confirm `MEMSUBS_ENABLE_DEMO_AUTH=false` (`POST /api/auth/dev-login` returns `404`).
