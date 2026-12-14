# WAIKORA — Database & Prisma Test Report

**Date:** 2026-12-12

---

## 1. Schema & Migration Verification

- **`npx prisma validate`:** Passed (`prisma/schema.prisma` valid for `provider = "mysql"`).
- **`npx prisma generate`:** Passed (Prisma Client `6.19.3` generated cleanly).
- **Baseline SQL Migration (Fixed in QA):**
  - **Defect Found:** `prisma/migrations/` was missing, which would cause `npx prisma migrate deploy` to apply 0 migrations on a fresh MySQL database.
  - **Resolution:** Generated UTF-8 (no-BOM) baseline migration at `prisma/migrations/20261212000000_init_mysql/migration.sql` (34,474 bytes) and `prisma/migrations/migration_lock.toml` (`provider = "mysql"`), verified in `tests/qa-comprehensive.test.ts`.

---

## 2. Schema Integrity & MySQL Compatibility Audit

- **26 Relational Models:** All tables use `CHAR(36)` UUID primary/foreign keys, explicit `@map` snake_case column names, and `DECIMAL(10,2)` currency columns (`plan_fee`, `discount`, `final_amount`, `paid_amount`, `balance_amount`, `amount`, `price`).
- **MySQL Surrogate Uniqueness Constraints:**
  - `User.activeAdminBizId` enforces at most 1 active `business_admin` per business.
  - `MembershipPause.activePauseMembershipId` enforces at most 1 active pause per membership.
  - `Notification.businessScopeKey` enforces unique `[recipientRole, businessScopeKey, dedupeKey]` even when `businessId` is `NULL` for Super Admin.
- **Transactional Integrity:**
  - Member creation and lead conversion lock the business row (`SELECT id FROM businesses WHERE id = ? FOR UPDATE`) to prevent concurrent capacity bypass.
  - Member payment recording locks the membership row (`SELECT id FROM memberships WHERE id = ? AND business_id = ? FOR UPDATE`) and rounds currency math to 2 decimals.
  - Membership renewals preserve prior `memberships` and `member_payments` rows non-destructively.

---

## 3. Data Migration Script Verification (`scripts/migrate-supabase-to-mysql.ts`)

Verified in `tests/mysql-stage6-migration.test.ts`:
- `--dry-run` validates without mutating target tables.
- `--apply` inserts in strict FK dependency order with `skipDuplicates: true` (idempotent on re-run).
- `--verify` compares row counts and separate `saas_payments` vs `member_payments` financial totals.

---

## 4. Environment Limitation (Blocked Check)

- **Live MySQL Server Connection:** No local MySQL/MariaDB server is installed on this Windows workstation. All MySQL Prisma server modules were verified against in-memory Prisma mocks. Before launch, run `npx prisma migrate deploy` and `npx tsx prisma/seed.ts` against the target MySQL `8.0+` / MariaDB `10.6+` server and verify live CRUD operations.
