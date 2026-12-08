#!/usr/bin/env bash
# Resets the public demo to its made-up seed data: users, customers, jobs with their history,
# photos, signatures and report PDFs. Run it once after the first deploy, then every night from
# cron (docs/deploy.md).
#
# The API is stopped first, so no change or upload is half-way through while the tables and the
# file folders are replaced (visitors get a few seconds of 502 at night, and the live map
# reconnects), and started again afterwards, also when the seed fails (the old data then stays:
# the seed replaces everything in one transaction). Restarting the API also ends every shift (they
# live in its memory) and starts the simulated technicians from the depot. The seed refuses to
# run unless ALLOW_DEMO_SEED is true, which compose.yml sets only when DEMO_MODE=true.
set -euo pipefail

cd "$(dirname "$0")"

log() { echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) demo-reset: $*"; }

log 'stopping the API'
docker compose stop api
trap 'log "starting the API"; docker compose up -d --wait api' EXIT

log 'loading the demo data'
docker compose run --rm --no-deps api node dist/db/seed.js
log 'done'
