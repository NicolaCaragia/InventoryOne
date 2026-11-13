#!/usr/bin/env bash
# Crea un amministratore o reimposta una password dalla riga di comando (per esempio se hai perso l'accesso).
#   sudo /opt/inventoryone/scripts/create-admin.sh create-admin nuovo@azienda.it
#   sudo /opt/inventoryone/scripts/create-admin.sh reset-password utente@azienda.it
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "Esegui come root (sudo)."; exit 1; }
[ $# -eq 2 ] || { echo "Uso: $0 create-admin|reset-password EMAIL"; exit 1; }
set -a; . /etc/inventoryone/inventoryone.env; set +a
cd /opt/inventoryone/backend
exec runuser -u inventoryone --preserve-environment -- /opt/inventoryone/venv/bin/python -m app.cli "$@"
