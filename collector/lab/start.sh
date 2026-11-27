#!/usr/bin/env bash
# Laboratorio della VM collector in WSL, con la configurazione vera di collector/config:
#   webhook collector (localhost:8080) → engine → archivio → forwarder → PostgreSQL (localhost:55432)
# Il PostgreSQL è un'istanza di prova con tabella e utente creati da collector/sql/collector-reports.sql,
# come sulla VM ToolsCloud. Senza Caddy e certificato: gli agent di prova inviano in http://localhost.
#   start.sh LAB_DIR_WSL     (lo lancia Start-Lab.ps1)
set -euo pipefail
LAB=${1:?cartella del laboratorio}
SRC="$(cd "$(dirname "$0")/.." && pwd)"
BIN=${TORNADO_BIN:-/root/tornado-src/target/release}
PGBIN=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)
RUN=/tmp/collector-lab
PGDATA=/var/tmp/collector-lab-pg     # fuori da /mnt/c: PostgreSQL vuole permessi Unix veri
[ -x $BIN/tornado_engine ] || { echo "Tornado non compilato in $BIN"; exit 1; }
[ -x "$PGBIN/postgres" ] || { echo "PostgreSQL non installato (apt install postgresql)"; exit 1; }
python3 -c 'import psycopg' 2>/dev/null || { echo "Manca psycopg (apt install python3-psycopg)"; exit 1; }

bash <(tr -d '\r' < "$SRC/lab/stop.sh") >/dev/null 2>&1 || true
rm -rf $RUN && mkdir -p $RUN/engine $RUN/collector/webhooks $LAB/archive $LAB/forwarder
cp -r "$SRC/config/engine/." $RUN/engine/
cp "$SRC/config/webhook_collector/webhook_collector.toml" $RUN/collector/
find $RUN -type f -exec sed -i 's/\r$//' {} +
sed -i "s#^base_path = .*#base_path = \"$LAB/archive\"#" $RUN/engine/archive_executor.toml

TOKEN=$(tr -d '\r\n' < $LAB/.token-agent)
DBPW=$(tr -d '\r\n' < $LAB/.password-db)

# --- PostgreSQL di prova (al posto di quello della VM ToolsCloud), con password vera per le connessioni TCP
if [ ! -d $PGDATA/data ]; then
  mkdir -p $PGDATA && chown postgres $PGDATA
  runuser -u postgres -- $PGBIN/initdb -D $PGDATA/data -U postgres --auth-local=trust --auth-host=scram-sha-256 >/dev/null
fi
runuser -u postgres -- $PGBIN/pg_ctl -D $PGDATA/data -o "-p 55432 -k $PGDATA -c listen_addresses=127.0.0.1" -l $PGDATA/log -w start >/dev/null
# niente avvisi «esiste già» a ogni avvio: solo warning ed errori (runuser -u mantiene l'ambiente)
export PGOPTIONS='-c client_min_messages=warning'
PSQL="runuser -u postgres -- psql -h $PGDATA -p 55432 -X -q"
$PSQL -tAc "select 1 from pg_database where datname='inventoryone'" | grep -q 1 || $PSQL -c "create database inventoryone"
$PSQL -tAc "select 1 from pg_roles where rolname='inventoryone'" | grep -q 1 || $PSQL -c "create role inventoryone login"   # come l'utente di InventoryOne
tr -d '\r' < "$SRC/sql/collector-reports.sql" > $RUN/collector-reports.sql && chmod 644 $RUN/collector-reports.sql
$PSQL -d inventoryone -v ON_ERROR_STOP=1 -v pw="$DBPW" -f $RUN/collector-reports.sql >/dev/null

# --- il webhook del cliente LAB01, creato con lo stesso comando della VM (in modalità prova)
tr -d '\r' < "$SRC/bin/collector-client" > $RUN/collector-client
COLLECTOR_TEST=1 WEBHOOKS=$RUN/collector/webhooks COLLECTOR_CONF=/dev/null \
  TEMPLATE=<(tr -d '\r' < "$SRC/config/webhook_collector/webhook.json.template") bash $RUN/collector-client add LAB01 "Laboratorio Srl" >/dev/null
sed -i "s/\"token\": \".*\"/\"token\": \"$TOKEN\"/" $RUN/collector/webhooks/inv-LAB01.json

cat > $RUN/collector.conf <<CONF
DB_HOST=127.0.0.1
DB_PORT=55432
DB_NAME=inventoryone
DB_USER=inventoryone_collector
DB_PASSWORD=$DBPW
DB_SSLMODE=prefer
ARCHIVE_DIR=$LAB/archive
STATE_FILE=$LAB/forwarder/state.json
REJECTED_DIR=$LAB/forwarder/rejected
RETENTION_DAYS=30
INTERVAL=5
CONF
tr -d '\r' < "$SRC/bin/forwarder.py" > $RUN/forwarder.py
COLLECTOR_CONF=$RUN/collector.conf python3 $RUN/forwarder.py --check

$BIN/tornado_engine --config-dir=$RUN/engine check >/dev/null
start() { setsid nohup "$@" < /dev/null & }
start $BIN/tornado_engine --config-dir=$RUN/engine daemon > $RUN/engine.log 2>&1
sleep 3
start $BIN/tornado_webhook_collector --config-dir=$RUN/collector --webhooks-dir=/webhooks/ > $RUN/collector.log 2>&1
COLLECTOR_CONF=$RUN/collector.conf start python3 -u $RUN/forwarder.py > $RUN/forwarder.log 2>&1
sleep 2
for p in 4747:engine 8080:collector 55432:PostgreSQL; do
  ss -ltn | grep -q "127.0.0.1:${p%%:*} " && echo "in ascolto: ${p#*:} (127.0.0.1:${p%%:*})" || { echo "NON partito: ${p#*:}"; exit 1; }
done
pgrep -f "$RUN/forwarder.py" >/dev/null && echo "attivo: forwarder (un giro ogni 5 secondi)" || { echo "NON partito: forwarder"; cat $RUN/forwarder.log; exit 1; }
