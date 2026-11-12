#!/usr/bin/env bash
# Prima installazione guidata di InventoryOne su una VM Debian/Ubuntu.
# Fa le domande, scrive il file .env, installa Docker se manca, avvia i servizi e pianifica il backup.
#
#   sudo ./scripts/setup.sh
#
# Si può rilanciare in qualsiasi momento: se trova già una configurazione ti chiede cosa fare.
set -euo pipefail

cd "$(dirname "$0")/.."
CRON_DIR="${CRON_DIR:-/etc/cron.d}"   # cambiabile solo per le prove

# ---------- aspetto ----------
if [ -t 1 ]; then B=$'\033[1m'; D=$'\033[2m'; G=$'\033[32m'; Y=$'\033[33m'; R=$'\033[31m'; N=$'\033[0m'; else B=; D=; G=; Y=; R=; N=; fi
say()  { printf '%s\n' "$*"; }
ok()   { printf '%s✔%s %s\n' "$G" "$N" "$*"; }
warn() { printf '%s!%s %s\n' "$Y" "$N" "$*"; }
die()  { printf '%s✘ %s%s\n' "$R" "$*" "$N" >&2; exit 1; }
step() { printf '\n%s%s%s\n' "$B" "$*" "$N"; }

# ---------- domande ----------
# ask VAR "domanda" "predefinito" [validatore]
ask() {
  local __var="$1" __q="$2" __def="${3:-}" __val="${4:-}" __ans
  while true; do
    if [ -n "$__def" ]; then read -r -p "$__q [$__def]: " __ans || die "Input interrotto."; __ans="${__ans:-$__def}"
    else read -r -p "$__q: " __ans || die "Input interrotto."; fi
    if [ -z "$__ans" ]; then warn "Serve un valore."; continue; fi
    if [ -n "$__val" ] && ! "$__val" "$__ans"; then continue; fi
    printf -v "$__var" '%s' "$__ans"; return
  done
}
# ask_yn "domanda" s|n  -> 0 se sì
ask_yn() {
  local q="$1" def="${2:-n}" ans hint
  [ "$def" = "s" ] && hint="S/n" || hint="s/N"
  while true; do
    read -r -p "$q [$hint]: " ans || die "Input interrotto."
    ans="${ans:-$def}"
    case "${ans,,}" in s|si|sì|y|yes) return 0 ;; n|no) return 1 ;; *) warn "Rispondi s oppure n." ;; esac
  done
}

valid_host() {
  local h="$1"
  if [[ "$h" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || [[ "$h" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ ]]; then return 0; fi
  warn "Nome o indirizzo non valido (solo lettere, numeri, punti e trattini)."; return 1
}
valid_email() { [[ "$1" =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ ]] && return 0; warn "Email non valida."; return 1; }
password_problem() {
  local p="$1"
  [ "${#p}" -ge 10 ] || { echo "almeno 10 caratteri"; return; }
  [[ "$p" =~ [a-z] ]] && [[ "$p" =~ [A-Z] ]] && [[ "$p" =~ [0-9] ]] || echo "servono maiuscole, minuscole e almeno un numero"
}
rand() { head -c 96 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c "$1"; }
detect_host() {
  local ip; ip="$(hostname -I 2>/dev/null | awk '{print $1}')"
  if [ -n "$ip" ]; then echo "$ip"; else hostname -f 2>/dev/null || hostname; fi
}
env_get() { [ -f .env ] && grep -E "^$1=" .env | head -1 | cut -d= -f2- || true; }

# ---------- controlli iniziali ----------
[ "$(id -u)" -eq 0 ] || die "Esegui come root:  sudo ./scripts/setup.sh"
[ -f docker-compose.yml ] || die "Non trovo docker-compose.yml: lancia lo script dalla cartella del progetto."
command -v apt-get >/dev/null 2>&1 || warn "Questo script è pensato per Debian/Ubuntu: se Docker è già installato proseguo comunque."

cat <<EOF
${B}InventoryOne — prima installazione${N}
Ti faccio alcune domande (premi Invio per accettare il valore tra parentesi quadre).
Alla fine vedi un riepilogo e confermi prima che io cambi qualcosa.
EOF

# ---------- configurazione già presente? ----------
KEEP_DB_PW="" ; KEEP_SECRET=""
if [ -f .env ]; then
  step "Esiste già una configurazione (.env)"
  say "  1) Tienila e (ri)avvia i servizi — utile dopo un aggiornamento"
  say "  2) Rifai la configurazione (la vecchia viene salvata in .env.bak; il database e le sue password restano)"
  say "  3) Esci"
  while true; do
    read -r -p "Scelta [1]: " c || die "Input interrotto."
    case "${c:-1}" in
      1) RESTART_ONLY=1; break ;;
      2) RESTART_ONLY=0; KEEP_DB_PW="$(env_get DB_PASSWORD)"; KEEP_SECRET="$(env_get SECRET_KEY)"; cp -p .env .env.bak; ok "Copia salvata in .env.bak"; break ;;
      3) exit 0 ;;
      *) warn "Scegli 1, 2 o 3." ;;
    esac
  done
else
  RESTART_ONLY=0
fi

if [ "$RESTART_ONLY" -eq 0 ]; then
  # ---------- indirizzo ----------
  step "1/5  Indirizzo del sito"
  say "Il nome (es. inventario.lan) o l'IP con cui aprirai il sito dal browser."
  say "${D}Con un nome serve un record DNS (o una riga nel file hosts dei PC) che punti a questa VM.${N}"
  ask HOST "Nome o IP" "$(detect_host)" valid_host

  # ---------- HTTPS ----------
  step "2/5  Certificato HTTPS"
  say "  1) Rete interna: certificato emesso da Caddy (il browser avvisa finché non installi il certificato radice)"
  say "  2) Dominio pubblico: certificato gratuito Let's Encrypt (la VM deve essere raggiungibile da Internet sulle porte 80 e 443)"
  while true; do
    read -r -p "Scelta [1]: " c || die "Input interrotto."
    case "${c:-1}" in
      1) CADDY_TLS="internal"; break ;;
      2) if [[ "$HOST" =~ ^[0-9.]+$ ]]; then warn "Let's Encrypt non funziona con un indirizzo IP: serve un nome di dominio."; continue; fi
         ask LE_EMAIL "Email per gli avvisi di scadenza del certificato" "" valid_email; CADDY_TLS="$LE_EMAIL"; break ;;
      *) warn "Scegli 1 o 2." ;;
    esac
  done

  # ---------- amministratore ----------
  step "3/5  Primo amministratore"
  ask ADMIN_EMAIL "Email dell'amministratore" "" valid_email
  GENERATED=0
  say "Password: scrivila (non si vede mentre digiti) oppure premi Invio per farla generare."
  while true; do
    read -r -s -p "Password: " P1 || die "Input interrotto."; echo
    if [ -z "$P1" ]; then ADMIN_PASSWORD="$(rand 14)Aa1"; GENERATED=1; ok "Password generata (te la mostro alla fine)."; break; fi
    prob="$(password_problem "$P1")"
    if [ -n "$prob" ]; then warn "Password troppo debole: $prob."; continue; fi
    read -r -s -p "Ripeti la password: " P2 || die "Input interrotto."; echo
    if [ "$P1" != "$P2" ]; then warn "Le due password non coincidono."; continue; fi
    ADMIN_PASSWORD="$P1"; break
  done

  # ---------- dati ----------
  step "4/5  Dati iniziali"
  SEED_DEMO=0
  if ask_yn "Carico 30 clienti di esempio per provare? (se no, parti da un archivio vuoto)" n; then SEED_DEMO=1; fi

  # ---------- backup ----------
  step "5/5  Copie di sicurezza"
  BACKUP=0 ; BK_TIME="02:30"
  if ask_yn "Pianifico una copia giornaliera del database (si tengono le ultime 14)?" s; then
    BACKUP=1
    while true; do
      ask BK_TIME "A che ora (HH:MM)" "02:30"
      if [[ "$BK_TIME" =~ ^([01][0-9]|2[0-3]):[0-5][0-9]$ ]]; then break; fi
      warn "Scrivi l'ora come HH:MM, per esempio 02:30."
    done
  fi

  # ---------- riepilogo ----------
  step "Riepilogo"
  say "  Indirizzo del sito:    https://$HOST"
  [ "$CADDY_TLS" = "internal" ] && say "  Certificato:           CA interna di Caddy" || say "  Certificato:           Let's Encrypt ($CADDY_TLS)"
  say "  Amministratore:        $ADMIN_EMAIL"
  [ "$GENERATED" -eq 1 ] && say "  Password:              generata automaticamente" || say "  Password:              quella che hai scritto"
  [ "$SEED_DEMO" -eq 1 ] && say "  Dati:                  30 clienti di esempio" || say "  Dati:                  archivio vuoto"
  [ "$BACKUP" -eq 1 ] && say "  Copia giornaliera:     ogni giorno alle $BK_TIME in $(pwd)/backups" || say "  Copia giornaliera:     no"
  echo
  [ -n "$KEEP_DB_PW" ] && warn "Nota: l'amministratore indicato viene creato solo se il database non ha ancora utenti; altrimenti valgono gli utenti già presenti."
  ask_yn "Procedo con l'installazione?" s || { say "Annullato: non ho cambiato nulla."; exit 0; }

  # ---------- scrive .env ----------
  umask 077
  cat > .env <<ENV
SITE_ADDRESS=$HOST
PUBLIC_URL=https://$HOST
CADDY_TLS=$CADDY_TLS
DB_PASSWORD=${KEEP_DB_PW:-$(rand 28)}
SECRET_KEY=${KEEP_SECRET:-$(rand 64)}
ADMIN_EMAIL=$ADMIN_EMAIL
ADMIN_PASSWORD=$ADMIN_PASSWORD
SEED_DEMO=$SEED_DEMO
COOKIE_SECURE=1
SESSION_HOURS=12
ENABLE_DOCS=0
ENV
  chmod 600 .env
  ok "Configurazione scritta in .env (leggibile solo da root)"
else
  HOST="$(env_get SITE_ADDRESS)" ; BACKUP=0 ; GENERATED=0 ; ADMIN_EMAIL="$(env_get ADMIN_EMAIL)"
  ask_yn "Pianifico (o aggiorno) la copia giornaliera del database?" s && { BACKUP=1; ask BK_TIME "A che ora (HH:MM)" "02:30"; }
fi

# ---------- Docker ----------
step "Docker"
if ! command -v docker >/dev/null 2>&1; then
  say "Docker non è installato."
  ask_yn "Lo installo ora con lo script ufficiale di Docker (get.docker.com)?" s || die "Senza Docker non posso continuare."
  command -v apt-get >/dev/null 2>&1 && { apt-get update -y >/dev/null; apt-get install -y curl ca-certificates >/dev/null; }
  curl -fsSL https://get.docker.com | sh
fi
docker compose version >/dev/null 2>&1 || die "Manca il plugin «docker compose»: installa docker-compose-plugin e rilancia."
ok "Docker pronto"

# ---------- firewall ----------
if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then
  if ask_yn "Il firewall ufw è attivo: apro le porte 80 e 443?" s; then ufw allow 80/tcp >/dev/null && ufw allow 443/tcp >/dev/null && ok "Porte 80 e 443 aperte"; fi
fi

# ---------- backup ----------
chmod +x scripts/*.sh deploy/entrypoint.sh 2>/dev/null || true
mkdir -p backups && chmod 700 backups
if [ "${BACKUP:-0}" -eq 1 ]; then
  mm="${BK_TIME#*:}"; hh="${BK_TIME%:*}"
  echo "$((10#$mm)) $((10#$hh)) * * * root cd $(pwd) && ./scripts/backup.sh >> backups/backup.log 2>&1" > "$CRON_DIR/inventoryone-backup"
  chmod 644 "$CRON_DIR/inventoryone-backup"
  ok "Copia giornaliera pianificata alle $BK_TIME"
fi

# ---------- avvio ----------
step "Avvio dei servizi (al primo giro può volerci qualche minuto)"
docker compose up -d --build

printf 'Attendo che il servizio risponda'
READY=0
for _ in $(seq 1 90); do
  if docker compose exec -T app python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/healthz', timeout=3)" >/dev/null 2>&1; then READY=1; break; fi
  printf '.'; sleep 2
done
echo
[ "$READY" -eq 1 ] || die "Il servizio non risponde ancora. Guarda i messaggi con:  docker compose logs app"
ok "Il servizio è attivo"

# ---------- conclusione ----------
step "Fatto!"
say "  Apri:       ${B}https://$HOST${N}"
say "  Email:      $ADMIN_EMAIL"
if [ "${GENERATED:-0}" -eq 1 ]; then
  say "  Password:   ${B}$(env_get ADMIN_PASSWORD)${N}   ${D}(annotala e cambiala dopo il primo accesso: in alto «Cambia password»)${N}"
elif [ "$RESTART_ONLY" -eq 0 ]; then
  say "  Password:   quella che hai scelto"
fi
say
say "Poi:"
say "  • Se il browser avvisa del certificato (rete interna): installa il certificato radice con"
say "      ${D}sudo docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt .${N}"
say "  • Aggiungi i tecnici da «Utenti e registro» e crea i primi clienti."
say "  • Copie di sicurezza:  sudo ./scripts/backup.sh   ·   Ripristino:  sudo ./scripts/restore.sh FILE"
say "  • Password persa:      sudo ./scripts/create-admin.sh reset-password EMAIL"
