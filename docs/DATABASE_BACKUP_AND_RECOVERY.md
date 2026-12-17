# MemSubs — Database Backup & Recovery Plan

## 1. Recovery Objectives
- **RPO (Recovery Point Objective):**
  - Supabase Pro (Daily Backups): `<= 24 hours`
  - Supabase Pro + PITR Add-on (Recommended once paying gyms/centres rely on live daily check-ins & payments): `<= 5 minutes`
- **RTO (Recovery Time Objective):** `<= 60 minutes` from incident declaration to verified service restoration.

## 2. Backup Coverage Matrix

| Asset | Backup Mechanism | Frequency | Retention | Storage Location |
|---|---|---|---|---|
| **Supabase PostgreSQL DB** | Supabase Automated Daily Backups (+ optional PITR WAL archiving) | Daily (PITR: continuous) | 7–30 days (per Supabase tier) | Supabase managed off-site encrypted storage |
| **Encrypted Off-Site Logical Dump** | Scheduled `pg_dump` over SSL + `gpg` / `age` encryption uploaded to external object storage (S3 / R2 / Backblaze B2) | Daily at `02:00 UTC` | 30 daily + 6 monthly | Separate cloud storage account (NOT on VPS) |
| **SQL Migrations & Source Code** | Private GitHub repository (protected `main` branch) | Every commit / release tag | Indefinite | GitHub |
| **User-Uploaded Files / Logos / Photos** | Currently stored in DB / planned Supabase Storage bucket (enable bucket versioning + periodic rclone encrypted sync) | Daily | 30 days | Off-site encrypted bucket |
| **Production Config (`.env.production`, Nginx, PM2)** | Encrypted copy in team password manager / secrets vault | On every change | Versioned | Secrets vault (never in GitHub) |

## 3. Off-Site Encrypted Backup Verification Script (Template)
Run from an isolated backup worker or cron (never storing unencrypted dumps on disk):
```bash
#!/usr/bin/env bash
set -euo pipefail
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="/tmp/memsubs_${STAMP}.dump.gpg"
pg_dump "${SUPABASE_DB_DIRECT_SSL_URL}" --format=custom --no-owner --no-privileges \
  | gpg --symmetric --cipher-algo AES256 --batch --passphrase-file /etc/memsubs/backup.passphrase -o "${OUT}"
# Upload to off-site bucket (e.g., rclone copy "${OUT}" r2:memsubs-backups/db/)
shred -u "${OUT}"
```

## 4. Mandatory Restore Test Procedure (Required Before Go-Live)
> **Rule:** Backups are considered **unverified** until a restore test succeeds in staging.

1. Spin up an isolated staging Supabase project (or local PostgreSQL 15+ instance).
2. Download the latest encrypted backup from off-site storage and decrypt it.
3. Restore with `pg_restore --clean --if-exists --no-owner -d "$STAGING_DB_URL" backup.dump`.
4. Verify row counts across `businesses`, `profiles`, `members`, `memberships`, `member_payments`, `member_attendance`, `leads`, `import_jobs`, and `export_logs`.
5. Confirm RLS policies and `SECURITY DEFINER` RPCs (`consume_auth_rate_limit`, `consume_qr_attendance_rate_limit`, `submit_public_enquiry`) operate normally.
6. Record restore date, duration (actual RTO), and verifier name in the ops log. Repeat **monthly**.
