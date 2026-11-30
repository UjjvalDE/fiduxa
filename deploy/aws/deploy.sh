#!/usr/bin/env bash
# Rebuild and restart the AWS stack (code already synced to /opt/fiduxa).
set -euo pipefail
cd /opt/fiduxa/deploy/hetzner
# MongoDB runs on this server (bundled mongo container). For Atlas instead add:
#   -f ../aws/compose.atlas.yml
C="docker compose -f docker-compose.yml -f ../aws/compose.public.yml --env-file .env"
$C up -d --build --remove-orphans
docker image prune -f >/dev/null
# Build cache grows with every deploy (11.7 GB on a 20 GB disk on 30 Nov) and
# MongoDB shares that disk – keep only the last 3 days of cache.
docker builder prune -f --filter until=72h >/dev/null || true
for i in $(seq 1 40); do
  if $C exec -T api wget -qO- http://127.0.0.1:3100/ready >/dev/null 2>&1; then echo "Deploy ok"; exit 0; fi
  sleep 3
done
echo "API did not become ready – check: $C logs api" >&2; exit 1
