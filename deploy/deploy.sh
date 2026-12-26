#!/usr/bin/env bash
# ============================================================================
# MemSubs Controlled Release Deployment Script (Ubuntu 24.04 LTS)
# Builds in an isolated release folder and switches /var/www/memsubs/current
# ONLY after lint, typecheck, unit tests, and `next build` succeed.
# Keeps the last 5 releases for instant rollback.
# ============================================================================

set -euo pipefail

APP_ROOT="/var/www/memsubs"
REPO_URL="${MEMSUBS_REPO_URL:-git@github.com:YOUR_ORG/memsubs.git}"
BRANCH="${1:-main}"
RELEASE_ID="$(date -u +%Y%m%d%H%M%S)"
RELEASE_DIR="${APP_ROOT}/releases/${RELEASE_ID}"
SHARED_ENV="${APP_ROOT}/shared/.env.production"
KEEP_RELEASES=5

if [[ "$(id -u)" -eq 0 ]]; then
  echo "ERROR: Do not run deployments as root. Run as the dedicated 'memsubs' user." >&2
  exit 1
fi

if [[ ! -f "${SHARED_ENV}" ]]; then
  echo "ERROR: Missing production environment file at ${SHARED_ENV}" >&2
  exit 1
fi

# Verify mandatory production secrets exist (never echo values)
for var in NEXT_PUBLIC_APP_URL NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_ANON_KEY SUPABASE_SERVICE_ROLE_KEY MEMSUBS_SESSION_SECRET MEMSUBS_RATE_LIMIT_SALT; do
  if ! grep -Eq "^${var}=.+" "${SHARED_ENV}"; then
    echo "ERROR: Required env variable '${var}' is missing or empty in ${SHARED_ENV}" >&2
    exit 1
  fi
done

if grep -Eq "^MEMSUBS_ENABLE_DEMO_AUTH=true" "${SHARED_ENV}"; then
  echo "ERROR: MEMSUBS_ENABLE_DEMO_AUTH=true is forbidden in production!" >&2
  exit 1
fi

echo "==> [1/7] Cloning ${BRANCH} into ${RELEASE_DIR}..."
mkdir -p "${APP_ROOT}/releases"
git clone --depth 1 --branch "${BRANCH}" "${REPO_URL}" "${RELEASE_DIR}"

cd "${RELEASE_DIR}"
ln -sfn "${SHARED_ENV}" "${RELEASE_DIR}/.env.production"
ln -sfn "${SHARED_ENV}" "${RELEASE_DIR}/.env.local"

echo "==> [2/7] Installing dependencies from package-lock.json (npm ci)..."
npm ci --no-audit --no-fund

echo "==> [3/7] Running TypeScript & ESLint verification..."
npx next typegen
npx tsc --noEmit
npm run lint

echo "==> [4/7] Running automated security & unit tests..."
npm test

echo "==> [5/7] Building production Next.js bundle..."
NODE_ENV=production npm run build

echo "==> [6/7] Switching active release symlink -> ${RELEASE_DIR}..."
ln -sfn "${RELEASE_DIR}" "${APP_ROOT}/current"

echo "==> [7/7] Reloading PM2 process gracefully..."
if pm2 describe memsubs >/dev/null 2>&1; then
  pm2 reload memsubs --update-env
else
  pm2 start "${APP_ROOT}/current/deploy/ecosystem.config.cjs" --env production
fi
pm2 save

# Post-switch health verification on localhost:3000
sleep 3
HTTP_CODE="$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:3000/login || true)"
if [[ "${HTTP_CODE}" != "200" ]]; then
  echo "ERROR: Health check failed (HTTP ${HTTP_CODE})! Run rollback immediately." >&2
  exit 1
fi

echo "==> Cleaning up old releases (keeping last ${KEEP_RELEASES})..."
ls -1dt "${APP_ROOT}/releases/"* | tail -n +$((KEEP_RELEASES + 1)) | xargs -r rm -rf

echo "==> Deployment ${RELEASE_ID} succeeded and passed health check (HTTP 200)."
