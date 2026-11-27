#!/usr/bin/env bash
# Laboratorio della VM collector in WSL, con la configurazione vera di collector/config:
#   webhook collector (localhost:8080) → engine → archivio → forwarder → InventoryOne finto (localhost:18000)
# Senza Caddy e certificato: gli agent di prova inviano in http://localhost.
#   start.sh LAB_DIR_WSL     (lo lancia Start-Lab.ps1)
set -euo pipefail
LAB=${1:?cartella del laboratorio}
SRC="$(cd "$(dirname "$0")/.." && pwd)"
BIN=${TORNADO_BIN:-/root/tornado-src/target/release}
RUN=/tmp/collector-lab
[ -x $BIN/tornado_engine ] || { echo "Tornado non compilato in $BIN"; exit 1; }

"$SRC/lab/stop.sh" >/dev/null 2>&1 || true
rm -rf $RUN && mkdir -p $RUN/engine $RUN/collector/webhooks $LAB/archive $LAB/forwarder
cp -r "$SRC/config/engine/." $RUN/engine/
cp "$SRC/config/webhook_collector/webhook_collector.toml" $RUN/collector/
find $RUN -type f -exec sed -i 's/\r$//' {} +
sed -i "s#^base_path = .*#base_path = \"$LAB/archive\"#" $RUN/engine/archive_executor.toml

TOKEN=$(tr -d '\r\n' < $LAB/.token-agent)
INGEST=$(tr -d '\r\n' < $LAB/.token-ingest)
# il webhook del cliente LAB01, creato con lo stesso comando della VM (in modalità prova)
tr -d '\r' < "$SRC/bin/collector-client" > $RUN/collector-client
COLLECTOR_TEST=1 WEBHOOKS=$RUN/collector/webhooks COLLECTOR_CONF=/dev/null \
  TEMPLATE=<(tr -d '\r' < "$SRC/config/webhook_collector/webhook.json.template") bash $RUN/collector-client add LAB01 "Laboratorio Srl" >/dev/null
sed -i "s/\"token\": \".*\"/\"token\": \"$TOKEN\"/" $RUN/collector/webhooks/inv-LAB01.json

cat > $RUN/collector.conf <<CONF
INVENTORYONE_URL=http://127.0.0.1:18000
INGEST_TOKEN=$INGEST
ARCHIVE_DIR=$LAB/archive
STATE_FILE=$LAB/forwarder/state.json
REJECTED_DIR=$LAB/forwarder/rejected
RETENTION_DAYS=30
INTERVAL=5
CONF

$BIN/tornado_engine --config-dir=$RUN/engine check >/dev/null
start() { setsid nohup "$@" < /dev/null & }
start $BIN/tornado_engine --config-dir=$RUN/engine daemon > $RUN/engine.log 2>&1
start python3 "$SRC/lab/fake_inventoryone.py" 18000 "$INGEST" $LAB/inventoryone-ricevuti.jsonl $LAB/inventoryone-spento > $RUN/fake.log 2>&1
sleep 3
start $BIN/tornado_webhook_collector --config-dir=$RUN/collector --webhooks-dir=/webhooks/ > $RUN/collector.log 2>&1
COLLECTOR_CONF=$RUN/collector.conf start python3 -u "$(tr -d '\r' < "$SRC/bin/forwarder.py" > $RUN/forwarder.py; echo $RUN/forwarder.py)" > $RUN/forwarder.log 2>&1
sleep 2
for p in 4747:engine 8080:collector 18000:"InventoryOne finto"; do
  ss -ltn | grep -q "127.0.0.1:${p%%:*} " && echo "in ascolto: ${p#*:} (127.0.0.1:${p%%:*})" || { echo "NON partito: ${p#*:}"; exit 1; }
done
pgrep -f "$RUN/forwarder.py" >/dev/null && echo "attivo: forwarder (un giro ogni 5 secondi)" || { echo "NON partito: forwarder"; cat $RUN/forwarder.log; exit 1; }
