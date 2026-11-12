# InventoryOne — inventario clienti e asset

## Cos'è

InventoryOne è un **sito web interno** (si installa su un vostro server, non è un servizio in cloud) che tiene in un unico posto l'inventario tecnico dei clienti di un'azienda IT: **quali prodotti e quali versioni sono installati presso ogni cliente**, su quali macchine, chi è il tecnico di riferimento e che cosa è stato fatto. In più gestisce gli **apparati fisici** (firewall, server…) con stato, garanzia, storico ed **etichette con codice QR**, sul modello di Snipe-IT.

Si usa dal browser, dal PC e dal telefono. I dati stanno in un database PostgreSQL sulla vostra macchina; l'accesso è con utente e password, in HTTPS.

## A cosa serve

- **Sapere subito dove intervenire.** «Quali clienti hanno ancora FortiOS 7.0?» — due clic dalla Panoramica, oppure un filtro nella Panoramica dettagliata, ed esporti l'elenco in Excel.
- **Avere la scheda di ogni cliente.** Firewall, hypervisor (ESXi, Proxmox, Hyper-V), server Windows, Veeam, Citrix, host fisici con la versione di iLO; i collegamenti a monitoraggio, SharePoint e password; il registro delle ultime attività.
- **Seguire gli apparati.** Ogni asset ha un'etichetta QR: la inquadri con il telefono e vedi di chi è, in che stato è (magazzino, in uso, in riparazione, dismesso), quando scade la garanzia e tutta la sua storia.
- **Lavorare in più persone.** Ogni cliente ha un tecnico assegnato; tre ruoli (Amministratore, Tecnico, Sola lettura); ogni modifica finisce in un registro con chi l'ha fatta e quando.
- **Non perdere nulla.** Ciò che non serve più si *dismette* (sparisce dalle viste ma si può ripristinare) prima di poterlo eliminare; copia di sicurezza automatica ogni notte.

Vendor gestiti: Fortinet, Palo Alto, SonicWall, Citrix, Windows Server, Veeam, Broadcom ESXi, Proxmox, Hyper-V e HPE iLO. Interfaccia in italiano e tedesco.

**Com'è fatto:** Python 3.12 · FastAPI · SQLAlchemy · PostgreSQL 16 · Caddy (HTTPS) · Docker Compose.

## Anteprima

Le immagini mostrano dati di esempio (clienti e nomi inventati).

**Panoramica**: grafici per vendor e versione, con il numero di host installati.
![Panoramica](docs/screenshots/02-panoramica.png)

**Panoramica dettagliata**: filtri per tecnico, cliente, vendor, versione e tipo; numeri ed elenco si aggiornano subito, e si esporta in Excel.
![Panoramica dettagliata](docs/screenshots/07-panoramica-dettagliata.png)

**Dettaglio cliente**: versioni per vendor, elenco delle installazioni, host con iLO e ultime attività.
![Dettaglio cliente](docs/screenshots/03-cliente.png)

**Asset**: elenco con stato, cliente e scadenza della garanzia; scheda con QR e storico; etichette pronte da stampare.
![Asset](docs/screenshots/04-asset.png)
![Scheda asset](docs/screenshots/05-scheda-asset-qr.png)
![Etichette QR](docs/screenshots/06-etichette.png)

**Sul telefono**: menu compatto in alto, pagine a tutta larghezza.
![Telefono](docs/screenshots/08-telefono.png)

## Cosa c'è dentro

| Sezione | Cosa fa |
|---|---|
| Panoramica | Grafici per vendor e versione, widget «Host installati» |
| Panoramica dettagliata | Filtri per tecnico, cliente, vendor, versione, tipo; export Excel |
| Asset | Elenco con ricerca e filtri, scheda con stato, storico, QR; etichette stampabili; export Excel; scadenza garanzia |
| Clienti | Dettaglio cliente con installazioni, host, attività e collegamenti (monitoraggio, SharePoint, password); modifica dei dati, dismissione, eliminazione |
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

## Installazione da zero su Proxmox

Tempo: circa mezz'ora. Servono un server Proxmox, un PC da cui lo gestisci e Internet per la VM (scarica Docker e i componenti).

### 1. Crea la macchina virtuale

1. Scarica l'immagine **Debian 12 «netinst»** da debian.org e caricala in Proxmox: *local → ISO Images → Upload*.
2. **Create VM** con questi valori (il resto come proposto):

   | Scheda | Valore |
   |---|---|
   | General | Nome: `inventoryone` |
   | OS | l'ISO di Debian appena caricata |
   | System | spunta **Qemu Agent** |
   | Disks | 20 GB |
   | CPU | 2 core |
   | Memory | 2048 MB |
   | Network | bridge `vmbr0` (quello delle altre VM) |

3. Avvia la VM, apri la **Console** e installa Debian (*Install*, non grafica). Crea un utente normale. Alla scelta del software lascia spuntati solo **SSH server** e **standard system utilities**.
4. A installazione finita entra con il tuo utente e prepara la macchina:
   ```bash
   su -
   apt update && apt install -y sudo git qemu-guest-agent
   usermod -aG sudo NOME_UTENTE
   exit
   ```
   Esci e rientra (`exit`, poi di nuovo il login) perché il gruppo `sudo` abbia effetto. Se durante l'installazione di Debian non hai impostato la password di root, il tuo utente ha già `sudo`: in quel caso basta `sudo apt update && sudo apt install -y git qemu-guest-agent`.

### 2. Dai alla VM un indirizzo che non cambia

```bash
hostname -I
```
mostra l'indirizzo attuale. **Fissalo**: con una prenotazione DHCP sul router, oppure con un IP statico. Se cambia, il sito non si apre più.

Scegli ora come aprirai il sito, perché **l'indirizzo finisce dentro i codici QR delle etichette**: cambiandolo, le etichette già stampate non funzionano più.
- **Con un nome** (consigliato), per esempio `inventario.lan`: crea il record nel DNS del router o dell'azienda, che punti all'IP della VM. In alternativa, su ogni PC, aggiungi nel file `hosts` la riga `192.168.1.50  inventario.lan`.
- **Con l'IP**: funziona subito, senza toccare il DNS.

### 3. Porta il progetto sulla VM

Il repository è privato: serve un permesso di lettura.
1. Su GitHub: **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**. Scegli *Only select repositories → InventoryOne* e, in *Repository permissions*, **Contents: Read-only**. Copia il token.
2. Sulla VM:
   ```bash
   git clone https://github.com/NicolaCaragia/InventoryOne.git
   ```
   Utente: `NicolaCaragia` · Password: **il token** (non la password di GitHub).

*Senza token:* sul PC, dalla pagina del repository, **Code → Download ZIP**; poi `scp InventoryOne-main.zip utente@IP:~/` e sulla VM `sudo apt install -y unzip && unzip InventoryOne-main.zip && mv InventoryOne-main InventoryOne`.

### 4. Lancia l'installazione guidata

```bash
cd InventoryOne
sudo ./scripts/setup.sh
```
(se dice che non è eseguibile: `chmod +x scripts/*.sh`)

| Domanda | Cosa rispondere |
|---|---|
| Nome o IP | quello scelto al punto 2 |
| Certificato HTTPS | `1` rete interna · `2` se hai un dominio pubblico (Let's Encrypt) |
| Email dell'amministratore | la tua |
| Password | **Invio** per farla generare (la vedi alla fine), oppure scrivine una: almeno 10 caratteri con maiuscole, minuscole e un numero |
| Clienti di esempio | `s` per provare con 30 clienti finti, `n` per partire vuoto |
| Copia giornaliera | `s`, ora `02:30` |
| Procedo? | `s` |

Lo script mostra un riepilogo e chiede conferma; poi installa Docker se manca, scrive il file `.env` con password casuali, apre le porte 80 e 443 se c'è il firewall `ufw`, avvia i servizi e aspetta che rispondano (la prima volta qualche minuto). Alla fine stampa **indirizzo, email e password: annotali**.

Si può rilanciare quando vuoi: se trova già una configurazione chiede se tenerla o rifarla (i dati restano).
*Senza domande*, per automatizzare: `sudo ./scripts/install-vm.sh --host inventario.lan --admin-email tu@azienda.it [--demo]`.

### 5. Primo accesso

1. Dal PC apri `https://NOME-O-IP`.
2. **Avviso sul certificato** (solo con la scelta «rete interna»): è normale, il certificato è emesso dalla VM stessa. Per ora *Avanzate → Procedi*. Per toglierlo per sempre, installa il certificato radice sui dispositivi:
   ```bash
   sudo docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt .
   ```
   Il file `root.crt` compare nella cartella: portalo sui dispositivi (per esempio con `scp`).
   - *Windows:* doppio clic sul file → *Installa certificato* → *Computer locale* → *Autorità di certificazione radice attendibili*.
   - *macOS:* aprilo con *Accesso Portachiavi* e impostalo su *Fidati sempre*.
   - *iPhone:* aprilo, installa il profilo da *Impostazioni → Generali → VPN e gestione dispositivo*, poi attivalo in *Generali → Info → Impostazioni certificati attendibili*.
3. Accedi e cambia subito la password: in alto, **Cambia password**.

### 6. Primi passi

1. **Utenti e registro → Tecnici**: aggiungi i colleghi a cui assegnare i clienti (non serve che abbiano un accesso).
2. **Utenti e registro → Nuovo utente**: crea gli accessi (*Amministratore*, *Tecnico* o *Sola lettura*).
3. **Clienti → Aggiungi cliente**. Poi apri il cliente, premi **Abilita Modifica** e aggiungi host, installazioni (il «+» di ogni vendor) e attività. Con **Modifica dati cliente** imposti nome, tecnico e i collegamenti a monitoraggio, SharePoint e password.
4. **Asset → Nuovo asset** per gli apparati; dalla scheda stampi l'etichetta QR.

Se avevi caricato i clienti di esempio e vuoi ripartire da zero (**cancella tutti i dati**):
```bash
sudo docker compose down -v
sudo ./scripts/setup.sh
```
Scegli **2** (rifai la configurazione) e rispondi `n` ai clienti di esempio.

## Manutenzione

Tutti i comandi si danno nella cartella `InventoryOne`, con `sudo` davanti (Docker richiede i permessi di amministratore).

| Cosa | Comando |
|---|---|
| Vedere se funziona | `sudo docker compose ps` (tre servizi: `db`, `app`, `caddy`) |
| Leggere i messaggi | `sudo docker compose logs --tail 50 app` |
| Aggiornare | `git pull`, poi `sudo ./scripts/setup.sh` e scegli **1** (il database si aggiorna da solo) |
| Copia di sicurezza ora | `sudo ./scripts/backup.sh` → file in `backups/` (si tengono le ultime 14) |
| Ripristinare | `sudo ./scripts/restore.sh backups/inventario-AAAA-MM-GG.sql.gz` |
| Password persa | `sudo ./scripts/create-admin.sh reset-password utente@azienda.it` |
| Nuovo amministratore | `sudo ./scripts/create-admin.sh create-admin nuovo@azienda.it` |
| Fermare / riavviare | `sudo docker compose down` · `sudo docker compose up -d` (i dati restano) |

Consigli: prima di un aggiornamento fai uno **snapshot della VM** da Proxmox; pianifica anche il backup della VM (*Datacenter → Backup*) e copia ogni tanto la cartella `backups/` fuori dalla VM. Dopo un riavvio della VM i servizi ripartono da soli.

### Se qualcosa non va

| Sintomo | Cosa controllare |
|---|---|
| Il sito non si apre | `sudo docker compose ps`: devono esserci tre servizi attivi. Dal PC, `ping` verso la VM. Con un nome, prova prima con l'IP: se così funziona, il problema è il DNS |
| «Connessione non sicura» | È il certificato interno: vedi *Primo accesso*, punto 2 |
| L'accesso non riesce dopo aver cambiato indirizzo | Correggi `SITE_ADDRESS` e `PUBLIC_URL` nel file `.env`, poi `sudo docker compose up -d` |
| «Troppi tentativi» | Dopo 5 password sbagliate l'accesso si blocca per 5 minuti |
| Il servizio non parte | `sudo docker compose logs app` e guarda le ultime righe |
| L'accesso funziona solo in HTTPS | È voluto: in HTTP il browser non conserva la sessione |

## Browser e dispositivi

L'interfaccia è provata in modo automatico con **Chromium** (Chrome, Edge), **Firefox** e **WebKit** (il motore di Safari), a schermo largo, tablet e telefono. Servono versioni recenti (dal 2023 in poi). Sotto gli 800 px di larghezza il menu diventa una barra compatta in alto e le pagine occupano tutto lo schermo; le tabelle larghe scorrono al loro interno.

Sul telefono, il QR di un'etichetta apre la scheda dell'asset: se non sei collegato, prima chiede l'accesso.

## Dati e importazione

Il servizio parte **vuoto**. L'importazione da Excel/CSV non c'è ancora: è il primo passo consigliato se hai già un inventario in un foglio.

## Accesso con Office 365 / Active Directory (prossimo passo)

L'accesso è già separato dal resto: la tabella `users` ha i campi `auth_provider` (`local`, poi `entra` o `ldap`) e `external_id`, e il ruolo resta gestito qui. Per attivarlo servono:
- **Microsoft Entra ID (Office 365):** in Azure una *registrazione app* con URI di reindirizzamento `https://inventario.lan/api/auth/oidc/callback`, più *tenant ID*, *client ID* e *client secret*. Si aggiunge il flusso OpenID Connect e gli utenti vengono creati al primo accesso con ruolo «Sola lettura» (poi un amministratore li promuove).
- **Active Directory locale:** indirizzo del controller di dominio, utente di servizio per la ricerca e gruppi AD da associare ai ruoli (LDAPS).

Quando vuoi, mi dai questi dati e lo aggiungo: gli utenti locali restano come accesso di emergenza.

## Sicurezza

- Password con argon2, minimo 10 caratteri con maiuscole, minuscole e numero. Dopo 5 tentativi errati l'accesso si blocca per 5 minuti (per utente e indirizzo; 30 tentativi per indirizzo, qualunque utente).
- Sessione in cookie `HttpOnly`, `SameSite=Lax`, `Secure`; protezione CSRF su ogni modifica; cambio password o disattivazione chiudono le sessioni aperte.
- Ruoli controllati dal server, non solo dall'interfaccia; intestazioni di sicurezza e `frame-ancestors 'none'`.
- Registro delle modifiche per ogni scrittura; storico degli stati degli asset.
- Il database non è raggiungibile dall'esterno (nessuna porta pubblicata): solo Caddy (80/443) è esposto. L'applicazione gira con un utente senza privilegi.
- I file Excel esportati contengono solo testo: un valore che inizia con `=` non diventa una formula.
- **Limiti noti:** la password `1111` del *Catalogo asset* è solo un blocco dell'interfaccia, non una protezione dei dati; la CSP consente script inline perché la pagina li usa; il limite dei tentativi di accesso è in memoria, per questo gira un solo processo (sufficiente per un uso interno).

## Sviluppo e test

```bash
cd backend
python -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
pytest -q                                                # 20 test su SQLite
DATABASE_URL=postgresql://utente:pwd@host/db pytest -q   # gli stessi su PostgreSQL (database vuoto)
DEV_MODE=1 AUTO_CREATE_TABLES=1 SEED_DEMO=1 ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD=Admin-Password-1 \
  uvicorn app.main:app --reload --port 8765                # http://localhost:8765
```

Prove dell'interfaccia (server avviato come sopra, con i dati di esempio):
```bash
node tests/e2e/e2e.js                         # Chromium con Playwright: PC, telefono, ruoli
python tests/browsers/cross_browser.py firefox  # Firefox vero (Selenium Grid su :4444)
python tests/browsers/cross_browser.py webkit   # WebKit, il motore di Safari (WebKitWebDriver + Xvfb)
```
Documentazione interattiva delle API: imposta `ENABLE_DOCS=1` nel `.env` e apri `/api/docs`.

Nuova migrazione dopo aver cambiato `models.py`: `alembic revision --autogenerate -m "descrizione"` (dalla cartella `backend`, con `DATABASE_URL` che punta a un database aggiornato all'ultima versione).

## Struttura

```
backend/app/        applicazione (models, routers, security, seed; static/ = interfaccia)
backend/alembic/    migrazioni del database
backend/tests/      test automatici del server
tests/e2e/          prove dell'interfaccia con Chromium (Playwright)
tests/browsers/     prove con Firefox e WebKit (Selenium)
deploy/             avvio del container e configurazione di Caddy
scripts/            installazione guidata e automatica, backup, ripristino, gestione amministratori
docker-compose.yml  db + app + caddy
```
