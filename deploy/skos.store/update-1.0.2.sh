#!/bin/sh
set -eu
cd /opt/skos
docker image inspect skos-backend:1.0.2 skos-web:1.0.2 >/dev/null
cp releases/1.0.2/compose-next.yml docker-compose.yml
sed -i 's/^SKOS_VERSION=.*/SKOS_VERSION=1.0.2/' .env
# Validate the stock against production before replacing the live services.
docker compose run --rm --no-deps -v /opt/skos/releases/1.0.2/stock.json:/tmp/wb-stock.json:ro api \
  python -m scripts.sync_wildberries_stock --snapshot /tmp/wb-stock.json
docker compose up -d --wait --wait-timeout 120
docker compose cp releases/1.0.2/stock.json api:/tmp/wb-stock.json
docker compose exec -T api python -m scripts.sync_wildberries_stock --snapshot /tmp/wb-stock.json --apply
docker compose cp api:/tmp/stock-report.json releases/1.0.2/stock-report.json
# Drop catalogue responses cached while the stock import was running.
docker compose up -d --no-deps --force-recreate web
docker compose ps
