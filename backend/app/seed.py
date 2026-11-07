"""Dati di partenza: catalogo e (facoltativo) dati dimostrativi."""
import json
import random
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .models import Activity, Asset, AssetEvent, CatalogItem, Client, Host, Installation, Technician
from .common import parse_ilo

SEED_DIR = Path(__file__).resolve().parent.parent / "seed"

CATALOG = [
    ("Fortinet", ["FortiGate 60F", "FortiGate 100F", "FortiGate 200F"], ["7.6.3", "7.6.2", "7.4.8", "7.4.7", "7.4.5", "7.4.3", "7.2.11", "7.2.8", "7.0.17", "7.0.14"]),
    ("Palo Alto", ["PA-440", "PA-1410"], ["11.2.5", "11.2.3", "11.1.6", "11.1.4", "10.2.12", "10.2.9"]),
    ("SonicWall", ["TZ370", "NSa 2700"], ["7.1.3", "7.1.2", "7.1.1", "7.0.1"]),
    ("Citrix", [], ["2402 LTSR", "2203 LTSR", "1912 LTSR"]),
    ("Windows Server", [], ["2025", "2022", "2019", "2016"]),
    ("Veeam", [], ["12.3.0", "12.2.0", "12.1.2", "6.3", "6.2", "6.1"]),
    ("Broadcom ESXi", [], ["9.0", "8.0 U3", "8.0 U2"]),
    ("Proxmox", [], ["9.0", "8.4", "8.3"]),
    ("Hyper-V", [], ["2025", "2022", "2019"]),
    ("HPE iLO", [], ["iLO 4 2.82", "iLO 4 2.80", "iLO 5 3.03", "iLO 5 2.96", "iLO 5 2.81", "iLO 6 1.67", "iLO 6 1.64", "iLO 7 1.12", "iLO 7 1.10"]),
]


def ensure_catalog(db: Session) -> int:
    n = 0
    for vendor, assets, fws in CATALOG:
        for kind, names in (("asset", assets), ("fw", fws)):
            for name in names:
                if not db.scalar(select(CatalogItem.id).where(CatalogItem.vendor == vendor, CatalogItem.kind == kind, CatalogItem.name_key == name.lower())):
                    db.add(CatalogItem(vendor=vendor, kind=kind, name=name, name_key=name.lower(), builtin=True))
                    n += 1
    db.commit()
    return n


def _load(name: str):
    return json.loads((SEED_DIR / name).read_text(encoding="utf-8"))


def seed_demo(db: Session) -> dict:
    """Carica 30 clienti di esempio con installazioni, host, attività e asset. Non fa nulla se ci sono già clienti."""
    if db.scalar(select(func.count()).select_from(Client)):
        return {"saltato": True}
    rnd = random.Random(7)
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
    # asset di esempio: un server per host e un apparato per firewall, più qualcuno in magazzino/riparazione/dismesso
    items: list[tuple[str, str, Client | None, str]] = []
    for h in hosts:
        items.append(("HPE", rnd.choice(["ProLiant DL380 Gen10", "ProLiant DL360 Gen10", "ProLiant DL380 Gen11"]), clients[h["client"]], "in_uso"))
    for r in inv:
        if r["vendor"] in ("Fortinet", "Palo Alto", "SonicWall"):
            items.append((r["vendor"], r["product"], clients[r["client"]], "in_uso"))
    for _ in range(12):
        items.append((rnd.choice(["Fortinet", "Palo Alto", "SonicWall", "HPE"]), rnd.choice(["FortiGate 60F", "PA-440", "TZ370", "ProLiant DL380 Gen10"]), None, "magazzino"))
    for _ in range(3):
        items.append(("HPE", "ProLiant DL380 Gen10", rnd.choice(list(clients.values())), "in_riparazione"))
    for _ in range(4):
        items.append((rnd.choice(["Fortinet", "HPE"]), rnd.choice(["FortiGate 100F", "ProLiant DL360 Gen9"]), None, "dismesso"))
    today = date.today()
    for n, (vendor, model, client, status) in enumerate(items, 1):
        bought = today - timedelta(days=rnd.randint(60, 1800))
        a = Asset(tag=f"AST-{n:06d}", vendor=vendor, model=model, serial=f"{vendor[:2].upper()}{rnd.randint(10**8, 10**9 - 1)}", status=status, client=client,
                  purchase_date=bought, warranty_end=bought + timedelta(days=365 * rnd.choice([1, 3, 3, 5])), location="Sala server" if client else "Magazzino")
        db.add(a)
        db.flush()
        db.add(AssetEvent(asset_id=a.id, user_email="sistema", action="creato", to_status=status, client_code=client.code if client else ""))
    db.commit()
    return {"clienti": len(clients), "installazioni": len(inv), "host": len(hosts), "attivita": len(acts), "asset": len(items)}
