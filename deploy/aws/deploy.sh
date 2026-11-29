#!/usr/bin/env bash
# Rebuild and restart the AWS stack (code already synced to /opt/fiduxa).
set -euo pipefail
cd /opt/fiduxa/deploy/hetzner
# MongoDB runs on this server (bundled mongo container). For Atlas instead add:
#   -f ../aws/compose.atlas.yml
C="docker compose -f docker-compose.yml -f ../aws/compose.public.yml --env-file .env"
$C up -d --build --remove-orphans
docker image prune -f >/dev/null
for i in $(seq 1 40); do
  if $C exec -T api wget -qO- http://127.0.0.1:3100/ready >/dev/null 2>&1; then echo "Deploy ok"; exit 0; fi
  sleep 3
done
echo "API did not become ready – check: $C logs api" >&2; exit 1
