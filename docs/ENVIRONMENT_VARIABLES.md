# WAIKORA — Environment Variables & Secrets Management

## 1. Complete Environment Variable Reference

| Variable | Scope | Required in Prod? | Purpose & Fail-Safe Behavior |
|---|---|---|---|
| `NEXT_PUBLIC_APP_URL` | Public (Client + Server) | **Yes** | Canonical HTTPS URL (e.g., `https://app.yourdomain.com`) used for public enquiry links, QR links, and auth redirects. |
| `NEXT_PUBLIC_SUPABASE_URL` | Public (Client + Server) | **Yes** | Supabase project HTTPS URL (`https://<ref>.supabase.co`). Used by SSR/browser Supabase clients and `next.config.ts` CSP `connect-src`/`img-src`. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public (Client + Server) | **Yes** | Supabase publishable anon key (safe for browser **only** when RLS is strictly enforced on all tables). |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server-Only Secret** | **Yes** | Admin Postgres/Auth client (`src/lib/supabase/admin.ts`, guarded by `import "server-only"`). **NEVER** expose to client bundles or reuse as an HMAC secret. |
| `WAIKORA_SESSION_SECRET` | **Server-Only Secret** | **Yes** | Dedicated >= 32-char random secret (`openssl rand -hex 32`) for HMAC session signing. Fails closed (throws) in production if missing or short. |
| `WAIKORA_RATE_LIMIT_SALT` | **Server-Only Secret** | **Yes** | Dedicated >= 32-char random secret (`openssl rand -hex 32`) used by `hashRateLimitKey()` (`src/lib/security.ts`) for keying IP/phone rate-limit buckets. |
| `WAIKORA_ENABLE_DEMO_AUTH` | Server-Only | **Must be `false`** | Disables local demo accounts & 1-click demo UI. Automatically forced `false` in production whenever Supabase is configured. |
| `NEXT_PUBLIC_RAZORPAY_KEY_ID` | Public | Optional | Razorpay key ID (leave blank when using manual UPI/Cash payments). |
| `RAZORPAY_KEY_SECRET` | **Server-Only Secret** | Optional | Razorpay webhook/API secret (leave blank if unused). |
| `NEXT_PUBLIC_SENTRY_DSN` | Public | Recommended | Sentry browser & server DSN for production error tracking. |
| `SENTRY_AUTH_TOKEN` | **CI/Build Secret** | Optional | Used only at build time to upload source maps to Sentry. |

### Development-Only Variables (MUST NOT Exist in Production)
- `WAIKORA_DEV_ADMIN_USERNAME`
- `WAIKORA_DEV_ADMIN_PASSWORD`

## 2. Secrets Management Checklist
- [ ] `.env.local` and `.env.production` are ignored by `.gitignore` (`!.env.example` keeps the safe template tracked).
- [ ] Production secrets live ONLY in `/var/www/waikora/shared/.env.production` with `chmod 600` owned by `waikora:waikora`.
- [ ] Generate unique random values per environment (never share staging and production secrets):
  ```bash
  openssl rand -hex 32
  ```
- [ ] Rotate `WAIKORA_SESSION_SECRET`, `WAIKORA_RATE_LIMIT_SALT`, and `SUPABASE_SERVICE_ROLE_KEY` every 90 days or immediately upon any suspected leak or team offboarding.
- [ ] Never log `process.env`, Authorization headers, cookies, passwords, or JWTs (`logAndBuildSafeError` in `src/lib/security.ts` strips Bearer tokens and JWTs automatically).
