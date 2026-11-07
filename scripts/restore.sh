#!/usr/bin/env bash
# Ripristina il database da una copia:  ./scripts/restore.sh backups/inventario-2026-11-06.sql.gz
# ATTENZIONE: sostituisce tutti i dati attuali.
set -euo pipefail
cd "$(dirname "$0")/.."
[ $# -eq 1 ] && [ -f "$1" ] || { echo "Uso: $0 FILE.sql.gz"; exit 1; }
read -r -p "Questo sostituisce i dati attuali con $1. Scrivi SI per continuare: " ok
[ "$ok" = "SI" ] || { echo "Annullato."; exit 1; }
docker compose stop app
gunzip -c "$1" | docker compose exec -T db psql -U inventario -d inventario -v ON_ERROR_STOP=1
docker compose start app
echo "Ripristino completato."
