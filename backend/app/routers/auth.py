from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..deps import audit, current_user
from ..models import User
from ..security import check_password_policy, hash_password, limiter, make_csrf, make_session, verify_password

router = APIRouter(prefix="/api/auth", tags=["auth"])

# Hash fittizio: serve a verificare comunque una password quando l'utente non esiste (tempi di risposta uguali)
_DUMMY = hash_password("Dummy-password-0")


class LoginIn(BaseModel):
    email: str = Field(max_length=200)
    password: str = Field(max_length=200)


class PasswordIn(BaseModel):
    current: str = Field(max_length=200)
    new: str = Field(max_length=200)


def user_out(u: User) -> dict:
    return {"id": u.id, "email": u.email, "name": u.name, "role": u.role, "canEdit": u.role in ("admin", "tecnico"), "isAdmin": u.role == "admin"}


def _set_cookies(resp: Response, u: User) -> None:
    kw = {"httponly": True, "samesite": "lax", "secure": settings.cookie_secure, "max_age": settings.session_hours * 3600, "path": "/"}
    resp.set_cookie("session", make_session(u.id, u.token_version), **kw)
    resp.set_cookie("csrf", make_csrf(u.id), **{**kw, "httponly": False})


@router.post("/login")
def login(body: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)):
    email = body.email.strip().lower()
    ip = request.client.host if request.client else ""
    key, ip_key = f"{email}|{ip}", f"ip|{ip}"
    if limiter.blocked(key, ip_key):
        raise HTTPException(429, "Troppi tentativi: riprova tra qualche minuto")
    u = db.scalar(select(User).where(User.email == email))
    ok = verify_password(u.password_hash if u and u.auth_provider == "local" else _DUMMY, body.password) and bool(u and u.active and u.auth_provider == "local")
    if not ok:
        limiter.fail(key, ip_key)
        audit(db, None, "login-fallito", "user", email)
        db.commit()
        raise HTTPException(401, "Email o password non corretti")
    limiter.clear(key)
    u.last_login = datetime.now(timezone.utc)
    audit(db, u, "login", "user", u.id)
    db.commit()
    _set_cookies(response, u)
    return user_out(u)


@router.post("/logout")
def logout(response: Response):
    response.delete_cookie("session", path="/")
    response.delete_cookie("csrf", path="/")
    return {"ok": True}


@router.get("/me")
def me(u: User = Depends(current_user)):
    return user_out(u)


@router.post("/password")
def change_password(body: PasswordIn, response: Response, u: User = Depends(current_user), db: Session = Depends(get_db)):
    if not verify_password(u.password_hash, body.current):
        raise HTTPException(403, "La password attuale non è corretta")
    err = check_password_policy(body.new)
    if err:
        raise HTTPException(422, err)
    u.password_hash = hash_password(body.new)
    u.token_version += 1  # chiude le altre sessioni
    audit(db, u, "password-cambiata", "user", u.id)
    db.commit()
    _set_cookies(response, u)
    return {"ok": True}
