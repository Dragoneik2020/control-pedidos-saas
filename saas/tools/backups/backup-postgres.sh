#!/usr/bin/env bash
# Respaldo diario de PostgreSQL del compose de producción (T-406).
# Uso: BACKUP_DIR=/var/backups/control-pedidos-saas ./backup-postgres.sh
# Requiere docker compose y acceso al .env del servicio en Dokploy.
set -euo pipefail
umask 077

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COMPOSE_FILE="${COMPOSE_FILE:-$SCRIPT_DIR/../../infra/docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-$(dirname "$COMPOSE_FILE")/.env}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/control-pedidos-saas}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
COMPOSE_ARGS=(-f "$COMPOSE_FILE")

if [[ ! -f "$ENV_FILE" ]]; then
  echo "No se encontró el archivo de entorno: $ENV_FILE" >&2
  exit 1
fi
set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a
if [[ -n "${COMPOSE_PROJECT:-}" ]]; then COMPOSE_ARGS+=(-p "$COMPOSE_PROJECT"); fi

mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
TMP="$(mktemp "$BACKUP_DIR/.postgres-$STAMP.XXXXXX")"
trap 'rm -f "$TMP" "$TMP.gz" "$TMP.gz.age"' EXIT

docker compose "${COMPOSE_ARGS[@]}" exec -T postgres \
  pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner > "$TMP"
gzip -c "$TMP" > "$TMP.gz"
rm -f "$TMP"

if [[ -n "${BACKUP_AGE_PUBLIC_KEY:-}" ]] && command -v age >/dev/null 2>&1; then
  age -r "$BACKUP_AGE_PUBLIC_KEY" -o "$TMP.gz.age" "$TMP.gz"
  FINAL="$BACKUP_DIR/postgres-$STAMP.dump.gz.age"
  mv "$TMP.gz.age" "$FINAL"
  rm -f "$TMP.gz"
else
  FINAL="$BACKUP_DIR/postgres-$STAMP.dump.gz"
  mv "$TMP.gz" "$FINAL"
fi

find "$BACKUP_DIR" -maxdepth 1 -type f -name 'postgres-*.dump*' -mtime "+$RETENTION_DAYS" -delete
echo "Respaldo creado: $FINAL"
