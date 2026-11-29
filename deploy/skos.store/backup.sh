#!/bin/sh
# Daily PostgreSQL backup for the SKOS stack in /opt/skos (cron: 30 3 * * * /opt/skos/backup.sh >> /var/log/skos-backup.log 2>&1)
# Backups contain personal data: keep them on this server (RF hosting) or copy them encrypted.
set -eu
cd /opt/skos
KEEP_DAYS="${KEEP_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p backups && chmod 700 backups
FILE="backups/skos-${STAMP}.dump"
C="docker compose --env-file .env"
$C exec -T postgres pg_dump -U skos -d skos --format=custom --compress=9 --no-owner > "$FILE"
$C exec -T postgres pg_restore --list < "$FILE" > /dev/null
echo "$(date -Is) backup written: $FILE ($(wc -c < "$FILE") bytes)"
find backups -name 'skos-*.dump' -type f -mtime +"$KEEP_DAYS" -print -delete
