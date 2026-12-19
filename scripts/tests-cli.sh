#!/bin/sh
# Een commando in de cli-container van de testomgeving (pnpm env:start).
# Rechtstreeks met docker exec: `wp-env run` vraagt eerst online de nieuwste
# WordPress-versie op, en dat faalt soms.
#   scripts/tests-cli.sh wp post list
set -e
container=$(docker ps --format '{{.Names}}' | grep -E '^wp-env-foto_album-[0-9a-f]+-cli-1$' | head -n 1)
if [ -z "$container" ]; then
  echo "De testomgeving draait niet: pnpm env:start" >&2
  exit 1
fi
exec docker exec "$container" "$@"
