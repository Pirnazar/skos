#!/usr/bin/env sh
# PostgreSQL backup (custom format, compressed). Run on the server from the backend directory, e.g. daily via cron:
#   0 3 * * *  cd /opt/skos/backend && ./scripts/backup.sh prod >> /var/log/skos-backup.log 2>&1
#
#   ./scripts/backup.sh            # dev stack (docker-compose.yml)
#   ./scripts/backup.sh prod       # production stack (docker-compose.prod.yml + .env.production)
#
# Backups contain personal data: store them encrypted, in RF, with restricted access, and rotate them according to
# the retention policy (KEEP_DAYS). Media files live in S3 — back them up with the provider's versioning/replication
# or `rclone sync` (see docs/deployment.md).
set -eu

MODE="${1:-dev}"
KEEP_DAYS="${KEEP_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p backups

if [ "$MODE" = "prod" ]; then
  COMPOSE="docker compose -f docker-compose.prod.yml --env-file .env.production"
else
  COMPOSE="docker compose"
fi

FILE="backups/skos-${STAMP}.dump"
$COMPOSE exec -T postgres pg_dump -U skos -d skos --format=custom --compress=9 --no-owner > "$FILE"
# Sanity check: the archive must be readable by pg_restore.
$COMPOSE exec -T postgres pg_restore --list < "$FILE" > /dev/null
echo "backup written: $FILE ($(wc -c < "$FILE") bytes)"

find backups -name 'skos-*.dump' -type f -mtime +"$KEEP_DAYS" -print -delete
