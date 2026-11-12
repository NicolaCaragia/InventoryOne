from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import admin, audit, current_user, writer
from ..models import ROLES, AuditLog, Technician, User
from ..security import check_password_policy, hash_password

router = APIRouter(prefix="/api", tags=["utenti"])


class UserIn(BaseModel):
    email: str
    name: str = ""
    role: str = "lettura"
    password: str = Field(max_length=200)


class UserPatch(BaseModel):
    name: str | None = None
    role: str | None = None
    active: bool | None = None
    password: str | None = Field(default=None, max_length=200)


def _out(u: User) -> dict:
    return {"id": u.id, "email": u.email, "name": u.name, "role": u.role, "active": u.active, "provider": u.auth_provider,
            "lastLogin": u.last_login.isoformat() if u.last_login else None}


def _other_admins(db: Session, exclude_id: int) -> int:
    return db.scalar(select(func.count()).select_from(User).where(User.role == "admin", User.active.is_(True), User.id != exclude_id)) or 0


@router.get("/users")
def list_users(_: User = Depends(admin), db: Session = Depends(get_db)):
    return [_out(u) for u in db.scalars(select(User).order_by(User.email))]


@router.post("/users", status_code=201)
def create_user(body: UserIn, me: User = Depends(admin), db: Session = Depends(get_db)):
    email = body.email.strip().lower()
    if "@" not in email or len(email) > 200:
        raise HTTPException(422, "Email non valida")
    if body.role not in ROLES:
        raise HTTPException(422, "Ruolo non valido")
    err = check_password_policy(body.password)
    if err:
        raise HTTPException(422, err)
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(409, "Esiste già un utente con questa email")
    u = User(email=email, name=body.name.strip()[:120], role=body.role, password_hash=hash_password(body.password))
    db.add(u)
    db.flush()
    audit(db, me, "crea", "user", u.id, f"{email} ({body.role})")
    db.commit()
    return _out(u)


@router.patch("/users/{uid}")
def patch_user(uid: int, body: UserPatch, me: User = Depends(admin), db: Session = Depends(get_db)):
    u = db.get(User, uid)
    if not u:
        raise HTTPException(404, "Utente non trovato")
    if body.role is not None:
        if body.role not in ROLES:
            raise HTTPException(422, "Ruolo non valido")
        if u.role == "admin" and body.role != "admin" and _other_admins(db, u.id) == 0:
            raise HTTPException(409, "Deve restare almeno un amministratore attivo")
        u.role = body.role
    if body.active is not None:
        if not body.active and u.role == "admin" and _other_admins(db, u.id) == 0:
            raise HTTPException(409, "Deve restare almeno un amministratore attivo")
        u.active = body.active
        if not body.active:
            u.token_version += 1
    if body.name is not None:
        u.name = body.name.strip()[:120]
    if body.password:
        err = check_password_policy(body.password)
        if err:
            raise HTTPException(422, err)
        u.password_hash = hash_password(body.password)
        u.token_version += 1
    audit(db, me, "modifica", "user", u.id, f"ruolo={u.role} attivo={u.active}")
    db.commit()
    return _out(u)


@router.get("/technicians")
def technicians(_: User = Depends(current_user), db: Session = Depends(get_db)):
    return [{"id": t.id, "name": t.name} for t in db.scalars(select(Technician).order_by(Technician.name))]


class TechIn(BaseModel):
    name: str


@router.post("/technicians", status_code=201)
def add_technician(body: TechIn, me: User = Depends(writer), db: Session = Depends(get_db)):
    name = body.name.strip()
    if not name or len(name) > 120:
        raise HTTPException(422, "Nome non valido")
    if db.scalar(select(Technician).where(Technician.name == name)):
        raise HTTPException(409, "Tecnico già presente")
    t = Technician(name=name)
    db.add(t)
    db.flush()
    audit(db, me, "crea", "technician", t.id, name)
    db.commit()
    return {"id": t.id, "name": t.name}


@router.get("/audit")
def audit_log(limit: int = 200, _: User = Depends(admin), db: Session = Depends(get_db)):
    rows = db.scalars(select(AuditLog).order_by(AuditLog.id.desc()).limit(max(1, min(limit, 1000))))
    return [{"at": r.at.isoformat(), "user": r.user_email, "action": r.action, "entity": r.entity, "id": r.entity_id, "detail": r.detail} for r in rows]
