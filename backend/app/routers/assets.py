"""Asset fisici con ciclo di vita, storico ed etichette QR."""
import io
import uuid
from datetime import date, timedelta
from html import escape

import segno
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import HTMLResponse, Response
from openpyxl import Workbook
from pydantic import BaseModel
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, joinedload

from ..common import clean, get_client, num_id
from ..config import settings
from ..db import get_db
from ..deps import admin, audit, current_user, writer
from ..models import ASSET_STATUSES, Asset, AssetEvent, Client, User

router = APIRouter(prefix="/api/assets", tags=["asset"])

STATUS_LABEL = {"magazzino": "In magazzino", "in_uso": "In uso", "in_riparazione": "In riparazione", "dismesso": "Dismesso"}
TRANSITIONS = {
    "magazzino": {"in_uso", "in_riparazione", "dismesso"},
    "in_uso": {"magazzino", "in_riparazione", "dismesso"},
    "in_riparazione": {"magazzino", "in_uso", "dismesso"},
    "dismesso": {"magazzino"},
}


def _date(v, field: str):
    if v in (None, ""):
        return None
    try:
        return date.fromisoformat(str(v))
    except ValueError:
        raise HTTPException(422, f"{field}: data non valida (AAAA-MM-GG)")


def out(a: Asset) -> dict:
    left = (a.warranty_end - date.today()).days if a.warranty_end else None
    return {"id": a.id, "tag": a.tag, "vendor": a.vendor, "model": a.model, "serial": a.serial, "status": a.status, "statusLabel": STATUS_LABEL[a.status],
            "client": {"code": a.client.code, "name": a.client.name, "full": a.client.full} if a.client else None,
            "location": a.location, "purchase_date": a.purchase_date.isoformat() if a.purchase_date else None,
            "warranty_end": a.warranty_end.isoformat() if a.warranty_end else None, "warranty_days": left, "notes": a.notes,
            "created_at": a.created_at.isoformat(), "updated_at": a.updated_at.isoformat()}


def _event(db: Session, me: User, a: Asset, action: str, frm: str = "", to: str = "", note: str = "") -> None:
    db.add(AssetEvent(asset_id=a.id, user_email=me.email, action=action, from_status=frm, to_status=to, client_code=a.client.code if a.client else "", note=note[:1000]))


def _get(db: Session, ref: str) -> Asset:
    q = select(Asset).options(joinedload(Asset.client))
    a = db.scalar(q.where(Asset.id == int(ref))) if str(ref).isdigit() else db.scalar(q.where(Asset.tag == str(ref).upper()))
    if not a:
        raise HTTPException(404, "Asset non trovato")
    return a


def _active_client(db: Session, ref: str) -> Client:
    c = get_client(db, ref)
    if c.status == "dismesso":
        raise HTTPException(409, "Il cliente è dismesso: ripristinalo prima di assegnargli un asset")
    return c


class AssetIn(BaseModel):
    vendor: str
    model: str
    serial: str = ""
    location: str = ""
    purchase_date: str | None = None
    warranty_end: str | None = None
    notes: str = ""
    client: str | None = None  # se indicato, l'asset nasce già «in uso» presso quel cliente


class AssetPatch(BaseModel):
    vendor: str | None = None
    model: str | None = None
    serial: str | None = None
    location: str | None = None
    purchase_date: str | None = None
    warranty_end: str | None = None
    notes: str | None = None


class StatusIn(BaseModel):
    to: str
    client: str | None = None
    note: str = ""


def _serial_taken(db: Session, serial: str, skip: int | None = None) -> bool:
    if not serial:
        return False
    q = select(Asset.id).where(func.lower(Asset.serial) == serial.lower())
    if skip:
        q = q.where(Asset.id != skip)
    return db.scalar(q) is not None


def _filtered(db: Session, q: str, status: str, client: str, vendor: str, warranty_within: int | None):
    stmt = select(Asset).options(joinedload(Asset.client))
    if q:
        like = f"%{q.lower()}%"
        stmt = stmt.outerjoin(Client, Asset.client_id == Client.id).where(or_(
            func.lower(Asset.tag).like(like), func.lower(Asset.model).like(like), func.lower(Asset.serial).like(like),
            func.lower(Asset.vendor).like(like), func.lower(Client.name).like(like), func.lower(Client.code).like(like), func.lower(Asset.location).like(like)))
    if status:
        stmt = stmt.where(Asset.status == status)
    if client:
        stmt = stmt.where(Asset.client_id == get_client(db, client).id)
    if vendor:
        stmt = stmt.where(Asset.vendor == vendor)
    if warranty_within is not None:
        stmt = stmt.where(Asset.status != "dismesso", Asset.warranty_end.is_not(None), Asset.warranty_end <= date.today() + timedelta(days=warranty_within))
    return stmt


@router.get("")
def list_assets(q: str = "", status: str = "", client: str = "", vendor: str = "", warranty_within: int | None = None,
                limit: int = Query(200, ge=1, le=1000), offset: int = Query(0, ge=0), _: User = Depends(current_user), db: Session = Depends(get_db)):
    base = _filtered(db, q.strip(), status, client, vendor, warranty_within)
    total = db.scalar(select(func.count()).select_from(base.order_by(None).subquery()))
    rows = db.scalars(base.order_by(Asset.tag).limit(limit).offset(offset)).unique().all()
    return {"total": total, "items": [out(a) for a in rows]}


@router.get("/summary")
def summary(_: User = Depends(current_user), db: Session = Depends(get_db)):
    by = dict(db.execute(select(Asset.status, func.count()).group_by(Asset.status)).all())
    soon = db.scalar(select(func.count()).select_from(Asset).where(Asset.status != "dismesso", Asset.warranty_end.is_not(None), Asset.warranty_end <= date.today() + timedelta(days=90))) or 0
    return {"byStatus": {s: by.get(s, 0) for s in ASSET_STATUSES}, "total": sum(by.values()), "warrantySoon": soon}


@router.get("/vendors")
def asset_vendors(_: User = Depends(current_user), db: Session = Depends(get_db)):
    return [v for (v,) in db.execute(select(Asset.vendor).distinct().order_by(Asset.vendor))]


@router.post("", status_code=201)
def create_asset(b: AssetIn, me: User = Depends(writer), db: Session = Depends(get_db)):
    serial = clean(b.serial, 80, "seriale", False)
    if _serial_taken(db, serial):
        raise HTTPException(409, "Esiste già un asset con questo seriale")
    a = Asset(tag="TMP-" + uuid.uuid4().hex[:14], vendor=clean(b.vendor, 40, "vendor"), model=clean(b.model, 80, "modello"), serial=serial,
              location=clean(b.location, 120, "posizione", False), purchase_date=_date(b.purchase_date, "acquisto"), warranty_end=_date(b.warranty_end, "scadenza garanzia"),
              notes=clean(b.notes, 4000, "note", False))
    if b.client:
        a.client = _active_client(db, b.client)
        a.status = "in_uso"
    db.add(a)
    db.flush()
    a.tag = f"AST-{a.id:06d}"
    _event(db, me, a, "creato", "", a.status)
    audit(db, me, "crea", "asset", a.tag, f"{a.vendor} {a.model}")
    db.commit()
    return out(a)


@router.get("/export.xlsx")
def export_xlsx(q: str = "", status: str = "", client: str = "", vendor: str = "", warranty_within: int | None = None,
                _: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.scalars(_filtered(db, q.strip(), status, client, vendor, warranty_within).order_by(Asset.tag)).unique().all()
    wb = Workbook()
    ws = wb.active
    ws.title = "Asset"
    ws.append(["Tag", "Vendor", "Modello", "Seriale", "Stato", "Cliente", "Posizione", "Acquisto", "Fine garanzia", "Note"])
    for a in rows:
        ws.append([a.tag, a.vendor, a.model, a.serial, STATUS_LABEL[a.status], a.client.full if a.client else "", a.location,
                   a.purchase_date.isoformat() if a.purchase_date else "", a.warranty_end.isoformat() if a.warranty_end else "", a.notes])
    # i testi restano testi: senza questo un valore che inizia con «=» (es. nelle note) diventerebbe una formula di Excel
    for row in ws.iter_rows(min_row=2):
        for cell in row:
            if isinstance(cell.value, str):
                cell.data_type = "s"
    for col, w in zip("ABCDEFGHIJ", (12, 16, 28, 22, 16, 34, 20, 12, 14, 40)):
        ws.column_dimensions[col].width = w
    buf = io.BytesIO()
    wb.save(buf)
    return Response(buf.getvalue(), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": f'attachment; filename="asset-{date.today().isoformat()}.xlsx"'})


def _base(request: Request) -> str:
    return settings.public_url or str(request.base_url).rstrip("/")


@router.get("/labels", response_class=HTMLResponse)
def labels(request: Request, ids: str, w: int = Query(62, ge=30, le=120), h: int = Query(29, ge=15, le=80), _: User = Depends(current_user), db: Session = Depends(get_db)):
    """Foglio di etichette stampabile (una per asset). Dimensioni in mm: la stampante delle etichette usa la sua carta."""
    try:
        idl = [int(x) for x in ids.split(",") if x.strip()][:200]
    except ValueError:
        raise HTTPException(422, "Elenco di asset non valido")
    if not idl:
        raise HTTPException(422, "Nessun asset indicato")
    assets = {a.id: a for a in db.scalars(select(Asset).options(joinedload(Asset.client)).where(Asset.id.in_(idl)))}
    base = _base(request)
    cells = []
    for i in idl:
        a = assets.get(i)
        if not a:
            continue
        svg = segno.make(f"{base}/asset/{a.tag}", error="m").svg_inline(scale=4, border=1, dark="#000", light="#fff")
        cells.append(f'<div class="lb"><div class="qr">{svg}</div><div class="tx"><b>{escape(a.tag)}</b><span>{escape(a.vendor)} {escape(a.model)}</span>'
                     f'<span>{escape("S/N " + a.serial) if a.serial else ""}</span><span>{escape(a.client.full) if a.client else "In magazzino"}</span></div></div>')
    if not cells:
        raise HTTPException(404, "Asset non trovati")
    page = f"""<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Etichette asset</title>
<style>
@page {{ margin: 6mm; }}
body {{ margin: 0; font-family: Arial, Helvetica, sans-serif; background: #f2f2f2; }}
.bar {{ padding: 10px 16px; background: #fff; border-bottom: 1px solid #ddd; display: flex; gap: 12px; align-items: center; }}
.bar button {{ font: inherit; padding: 6px 14px; cursor: pointer; }}
.sheet {{ display: flex; flex-wrap: wrap; gap: 3mm; padding: 6mm; }}
.lb {{ width: {w}mm; height: {h}mm; box-sizing: border-box; background: #fff; border: .2mm solid #999; display: flex; gap: 2mm; align-items: center; padding: 1.5mm; break-inside: avoid; overflow: hidden; }}
.qr svg {{ width: {max(h - 5, 12)}mm; height: {max(h - 5, 12)}mm; display: block; }}
.tx {{ display: flex; flex-direction: column; min-width: 0; font-size: {max(2.2, min(3.2, h / 9)):.1f}mm; line-height: 1.2; }}
.tx b {{ font-size: {max(3, min(4.2, h / 7)):.1f}mm; }}
.tx span {{ overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }}
@media print {{ body {{ background: #fff; }} .bar {{ display: none; }} .sheet {{ padding: 0; }} .lb {{ border-color: #bbb; }} }}
</style></head><body>
<div class="bar"><button onclick="window.print()">Stampa</button><span>{len(cells)} etichette · {w}×{h} mm</span></div>
<div class="sheet">{''.join(cells)}</div></body></html>"""
    return HTMLResponse(page, headers={"Cache-Control": "no-store"})


@router.get("/{ref}")
def get_asset(ref: str, _: User = Depends(current_user), db: Session = Depends(get_db)):
    return out(_get(db, ref))


@router.get("/{ref}/qr.svg")
def qr_svg(ref: str, request: Request, _: User = Depends(current_user), db: Session = Depends(get_db)):
    a = _get(db, ref)
    buf = io.BytesIO()
    segno.make(f"{_base(request)}/asset/{a.tag}", error="m").save(buf, kind="svg", scale=6, border=2, xmldecl=True, svgns=True)
    return Response(buf.getvalue(), media_type="image/svg+xml", headers={"Cache-Control": "private, max-age=300"})


@router.get("/{ref}/events")
def events(ref: str, _: User = Depends(current_user), db: Session = Depends(get_db)):
    a = _get(db, ref)
    rows = db.scalars(select(AssetEvent).where(AssetEvent.asset_id == a.id).order_by(AssetEvent.id.desc()))
    return [{"at": e.at.isoformat(), "user": e.user_email, "action": e.action, "from": e.from_status, "to": e.to_status, "client": e.client_code, "note": e.note} for e in rows]


@router.patch("/{ref}")
def patch_asset(ref: str, b: AssetPatch, me: User = Depends(writer), db: Session = Depends(get_db)):
    a = _get(db, ref)
    if b.vendor is not None:
        a.vendor = clean(b.vendor, 40, "vendor")
    if b.model is not None:
        a.model = clean(b.model, 80, "modello")
    if b.serial is not None:
        s = clean(b.serial, 80, "seriale", False)
        if _serial_taken(db, s, skip=a.id):
            raise HTTPException(409, "Esiste già un asset con questo seriale")
        a.serial = s
    if b.location is not None:
        a.location = clean(b.location, 120, "posizione", False)
    if b.purchase_date is not None:
        a.purchase_date = _date(b.purchase_date, "acquisto")
    if b.warranty_end is not None:
        a.warranty_end = _date(b.warranty_end, "scadenza garanzia")
    if b.notes is not None:
        a.notes = clean(b.notes, 4000, "note", False)
    _event(db, me, a, "modificato")
    audit(db, me, "modifica", "asset", a.tag, f"{a.vendor} {a.model}")
    db.commit()
    return out(a)


@router.post("/{ref}/status")
def change_status(ref: str, b: StatusIn, me: User = Depends(writer), db: Session = Depends(get_db)):
    a = _get(db, ref)
    if b.to not in ASSET_STATUSES:
        raise HTTPException(422, "Stato non valido")
    if b.to == a.status and not (b.to == "in_uso" and b.client):
        raise HTTPException(409, "L'asset è già in questo stato")
    if b.to != a.status and b.to not in TRANSITIONS[a.status]:
        raise HTTPException(409, f"Da «{STATUS_LABEL[a.status]}» non si può passare a «{STATUS_LABEL[b.to]}»")
    before = a.status
    if b.to == "in_uso":
        if b.client:
            a.client = _active_client(db, b.client)
        if not a.client:
            raise HTTPException(422, "Per mettere l'asset in uso scegli il cliente")
    elif b.to in ("magazzino", "dismesso"):
        a.client = None
    a.status = b.to
    _event(db, me, a, "stato", before, b.to, b.note)
    audit(db, me, "stato", "asset", a.tag, f"{before} → {b.to}")
    db.commit()
    return out(a)


@router.delete("/{ref}", status_code=204)
def delete_asset(ref: str, me: User = Depends(admin), db: Session = Depends(get_db)):
    a = _get(db, ref)
    if a.status != "dismesso":
        raise HTTPException(409, "Si può eliminare solo un asset dismesso")
    audit(db, me, "elimina", "asset", a.tag, f"{a.vendor} {a.model} {a.serial}")
    db.delete(a)
    db.commit()
