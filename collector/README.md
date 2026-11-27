# VM collector

La VM che riceve da Internet i rapporti degli agent (vedi `agent/inventory`), li archivia e li consegna a
InventoryOne. È l'unica macchina esposta: InventoryOne resta in rete interna.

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
│ inventoryone-forwarder   legge l'archivio, consegna, ricorda fin dove è arrivato                  │
└───┼───────────────────────────────────────────────────────────────────────────────────────────────┘
    ▼  HTTPS, POST /api/collector/reports, Authorization: Bearer INGEST_TOKEN
 InventoryOne (rete interna)
```

## Perché l'archivio e il forwarder

Tornado non consegna direttamente a InventoryOne: scrive ogni rapporto su disco, e un servizio a parte (il
forwarder) lo consegna.
- **Non si perde niente.** Se InventoryOne è fermo, anche per giorni, i rapporti restano in archivio e partono appena
  torna su, nell'ordine in cui sono arrivati. Lo stato (`forwarder/state.json`) sopravvive ai riavvii.
- **Nessun limite di dimensione.** Un rapporto con centinaia di VM (vCenter) non passa come argomento di uno script.
- **Si vede cosa è arrivato.** Un file per cliente e per giorno; si tengono `RETENTION_DAYS` giorni (predefinito 30),
  e un file si toglie solo dopo che è stato consegnato.
- **InventoryOne può arrivare dopo.** Senza `INVENTORYONE_URL` la VM archivia soltanto.

## Installazione

VM **Debian 12**, 2 core, **4 GB di RAM** (per compilare Tornado; dopo ne basta 1), 20 GB di disco, in DMZ.
Da Internet: porta **443**. Dalla VM verso la rete interna: solo la 443 di InventoryOne.

```bash
git clone -b automation https://github.com/NicolaCaragia/InventoryOne.git
cd InventoryOne
sudo ./collector/install.sh
```
Chiede: nome o IP pubblico della VM, indirizzo e token di InventoryOne (si possono lasciare vuoti: per ora si
archivia soltanto), giorni di archivio. Poi installa i pacchetti, **compila Tornado** (15-30 minuti con 2 core),
crea l'utente `tornado`, il **certificato self-signed** e i servizi `tornado-engine`, `tornado-webhook-collector`,
`inventoryone-forwarder` e `caddy`. Alla fine stampa l'indirizzo per gli agent e l'**impronta del certificato**.

Si può rilanciare per aggiornare: webhook dei clienti, archivio e certificato restano (il certificato si rifà solo se
cambia il nome pubblico).

## Clienti

```bash
sudo collector-client add ACME01 "ACME S.p.A."   # crea webhook e token, stampa cosa scrivere nell'agent
sudo collector-client renew ACME01                # nuovo token (il vecchio smette subito di funzionare)
sudo collector-client rename ACME01 "ACME SpA"    # cambia il nome, il token resta
sudo collector-client remove ACME01               # gli invii del cliente vengono rifiutati
sudo collector-client list                        # codice e nome
```
Codice e nome del cliente stanno nel webhook, non li sceglie l'agent: un agent può inviare solo per il suo cliente.
L'agent invia anche il codice del suo `config.json`: se non coincide con il webhook (per esempio un config copiato da
un altro cliente) il rapporto viene comunque archiviato e il forwarder lo segnala nel log.

## Dove sta ogni cosa

| Percorso | Contenuto |
|---|---|
| `/etc/inventoryone-collector/collector.conf` | nome pubblico, impronta del certificato, InventoryOne, token, giorni di archivio |
| `/etc/inventoryone-collector/tls/` | certificato self-signed e chiave (leggibili solo da Caddy) |
| `/etc/tornado/` | engine: configurazione e regola (`rules.d/inventoryone/rules/010_archivia.json`) |
| `/etc/tornado_webhook_collector/webhooks/` | un file per cliente, con il suo token (leggibile solo da root e `tornado`) |
| `/var/lib/inventoryone-collector/archive/` | i rapporti ricevuti |
| `/var/lib/inventoryone-collector/forwarder/` | stato della consegna e rapporti rifiutati da InventoryOne |
| `/opt/inventoryone-collector/` | forwarder e modello del webhook |

| Cosa | Comando |
|---|---|
| Stato dei servizi | `systemctl status caddy tornado-engine tornado-webhook-collector inventoryone-forwarder` |
| Messaggi | `journalctl -u tornado-engine -u tornado-webhook-collector -u inventoryone-forwarder -n 50` |
| Cosa resta da consegnare | `sudo -u tornado python3 /opt/inventoryone-collector/forwarder.py --status` |
| Ultimi rapporti di un cliente | `tail -n 1 /var/lib/inventoryone-collector/archive/ACME01/$(date -u +%F).jsonl` |

## Sicurezza

- Da Internet risponde solo Caddy, e solo a `POST /event/inv-CODICE`; collector, engine e forwarder ascoltano solo
  sulla VM. Caddy non tiene il registro degli accessi e il collector logga a livello `warn`: i token, che viaggiano
  nell'indirizzo, non finiscono nei log.
- Cliente e giorno diventano parte del percorso del file: la regola li accetta solo se sono un codice cliente valido e
  una data, quindi un agent non può scrivere fuori dalla sua cartella.
- I servizi girano con l'utente `tornado`, senza privilegi; possono scrivere solo in `/var/lib/inventoryone-collector`.
- **Certificato self-signed** (laboratorio). L'agent dovrà riconoscerlo dalla sua impronta SHA-256: è il prossimo passo
  (oggi l'agent accetta solo certificati validi, o `http://localhost` per le prove). In produzione, con un nome DNS
  pubblico, si può passare a Let's Encrypt cambiando solo il Caddyfile.

## Laboratorio in localhost

Tutta la catena su un PC Windows con WSL Debian, con **la configurazione vera** di `collector/config`; al posto di
InventoryOne un server finto che registra cosa riceve (e si può «spegnere»).

Una volta, in WSL: Tornado compilato in `/root/tornado-src` (come in `install.sh`:
`cargo build --release -p tornado_engine -p tornado_webhook_collector`). Poi, in PowerShell:
```powershell
cd collector\lab
.\Start-Lab.ps1                                   # Tornado, forwarder e InventoryOne finto in WSL; agent di prova
& C:\temp\Claude\lab-collector\agent\agent.ps1    # l'agent legge questo PC e invia
.\Show-Lab.ps1                                    # archivio, consegne, stato del forwarder
.\Stop-Lab.ps1
```
Per simulare InventoryOne fermo: crea il file `C:\temp\Claude\lab-collector\inventoryone-spento` (i rapporti restano in
archivio); toglilo e in pochi secondi vengono consegnati.

## Da fare

- nell'agent: controllo dell'impronta del certificato (pinning)
- in InventoryOne: `POST /api/collector/reports` e la tabella Macchine
- `install.sh` provato su una VM vera
