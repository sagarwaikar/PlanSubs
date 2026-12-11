# WAIKORA — Disaster Recovery Plan

## 1. Failure Scenarios & Recovery Runbooks

### Scenario A: VPS Hardware / OS Failure or Compromise
1. Provision a fresh Ubuntu 24.04 LTS VPS and apply `docs/VPS_SERVER_HARDENING.md` (SSH keys, UFW, Nginx, Node 20, PM2).
2. Retrieve `.env.production` from the team secrets vault into `/var/www/waikora/shared/.env.production` (`chmod 600`).
3. If compromise is suspected, **immediately rotate** `SUPABASE_SERVICE_ROLE_KEY`, `WAIKORA_SESSION_SECRET`, `WAIKORA_RATE_LIMIT_SALT`, and GitHub deploy keys before deploying.
4. Run `deploy/deploy.sh main`, install `deploy/nginx/waikora.conf`, issue TLS certificate via Certbot, and update DNS `A` record to the new VPS IP.
5. Verify `/login`, Super Admin login, Business Admin login, QR check-in, and Public Enquiry endpoints over HTTPS.

### Scenario B: Accidental Data Corruption / Bad Database Change
1. Immediately pause deployments (`pm2 stop waikora` if active corruption is ongoing).
2. Use Supabase PITR (preferred, target timestamp right before corruption) or restore the latest verified encrypted backup into a recovery DB (`docs/DATABASE_BACKUP_AND_RECOVERY.md`).
3. Extract affected tenant/table data cleanly or promote the restored database.
4. Verify tenant isolation and financial ledger consistency (`member_payments`, `memberships`, `saas_payments`), then resume traffic.

### Scenario C: Broken Application Release
- Execute `deploy/rollback.sh` immediately (see `docs/ROLLBACK_PROCEDURE.md`) — restores previous working build in `< 30 seconds`.

### Scenario D: Supabase Region Outage
- Because WAIKORA fails closed in production when Supabase is unreachable (never falling back to demo data), display maintenance notice via Nginx static fallback page until Supabase recovers, monitor `status.supabase.com`, and verify pending webhook/payment integrity once service resumes.

## 2. Recovery Credentials & Ownership
- Store recovery access (VPS provider console, DNS registrar, Supabase Org Owner MFA recovery codes, GitHub admin, off-site backup passphrase) in an encrypted team vault with at least 2 authorized custodians.
- Conduct a tabletop or staging DR drill every quarter.
