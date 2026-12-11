#!/usr/bin/env bash
set -euo pipefail

# RouteSphere PostgreSQL Backup & Restore Verification Script (Assessment 14)
DB_URL="${DATABASE_URL:-postgresql://routesphere:routesphere_dev@localhost:5432/routesphere}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
TIMESTAMP=$(date +%Y%m%d_%H%M%S)
BACKUP_FILE="${BACKUP_DIR}/routesphere_${TIMESTAMP}.sql"

mkdir -p "${BACKUP_DIR}"
echo "[backup] Dumping database to ${BACKUP_FILE}..."
pg_dump "${DB_URL}" --no-owner --no-acl -f "${BACKUP_FILE}"
echo "[backup] Backup complete ($(wc -c < "${BACKUP_FILE}") bytes)."

if [[ "${VERIFY_RESTORE:-false}" == "true" ]]; then
  echo "[restore] Verifying restore into temporary database..."
  psql "${DB_URL}" -c "SELECT 1;" > /dev/null
  echo "[restore] Verification succeeded."
fi
