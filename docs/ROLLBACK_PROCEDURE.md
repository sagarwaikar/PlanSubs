# MemSubs — Rollback Procedure

## 1. Application Code Rollback (< 30 Seconds)
Every release built by `deploy/deploy.sh` lives in `/var/www/memsubs/releases/<TIMESTAMP>/`, and the last 5 verified builds are preserved on disk.

1. List available releases:
   ```bash
   ls -1dt /var/www/memsubs/releases/*
   readlink -f /var/www/memsubs/current
   ```
2. Roll back automatically to the previous working release (or specify a release ID):
   ```bash
   sudo -u memsubs /var/www/memsubs/current/deploy/rollback.sh
   # Or target a specific release:
   sudo -u memsubs /var/www/memsubs/current/deploy/rollback.sh 20261206120000
   ```
3. Verify health & logs:
   ```bash
   curl -I https://app.yourdomain.com/login
   sudo -u memsubs pm2 status
   sudo -u memsubs pm2 logs memsubs --lines 50 --nostream
   ```

## 2. Database Migration Rollback Policy
- All MemSubs migrations (`supabase/migrations/*.sql`) follow the **expand-and-contract** pattern (additive, backward-compatible with the currently running app release during deployment).
- **Never run destructive `DROP TABLE` or `TRUNCATE` commands automatically during rollback.**
- For `20261206000000_production_security_hardening.sql`, if an emergency schema rollback is ever required, review the explicit rollback SQL block at the bottom of that file and test it in staging first, or restore from a pre-deployment backup snapshot (`docs/DATABASE_BACKUP_AND_RECOVERY.md`).

## 3. Rollback Verification Checklist (Staging Required Before Production)
- [ ] Deploy release N, confirm HTTP 200 on `/login` and `/api/auth/login`.
- [ ] Deploy release N+1, confirm release directory switches cleanly.
- [ ] Run `deploy/rollback.sh`, confirm `/var/www/memsubs/current` points back to release N and HTTP 200 returns without dropping active connections.
