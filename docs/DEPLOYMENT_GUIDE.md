# MemSubs — Production Deployment Guide (Ubuntu 24.04 LTS)

## 1. Production Architecture
`Windows Dev -> GitHub Private Repo -> Ubuntu 24.04 LTS VPS -> Nginx (443 HTTPS) -> Next.js (127.0.0.1:3000 via PM2) -> Supabase PostgreSQL`

Next.js NEVER listens on `0.0.0.0` or exposes port `3000` publicly. All external traffic terminates TLS at Nginx.

## 2. Directory Layout on VPS
```text
/var/www/memsubs/
├── releases/
│   ├── 20261206120000/     # Previous working release (kept for rollback)
│   └── 20261206153000/     # Current release
├── shared/
│   └── .env.production     # chmod 600, owned by memsubs:memsubs
└── current -> /var/www/memsubs/releases/20261206153000
```

## 3. One-Time VPS Bootstrap
1. Create non-root app user and directories:
   ```bash
   sudo adduser --disabled-password --gecos "" memsubs
   sudo mkdir -p /var/www/memsubs/{releases,shared} /var/log/memsubs
   sudo chown -R memsubs:memsubs /var/www/memsubs /var/log/memsubs
   ```
2. Install Node.js 20 LTS, PM2, Nginx, and Certbot:
   ```bash
   curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
   sudo apt-get install -y nodejs nginx certbot python3-certbot-nginx git
   sudo npm install -g pm2
   ```
3. Configure `/var/www/memsubs/shared/.env.production` (see `docs/ENVIRONMENT_VARIABLES.md`):
   ```bash
   sudo -u memsubs chmod 600 /var/www/memsubs/shared/.env.production
   ```
4. Apply all 11 SQL migrations in `supabase/migrations/` to your production Supabase project **before** switching traffic (all migrations are additive and compatible with rolling deployments).
5. Install Nginx configuration from `deploy/nginx/memsubs.conf`:
   ```bash
   sudo cp /var/www/memsubs/current/deploy/nginx/memsubs.conf /etc/nginx/sites-available/memsubs
   sudo sed -i 's/app.yourdomain.com/YOUR_REAL_DOMAIN/g' /etc/nginx/sites-available/memsubs
   sudo ln -sfn /etc/nginx/sites-available/memsubs /etc/nginx/sites-enabled/memsubs
   sudo rm -f /etc/nginx/sites-enabled/default
   sudo nginx -t && sudo systemctl reload nginx
   ```
6. Provision Let's Encrypt TLS certificate and verify auto-renewal:
   ```bash
   sudo certbot --nginx -d app.yourdomain.com
   sudo certbot renew --dry-run
   ```
7. Enable PM2 startup on reboot:
   ```bash
   sudo -u memsubs pm2 startup systemd -u memsubs --hp /home/memsubs
   # Run the printed sudo env PATH=... command once
   ```

## 4. Controlled Release Procedure
Always deploy as the non-root `memsubs` user using `deploy/deploy.sh`:
```bash
sudo -u memsubs MEMSUBS_REPO_URL=git@github.com:ORG/memsubs.git /var/www/memsubs/current/deploy/deploy.sh main
```
`deploy/deploy.sh` enforces:
1. Refuses execution as `root`.
2. Verifies all mandatory production environment variables exist and `MEMSUBS_ENABLE_DEMO_AUTH` is NOT `true`.
3. Installs dependencies strictly from `package-lock.json` (`npm ci`).
4. Runs `npx next typegen`, `npx tsc --noEmit`, `npm run lint`, `npm test`, and `NODE_ENV=production npm run build` inside an isolated release folder.
5. Switches `/var/www/memsubs/current` symlink **only if every check passes**.
6. Reloads PM2 gracefully and verifies `http://127.0.0.1:3000/login` returns HTTP `200`.
7. Retains the last 5 releases for instant rollback (`deploy/rollback.sh`).

## 5. DNS & SSL Verification Checklist
- Confirm `A` record for `app.yourdomain.com` (and optional `www`) points to VPS public IPv4 with no conflicting `A`/`AAAA`/`CNAME` records.
- Verify HTTP -> HTTPS 301 redirect: `curl -I http://app.yourdomain.com/login`
- Verify security headers on HTTPS: `curl -I https://app.yourdomain.com/login`
- Verify Supabase Auth **Site URL** is set to `https://app.yourdomain.com` and **Redirect URLs** include `https://app.yourdomain.com/auth/callback`.
