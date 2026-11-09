# InventoryOne — inventario clienti e asset

Servizio web per gestire **clienti, installazioni dei vendor, host (con iLO), attività** e il **ciclo di vita degli asset fisici** con etichette QR, sul modello di Snipe-IT.
Si usa dal PC e dal telefono: l'interfaccia è un'**app web installabile (PWA)**, pensata prima di tutto per lo schermo di un iPhone.

- **Interfaccia:** React 19 · Vite · Tailwind CSS · TanStack Query · PWA (installabile, a tutto schermo)
- **Backend:** Python 3.12 · FastAPI · SQLAlchemy · Alembic (migrazioni)
- **Database:** PostgreSQL 16
- **Accesso:** HTTPS (Caddy) · utenti locali con ruoli · predisposto per Office 365 / Active Directory
- **Installazione:** Docker Compose in una VM Linux su Proxmox

## Anteprima

Le immagini mostrano i dati di esempio (clienti e nomi inventati) che si caricano con l'opzione `--demo`.

**Sul telefono** (iPhone): barra in basso, schede a misura di dito, scheda dell'asset che si apre scansionando il QR.
![Telefono](docs/screenshots/08-telefono.png)

**Panoramica**: grafici per vendor e versione, con il widget degli host installati.
![Panoramica](docs/screenshots/02-panoramica.png)

**Panoramica dettagliata**: filtri per tecnico, cliente, vendor, versione e tipo; i numeri in alto e l'elenco si aggiornano subito, e si esporta in Excel.
![Panoramica dettagliata](docs/screenshots/03-panoramica-dettagliata.png)

**Dettaglio cliente**: versioni per vendor, elenco delle installazioni, host con iLO e ultime attività.
![Dettaglio cliente](docs/screenshots/04-cliente.png)

**Asset**: elenco con stato, cliente e scadenza della garanzia, con ricerca e filtri.
![Asset](docs/screenshots/05-asset.png)

**Scheda asset** con QR, cambio stato e storico; a destra l'**etichetta** pronta da stampare.
![Scheda asset](docs/screenshots/06-scheda-asset.png)
![Etichetta QR](docs/screenshots/07-etichetta.png)

**Accesso**
<br>
<img src="docs/screenshots/01-login.png" alt="Accesso" width="360">

## Cosa c'è dentro

| Sezione | Cosa fa |
|---|---|
| Panoramica | Grafici per vendor e versione, widget «Host installati» |
| Panoramica dettagliata | Filtri per tecnico, cliente, vendor, versione, tipo; export Excel |
| Asset | Elenco con ricerca e filtri, scheda con stato, storico, QR; etichette stampabili; export Excel; scadenza garanzia |
| Clienti | Dettaglio cliente, installazioni, host, attività; modifica, dismissione, eliminazione |
| Catalogo asset | Per ogni vendor: asset fisici e firmware (elenchi separati). Si sblocca con la password `1111` |
| Utenti e registro | (solo amministratori) utenti, ruoli, tecnici, registro di chi ha fatto cosa |

**Ruoli**

| Ruolo | Può |
|---|---|
| Amministratore | Tutto: utenti, registro, eliminare asset |
| Tecnico | Leggere e modificare clienti, installazioni, host, attività, asset, catalogo |
| Sola lettura | Solo consultare |

**Ciclo di vita di un asset**: `In magazzino → In uso (presso un cliente) → In riparazione → Dismesso`. Ogni passaggio finisce nello storico (chi, quando, nota). Un asset dismesso può tornare solo in magazzino. Solo un asset dismesso si può eliminare (solo amministratore).

**Etichette QR**: dalla scheda dell'asset («Stampa etichetta») o dall'elenco (seleziona più righe → «Etichette QR»). Il QR contiene l'indirizzo `https://tuo-sito/asset/AST-000123`: inquadrandolo con il telefono si apre la scheda (dopo il login). Dimensione predefinita 62×29 mm; si cambia con `?w=…&h=…` nell'indirizzo della pagina etichette.

## Installazione su una VM Proxmox

1. **Crea la VM** (Debian 12 o Ubuntu 24.04, 2 vCPU, 2 GB di RAM, disco da 20 GB, rete in bridge). Attiva *QEMU Guest Agent* nelle opzioni della VM.
2. **Dai un nome o un IP fisso** alla VM (per esempio `inventario.lan`, con un record DNS o nel file `hosts` dei PC).
3. **Copia la cartella del progetto** sulla VM (per esempio con `scp -r inventario-service utente@IP:~/`) ed entra:
   ```bash
   cd inventario-service
   ```
4. **Lancia l'installazione guidata** come root:
   ```bash
   sudo ./scripts/setup.sh
   ```
   (se i file non risultano eseguibili: `chmod +x scripts/*.sh`). Lo script ti fa poche domande: indirizzo del sito, tipo di certificato HTTPS (rete interna o Let's Encrypt), email e password del primo amministratore (o la genera lui), se caricare i clienti di esempio, orario del backup. Mostra un riepilogo e chiede conferma; poi installa Docker se manca, crea il file `.env` con password casuali, apre le porte se c'è `ufw`, avvia i servizi e attende che rispondano. Si può rilanciare: se trova già una configurazione ti chiede se tenerla o rifarla (il database e le sue password restano).
   *Senza domande* (per automatizzare): `sudo ./scripts/install-vm.sh --host inventario.lan --admin-email tu@azienda.it [--demo]`.
5. Apri l'indirizzo che lo script mostra alla fine, accedi e cambia la password (barra in alto → «Cambia password»).

**Certificato HTTPS.** Di base Caddy usa una propria CA interna: il browser mostra un avviso finché non installi il certificato radice sui PC (si trova con `docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt .`). Con un dominio pubblico scegli «Let's Encrypt» nell'installazione guidata (o metti la tua email in `CADDY_TLS` nel `.env`).
**Solo HTTP in LAN** (sconsigliato): metti `COOKIE_SECURE=0` nel `.env` e usa un proxy senza TLS; le password viaggerebbero in chiaro.

### Manutenzione

| Cosa | Comando (nella cartella del progetto) |
|---|---|
| Stato e messaggi | `docker compose ps` · `docker compose logs -f app` |
| Aggiornare l'applicazione | copia i nuovi file, poi `docker compose up -d --build` (le migrazioni del database partono da sole) |
| Copia di sicurezza ora | `./scripts/backup.sh` (file in `backups/`, ne tiene 14; quello notturno è già pianificato alle 02:30) |
| Ripristinare | `./scripts/restore.sh backups/inventario-AAAA-MM-GG.sql.gz` |
| Password persa | `./scripts/create-admin.sh reset-password utente@azienda.it` |

Consigli: copia ogni tanto la cartella `backups/` fuori dalla VM e pianifica anche un backup della VM da Proxmox (*Datacenter → Backup*).

## Usarla sul telefono (app per iPhone e Android)

Non serve l'App Store: si aggiunge il sito alla schermata Home e si apre come un'app, a tutto schermo, con la sua icona.

**Condizione indispensabile: HTTPS con un certificato di cui il telefono si fida.** Senza, iOS non attiva l'app installabile.
- *Dominio pubblico:* scegli «Let's Encrypt» nell'installazione guidata. Il telefono si fida da solo, non c'è altro da fare.
- *Rete interna (certificato di Caddy):* va installato e reso attendibile sul telefono, una volta sola:
  1. Sulla VM: `docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt .` e porta il file `root.crt` sull'iPhone (AirDrop, email o app File).
  2. Aprilo: compare «Profilo scaricato». Vai in **Impostazioni → Generali → VPN e gestione dispositivo**, tocca il profilo e **Installa**.
  3. **Impostazioni → Generali → Info → Impostazioni certificati attendibili**: attiva l'interruttore del certificato radice di Caddy.
  4. Il nome del sito (es. `inventario.lan`) deve essere raggiungibile dal telefono: DNS del router o, fuori sede, VPN aziendale.

**Aggiungerla alla Home**
- *iPhone / iPad:* apri il sito in **Safari** → tasto **Condividi** → **Aggiungi alla schermata Home**. (Se la apri da Safari, l'app te lo ricorda con un avviso che puoi chiudere.)
- *Android:* in Chrome → menu ⋮ → **Installa app**.

**Cosa c'è da sapere**
- Il QR delle etichette apre la scheda dell'asset: inquadrandolo con la fotocamera dell'iPhone si apre in Safari (iOS non apre le app aggiunte alla Home dai link); se non sei collegato ti chiede l'accesso e poi ti porta alla scheda.
- Sul telefono restano in memoria solo l'app (pagine, stili, icone): **i dati dei clienti non vengono mai salvati sul telefono**. Senza rete l'app si apre e avvisa che il server non è raggiungibile.
- Il collegamento resta valido 12 ore; per tenerlo più a lungo metti `SESSION_HOURS=168` nel file `.env` (una settimana) e riavvia con `docker compose up -d`.
- Gli aggiornamenti dell'app arrivano da soli: alla riapertura il telefono scarica la nuova versione.

## Dati e importazione

Il servizio parte **vuoto**. Prima di inserire clienti aggiungi i tecnici (*Utenti e registro → Tecnici*): sono le persone a cui assegni i clienti, non serve che abbiano un accesso. Poi crei i clienti, e per ognuno host, installazioni e attività; gli asset si creano dalla pagina *Asset*.
L'importazione da Excel/CSV non c'è ancora: è il primo passo consigliato se hai già un inventario in un foglio.

## Accesso con Office 365 / Active Directory (prossimo passo)

L'accesso è già separato dal resto: la tabella `users` ha i campi `auth_provider` (`local`, poi `entra` o `ldap`) e `external_id`, e il ruolo resta gestito qui. Per attivarlo servono:
- **Microsoft Entra ID (Office 365):** in Azure una *registrazione app* con URI di reindirizzamento `https://inventario.lan/api/auth/oidc/callback`, più *tenant ID*, *client ID* e *client secret*. Si aggiunge il flusso OpenID Connect e gli utenti vengono creati al primo accesso con ruolo «Sola lettura» (poi un amministratore li promuove).
- **Active Directory locale:** indirizzo del controller di dominio, utente di servizio per la ricerca e gruppi AD da associare ai ruoli (LDAPS).

Quando vuoi, mi dai questi dati e lo aggiungo: gli utenti locali restano come accesso di emergenza.

## Sicurezza

- Password con argon2, minimo 10 caratteri con maiuscole, minuscole e numero; blocco dopo 5 tentativi errati in 5 minuti.
- Sessione in cookie `HttpOnly`, `SameSite=Lax`, `Secure` su HTTPS; protezione CSRF su ogni modifica; cambio password o disattivazione chiudono le sessioni aperte.
- Ruoli controllati dal server (non solo dall'interfaccia); intestazioni di sicurezza, `Content-Security-Policy` stretta (solo script dello stesso sito) e `frame-ancestors 'none'`.
- Registro delle modifiche per ogni scrittura; storico degli stati degli asset.
- Il database non è raggiungibile dall'esterno (nessuna porta pubblicata): solo Caddy (80/443) è esposto.
- **Limiti noti:** la password `1111` del *Catalogo asset* è solo un blocco dell'interfaccia (con il login vero conviene sostituirla con un permesso per ruolo); il limite dei tentativi di login è in memoria, per questo gira un solo processo (sufficiente per un uso interno).

## Sviluppo e test

**Server** (Python 3.12+):
```bash
cd backend
python -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
pytest -q                                                # 17 test su SQLite
DATABASE_URL=postgresql://utente:pwd@host/db pytest -q   # gli stessi su PostgreSQL (database vuoto)
DEV_MODE=1 AUTO_CREATE_TABLES=1 SEED_DEMO=1 ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD=Admin-Password-1 \
  uvicorn app.main:app --reload --port 8000
```

**Interfaccia** (Node 22+):
```bash
cd frontend
npm install
npm run dev        # http://localhost:5173 (le chiamate /api vanno al server su :8000)
npm run typecheck  # controllo dei tipi TypeScript
npm test           # prove sulle funzioni di calcolo e sull'esportazione Excel
npm run build      # compila in backend/app/web (è ciò che serve il server; nel container lo fa il Dockerfile)
```

**Prove con un browser vero** (Playwright; servono server avviato con i dati di esempio e interfaccia compilata):
```bash
cd tests/e2e
BASE=http://localhost:8000 node e2e-desktop.js   # dashboard, clienti, asset, catalogo, utenti, lingua
BASE=http://localhost:8000 node e2e-mobile.js    # iPhone: barra in basso, fogli, nessuno scorrimento laterale, ruoli
BASE=http://localhost:8000 node e2e-pwa.js       # manifest, icone, service worker, uso senza rete, nessun dato in cache
```
Documentazione interattiva delle API: imposta `ENABLE_DOCS=1` e apri `/api/docs`.

Nuova migrazione dopo aver cambiato `models.py`: `alembic revision --autogenerate -m "descrizione"` (dalla cartella `backend`, con `DATABASE_URL` che punta a un database aggiornato all'ultima versione).

## Struttura

```
frontend/           interfaccia React (src/pages, src/components, src/lib, src/i18n) e configurazione Vite/PWA
backend/app/        server (models, routers, security, seed); web/ = interfaccia compilata (non nel repository)
backend/alembic/    migrazioni del database
backend/tests/      test automatici del server
tests/e2e/          prove con browser (desktop, telefono, PWA)
deploy/             entrypoint del container e Caddyfile
scripts/            setup guidato, installazione automatica, backup, ripristino, gestione amministratori
docker-compose.yml  db + app + caddy
Dockerfile          compila l'interfaccia (Node) e costruisce il servizio (Python)
```
