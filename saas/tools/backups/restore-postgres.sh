#!/usr/bin/env bash
# Restauración de un respaldo de PostgreSQL (T-406 / runbook).
# Uso: CONFIRM=RESTORE RESTORE_FILE=/ruta/postgres-....dump.gz ./restore-postgres.sh
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COMPOSE_FILE="${COMPOSE_FILE:-$SCRIPT_DIR/../../infra/docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-$(dirname "$COMPOSE_FILE")/.env}"

if [[ "${CONFIRM:-}" != "RESTORE" || -z "${RESTORE_FILE:-}" || ! -f "${RESTORE_FILE}" ]]; then
  echo 'Uso: CONFIRM=RESTORE RESTORE_FILE=/ruta/al/respaldo ./restore-postgres.sh' >&2
  exit 1
fi

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a
COMPOSE_ARGS=(-f "$COMPOSE_FILE")
if [[ -n "${COMPOSE_PROJECT:-}" ]]; then COMPOSE_ARGS+=(-p "$COMPOSE_PROJECT"); fi

TMP="$(mktemp)"
trap 'rm -f "$TMP"' EXIT
case "$RESTORE_FILE" in
  *.gz) gzip -dc "$RESTORE_FILE" > "$TMP" ;;
  *.age) age -d -i "${BACKUP_AGE_SECRET_KEY:?Se requiere BACKUP_AGE_SECRET_KEY}" "$RESTORE_FILE" | gzip -dc > "$TMP" ;;
  *) cp "$RESTORE_FILE" "$TMP" ;;
esac

echo 'Deteniendo api y worker…'
docker compose "${COMPOSE_ARGS[@]}" stop api worker
echo 'Restaurando base de datos…'
docker compose "${COMPOSE_ARGS[@]}" exec -T postgres \
  pg_restore --clean --if-exists --no-owner -U "$POSTGRES_USER" -d "$POSTGRES_DB" < "$TMP"
echo 'Levantando api y worker…'
docker compose "${COMPOSE_ARGS[@]}" start api worker
echo 'Verificar /api/v1/readyz y un tenant de prueba antes de reanudar operación.'
