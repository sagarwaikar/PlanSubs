# MemSubs Backup & Recovery Guide

Database, uploaded-file, and environment backups are the responsibility of the hosting/server operator, outside the application codebase.

---

## Existing

- **In-App Backup Module:** **Not present** (intentionally excluded from application scope).
- **Automated Backup Cron / Scripts in Repo:** **Not present**.
- **Manual Business Data Exports (Application Feature):**
  - Authenticated Super Admin and Business Admin users can export CSV / Excel (`.xlsx`) reports via `/api/admin/exports/generate` and `/api/business/exports/generate` (`src/lib/export-server.ts`). These are operational exports, **not** full database backups.
- **Source Code Version Control:** Tracked in Git (`origin` remote on GitHub; `.gitignore` excludes `.env*` while keeping `.env.example` tracked).
- **Uploaded Files Path:** Private member photos are stored on disk at `MEMSUBS_UPLOAD_DIR` (or `.memsubs-local-data/member-photos` in local dev, verified in `src/app/api/business/members/[id]/photo/route.ts` and `src/app/api/admin/businesses/[id]/members/route.ts`).

---

## Recommended (not implemented)

All items below are operational recommendations for your hosting provider / VPS administrator (**To confirm** exact schedule and storage provider on your server):

### 1. MySQL Database Backups
- **Method:** Daily logical dumps with `mysqldump --single-transaction --routines --triggers --databases <db_name> | gzip > memsubs_$(date +%F).sql.gz` (or managed cloud MySQL automated snapshots with point-in-time recovery).
- **Frequency:** Daily automated backups plus a manual snapshot before any `prisma migrate deploy`.
- **Retention:** Keep at least 7 daily, 4 weekly, and 3 monthly encrypted off-server copies.

### 2. Uploaded Member Photos (`MEMSUBS_UPLOAD_DIR`)
- **Method:** Nightly incremental sync (`rsync` or object-storage sync) of `MEMSUBS_UPLOAD_DIR` to off-server encrypted backup storage.

### 3. Environment Configuration & Secrets
- **Method:** Store production `.env` values (`DATABASE_URL`, `MEMSUBS_SESSION_SECRET`, `MEMSUBS_RATE_LIMIT_SALT`, `MEMSUBS_UPLOAD_DIR`) in an encrypted password manager or secrets vault — never in Git.
- **Note:** Rotating `MEMSUBS_SESSION_SECRET` invalidates active signed sessions; coordinate with a maintenance window.

### 4. Restoration & Recovery Verification
1. Provision a clean staging/recovery MySQL database (never overwrite production blindly).
2. Restore the latest `.sql.gz` dump: `gunzip < backup.sql.gz | mysql -u <user> -p <db_name>`.
3. Restore `MEMSUBS_UPLOAD_DIR` with matching service-user ownership and permissions.
4. Run `npx prisma migrate status` to confirm schema alignment.
5. Boot the app in staging and verify login, member counts, payment ledger totals, and photo rendering.
6. Test restoration quarterly on an isolated staging environment.
