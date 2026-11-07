#!/usr/bin/env bash
# Crea un amministratore o reimposta una password dalla riga di comando (se hai perso l'accesso).
#   ./scripts/create-admin.sh create-admin nuovo@azienda.it
#   ./scripts/create-admin.sh reset-password utente@azienda.it
set -euo pipefail
cd "$(dirname "$0")/.."
exec docker compose exec app python -m app.cli "$@"
