# WAIKORA — Production Monitoring & Maintenance Guide

## 1. Monitoring Stack Recommendations
1. **Application Error Monitoring (Sentry):**
   - Set `NEXT_PUBLIC_SENTRY_DSN` in `/var/www/waikora/shared/.env.production`.
   - Configure `beforeSend` scrubbing to strip `cookies`, `authorization`, `password`, `phone`, and `email` PII before transmission.
   - Surface `WK-ERR-*` correlation IDs from `logAndBuildSafeError()` (`src/lib/security.ts`) and Next.js `error.digest` (`src/app/global-error.tsx`) for fast support triage.
2. **External Uptime & SSL Monitoring:**
   - Monitor `https://app.yourdomain.com/login` (HTTP 200 every 60s) via UptimeRobot, Better Stack, or Checkly.
   - Enable TLS certificate expiration alerts (14 days and 7 days before expiry).
3. **PM2 & Node.js Process Health:**
   - Logs stored in `/var/log/waikora/pm2-out.log` and `/var/log/waikora/pm2-error.log` (rotated daily via `logrotate`).
   - Alert on unexpected PM2 restarts (`pm2 status` restart count spikes) or RSS approaching `max_memory_restart: 768M`.
4. **Nginx & VPS Resource Monitoring:**
   - Monitor `/var/log/nginx/waikora.error.log` for `502`/`504` upstream errors and `limiting requests` rate-limit spikes (brute-force indicator).
   - Alert when VPS disk usage > 80%, RAM > 85%, or sustained CPU > 85% for 5 minutes (Netdata, Grafana Cloud Agent, or Prometheus Node Exporter).
5. **Supabase Database Monitoring:**
   - Review Supabase Dashboard -> Reports -> Database & API weekly for slow queries, connection pool saturation, disk growth, and Security Advisor checks.

## 2. Realistic VPS Sizing & Scaling Thresholds
- **Starter Production (1–30 active businesses, < 10k members total):** 2 vCPU, 2–4 GB RAM, 40 GB NVMe SSD (Ubuntu 24.04 LTS), 1 PM2 instance (`768M` cap), Supabase Pro.
- **Growth Scale (30–200 active businesses, concurrent imports/exports):** 4 vCPU, 8 GB RAM, 2–3 PM2 cluster instances (all auth, QR, and enquiry rate limits use PostgreSQL RPCs so multi-instance scaling works safely without sticky sessions).
- **Primary Performance Watchpoints:**
  - 5,000-row Excel/CSV imports & 10,000-row XLSX exports are CPU/RAM intensive — monitor latency and enforce Nginx `60s` timeout.
  - Add UI pagination and keyset DB pagination before any single business exceeds 1,000–2,000 active members.

## 3. Routine Maintenance Cadence
- **Daily (Automated):** Supabase DB backup, off-site encrypted `pg_dump`, unattended OS security patches, log rotation.
- **Weekly:** Review Sentry error volume, auth `401`/`429` spikes, VPS disk/RAM trends, and Certbot timer (`systemctl status certbot.timer`).
- **Monthly:** Run staging DB restore test (`docs/DATABASE_BACKUP_AND_RECOVERY.md`), run `npm audit` and review Dependabot/GitHub security alerts, review Super Admin activity logs.
- **Quarterly:** Rotate application secrets (`WAIKORA_SESSION_SECRET`, `WAIKORA_RATE_LIMIT_SALT`) and run a staging rollback + DR drill.
