#!/usr/bin/env bash
# Copia di sicurezza del database in backups/inventario-AAAA-MM-GG.sql.gz (tiene le ultime 14).
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p backups && chmod 700 backups
out="backups/inventario-$(date +%F).sql.gz"
docker compose exec -T db pg_dump -U inventario --clean --if-exists inventario | gzip > "$out.tmp"
mv "$out.tmp" "$out"
ls -1t backups/inventario-*.sql.gz | tail -n +15 | xargs -r rm -f
echo "$(date '+%F %T') backup ok: $out ($(du -h "$out" | cut -f1))"
