#!/usr/bin/env bash
# ============================================================================
# MemSubs Instant Release Rollback Script (Ubuntu 24.04 LTS)
# Usage: ./deploy/rollback.sh [RELEASE_ID]
#   If RELEASE_ID is omitted, automatically rolls back to the previous release.
# ============================================================================

set -euo pipefail

APP_ROOT="/var/www/memsubs"
RELEASES_DIR="${APP_ROOT}/releases"
CURRENT_TARGET="$(readlink -f "${APP_ROOT}/current" 2>/dev/null || true)"

if [[ -n "${1:-}" ]]; then
  TARGET_DIR="${RELEASES_DIR}/${1}"
else
  TARGET_DIR="$(ls -1dt "${RELEASES_DIR}/"* | grep -v "^${CURRENT_TARGET}$" | head -n 1 || true)"
fi

if [[ -z "${TARGET_DIR}" || ! -d "${TARGET_DIR}" ]]; then
  echo "ERROR: No valid rollback release found in ${RELEASES_DIR}" >&2
  exit 1
fi

echo "==> Rolling back ${APP_ROOT}/current -> ${TARGET_DIR}..."
ln -sfn "${TARGET_DIR}" "${APP_ROOT}/current"
pm2 reload memsubs --update-env
pm2 save

sleep 3
HTTP_CODE="$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:3000/login || true)"
if [[ "${HTTP_CODE}" != "200" ]]; then
  echo "ERROR: Post-rollback health check returned HTTP ${HTTP_CODE}!" >&2
  exit 1
fi

echo "==> Rollback to $(basename "${TARGET_DIR}") succeeded (HTTP 200)."
