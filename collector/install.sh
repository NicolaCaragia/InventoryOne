#!/usr/bin/env bash
# Installa la VM collector (Debian 12 o successiva), quella esposta su Internet che riceve i rapporti degli agent:
#
#   Caddy :443 (self-signed) → Tornado Webhook Collector → Tornado Engine → archivio → forwarder → InventoryOne
#
#   sudo ./collector/install.sh
#
# Tornado non ha pacchetti pronti: si compila dal sorgente (Rust), una volta sola (15-30 minuti con 2 core).
# Si può rilanciare: aggiorna file e configurazione; webhook dei clienti, archivio e certificato restano.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
TORNADO_REF=${TORNADO_REF:-64a562f324beda1fc6b0ab14b4ba06e286b63008}   # versione di Tornado provata
BUILD_DIR=/opt/tornado-build
APP_DIR=/opt/inventoryone-collector
CONF_DIR=/etc/inventoryone-collector
CONF=$CONF_DIR/collector.conf
DATA_DIR=/var/lib/inventoryone-collector
ENGINE_DIR=/etc/tornado
COLLECTOR_DIR=/etc/tornado_webhook_collector

if [ -t 1 ]; then B=$'\033[1m'; G=$'\033[32m'; Y=$'\033[33m'; R=$'\033[31m'; N=$'\033[0m'; else B=; G=; Y=; R=; N=; fi
say()  { printf '%s\n' "$*"; }
ok()   { printf '%s✔%s %s\n' "$G" "$N" "$*"; }
warn() { printf '%s!%s %s\n' "$Y" "$N" "$*"; }
die()  { printf '%s✘ %s%s\n' "$R" "$*" "$N" >&2; exit 1; }
step() { printf '\n%s%s%s\n' "$B" "$*" "$N"; }
conf_get() { [ -f "$CONF" ] && grep -E "^$1=" "$CONF" | head -1 | cut -d= -f2- || true; }
ask() { local v; read -r -p "$2${3:+ [$3]}: " v || die "Input interrotto."; printf -v "$1" '%s' "${v:-$3}"; }

[ "$(id -u)" -eq 0 ] || die "Lancia lo script con sudo."
. /etc/os-release; case "${ID:-}" in debian|ubuntu) ;; *) die "Sistema non supportato ($ID): serve Debian o Ubuntu." ;; esac
export DEBIAN_FRONTEND=noninteractive

# ---------------------------------------------------------------- domande
step "Configurazione"
say "Questa VM riceve i rapporti degli agent, li archivia e li consegna al database di InventoryOne (VM ToolsCloud)."
ask SITE "Nome o IP con cui gli agent raggiungono questa VM" "$(conf_get PUBLIC_NAME)"
[[ "$SITE" =~ ^[A-Za-z0-9.-]+$ ]] || die "Nome o IP non valido."

# --- database di InventoryOne (PostgreSQL sulla VM ToolsCloud). Vuoto = per ora si archivia soltanto.
say ""
say "Database di InventoryOne (PostgreSQL sulla VM ToolsCloud). Prima, su quella VM: collector/sql/collector-reports.sql"
ask DB_HOST "Indirizzo del database (Invio = nessuno: per ora si archivia soltanto)" "$(conf_get DB_HOST)"
DB_PORT="$(conf_get DB_PORT)"; DB_NAME="$(conf_get DB_NAME)"; DB_USER="$(conf_get DB_USER)"
DB_PASSWORD="$(conf_get DB_PASSWORD)"; DB_SSLMODE="$(conf_get DB_SSLMODE)"
if [ -n "$DB_HOST" ]; then
  [[ "$DB_HOST" =~ ^[A-Za-z0-9.-]+$ ]] || die "Indirizzo del database non valido."
  ask DB_PORT "Porta" "${DB_PORT:-5432}"; [[ "$DB_PORT" =~ ^[0-9]+$ ]] || die "Porta non valida."
  ask DB_NAME "Nome del database" "${DB_NAME:-inventoryone}"
  ask DB_USER "Utente del collector" "${DB_USER:-inventoryone_collector}"
  read -r -s -p "Password dell'utente ${DB_USER}${DB_PASSWORD:+ [Invio = lascia quella attuale]}: " t; echo
  DB_PASSWORD="${t:-$DB_PASSWORD}"; [ -n "$DB_PASSWORD" ] || die "Password mancante."
  ask DB_SSLMODE "Cifratura verso il database: prefer (se disponibile) o require (obbligatoria)" "${DB_SSLMODE:-prefer}"
  [[ "$DB_SSLMODE" =~ ^(disable|prefer|require|verify-ca|verify-full)$ ]] || die "Valore non valido."
fi
ask RETENTION "Giorni per cui tenere l'archivio dei rapporti" "$(conf_get RETENTION_DAYS)"
RETENTION=${RETENTION:-30}; [[ "$RETENTION" =~ ^[0-9]+$ ]] || die "Numero di giorni non valido."

# ---------------------------------------------------------------- pacchetti
step "Pacchetti"
apt-get update -q >/dev/null
apt-get install -y -q build-essential pkg-config libssl-dev git curl ca-certificates openssl python3 python3-psycopg caddy >/dev/null
ok "build-essential, git, openssl, python3 (con psycopg per PostgreSQL), caddy"

# ---------------------------------------------------------------- Tornado
step "Tornado ($TORNADO_REF)"
export RUSTUP_HOME=$BUILD_DIR/rustup CARGO_HOME=$BUILD_DIR/cargo
if [ ! -x $CARGO_HOME/bin/cargo ]; then
  mkdir -p $BUILD_DIR
  curl -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --no-modify-path >/dev/null
  ok "Rust installato in $BUILD_DIR (serve solo per compilare)"
fi
[ -d $BUILD_DIR/src/.git ] || git clone -q https://github.com/WuerthPhoenix/tornado.git $BUILD_DIR/src
git -C $BUILD_DIR/src fetch -q origin && git -C $BUILD_DIR/src checkout -q "$TORNADO_REF"
if [ "$(cat $BUILD_DIR/built-ref 2>/dev/null)" != "$TORNADO_REF" ] || [ ! -x /usr/local/bin/tornado_engine ]; then
  say "Compilo engine e webhook collector (servono almeno 4 GB di RAM, o swap)..."
  # gli avvisi del compilatore (sul codice di Tornado, innocui) vanno nel log, non a schermo
  ( cd $BUILD_DIR/src && $CARGO_HOME/bin/cargo build -q --release -p tornado_engine -p tornado_webhook_collector ) \
    2> $BUILD_DIR/build.log || { tail -n 30 $BUILD_DIR/build.log; die "Compilazione non riuscita (log completo: $BUILD_DIR/build.log)"; }
  systemctl stop tornado-webhook-collector tornado-engine 2>/dev/null || true
  install -s -m 755 $BUILD_DIR/src/target/release/tornado_engine /usr/local/bin/
  install -s -m 755 $BUILD_DIR/src/target/release/tornado_webhook_collector /usr/local/bin/
  echo "$TORNADO_REF" > $BUILD_DIR/built-ref
  ok "Compilato e installato in /usr/local/bin"
else
  ok "Già compilato a questa versione"
fi

# ---------------------------------------------------------------- utente, cartelle, file
step "File e configurazione"
id tornado >/dev/null 2>&1 || useradd --system --home-dir $DATA_DIR --shell /usr/sbin/nologin tornado
install -d -o tornado -g tornado -m 750 $DATA_DIR $DATA_DIR/archive $DATA_DIR/forwarder
install -d -m 755 $APP_DIR $ENGINE_DIR $COLLECTOR_DIR
install -d -o root -g tornado -m 750 $COLLECTOR_DIR/webhooks
# 751: Caddy (utente caddy) deve attraversare la cartella per leggere tls/, ma non può elencarla;
# collector.conf (password del database) resta 640 root:tornado
install -d -o root -g tornado -m 751 $CONF_DIR
install -m 755 "$HERE/bin/forwarder.py" $APP_DIR/forwarder.py
install -m 644 "$HERE/config/webhook_collector/webhook.json.template" $APP_DIR/
install -m 755 "$HERE/bin/collector-client" /usr/local/sbin/collector-client
for f in "$HERE"/config/engine/*.toml; do install -m 644 "$f" $ENGINE_DIR/; done
rm -rf $ENGINE_DIR/rules.d && cp -r "$HERE/config/engine/rules.d" $ENGINE_DIR/rules.d && chmod -R a+rX $ENGINE_DIR
install -m 644 "$HERE/config/webhook_collector/webhook_collector.toml" $COLLECTOR_DIR/
/usr/local/bin/tornado_engine --config-dir=$ENGINE_DIR check >/dev/null || die "Configurazione di Tornado non valida"

# ---------------------------------------------------------------- certificato self-signed (5 anni)
TLS=$CONF_DIR/tls
install -d -o root -g caddy -m 750 $TLS
if [ ! -f $TLS/collector.crt ] || [ "$(conf_get PUBLIC_NAME)" != "$SITE" ]; then
  if [[ "$SITE" =~ ^[0-9.]+$ ]]; then SAN="IP:$SITE"; else SAN="DNS:$SITE"; fi
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 1825 \
    -keyout $TLS/collector.key -out $TLS/collector.crt -subj "/CN=$SITE" -addext "subjectAltName=$SAN" 2>/dev/null
  ok "Certificato self-signed per $SITE, valido 5 anni"
fi
chown root:caddy $TLS/collector.key $TLS/collector.crt; chmod 640 $TLS/collector.key; chmod 644 $TLS/collector.crt
FP=$(openssl x509 -in $TLS/collector.crt -noout -fingerprint -sha256 | cut -d= -f2 | tr -d ':')

( umask 077; cat > $CONF <<CONF
# VM collector (scritto da collector/install.sh). Dopo una modifica:  sudo systemctl restart inventoryone-forwarder

# --- questa VM
PUBLIC_NAME=$SITE
TLS_FINGERPRINT=$FP
RETENTION_DAYS=$RETENTION

# --- database di InventoryOne (PostgreSQL sulla VM ToolsCloud): qui il forwarder consegna i rapporti
#     DB_HOST vuoto = nessuna consegna, si archivia soltanto. Tabella e utente: collector/sql/collector-reports.sql
DB_HOST=$DB_HOST
DB_PORT=${DB_PORT:-5432}
DB_NAME=${DB_NAME:-inventoryone}
DB_USER=${DB_USER:-inventoryone_collector}
DB_PASSWORD=$DB_PASSWORD
DB_SSLMODE=${DB_SSLMODE:-prefer}
CONF
)
chown root:tornado $CONF; chmod 640 $CONF
ok "Configurazione in $CONF"

# ---------------------------------------------------------------- servizi
step "Servizi"
install -m 644 "$HERE"/systemd/*.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable -q tornado-engine tornado-webhook-collector inventoryone-forwarder
systemctl restart tornado-engine inventoryone-forwarder
if ls $COLLECTOR_DIR/webhooks/inv-*.json >/dev/null 2>&1; then systemctl restart tornado-webhook-collector
else systemctl stop tornado-webhook-collector 2>/dev/null || true; fi
sed -e "s|@SITE@|$SITE|g" "$HERE/config/Caddyfile.template" > /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 || die "Caddyfile non valido"
systemctl enable -q caddy && systemctl restart caddy
sleep 2
ss -ltn | grep -q ':443 ' || { journalctl -u caddy -n 15 --no-pager; die "Caddy non è in ascolto sulla 443 (messaggi sopra)"; }
if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then ufw allow 443/tcp >/dev/null; ok "ufw: aperta la 443"; fi
ok "tornado-engine, inventoryone-forwarder e caddy attivi (il collector parte con il primo cliente)"

if [ -n "$DB_HOST" ]; then
  if out=$(sudo -u tornado python3 $APP_DIR/forwarder.py --check 2>&1); then ok "$out"
  else warn "$out"; warn "Controlla su ToolsCloud: collector-reports.sql, listen_addresses, pg_hba.conf e firewall (vedi collector/README.md)"; fi
fi

step "Fatto"
say "Indirizzo per gli agent:   https://$SITE/event/inv-CODICE"
say "Impronta del certificato:  $FP"
say "Primo cliente:             sudo collector-client add CODICE"
say "Stato della consegna:      sudo -u tornado python3 $APP_DIR/forwarder.py --status   (e --check)"
say "Archivio:                  $DATA_DIR/archive/<CLIENTE>/<giorno>.jsonl"
