"""Dati dimostrativi (facoltativi): un cliente inventato per provare il servizio."""
import json
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .models import Activity, Client, Host, Installation, User
from .common import parse_ilo

SEED_DIR = Path(__file__).resolve().parent.parent / "seed"

def tech_email(name: str, domain: str = "example.com") -> str:
    """nome.cognome@dominio, per i tecnici creati senza un'email vera."""
    return ".".join(name.lower().split()) + "@" + domain


def _load(name: str):
    return json.loads((SEED_DIR / name).read_text(encoding="utf-8"))


def seed_demo(db: Session) -> dict:
    """Carica un cliente di esempio con installazioni, host e attività. Non fa nulla se ci sono già clienti.
    Il cliente è assegnato al primo amministratore; se non c'è ancora nessun amministratore, a un tecnico di esempio senza password."""
    if db.scalar(select(func.count()).select_from(Client)):
        return {"saltato": True}
    inv, hosts, acts = _load("inventory.json"), _load("hosts.json"), _load("activities.json")
    owner = db.scalar(select(User).where(User.role == "admin", User.active.is_(True)).order_by(User.id))
    techs: dict[str, User] = {}
    clients: dict[str, Client] = {}
    for r in inv:
        t = owner or techs.get(r["collega"])
        if not t:
            # senza amministratore: un tecnico di esempio senza password (non può accedere finché non gliela si imposta)
            t = techs[r["collega"]] = db.scalar(select(User).where(func.lower(User.name) == r["collega"].lower())) or User(
                email=tech_email(r["collega"]), name=r["collega"], role="tecnico", password_hash=None)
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
