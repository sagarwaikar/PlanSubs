# MemSubs — Production Deployment & Backup Guide (React + Vite + Express.js + MySQL 8)

## 1. Prerequisites
- **Node.js:** `20.x LTS` (or `22.x LTS`)
- **MySQL:** `8.0+` (InnoDB, `utf8mb4_unicode_ci`)
- **Process Manager:** `PM2` (VPS) or Phusion Passenger (cPanel)
- **Reverse Proxy & SSL (VPS):** `Nginx` + `Certbot` (Let's Encrypt)

---

## 2. Environment Variables (`.env` in Project Root — NEVER Commit)

```env
NODE_ENV=production
PORT=4000
FRONTEND_ORIGIN=https://memsubs.plansubs.com
NEXT_PUBLIC_APP_URL=https://memsubs.plansubs.com
APP_ORIGIN=https://memsubs.plansubs.com

DATABASE_URL="mysql://memsubs_user:STRONG_PASSWORD@127.0.0.1:3306/memsubs_prod"

# Generate each with: openssl rand -hex 32
MEMSUBS_SESSION_SECRET="replace-with-64-hex-chars"
MEMSUBS_RATE_LIMIT_SALT="replace-with-64-hex-chars"

# Private directory outside public/ (writable by Node process & backed up daily)
MEMSUBS_UPLOAD_DIR="/var/www/memsubs-uploads"

# MUST be false in production
MEMSUBS_ENABLE_DEMO_AUTH=false
```

---

## 3. Build & Database Migration Commands

```bash
# 1. Install dependencies
npm --prefix backend install --no-audit --no-fund
npm --prefix frontend install --no-audit --no-fund

# 2. Generate Prisma Client & apply additive MySQL migrations (NEVER use migrate reset!)
npx prisma generate --schema=./backend/prisma/schema.prisma
npx prisma migrate deploy --schema=./prisma/schema.prisma

# 3. Build both Express backend & Vite React frontend
npm run build:stack
```

The Express server (`backend/dist/backend/src/server.js`) automatically serves both `/api/*` and the compiled Vite SPA (`frontend/dist/`), running at **~60–80 MB RAM**.

---

## 4. Single-VPS Deployment (PM2 + Nginx + Let's Encrypt)

### Start with PM2
```bash
pm2 start backend/dist/backend/src/server.js --name memsubs-api --env production
pm2 save
pm2 startup
```

### Nginx Reverse Proxy (`/etc/nginx/sites-available/memsubs.plansubs.com`)
```nginx
server {
    listen 80;
    server_name memsubs.plansubs.com;

    client_max_body_size 10M;

    location / {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
}
```

Enable SSL with Let's Encrypt:
```bash
sudo ln -s /etc/nginx/sites-available/memsubs.plansubs.com /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d memsubs.plansubs.com
```

---

## 5. cPanel Node.js App Deployment
- **Application root:** `memsubs`
- **Application startup file:** `backend/dist/backend/src/server.js`
- **Application mode:** `Production`
- Upload `backend/dist/`, `frontend/dist/`, `backend/prisma/`, `backend/package.json`, and run `npm --prefix backend install --omit=dev --ignore-scripts` + `npx prisma generate --schema=./backend/prisma/schema.prisma` before clicking **RESTART**.

---

## 6. Daily MySQL Backup & Verified Restore Runbook

### Automated Daily Backup (Cron at 02:30 IST)
```bash
mysqldump --single-transaction --routines --triggers -u memsubs_user -p memsubs_prod \
  | gzip > /var/backups/memsubs/memsubs_$(date +%F).sql.gz
```
Also back up `MEMSUBS_UPLOAD_DIR` (`/var/www/memsubs-uploads`) alongside the SQL dump.

### Safe Restore Verification (Isolated Test DB First)
```bash
mysql -u root -p -e "CREATE DATABASE IF NOT EXISTS memsubs_restore_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
gunzip -c /var/backups/memsubs/memsubs_YYYY-MM-DD.sql.gz | mysql -u root -p memsubs_restore_test
mysql -u root -p memsubs_restore_test -e "SHOW TABLES; SELECT COUNT(*) FROM businesses; SELECT COUNT(*) FROM members;"
```
