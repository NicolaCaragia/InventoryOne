from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from .db import get_db
from .models import AuditLog, User
from .security import csrf_ok, read_session

SAFE = {"GET", "HEAD", "OPTIONS"}


def current_user(request: Request, db: Session = Depends(get_db)) -> User:
    tok = request.cookies.get("session")
    data = read_session(tok) if tok else None
    user = db.get(User, data["u"]) if data else None
    if not user or not user.active or user.token_version != data["v"]:
        raise HTTPException(401, "Accesso richiesto")
    if request.method not in SAFE:
        if not csrf_ok(request.headers.get("x-csrf-token", ""), request.cookies.get("csrf", ""), user.id):
            raise HTTPException(403, "Token di sicurezza non valido: ricarica la pagina")
    return user


def writer(user: User = Depends(current_user)) -> User:
    if user.role not in ("admin", "tecnico"):
        raise HTTPException(403, "Non hai i permessi per modificare")
    return user


def own(user: User, client) -> None:
    """Un tecnico può modificare solo i clienti assegnati a lui; un amministratore tutti."""
    if user.role != "admin" and client.technician_id != user.id:
        raise HTTPException(403, "Puoi modificare solo i clienti assegnati a te")


def admin(user: User = Depends(current_user)) -> User:
    if user.role != "admin":
        raise HTTPException(403, "Serve il ruolo amministratore")
    return user


def audit(db: Session, user: User | None, action: str, entity: str, entity_id: str | int = "", detail: str = "") -> None:
    # i campi del registro hanno una lunghezza massima: PostgreSQL rifiuta i testi più lunghi, quindi si tagliano qui
    db.add(AuditLog(user_email=(user.email if user else "sistema")[:200], action=action[:40], entity=entity[:40], entity_id=str(entity_id)[:60], detail=detail[:2000]))
