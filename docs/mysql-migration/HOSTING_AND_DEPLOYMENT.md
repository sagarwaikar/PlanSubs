# MemSubs — MySQL Hosting, Deployment, Migration & Backup Guide

## 1. Shared Hosting Compatibility Checklist

MemSubs runs on **Next.js 16.4.6 App Router** (server-rendered pages + Node.js API routes) with **Prisma ORM + MySQL**.

Before deploying to any hosting plan, verify all of the following:

| Requirement | Minimum / Recommended | Why It Matters |
|---|---|---|
| **Node.js Runtime** | Node.js `20.9+` (LTS 20 or 22 recommended) | Required by Next.js 16 and Prisma 6 |
| **Persistent Node.js Process** | Required (PM2, systemd, Passenger/cPanel Node.js App, or platform runtime) | Next.js App Router runs a long-lived HTTP server (`next start`), not PHP/CGI scripts |
| **MySQL / MariaDB** | MySQL `8.0+` (or MariaDB `10.6+`) with `utf8mb4` | Required for Prisma migrations, `JSON` columns, and transactional `FOR UPDATE` locks |
| **Database User Privileges** | `SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES` | `CREATE/ALTER/INDEX/REFERENCES` needed during `prisma migrate deploy` |
| **Build RAM** | `>= 1.5 GB` RAM (or build in CI/CD and upload `.next`) | `next build` (Turbopack + TypeScript) may OOM on `512 MB` shared plans |
| **Environment Variables** | Server-only `.env` / hosting env panel | Holds `DATABASE_URL` and secrets securely outside Git |
| **Writable Private Upload Dir** | Outside `public/` (`MEMSUBS_UPLOAD_DIR`) | Stores private member photos served only after tenant auth checks |

> **Important Note on PHP-Only Shared Hosting:**
> Standard PHP/cPanel shared hosting without Node.js App support **cannot run Next.js natively** simply because it provides MySQL. Do **not** convert the application to PHP/Laravel. Instead, use the smallest practical alternative:
> 1. **cPanel / Hostinger Business or Cloud hosting with Node.js App (Phusion Passenger)** + local MySQL, **or**
> 2. **Small Linux VPS (1–2 vCPU, 2 GB RAM)** running Node.js 20 + PM2 + Nginx reverse proxy (HTTPS via Certbot) + MySQL 8, **or**
> 3. **Managed Node/Next.js host (Vercel / Render / Railway)** connected over TLS to a **Managed MySQL 8** database (Note: serverless hosts require persistent disk/object storage for `MEMSUBS_UPLOAD_DIR`).

---

## 2. Required Environment Variables

Copy [.env.example](../../.env.example) and configure these server-only variables:

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | **Yes** | MySQL connection string: `mysql://USER:PASS@HOST:3306/DB_NAME` |
| `NEXT_PUBLIC_APP_URL` | **Yes** | Canonical HTTPS URL (e.g. `https://app.yourdomain.com`) |
| `MEMSUBS_SESSION_SECRET` | **Yes** | 64-char hex secret (`openssl rand -hex 32`) |
| `MEMSUBS_RATE_LIMIT_SALT` | **Yes** | 64-char hex salt (`openssl rand -hex 32`) |
| `MEMSUBS_UPLOAD_DIR` | **Yes** | Absolute writable path outside `public/` for private member photos |
| `MEMSUBS_ENABLE_DEMO_AUTH` | **Yes** | Set to `false` in production |
| `MEMSUBS_ADMIN_EMAIL` | Seed only | Initial Super Admin email for `prisma/seed.ts` |
| `MEMSUBS_ADMIN_USERNAME` | Seed only | Initial Super Admin username for `prisma/seed.ts` |
| `MEMSUBS_ADMIN_PASSWORD` | Seed only | Initial Super Admin password for `prisma/seed.ts` |

---

## 3. Production Deployment Steps (VPS / Node.js Hosting)

```bash
# 1. Install dependencies
npm ci

# 2. Generate Prisma Client for MySQL
npx prisma generate

# 3. Apply database schema migrations safely (non-destructive)
npx prisma migrate deploy

# 4. (First deployment only) Seed initial Super Admin & SaaS plans
npx tsx prisma/seed.ts

# 5. Build production bundle
npm run build

# 6. Start persistent production server (or use PM2: pm2 start npm --name memsubs -- start)
npm start
```

---

## 4. Migrating Existing Data from Supabase PostgreSQL to MySQL

1. **Back up both databases first** (keep your Supabase PostgreSQL backup untouched until verification passes).
2. Export each Supabase table to JSON files inside a folder (e.g. `./supabase-export/businesses.json`, `profiles.json`, `members.json`, `memberships.json`, `member_payments.json`, `saas_plans.json`, `saas_subscriptions.json`, `saas_payments.json`, etc.) or one combined JSON snapshot file.
3. Run a **dry run** first:
   ```bash
   npx tsx scripts/migrate-supabase-to-mysql.ts --source ./supabase-export --dry-run
   ```
4. Apply the migration (idempotent via `skipDuplicates: true`, never truncates existing rows):
   ```bash
   npx tsx scripts/migrate-supabase-to-mysql.ts --source ./supabase-export --apply
   ```
5. Verify row counts and exact financial totals (`saas_payments` and `member_payments` independently):
   ```bash
   npx tsx scripts/migrate-supabase-to-mysql.ts --source ./supabase-export --verify
   ```
6. **Password Reset Notice:** Supabase `auth.users` password hashes are not exported in `public.profiles`. Migrated users are flagged with `must_change_password = true`; Super Admin should reset/issue temporary credentials for migrated business admins or supply `--default-password` during controlled cutover.

---

## 5. MySQL Backup & Restoration Instructions

Backups are managed on the server/hosting side (not inside the application UI).

### Automated Daily Backup (cron example)
```bash
# Dump MySQL database consistently without locking InnoDB reads
mysqldump --single-transaction --routines --triggers --quick \
  -u memsubs_user -p'YOUR_PASSWORD' memsubs_prod \
  | gzip > /backups/memsubs_db_$(date +%F).sql.gz

# Archive private member photos alongside DB backup
tar -czf /backups/memsubs_uploads_$(date +%F).tar.gz -C /var/www/memsubs uploads
```

### Restoration
```bash
# 1. Stop the Node.js application process (e.g., pm2 stop memsubs)
# 2. Restore the MySQL dump into a clean or target database
gunzip < /backups/memsubs_db_YYYY-MM-DD.sql.gz | mysql -u memsubs_user -p'YOUR_PASSWORD' memsubs_prod

# 3. Restore private uploaded member photos
tar -xzf /backups/memsubs_uploads_YYYY-MM-DD.tar.gz -C /var/www/memsubs

# 4. Restart the application (e.g., pm2 start memsubs)
```
