#!/usr/bin/env python3
"""Forwarder della VM collector: consegna a InventoryOne i rapporti che Tornado ha archiviato.

Tornado scrive ogni rapporto ricevuto in  ARCHIVE_DIR/<CLIENTE>/<AAAA-MM-GG>.jsonl  (un evento per riga).
Il forwarder legge questi file, manda ogni rapporto a InventoryOne e ricorda fin dove è arrivato (STATE_FILE):
se InventoryOne non risponde, riprova al giro successivo, anche dopo giorni. Nessun rapporto si perde.

    forwarder.py            gira sempre (servizio inventoryone-forwarder), un giro ogni INTERVAL secondi
    forwarder.py --once     un solo giro (per le prove)
    forwarder.py --status   quanti rapporti aspettano di essere consegnati, per cliente

Configurazione (righe CHIAVE=valore) in /etc/inventoryone-collector/collector.conf, o nel file indicato da
COLLECTOR_CONF:
    INVENTORYONE_URL   indirizzo di InventoryOne; vuoto = si archivia soltanto, senza consegnare
    INGEST_TOKEN       token di servizio, lo stesso di InventoryOne
    INVENTORYONE_CA    (facoltativo) certificato radice di InventoryOne, se non è pubblico
    RETENTION_DAYS     giorni per cui si tengono i file dell'archivio già consegnati (predefinito 30)
    ARCHIVE_DIR, STATE_FILE, INTERVAL   (predefiniti adatti alla VM, cambiano solo per le prove)

Consegna:  POST <INVENTORYONE_URL>/api/collector/reports   Authorization: Bearer <INGEST_TOKEN>
           {"client": {"code": "ACME01", "name": "ACME S.p.A."}, "received_ms": 1795769537094,
            "report": { ...rapporto dell'agent... }}
           Codice e nome del cliente vengono dal webhook; se l'agent si dichiara un altro cliente, lo si segnala nel log.
Esito:     2xx consegnato · 4xx (tranne 408/429) rifiutato per sempre: la riga va in rejected/ ·
           altro (rete, 5xx, 408, 429) temporaneo: si riprova al giro dopo, senza saltare avanti.
"""
import argparse
import datetime as dt
import json
import logging
import os
import re
import signal
import ssl
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

CONF = os.environ.get("COLLECTOR_CONF", "/etc/inventoryone-collector/collector.conf")
FILE_RE = re.compile(r"^(?P<client>[A-Za-z0-9]{3,12})/(?P<day>\d{4}-\d{2}-\d{2})\.jsonl$")
log = logging.getLogger("forwarder")
stop = False


def load_conf(path: str) -> dict:
    conf = {"ARCHIVE_DIR": "/var/lib/inventoryone-collector/archive",
            "STATE_FILE": "/var/lib/inventoryone-collector/forwarder/state.json",
            "REJECTED_DIR": "/var/lib/inventoryone-collector/forwarder/rejected",
            "RETENTION_DAYS": "30", "INTERVAL": "30"}
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line and not line.startswith("#") and "=" in line:
                    k, v = line.split("=", 1)
                    conf[k.strip()] = v.strip()
    return conf


class State:
    """Per ogni file dell'archivio: quanti byte sono già stati consegnati."""

    def __init__(self, path: Path):
        self.path = path
        try:
            self.offsets = json.loads(path.read_text(encoding="utf-8")).get("files", {})
        except (OSError, ValueError):
            self.offsets = {}

    def save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps({"files": self.offsets}, indent=1), encoding="utf-8")
        os.replace(tmp, self.path)  # scrittura atomica: lo stato non resta mai a metà


class Forwarder:
    def __init__(self, conf: dict):
        self.archive = Path(conf["ARCHIVE_DIR"])
        self.state = State(Path(conf["STATE_FILE"]))
        self.rejected = Path(conf["REJECTED_DIR"])
        self.retention = int(conf["RETENTION_DAYS"])
        self.url = conf.get("INVENTORYONE_URL", "").rstrip("/")
        self.token = conf.get("INGEST_TOKEN", "")
        self.ctx = ssl.create_default_context(cafile=conf.get("INVENTORYONE_CA") or None)

    # ---------------------------------------------------------------- file dell'archivio
    def files(self) -> list[tuple[str, Path]]:
        out = []
        if self.archive.is_dir():
            for p in sorted(self.archive.glob("*/*.jsonl")):
                rel = p.relative_to(self.archive).as_posix()
                if FILE_RE.match(rel):
                    out.append((rel, p))
        return out

    def pending(self) -> dict:
        """Byte non ancora consegnati, per file."""
        return {rel: p.stat().st_size - self.state.offsets.get(rel, 0) for rel, p in self.files()
                if p.stat().st_size > self.state.offsets.get(rel, 0)}

    # ---------------------------------------------------------------- consegna
    def post(self, body: bytes) -> tuple[str, str]:
        """('ok' | 'rifiutato' | 'riprova', dettaglio)"""
        req = urllib.request.Request(self.url + "/api/collector/reports", data=body, method="POST",
                                     headers={"Content-Type": "application/json", "Authorization": "Bearer " + self.token})
        try:
            with urllib.request.urlopen(req, timeout=30, context=self.ctx if self.url.startswith("https") else None) as r:
                return "ok", str(r.status)
        except urllib.error.HTTPError as e:
            detail = f"HTTP {e.code}: {e.read()[:200].decode(errors='replace')}"
            return ("riprova" if e.code >= 500 or e.code in (408, 429) else "rifiutato"), detail
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            return "riprova", str(getattr(e, "reason", e))

    def reject(self, client: str, line: bytes, why: str) -> None:
        self.rejected.mkdir(parents=True, exist_ok=True)
        with open(self.rejected / f"{client}.jsonl", "ab") as f:
            f.write(json.dumps({"motivo": why, "riga": line.decode(errors="replace")}, ensure_ascii=False).encode() + b"\n")

    def forward_file(self, rel: str, path: Path) -> bool:
        """Consegna le righe nuove di un file. False = InventoryOne non disponibile: fermarsi qui per questo giro."""
        client = FILE_RE.match(rel).group("client")
        offset = self.state.offsets.get(rel, 0)
        with open(path, "rb") as f:
            f.seek(offset)
            data = f.read()
        # solo righe complete: l'ultima potrebbe essere ancora in scrittura da parte di Tornado
        lines = data.split(b"\n")[:-1]
        for line in lines:
            if stop:
                return False
            size = len(line) + 1
            if line.strip():
                try:
                    ev = json.loads(line)
                    p = ev["payload"]
                    report = json.loads(p["report"])
                    # codice e nome del cliente vengono dal webhook (VM), non dall'agent
                    body = json.dumps({"client": {"code": p["client"], "name": p.get("client_name", "")},
                                       "received_ms": ev.get("created_ms"), "report": report}).encode()
                    declared = str(p.get("agent_client") or (report.get("client") or {}).get("code", ""))
                    if declared and declared.upper() != str(p["client"]).upper():
                        log.warning("[%s] l'agent si dichiara cliente %r ma usa il webhook di %s: controlla il suo config.json",
                                    rel, declared[:20], p["client"])
                except (ValueError, KeyError, TypeError, AttributeError) as e:
                    log.error("[%s] riga non valida, scartata: %s", rel, e)
                    self.reject(client, line, f"riga non valida: {e}")
                else:
                    esito, detail = self.post(body)
                    if esito == "riprova":
                        log.warning("[%s] InventoryOne non disponibile (%s): riprovo al prossimo giro", rel, detail)
                        return False
                    if esito == "rifiutato":
                        log.error("[%s] rapporto rifiutato da InventoryOne (%s): messo in rejected/", rel, detail)
                        self.reject(client, line, detail)
                    else:
                        log.info("[%s] rapporto consegnato (%d byte)", rel, len(body))
            offset += size
            self.state.offsets[rel] = offset
            self.state.save()
        return True

    # ---------------------------------------------------------------- pulizia
    def cleanup(self) -> None:
        """Toglie i file più vecchi di RETENTION_DAYS, ma solo se già consegnati (o se la consegna è spenta)."""
        limit = dt.date.today() - dt.timedelta(days=self.retention)
        for rel, p in self.files():
            day = dt.date.fromisoformat(FILE_RE.match(rel).group("day"))
            done = not self.url or self.state.offsets.get(rel, 0) >= p.stat().st_size
            if day < limit and done:
                p.unlink()
                self.state.offsets.pop(rel, None)
                log.info("[%s] più vecchio di %d giorni: tolto dall'archivio", rel, self.retention)
        known = {rel for rel, _ in self.files()}
        for rel in [r for r in self.state.offsets if r not in known]:
            self.state.offsets.pop(rel)
        self.state.save()

    def cycle(self) -> None:
        if self.url:
            for rel, path in self.files():
                if not self.forward_file(rel, path):
                    break
        self.cleanup()


def main() -> int:
    ap = argparse.ArgumentParser(description="Consegna a InventoryOne i rapporti archiviati da Tornado")
    ap.add_argument("--once", action="store_true", help="un solo giro")
    ap.add_argument("--status", action="store_true", help="mostra cosa aspetta di essere consegnato")
    a = ap.parse_args()
    logging.basicConfig(stream=sys.stdout, level=logging.INFO, format="%(levelname)s %(message)s")
    conf = load_conf(CONF)
    fw = Forwarder(conf)

    if a.status:
        pend = fw.pending()
        print(f"Consegna a InventoryOne: {'attiva → ' + fw.url if fw.url else 'spenta (INVENTORYONE_URL vuoto): si archivia soltanto'}")
        print(f"File in archivio: {len(fw.files())}; da consegnare: {len(pend)}")
        for rel, n in pend.items():
            print(f"  {rel}: {n} byte")
        return 0

    if not fw.url:
        log.warning("INVENTORYONE_URL vuoto: i rapporti restano solo in archivio")

    def _stop(*_):
        global stop
        stop = True
    signal.signal(signal.SIGTERM, _stop)
    signal.signal(signal.SIGINT, _stop)

    interval = int(conf["INTERVAL"])
    while True:
        try:
            fw.cycle()
        except Exception:  # un errore imprevisto non deve fermare il servizio
            log.exception("errore nel giro di consegna")
        if a.once or stop:
            return 0
        for _ in range(interval):
            if stop:
                return 0
            time.sleep(1)


if __name__ == "__main__":
    sys.exit(main())
