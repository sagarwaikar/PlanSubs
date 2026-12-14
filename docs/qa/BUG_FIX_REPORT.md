# WAIKORA — Bug Fix Report

**Date:** 2026-12-12

---

## Summary

| Severity | Identified | Fixed | Remaining |
|---|---:|---:|---:|
| Critical | 0 | 0 | 0 |
| High | 1 | 1 | 0 |
| Medium | 3 | 3 | 0 |
| Low | 0 | 0 | 0 |
| **Total** | **4** | **4** | **0** |

---

## Fixed Defects

### BUG-001 (High — Database / Deployment): Missing Baseline MySQL Prisma Migration
- **Root Cause:** `prisma/schema.prisma` was defined for MySQL, but no `prisma/migrations/` folder existed. Running `npx prisma migrate deploy` in production would apply 0 migrations.
- **Impact:** First-time production deployment using `prisma migrate deploy` would leave the MySQL database empty.
- **Fix:** Generated baseline migration `prisma/migrations/20261212000000_init_mysql/migration.sql` (UTF-8 without BOM) via `prisma migrate diff` and added `prisma/migrations/migration_lock.toml` (`provider = "mysql"`).
- **Retest:** Verified in `tests/qa-comprehensive.test.ts` and `npx prisma validate`. **Status: Fixed & Verified.**

### BUG-002 (Medium — Integration / UPI QR): `generateUPILink` Accepted Missing/Invalid VPA and Non-Positive Amounts
- **Root Cause:** `generateUPILink` in `src/lib/utils.ts` interpolated `vpa` and `amount.toFixed(2)` without validating `@` in VPA or checking `Number.isFinite(amount) && amount > 0`.
- **Impact:** Missing UPI configuration or invalid amounts could render broken `upi://pay?pa=&am=-100.00` QR URIs.
- **Fix:** Added strict VPA (`includes("@")`) and finite positive amount validation + 2-decimal rounding; returns `""` on invalid inputs.
- **Retest:** Verified in `tests/qa-comprehensive.test.ts` (valid URI + empty/invalid VPA + `0` / `-100` / `NaN` cases). **Status: Fixed & Verified.**

### BUG-003 (Medium — Integration / WhatsApp): `buildWhatsAppLink` Failed on Indian Numbers with Leading `0`
- **Root Cause:** `buildWhatsAppLink` in `src/lib/utils.ts` only prepended `91` when length was exactly `10`, leaving 11-digit Indian numbers like `09876543210` as `https://wa.me/09876543210`, which WhatsApp rejects.
- **Impact:** WhatsApp reminders failed for members stored with a leading trunk `0`.
- **Fix:** Normalized digits (`replace(/\D/g, "")`) and converted `0XXXXXXXXXX` (11 digits starting with `0`) to `91XXXXXXXXXX`.
- **Retest:** Verified in `tests/qa-comprehensive.test.ts` for 10-digit, leading-`0`, and `+91` formatted numbers. **Status: Fixed & Verified.**

### BUG-004 (Medium — Financial Precision): Potential IEEE-754 Floating-Point Drift in MySQL Partial Payments
- **Root Cause:** `record_payment` in `src/lib/mysql-business-server.ts` performed unrounded `previousPaid + requestedAmount` and `finalAmount - nextPaid` arithmetic.
- **Impact:** Decimal partial payments (e.g., `499.95 + 500.05`) could suffer binary floating-point drift on balance checks.
- **Fix:** Rounded `currentBalance`, `requestedAmount`, `previousPaid`, `nextPaid`, and `nextBalance` to 2 decimal places (`Math.round(val * 100) / 100`).
- **Retest:** Verified in `tests/qa-comprehensive.test.ts` (`499.95 + 500.05` exact zero balance + negative/zero/`NaN`/overpayment rejection). **Status: Fixed & Verified.**
