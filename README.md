# Agent di InventoryOne

Un agent per cliente, su un **server di management Windows** (il *satellite*). Non sta sugli apparati: li interroga
lui (API, SNMP, WinRM, SSH…) lanciando degli **script**, e manda tutti i risultati in un unico rapporto alla VM
collector (Tornado). Altre macchine Windows possono fare da *agenti*: leggono solo se stesse e mandano il dato al
satellite (vedi «Satellite e agenti»).

Questo branch (`agent-automation`) contiene **solo l'agent**, già pronto, compreso il Python portabile: sui server
non si installa niente e non serve git. La VM collector, a cui l'agent invia, sta nel branch `automation`
(cartella `collector`); InventoryOne, che riceve i dati, nello stesso branch.

## L'idea

Oggi l'inventario di InventoryOne si compila a mano. L'obiettivo è che si aggiorni da solo: per ogni cliente,
quali apparati ci sono e con quale versione, senza scriverlo.

```
 Rete del cliente                                    DMZ                        Rete interna
┌──────────────────────────────────────────┐
│ Firewall (Fortinet, PA, SonicWall) ◄ API │
│ ESXi / vCenter / Proxmox           ◄ API │   HTTPS, solo in uscita
│ Server Windows / Hyper-V         ◄ WinRM │ ─────────────────────► Tornado ─────────► InventoryOne
│ Server Linux                       ◄ SSH │   un webhook e un       webhook collector   tabella Macchine
│ iLO                            ◄ Redfish │   token per cliente     + regola            storico versioni
│        ▲                                 │                                             dashboard / ToolsCloud
│  agent.ps1 + scripts\ (questa cartella)  │
│  sul server di management                │
└──────────────────────────────────────────┘
```

- **Un agent per cliente**, installato a mano sul server di management. Sugli apparati non si installa niente.
- **L'agent è solo un esecutore**: cosa interrogare e come sta in `config.json` e negli script. Per un vendor nuovo
  si aggiunge uno script, l'agent resta uguale.
- **Script in Python** per i vendor (API, SNMP, SSH: librerie pronte e molti plugin esistenti), **PowerShell** per
  le cose di Windows. Python è **portabile**, dentro la cartella: sul server non si installa niente.
- **Le credenziali non lasciano mai il server del cliente**: cifrate lì, passate agli script solo in memoria.
- **Tornado** (webhook collector) è l'unica cosa esposta su Internet, in DMZ; InventoryOne resta in rete interna.
- In **InventoryOne** i dati vanno in una tabella **Macchine** (riconosciute dal numero di serie), con lo storico
  delle versioni. Un cliente che non esiste ancora **si crea da solo** (senza tecnico assegnato). I Windows Server
  diventano anche installazioni «Windows Server» (versione «2025 · 24H2 · 26100.4349»), visibili nella scheda del
  cliente e nella Panoramica.

**Stato (novembre 2026):** la catena funziona in laboratorio dall'inizio alla fine: agent (e agenti tramite il
satellite) → VM collector → database di InventoryOne → scheda del cliente. Check disponibile: versione di Windows.
Da fare: vedi in fondo.

## Installare su un server (senza git)

1. **Copia la cartella** in `C:\Program Files\InventoryOne-Agent` (già protetta da Windows: solo gli amministratori
   la modificano, e l'agent gira come SYSTEM). Su GitHub: branch `agent-automation` → *Code → Download ZIP*.
   Se arriva da uno ZIP scaricato, sblocca i file (PowerShell come amministratore):
   ```powershell
   Get-ChildItem 'C:\Program Files\InventoryOne-Agent' -Recurse | Unblock-File
   ```
   *Se la metti altrove (es. `C:\inventory`) proteggila tu:* le cartelle nella radice di `C:\` sono modificabili da
   tutti gli utenti, e chi modifica gli script li fa eseguire come SYSTEM:
   `icacls C:\inventory /inheritance:r /grant:r "*S-1-5-18:(OI)(CI)F" "*S-1-5-32-544:(OI)(CI)F"`
2. **Sulla VM collector** crea il cliente: `sudo collector-client add CODICE "Nome cliente"` (stampa il token).
3. **`config.json`**: parti da `config.example.json` (server di management) o da `config.agente.example.json`
   (agente). Codice e nome del cliente come in `collector-client`.
4. **Token** (solo sul server di management): `.\agent.ps1 -AddSecret tornado -Token`.
5. **Certificato della VM collector** (laboratorio, certificato self-signed): sulla VM
   `sudo grep TLS_FINGERPRINT /etc/inventoryone-collector/collector.conf`; copia sul server
   `/etc/inventoryone-collector/tls/collector.crt`, controlla che l'impronta sia la stessa e importalo:
   ```powershell
   $c = New-Object Security.Cryptography.X509Certificates.X509Certificate2 .\collector.crt
   [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($c.RawData)) -replace '-'
   Import-Certificate -FilePath .\collector.crt -CertStoreLocation Cert:\LocalMachine\Root
   ```
   (per i clienti veri sarà l'agent a riconoscere il certificato dall'impronta: vedi «Da fare»)
6. **Prova**: `.\agent.ps1 -DryRun`, poi `.\agent.ps1`; in `logs\agent.log` deve comparire «risposta 200»
   (verso il collector) o «risposta 202» (agente verso il satellite).
7. **Ogni giorno, come SYSTEM** (gli agenti prima del satellite, per esempio 02:30 e 03:00):
   ```powershell
   Register-ScheduledTask -TaskName 'InventoryOne Agent' -User 'NT AUTHORITY\SYSTEM' -RunLevel Highest `
     -Action (New-ScheduledTaskAction -Execute powershell.exe -Argument '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "C:\Program Files\InventoryOne-Agent\agent.ps1"') `
     -Trigger (New-ScheduledTaskTrigger -Daily -At 03:00)
   ```
8. **Satellite**: se riceve da agenti, nel suo `config.json` la sezione `"satellite": { "port": 5660 }` e una volta
   `.\agent.ps1 -SetupListener` (come amministratore).

**Aggiornare**: si sostituiscono i file lasciando i propri dati, per esempio
`robocopy <cartella nuova> "C:\Program Files\InventoryOne-Agent" /E /XF config.json agent-id /XD secrets logs in-arrivo`.

## La cartella

```
C:\Program Files\InventoryOne-Agent\     (la radice di questo branch)
├── agent.ps1               l'esecutore: legge config.json, lancia gli script, raccoglie, invia
├── config.json             cosa lanciare e con quali argomenti (non nel repository: si crea da un esempio)
├── config.example.json     esempio per il server di management (satellite)
├── config.agente.example.json   esempio per un agente (invia al satellite)
├── secrets\                credenziali cifrate, una per file (create da agent.ps1 -AddSecret)
├── in-arrivo\              solo sul satellite: rapporti degli agenti non ancora inoltrati
├── scripts\
│   ├── _lib\inventory_agent.py   aiuti comuni per gli script Python
│   ├── esempi\esempio.py         esempio Python
│   ├── esempi\esempio.ps1        esempio PowerShell (legge questo server)
│   ├── windows\windows_version.ps1   versione di Windows con livello di patch (locale o via WinRM)
│   └── requirements.txt          librerie Python per gli script
├── tools\Get-PortablePython.ps1  prepara python\ (Python portabile)
├── python\                 Python portabile 3.12 con le librerie (nel repository, pronto all'uso)
└── logs\                   agent.log e last-report.json (l'ultimo rapporto)
```

L'agent non sa niente dei vendor. Per aggiungere un vendor si aggiunge uno script in `scripts\` e una riga in
`config.json`: l'agent non si tocca.

## config.json

```json
{
  "client": { "code": "ACME01", "name": "ACME S.p.A." },
  "send": { "url": "https://inv-agent.azienda.it/event/inv-ACME01", "secret": "tornado", "proxy": "" },
  "defaults": { "timeout": 120 },
  "checks": [
    { "name": "fw01", "note": "cluster HA sede", "script": "fortinet/fortigate.py",
      "args": { "host": "10.0.0.254", "port": 443 }, "secret": "fw01-api", "timeout": 60 }
  ]
}
```

| Campo | Significato |
|---|---|
| `client.code` | codice cliente di InventoryOne (3-12 lettere o numeri); deve coincidere con il webhook del cliente sulla VM collector, che altrimenti lo segnala |
| `client.name` | nome del cliente (massimo 80 caratteri) |
| `send.url` | webhook di Tornado del cliente (`https://<VM collector>/event/inv-CODICE`); per un agente, l'indirizzo del satellite (`http://<server-mgmt>:5660/report`) |
| `send.secret` | nome della credenziale con il token del webhook (non serve agli agenti) |
| `send.to` | `collector` (predefinito) oppure `satellite` per un agente |
| `send.proxy` | proxy per raggiungere la VM collector (facoltativo) |
| `satellite.port` | solo sul server di management che riceve dagli agenti: porta del ricevitore (5660) |
| `defaults.timeout` | secondi dopo cui un check viene fermato (predefinito 120) |
| `checks[].name` | nome del check, unico; finisce nel rapporto accanto alle macchine che ha trovato |
| `checks[].script` | percorso dentro `scripts\`; `.py` (Python portabile) o `.ps1` (PowerShell) |
| `checks[].args` | argomenti per lo script: diventano `--chiave valore` (Python) o `-Chiave valore` (PowerShell); `true` = solo l'opzione |
| `checks[].secret` | nome della credenziale da passare allo script (facoltativo) |
| `checks[].timeout` | tempo massimo solo per questo check (facoltativo) |
| `checks[].enabled` | `false` per spegnere un check senza toglierlo |
| `checks[].note` | testo libero, l'agent lo ignora (JSON non ammette commenti) |

Nel `config.json` non ci sono mai password: solo il **nome** della credenziale.

## Check disponibili

| Script | Cosa legge | Argomenti |
|---|---|---|
| `windows/windows_version.ps1` | versione di Windows con livello di patch (es. `10.0.26100.4349`), rilascio (`24H2`), modello, numero di serie, se è una VM, ultimo avvio. `kind`: `server` o `workstation` | `ComputerName` (facoltativo): un altro computer via WinRM; senza, questo. Credenziale facoltativa (`INV_USER`/`INV_PASSWORD`); senza, l'account dell'agent |
| `esempi/esempio.ps1`, `esempi/esempio.py` | solo esempi per scrivere nuovi script | |

## Credenziali

```powershell
.\agent.ps1 -AddSecret fw01-api            # chiede utente e password
.\agent.ps1 -AddSecret tornado -Token      # chiede un token
.\agent.ps1 -ListSecrets                   # elenca i nomi
.\agent.ps1 -RemoveSecret fw01-api
```
Le credenziali sono cifrate con DPAPI a livello di macchina: si decifrano solo su questo server (anche
dall'attività pianificata che gira come SYSTEM). La cartella `secrets\` è accessibile solo a SYSTEM e Amministratori.
Copiare la cartella su un altro server non porta con sé credenziali utilizzabili: vanno reinserite.

## Il contratto degli script

Ogni script, Python o PowerShell, deve comportarsi così:

| | |
|---|---|
| **Argomenti** | quelli di `args` (`--host 10.0.0.1 --port 443`) |
| **Credenziali** | nelle variabili d'ambiente `INV_USER`, `INV_PASSWORD`, `INV_TOKEN` — mai sulla riga di comando |
| **Altre variabili** | `INV_CLIENT` (codice cliente), `INV_CLIENT_NAME` (nome cliente), `INV_CHECK` (nome del check) |
| **Risultato** | su stdout un solo JSON: `{"machines": [ ... ]}`; codice di uscita **0** |
| **Errore** | codice di uscita **diverso da 0**, messaggio su stderr (l'ultima riga finisce nel rapporto) |
| **Tempo** | se supera il timeout, l'agent lo ferma (con tutti i processi figli) e registra l'errore |
| **Codifica** | stdout e stderr in UTF-8. Negli script PowerShell, all'inizio: `[Console]::OutputEncoding = [Text.Encoding]::UTF8` (altrimenti i messaggi di Windows in italiano perdono gli accenti) |

Una macchina:

```json
{ "kind": "firewall", "vendor": "Fortinet", "name": "FW-01", "model": "FortiGate 200F",
  "serial": "FG200FT922900001", "version": "7.4.5", "cluster": "FW-HA", "runs_on": "", "extra": { } }
```

- `kind`: `firewall`, `hypervisor`, `server`, `workstation` (PC), `host`, `switch`, `storage`, `appliance`
- `kind`, `vendor`, `name` obbligatori; il resto se lo script lo conosce
- `serial` è ciò che identifica la macchina in InventoryOne: se c'è, mettilo
- `extra`: dati aggiuntivi liberi (InventoryOne li conserva, non li interpreta)

In Python basta usare l'aiuto comune, che rispetta il contratto da solo:

```python
from inventory_agent import CheckError, credentials, machine, parser, run

def check(a):
    cred = credentials()
    ...                                    # interroga a.host
    if non_risponde:
        raise CheckError(f"{a.host}: timeout")
    return [machine(kind="firewall", vendor="Fortinet", name="FW-01", version="7.4.5", serial="FG...")]

p = parser("Stato di un FortiGate")
p.add_argument("--host", required=True)
run(check, p)
```

**Script presi da altri repository** (per esempio plugin Nagios/Icinga che stampano `OK - FortiOS v7.4.5`):
non si modificano; si scrive un piccolo script che li lancia e converte la loro uscita nel JSON.

## Il rapporto

L'agent unisce i risultati di tutti i check (anche quelli falliti) e manda a Tornado
`{"day": "AAAA-MM-GG", "client": "<codice>", "report": "<JSON>"}`, dove il rapporto è:

```json
{
  "schema": 1,
  "agent": { "id": "…guid stabile…", "version": "0.2.0", "host": "SRV-MGMT01" },
  "client": { "code": "ACME01", "name": "ACME S.p.A." },
  "started": "2026-11-27T08:00:00Z", "finished": "2026-11-27T08:00:40Z",
  "machines": [ { "kind": "firewall", "vendor": "Fortinet", "name": "FW-01", "check": "fw01", "...": "..." } ],
  "checks":   [ { "name": "fw01", "script": "fortinet/fortigate.py", "ok": true,  "ms": 812, "machines": 2, "error": "" },
                { "name": "fw02", "script": "fortinet/fortigate.py", "ok": false, "ms": 60000, "machines": 0,
                  "error": "Tempo scaduto: il check non ha risposto entro 60 secondi" } ]
}
```
L'ultimo rapporto resta in `logs\last-report.json`. Un rapporto inoltrato dal satellite per conto di un agente ha
come `agent.host` l'agente e in più `agent.via` (satellite, ora di ricezione, IP di provenienza).

## Comandi

```powershell
.\agent.ps1                 # esegue tutti i check e invia
.\agent.ps1 -DryRun         # esegue tutti i check e mostra il rapporto, senza inviare
.\agent.ps1 -Check fw01     # esegue un solo check e mostra stdout, stderr e se rispetta il contratto
.\agent.ps1 -Listen         # satellite: ricevitore degli agenti (di solito lo avvia l'attività pianificata)
.\agent.ps1 -SetupListener  # satellite: apre la porta nel firewall e crea l'attività che avvia il ricevitore
```

## Satellite e agenti

Il server di management (il **satellite**) fa i suoi check e va in giro a leggere gli apparati. Altre macchine
Windows (gli **agenti**) possono leggere solo se stesse e mandare il dato al satellite, che lo inoltra al collector.
Verso il collector invia **solo il satellite**, con il suo token: gli agenti non lo conoscono.

```
 VM-APP01 (agente) ──HTTP :5660──┐
 VM-APP02 (agente) ──HTTP :5660──┤
                                 ▼
 SERVER DI MANAGEMENT (satellite): ricevitore :5660 → in-arrivo\ → inoltro subito ──HTTPS──► VM collector
                                   + i suoi check (Windows, FortiGate, iLO, ESXi…) ───────────HTTPS──►
```

**Sull'agente** va la stessa cartella dell'agent, con il `config.json` di `config.agente.example.json`:
```json
"send": { "to": "satellite", "url": "http://srv-mgmt:5660/report" },
"checks": [ { "name": "windows-locale", "script": "windows/windows_version.ps1" } ]
```
Niente token né certificato. `.\agent.ps1` esegue i check e manda il rapporto al satellite (3 tentativi).

**Sul satellite**, nel suo `config.json`, la sezione:
```json
"satellite": { "port": 5660 }
```
e una volta, in PowerShell **come amministratore**:
```powershell
.\agent.ps1 -SetupListener
```
Apre la porta 5660 in ingresso **solo dalla rete locale** (regola firewall «InventoryOne satellite») e crea l'attività
pianificata «InventoryOne Satellite»: avvia il ricevitore come SYSTEM all'avvio del server e lo riavvia se si ferma.

Il ricevitore:
- accetta solo `POST /report`, al massimo 1 MB, con un rapporto nel formato del contratto (nome dell'host valido,
  macchine con kind, vendor e name); il resto riceve 400, 404, 405 o 413;
- salva il rapporto in `in-arrivo\` con ora e IP di provenienza e lo **inoltra subito** al collector (un processo a
  parte, così torna subito ad ascoltare);
- se il collector non risponde, il rapporto resta in `in-arrivo\` e parte al **giro successivo del satellite**
  (`.\agent.ps1`), insieme ai suoi check.

Nel rapporto inoltrato l'host è quello dell'agente (in InventoryOne la macchina risulta letta da VM-APP01), con
`agent.via` = il satellite, ora di ricezione e IP; i check si chiamano «VM-APP01: windows-locale». Il cliente è quello
del satellite. Tutto il resto (collector, InventoryOne) non cambia.

**Per ora tra agenti e satellite non c'è autenticazione né cifratura** (HTTP semplice): chi è nella rete locale può
mandare al satellite un rapporto, che viene comunque controllato nel formato. Token e HTTPS si aggiungeranno.

Alternativa senza installare niente sulla VM: se WinRM è disponibile, il satellite la legge da solo con
`windows/windows_version.ps1` e `"args": { "ComputerName": "vm-app01" }`.

## Python portabile

`python\` è **già nel repository**: Python 3.12.10 «embeddable» ufficiale (python.org, 64 bit), con pip e le
librerie di `scripts\requirements.txt`, circa 30 MB. La cartella `inventory\` si copia così com'è sul server di
management: lì non serve installare niente né avere Internet per Python.

Per aggiungere una libreria: scrivila in `scripts\requirements.txt` e, su un PC con Internet,
```powershell
.\python\python.exe -m pip install -r .\scripts\requirements.txt
```
Per rifare `python\` da zero (per esempio con un'altra versione di Python):
```powershell
.\tools\Get-PortablePython.ps1 -Force                  # oppure  -Version 3.12.10 -Force
```
Lo script scarica da python.org la distribuzione «embeddable», abilita le librerie aggiuntive, aggiunge
`scripts\_lib` ai percorsi, installa pip e le librerie e toglie i lanciatori `python\Scripts\*.exe`, che conterrebbero
il percorso assoluto della cartella. pip si usa sempre con `python\python.exe -m pip`.

## Da fare

- gli script dei vendor (primo: Fortinet; poi ESXi, iLO…)
- un installatore (`Install-Agent.ps1`) che fa i passi 1-8 di «Installare su un server» con un solo comando
- controllo dell'impronta del certificato della VM collector nell'agent (pinning), per i clienti veri
- agenti → satellite: token e HTTPS
- `-SetupListener` provato solo sul server del laboratorio (non con altre reti o firewall)
