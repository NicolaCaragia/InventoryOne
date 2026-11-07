from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select, text

from . import models  # noqa: F401  (registra le tabelle)
from .config import settings
from .db import Base, SessionLocal, engine
from .models import User
from .routers import assets, auth, data, users
from .security import hash_password
from .seed import ensure_catalog, seed_demo

WEB = Path(settings.web_dir) if settings.web_dir else Path(__file__).parent / "web"


def bootstrap() -> None:
    if settings.auto_create_tables:
        Base.metadata.create_all(engine)
    with SessionLocal() as db:
        ensure_catalog(db)
        if settings.admin_email and settings.admin_password and not db.scalar(select(User.id).limit(1)):
            db.add(User(email=settings.admin_email, name="Admin", role="admin", password_hash=hash_password(settings.admin_password)))
            db.commit()
        if settings.seed_demo:
            seed_demo(db)


@asynccontextmanager
async def lifespan(_: FastAPI):
    bootstrap()
    yield


app = FastAPI(title="Inventario clienti e asset", version="1.0", lifespan=lifespan, docs_url="/api/docs" if settings.enable_docs else None, redoc_url=None, openapi_url="/api/openapi.json" if settings.enable_docs else None)
app.include_router(auth.router)
app.include_router(users.router)
app.include_router(data.router)
app.include_router(assets.router)

CSP = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; "
       "manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'")
# la pagina delle etichette è HTML generato dal server con stile e pulsante «Stampa» incorporati
CSP_LABELS = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; frame-ancestors 'none'; base-uri 'none'"


@app.middleware("http")
async def headers(request: Request, call_next):
    resp = await call_next(request)
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("X-Frame-Options", "DENY")
    resp.headers.setdefault("Referrer-Policy", "same-origin")
    resp.headers.setdefault("Content-Security-Policy", CSP_LABELS if request.url.path == "/api/assets/labels" else CSP)
    if request.url.path.startswith("/api/") and not request.url.path.startswith("/api/docs"):
        resp.headers.setdefault("Cache-Control", "no-store")
    return resp


@app.get("/healthz", include_in_schema=False)
def healthz():
    try:
        with engine.connect() as c:
            c.execute(text("select 1"))
        return {"ok": True}
    except Exception:
        return JSONResponse({"ok": False}, status_code=503)


NO_CACHE = {"Cache-Control": "no-cache"}
SHELL_FILES = {"index.html", "sw.js", "registerSW.js", "manifest.webmanifest"}


class ImmutableStatic(StaticFiles):
    """I file in /assets hanno il codice nel nome: si possono tenere in cache a lungo."""
    async def get_response(self, path, scope):
        r = await super().get_response(path, scope)
        if r.status_code == 200:
            r.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        return r


if (WEB / "assets").is_dir():
    app.mount("/assets", ImmutableStatic(directory=WEB / "assets"), name="assets")


@app.get("/{path:path}", include_in_schema=False)
def web(path: str):
    """Serve l'interfaccia (PWA): file veri se esistono, altrimenti index.html (le pagine sono gestite dal browser)."""
    if path.startswith("api/") or path == "api":
        return JSONResponse({"detail": "Non trovato"}, status_code=404)
    index = WEB / "index.html"
    if not index.is_file():
        return JSONResponse({"detail": "Interfaccia non compilata: in frontend/ esegui «npm run build»."}, status_code=503)
    if path:
        f = (WEB / path).resolve()
        if f.is_file() and f.is_relative_to(WEB.resolve()):
            return FileResponse(f, headers=NO_CACHE if f.name in SHELL_FILES or f.name.startswith("workbox-") else {"Cache-Control": "public, max-age=86400"})
    return FileResponse(index, headers=NO_CACHE)
