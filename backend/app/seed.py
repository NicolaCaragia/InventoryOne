"""Dati dimostrativi (facoltativi): 30 clienti inventati per provare il servizio."""
import json
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .models import Activity, Client, Host, Installation, Technician
from .common import parse_ilo

SEED_DIR = Path(__file__).resolve().parent.parent / "seed"

def _load(name: str):
    return json.loads((SEED_DIR / name).read_text(encoding="utf-8"))


def seed_demo(db: Session) -> dict:
    """Carica 30 clienti di esempio con installazioni, host, attività. Non fa nulla se ci sono già clienti."""
    if db.scalar(select(func.count()).select_from(Client)):
        return {"saltato": True}
    inv, hosts, acts = _load("inventory.json"), _load("hosts.json"), _load("activities.json")
    techs: dict[str, Technician] = {}
    clients: dict[str, Client] = {}
    for r in inv:
        t = techs.get(r["collega"])
        if not t:
            t = techs[r["collega"]] = Technician(name=r["collega"])
            db.add(t)
        if r["client"] not in clients:
            code, name = r["client"].split("-", 1)
            clients[r["client"]] = Client(code=code, name=name, technician=t, link_mon=r["link_mon"], link_sp=r["link_sp"], link_pw=r["link_pw"])
            db.add(clients[r["client"]])
    db.flush()
    for r in inv:
        db.add(Installation(client=clients[r["client"]], vendor=r["vendor"], product=r["product"], version=r["version"], server=r["server"],
                            tipo=r["tipo"], host=r["host"], runs_on=r["runs_on"], cluster=r["cluster"]))
    for h in hosts:
        gen, rel = parse_ilo(h["ilo"])
        db.add(Host(client=clients[h["client"]], name=h["host"], ilo_gen=gen, ilo_release=rel))
    for a in acts:
        c = clients.get(a["client"])
        if c:
            db.add(Activity(client=c, first=a["first"], last=a["last"], desc=a["desc"], day=a["date"], link=a["link"],
                            created_at=datetime.fromtimestamp(a["createdAt"] / 1000, tz=timezone.utc)))
    db.flush()
    db.commit()
    return {"clienti": len(clients), "installazioni": len(inv), "host": len(hosts), "attivita": len(acts)}
