#!/usr/bin/env bash
# Installa Inventario su una VM Debian/Ubuntu appena creata (come root):
#   sudo ./scripts/install-vm.sh --host inventario.lan --admin-email tu@azienda.it [--demo]
set -euo pipefail

HOST="" ; ADMIN_EMAIL="" ; DEMO=0
while [ $# -gt 0 ]; do
  case "$1" in
    --host) HOST="$2"; shift 2 ;;
    --admin-email) ADMIN_EMAIL="$2"; shift 2 ;;
    --demo) DEMO=1; shift ;;
    *) echo "Opzione sconosciuta: $1"; exit 1 ;;
  esac
done
[ "$(id -u)" -eq 0 ] || { echo "Esegui come root (sudo)."; exit 1; }
[ -n "$HOST" ] && [ -n "$ADMIN_EMAIL" ] || { echo "Uso: $0 --host NOME_O_IP --admin-email EMAIL [--demo]"; exit 1; }

cd "$(dirname "$0")/.."

if ! command -v docker >/dev/null 2>&1; then
  echo ">> Installo Docker (script ufficiale di Docker)"
  apt-get update -y && apt-get install -y curl ca-certificates
  curl -fsSL https://get.docker.com | sh
fi
docker compose version >/dev/null 2>&1 || { echo "Manca il plugin 'docker compose'."; exit 1; }

rand() { head -c 48 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c "$1"; }

if [ -f .env ]; then
  echo ">> Trovato .env esistente: lo lascio com'è."
else
  ADMIN_PASSWORD="$(rand 14)Aa1"
  cat > .env <<ENV
SITE_ADDRESS=$HOST
PUBLIC_URL=https://$HOST
DB_PASSWORD=$(rand 28)
SECRET_KEY=$(rand 64)
ADMIN_EMAIL=$ADMIN_EMAIL
ADMIN_PASSWORD=$ADMIN_PASSWORD
SEED_DEMO=$DEMO
COOKIE_SECURE=1
SESSION_HOURS=12
ENV
  chmod 600 .env
  echo
  echo "============================================================"
  echo " Primo accesso:  https://$HOST"
  echo " Email:          $ADMIN_EMAIL"
  echo " Password:       $ADMIN_PASSWORD"
  echo " (annotala e cambiala subito; è anche nel file .env)"
  echo "============================================================"
  echo
fi

echo ">> Costruisco e avvio i servizi"
docker compose up -d --build

echo ">> Pianifico il backup giornaliero (ore 02:30) in $(pwd)/backups"
chmod +x scripts/*.sh
CRON="30 2 * * * root cd $(pwd) && ./scripts/backup.sh >> backups/backup.log 2>&1"
mkdir -p backups && chmod 700 backups
echo "$CRON" > /etc/cron.d/inventoryone-backup
chmod 644 /etc/cron.d/inventoryone-backup

echo ">> Attendo che il servizio risponda"
for i in $(seq 1 60); do
  if docker compose exec -T app python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/healthz', timeout=3)" >/dev/null 2>&1; then
    echo ">> Pronto: apri https://$HOST"
    exit 0
  fi
  sleep 2
done
echo "Il servizio non risponde ancora: guarda i messaggi con  docker compose logs app"
exit 1
