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

**Com'è fatto:** Python · FastAPI · SQLAlchemy · PostgreSQL · Caddy (HTTPS). Si installa **direttamente su una macchina Debian**, come un normale servizio di sistema: niente Docker.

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

Tempo: circa mezz'ora. Servono un server Proxmox, un PC da cui lo gestisci e Internet per la VM (scarica i pacchetti).
Sulla VM si installa tutto direttamente: PostgreSQL, Caddy e Python dai pacchetti di Debian, InventoryOne come servizio. **Non serve Docker.**

### 1. Crea la macchina virtuale

Serve una VM con **Debian 12** (va bene anche Debian 13 o Ubuntu 24.04): 2 core, 2 GB di RAM, 20 GB di disco. Puoi crearla in due modi.

**A — Dall'interfaccia web di Proxmox**

1. Scarica l'immagine **Debian 12 «netinst»** da debian.org e caricala: *local → ISO Images → Upload*.
2. **Create VM**: nome `inventoryone`, l'ISO di Debian, spunta *Qemu Agent*, disco 20 GB, 2 core, 2048 MB, rete `vmbr0`.
3. Avvia la VM, apri la **Console** e installa Debian (*Install*, non grafica). Crea un utente normale. Alla scelta del software lascia spuntati solo **SSH server** e **standard system utilities**.
4. Entra con il tuo utente e prepara la macchina:
   ```bash
   su -
   apt update && apt install -y sudo git
   usermod -aG sudo NOME_UTENTE
   exit
   ```
   Esci e rientra perché il gruppo `sudo` abbia effetto. (Se non hai impostato la password di root durante l'installazione, il tuo utente ha già `sudo`: basta `sudo apt update && sudo apt install -y git`.)

**B — Dalla shell di Proxmox** (più veloce; richiede Proxmox 7.2 o successivo)

Sulla shell del nodo Proxmox (non dentro una VM). Controlla il nome dello spazio dischi con `pvesm status` (qui `local-lvm`) e che il numero 9100 sia libero con `qm list`; cambia password, IP e gateway con i tuoi.
```bash
wget -P /root https://cloud.debian.org/images/cloud/bookworm/latest/debian-12-genericcloud-amd64.qcow2
qm create 9100 --name inventoryone --memory 2048 --cores 2 --cpu host \
  --net0 virtio,bridge=vmbr0 --scsihw virtio-scsi-pci --ostype l26 --serial0 socket --vga serial0
qm set 9100 --scsi0 local-lvm:0,import-from=/root/debian-12-genericcloud-amd64.qcow2 \
  --ide2 local-lvm:cloudinit --boot order=scsi0
qm resize 9100 scsi0 20G
qm set 9100 --ciuser admin --cipassword 'SCEGLI-UNA-PASSWORD' \
  --ipconfig0 ip=192.168.1.50/24,gw=192.168.1.1 --nameserver 192.168.1.1
qm start 9100
qm terminal 9100
```
L'ultimo comando apre la console della VM (per uscirne: Ctrl+O): premi Invio, accedi con `admin` e la password scelta, poi `sudo apt update && sudo apt install -y git`.

### 2. Dai alla VM un indirizzo che non cambia

```bash
hostname -I
```
mostra l'indirizzo attuale. **Fissalo** (con il modo B lo è già): con una prenotazione DHCP sul router, oppure con un IP statico. Se cambia, il sito non si apre più.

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

Lo script mostra un riepilogo e chiede conferma. Poi, in pochi minuti:
- installa **PostgreSQL**, **Caddy** e **Python** dai pacchetti del sistema;
- copia l'applicazione in `/opt/inventoryone` e crea il database (raggiungibile solo dalla macchina stessa);
- scrive la configurazione in `/etc/inventoryone/inventoryone.env`, con password casuali;
- attiva il servizio `inventoryone` (riparte da solo a ogni avvio) e l'HTTPS con Caddy;
- apre le porte 80 e 443 se c'è il firewall `ufw` e pianifica la copia giornaliera.

Alla fine stampa **indirizzo, email e password: annotali**. La password generata non viene salvata da nessuna parte.

### 5. Primo accesso

1. Dal PC apri `https://NOME-O-IP`.
2. **Avviso sul certificato** (solo con la scelta «rete interna»): è normale, il certificato è emesso dalla VM stessa. Per ora *Avanzate → Procedi*. Per toglierlo per sempre, installa sui dispositivi il certificato radice: l'installazione lo ha copiato nel file `InventoryOne/inventoryone-root.crt` (portalo sul PC, per esempio con `scp`).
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
sudo systemctl stop inventoryone
sudo -u postgres dropdb inventoryone
sudo rm /etc/inventoryone/inventoryone.env
sudo ./scripts/setup.sh
```
e rispondi `n` ai clienti di esempio.

## Manutenzione

| Cosa | Comando |
|---|---|
| Vedere se funziona | `sudo systemctl status inventoryone` (e `caddy`, `postgresql`) |
| Leggere i messaggi | `sudo journalctl -u inventoryone -n 50` |
| Riavviare | `sudo systemctl restart inventoryone` |
| Aggiornare | nella cartella `InventoryOne`: `git pull`, poi `sudo ./scripts/setup.sh` e scegli **1** (dati e configurazione restano, il database si aggiorna da solo) |
| Cambiare indirizzo, certificato o orario del backup | `sudo ./scripts/setup.sh` e scegli **2** |
| Copia di sicurezza ora | `sudo /opt/inventoryone/scripts/backup.sh` → file in `/var/backups/inventoryone/` (si tengono le ultime 14) |
| Ripristinare | `sudo /opt/inventoryone/scripts/restore.sh /var/backups/inventoryone/inventoryone-AAAA-MM-GG.sql.gz` |
| Password persa | `sudo /opt/inventoryone/scripts/create-admin.sh reset-password utente@azienda.it` |
| Nuovo amministratore | `sudo /opt/inventoryone/scripts/create-admin.sh create-admin nuovo@azienda.it` |

**Dove sta ogni cosa**

| Percorso | Contenuto |
|---|---|
| `/opt/inventoryone/` | l'applicazione (`backend/`), il suo ambiente Python (`venv/`) e gli script |
| `/etc/inventoryone/inventoryone.env` | configurazione (indirizzo, password del database, chiave delle sessioni) |
| `/etc/caddy/Caddyfile` | configurazione dell'HTTPS |
| `/var/backups/inventoryone/` | copie di sicurezza |
| database `inventoryone` in PostgreSQL | tutti i dati |

Consigli: prima di un aggiornamento fai uno **snapshot della VM** da Proxmox; pianifica anche il backup della VM (*Datacenter → Backup*) e copia ogni tanto le copie di sicurezza fuori dalla VM.

### Se qualcosa non va

| Sintomo | Cosa controllare |
|---|---|
| Il sito non si apre | `sudo systemctl status inventoryone caddy postgresql`: devono essere tutti *active*. Dal PC, `ping` verso la VM. Con un nome, prova prima con l'IP: se così funziona, il problema è il DNS |
| «Connessione non sicura» | È il certificato interno: vedi *Primo accesso*, punto 2 |
| Hai cambiato indirizzo alla VM | `sudo ./scripts/setup.sh`, scegli **2** e indica il nuovo indirizzo |
| «Troppi tentativi» | Dopo 5 password sbagliate l'accesso si blocca per 5 minuti |
| Il servizio non parte | `sudo journalctl -u inventoryone -n 50` e guarda le ultime righe |
| L'HTTPS non risponde | `sudo journalctl -u caddy -n 50` |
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
- Dall'esterno risponde solo Caddy (porte 80 e 443): il database e l'applicazione ascoltano solo sulla macchina stessa. Il servizio gira con un utente senza privilegi, che non può modificare né il sistema né il proprio codice.
- I file Excel esportati contengono solo testo: un valore che inizia con `=` non diventa una formula.
- **Limiti noti:** la password `1111` del *Catalogo asset* è solo un blocco dell'interfaccia, non una protezione dei dati; la CSP consente script inline perché la pagina li usa; il limite dei tentativi di accesso è in memoria, per questo gira un solo processo (sufficiente per un uso interno).

## Sviluppo e test

```bash
cd backend
python -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
pytest -q                                                # 21 test su SQLite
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
Documentazione interattiva delle API: imposta `ENABLE_DOCS=1` in `/etc/inventoryone/inventoryone.env`, riavvia il servizio e apri `/api/docs`.

Nuova migrazione dopo aver cambiato `models.py`: `alembic revision --autogenerate -m "descrizione"` (dalla cartella `backend`, con `DATABASE_URL` che punta a un database aggiornato all'ultima versione).

## Struttura

```
backend/app/        applicazione (models, routers, security, seed; static/ = interfaccia)
backend/alembic/    migrazioni del database
backend/tests/      test automatici del server
tests/e2e/          prove dell'interfaccia con Chromium (Playwright)
tests/browsers/     prove con Firefox e WebKit (Selenium)
deploy/             servizio di sistema (systemd) e modello di configurazione di Caddy
scripts/            installazione guidata, backup, ripristino, gestione amministratori
```
