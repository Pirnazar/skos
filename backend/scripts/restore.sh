#!/usr/bin/env sh
# Restore a pg_dump archive created by scripts/backup.sh. DESTROYS the current database contents.
#
#   ./scripts/restore.sh backups/skos-20260101T030000Z.dump          # dev stack
#   ./scripts/restore.sh backups/skos-20260101T030000Z.dump prod     # production stack
#
# Stop api/worker/scheduler first so nothing writes during the restore; start them again afterwards
# (the migrate service will bring the schema up to the current code version).
set -eu

FILE="${1:?usage: restore.sh <dump-file> [prod]}"
MODE="${2:-dev}"
[ -f "$FILE" ] || { echo "no such file: $FILE" >&2; exit 1; }

if [ "$MODE" = "prod" ]; then
  COMPOSE="docker compose -f docker-compose.prod.yml --env-file .env.production"
else
  COMPOSE="docker compose"
fi

printf 'This will REPLACE database "skos" (%s) with %s. Type RESTORE to continue: ' "$MODE" "$FILE"
read -r answer
[ "$answer" = "RESTORE" ] || { echo "aborted"; exit 1; }

$COMPOSE stop api worker scheduler
$COMPOSE exec -T postgres pg_restore -U skos -d skos --clean --if-exists --no-owner --single-transaction < "$FILE"
$COMPOSE up -d migrate api worker scheduler
echo "restore finished"
