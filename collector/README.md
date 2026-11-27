# VM collector

La VM che riceve i rapporti degli agent (branch `agent-automation`), li archivia e li scrive nel database di
InventoryOne (PostgreSQL sulla VM ToolsCloud). È la sola macchina che gli agent raggiungono; il database resta nella
rete interna e non è esposto.

```
 Agent (server di management del cliente)
   │  HTTPS 443, POST /event/inv-<CLIENTE>?token=…   {"day": "2026-11-27", "client": "ACME01", "report": "<JSON>"}
   ▼
┌─ VM collector ──────────────────────────────────────────────────────────────────────────────────┐
│ Caddy :443          certificato self-signed (5 anni); passa solo POST /event/inv-*, il resto 404  │
│   ▼                                                                                               │
│ Tornado Webhook Collector  127.0.0.1:8080   un webhook e un token per cliente (collector-client)  │
│   ▼                                                                                               │
│ Tornado Engine      127.0.0.1:4747   regola «archivia»: controlla cliente e giorno                │
│   ▼  executor archive                                                                             │
│ /var/lib/inventoryone-collector/archive/<CLIENTE>/<AAAA-MM-GG>.jsonl   un rapporto per riga       │
│   ▼                                                                                               │
│ inventoryone-forwarder   legge l'archivio, inserisce nel database, ricorda fin dove è arrivato    │
└───┼───────────────────────────────────────────────────────────────────────────────────────────────┘
    ▼  PostgreSQL 5432 (rete interna), utente inventoryone_collector: può solo inserire
 VM ToolsCloud: database inventoryone, tabella collector_reports
    ▼  InventoryOne li elabora ogni minuto: crea il cliente se manca, aggiorna Macchine e installazioni
 scheda del cliente, Panoramica (vedi README principale, «Dati dagli agent»)
```

## Perché l'archivio e il forwarder

Tornado non scrive direttamente nel database: scrive ogni rapporto su disco, e un servizio a parte (il forwarder)
lo inserisce.
- **Non si perde niente.** Se il database è fermo, anche per giorni, i rapporti restano in archivio e partono appena
  torna su, nell'ordine in cui sono arrivati. Lo stato (`forwarder/state.json`) sopravvive ai riavvii.
- **Niente doppioni.** Ogni riga del database ha la sua origine (file e posizione nell'archivio): se un rapporto viene
  inserito due volte (per esempio dopo un riavvio a metà), il database tiene solo il primo.
- **Si vede cosa è arrivato.** Un file per cliente e per giorno; si tengono `RETENTION_DAYS` giorni (predefinito 30),
  e un file si toglie solo dopo che è stato inserito.
- **Il database può arrivare dopo.** Senza `DB_HOST` la VM archivia soltanto.

## Installazione

### 1. Sulla VM ToolsCloud: tabella, utente e accesso al database

Una volta, come amministratore. Sceglierai una password per l'utente del collector: serve anche al punto 2.

```bash
git clone -b automation <repository>  &&  cd InventoryOne           # oppure copia solo collector/sql/
sudo -u postgres psql -d inventoryone -v ON_ERROR_STOP=1 -v pw="PASSWORD-DEL-COLLECTOR" -f collector/sql/collector-reports.sql
```
Crea la tabella `collector_reports` e l'utente `inventoryone_collector`, che **può solo inserire in quella tabella**:
non legge e non modifica nient'altro. L'utente di InventoryOne la può leggere e segnare i rapporti come elaborati.

Poi PostgreSQL deve accettare connessioni dalla VM collector (oggi ascolta solo sulla macchina stessa).
Sostituisci `IP-TOOLSCLOUD` (l'indirizzo della VM ToolsCloud) e `15` (la versione: `ls /etc/postgresql`):
```bash
# ascolta anche sull'indirizzo della rete interna
sudo sed -i "s/^#\?listen_addresses.*/listen_addresses = 'localhost,IP-TOOLSCLOUD'/" /etc/postgresql/15/main/postgresql.conf
# solo la VM collector, solo questo utente, solo questo database, con password
echo "host inventoryone inventoryone_collector 10.254.254.71/32 scram-sha-256" | sudo tee -a /etc/postgresql/15/main/pg_hba.conf
sudo systemctl restart postgresql
# se c'è il firewall: la 5432 solo dalla VM collector
sudo ufw allow from 10.254.254.71 to any port 5432 proto tcp
```

### 2. La VM collector

VM **Debian 12**, 2 core, **4 GB di RAM** (per compilare Tornado; dopo ne basta 1), 20 GB di disco.
Gli agent la raggiungono sulla porta **443**; lei raggiunge il database sulla **5432** della VM ToolsCloud.

```bash
git clone -b automation git@github.com:NicolaCaragia/InventoryOne.git    # con la deploy key (sola lettura)
cd InventoryOne
sudo ./collector/install.sh
```

| Domanda | Risposta |
|---|---|
| Nome o IP della VM | quello con cui gli agent la raggiungono (laboratorio: `10.254.254.71`) |
| Indirizzo del database | IP della VM ToolsCloud (Invio = nessuno: per ora si archivia soltanto) |
| Porta, nome del database, utente | Invio: `5432`, `inventoryone`, `inventoryone_collector` |
| Password | quella scelta al punto 1 |
| Cifratura | `prefer` (usa TLS se il database lo offre) o `require` (obbligatoria) |
| Giorni di archivio | Invio: 30 |

Poi installa i pacchetti, **compila Tornado** (15-30 minuti con 2 core), crea l'utente `tornado`, il **certificato
self-signed** e i servizi `tornado-engine`, `tornado-webhook-collector`, `inventoryone-forwarder` e `caddy`; alla fine
**prova la connessione al database** e stampa l'indirizzo per gli agent e l'**impronta del certificato**.

Si può rilanciare per aggiornare o cambiare il database: webhook dei clienti, archivio e certificato restano (il
certificato si rifà solo se cambia il nome della VM).

## Clienti

```bash
sudo collector-client add ACME01 "ACME S.p.A."   # crea webhook e token, stampa cosa scrivere nell'agent
sudo collector-client renew ACME01                # nuovo token (il vecchio smette subito di funzionare)
sudo collector-client rename ACME01 "ACME SpA"    # cambia il nome, il token resta
sudo collector-client remove ACME01               # gli invii del cliente vengono rifiutati
sudo collector-client list                        # codice e nome
```
Codice e nome del cliente stanno nel webhook, non li sceglie l'agent: un agent può inviare solo per il suo cliente,
e nel database finiscono codice e nome del webhook. L'agent invia anche il codice del suo `config.json`: se non
coincide (per esempio un config copiato da un altro cliente) il rapporto si inserisce comunque, il forwarder lo
segnala nel log e nella riga resta `agent_client` diverso da `client_code`.

Se il cliente non esiste ancora in InventoryOne, InventoryOne lo **crea da solo** al primo rapporto (codice e nome
del webhook, nessun tecnico assegnato). Il webhook è quindi l'autorizzazione: sono i clienti creati qui che possono
inviare.

**Ogni cliente è un file**: `/etc/tornado_webhook_collector/webhooks/inv-<CODICE>.json` (codice in `id` e `client`,
nome in `client_name`, `token`). Tutti i token: `sudo grep -H '"token"' /etc/tornado_webhook_collector/webhooks/*.json`
(sono segreti: chi ha il token invia a nome di quel cliente). Per modificarne uno a mano:
```bash
sudo vim /etc/tornado_webhook_collector/webhooks/inv-ACME01.json     # il codice, se cambia, in id, client e nome del file
python3 -m json.tool /etc/tornado_webhook_collector/webhooks/inv-ACME01.json >/dev/null && echo ok
sudo systemctl restart tornado-webhook-collector                      # Tornado legge i webhook solo all'avvio
```
Attenzione: Tornado prova a leggere come webhook **ogni file** di quella cartella. Riavvialo solo dopo aver chiuso
vim (il file temporaneo `.swp` lo farebbe fallire) e non lasciarci copie o altri file.

## Dove sta ogni cosa

| Percorso | Contenuto |
|---|---|
| `/etc/inventoryone-collector/collector.conf` | nome della VM, impronta del certificato, **sezione database** (`DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_SSLMODE`), giorni di archivio |
| `/etc/inventoryone-collector/tls/` | certificato self-signed e chiave (leggibili solo da Caddy) |
| `/etc/tornado/` | engine: configurazione e regola (`rules.d/inventoryone/rules/010_archivia.json`) |
| `/etc/tornado_webhook_collector/webhooks/` | un file per cliente, con codice, nome e token (leggibile solo da root e `tornado`) |
| `/var/lib/inventoryone-collector/archive/` | i rapporti ricevuti |
| `/var/lib/inventoryone-collector/forwarder/` | stato della consegna e righe rifiutate (dati non validi) |
| `/opt/inventoryone-collector/` | forwarder e modello del webhook |

Per cambiare il database basta modificare la sezione in `collector.conf` e `sudo systemctl restart inventoryone-forwarder`
(oppure rilanciare `install.sh`).

| Cosa | Comando |
|---|---|
| Stato dei servizi | `systemctl status caddy tornado-engine tornado-webhook-collector inventoryone-forwarder` |
| Messaggi | `journalctl -u tornado-engine -u tornado-webhook-collector -u inventoryone-forwarder -n 50` |
| Prova del database | `sudo -u tornado python3 /opt/inventoryone-collector/forwarder.py --check` |
| Cosa resta da consegnare | `sudo -u tornado python3 /opt/inventoryone-collector/forwarder.py --status` |
| Ultimi rapporti di un cliente | `tail -n 1 /var/lib/inventoryone-collector/archive/ACME01/$(date -u +%F).jsonl` |
| Sul database (ToolsCloud) | `sudo -u postgres psql -d inventoryone -c "select id, client_code, agent_host, received_at from collector_reports order by id desc limit 10"` |

## Sicurezza

- Agli agent risponde solo Caddy, e solo a `POST /event/inv-CODICE`; collector, engine e forwarder ascoltano solo
  sulla VM. Caddy non tiene il registro degli accessi e il collector logga a livello `warn`: i token, che viaggiano
  nell'indirizzo, non finiscono nei log.
- Cliente e giorno diventano parte del percorso del file: la regola li accetta solo se sono un codice cliente valido e
  una data, quindi un agent non può scrivere fuori dalla sua cartella.
- Verso il database la VM usa un utente che **può solo inserire** in `collector_reports`: anche se la VM fosse
  compromessa, da lì non si leggono né si modificano i dati di InventoryOne. PostgreSQL accetta quell'utente solo
  dall'IP della VM (`pg_hba.conf`). La password sta in `collector.conf`, leggibile solo da root e `tornado`.
- I servizi girano con l'utente `tornado`, senza privilegi; possono scrivere solo in `/var/lib/inventoryone-collector`.
- **Certificato self-signed** (laboratorio): l'agent lo accetta se è importato tra le radici attendibili del server di
  management, oppure (da fare) riconoscendolo dalla sua impronta SHA-256. In produzione, con un nome DNS pubblico, si
  può passare a Let's Encrypt cambiando solo il Caddyfile.

## Laboratorio in localhost

Tutta la catena su un PC Windows con WSL Debian, con **la configurazione vera** di `collector/config` e un PostgreSQL
di prova preparato con lo stesso `collector/sql/collector-reports.sql`.

Una volta, in WSL: Tornado compilato in `/root/tornado-src` (come in `install.sh`:
`cargo build --release -p tornado_engine -p tornado_webhook_collector`) e `apt install postgresql python3-psycopg`.
L'agent viene dal branch `agent-automation`, clonato in una cartella (predefinita `C:\temp\Claude\agent-wt`,
oppure `-AgentSource`). Poi, in PowerShell:
```powershell
cd collector\lab
.\Start-Lab.ps1                                   # Tornado, forwarder e PostgreSQL in WSL; copia l'agent di prova
& C:\temp\Claude\lab-collector\agent\agent.ps1    # l'agent legge questo PC e invia
.\Show-Lab.ps1                                    # archivio, righe nel database, stato del forwarder
.\Stop-Lab.ps1
```

## Da fare

- nell'agent: controllo dell'impronta del certificato (pinning), per i clienti veri; oggi in laboratorio il
  certificato si importa tra le radici attendibili del server di management (README dell'agent)
- in InventoryOne: una pagina «Macchine» (oggi si vedono le installazioni Windows Server, non le altre macchine)

Provato: `install.sh` sulla VM del laboratorio (Debian 12, 10.254.254.71), con la consegna nel PostgreSQL di
ToolsCloud. Corretto dopo la prima installazione: Caddy non poteva leggere il certificato (cartella
`/etc/inventoryone-collector` ora a 751); su una VM installata prima basta `sudo chmod 751 /etc/inventoryone-collector`
e `sudo systemctl restart caddy`.
