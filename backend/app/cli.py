"""Comandi di servizio:  python -m app.cli create-admin EMAIL | reset-password EMAIL | seed-demo | process-collector"""
import getpass
import os
import sys

from sqlalchemy import func, select

from .db import SessionLocal
from .models import User
from .security import check_password_policy, hash_password
from .seed import seed_demo


def _ask_password() -> str:
    # usata dall'installazione guidata: la password arriva da una variabile d'ambiente invece che dalla tastiera
    preset = os.environ.get("INVENTORYONE_NEW_PASSWORD")
    if preset is not None:
        err = check_password_policy(preset)
        if err:
            raise SystemExit(err)
        return preset
    while True:
        p = getpass.getpass("Password: ")
        err = check_password_policy(p)
        if err:
            print(err)
            continue
        if p != getpass.getpass("Ripeti la password: "):
            print("Le due password non coincidono.")
            continue
        return p


def free_name(db, email: str) -> str:
    """Un nome non ancora usato per il nuovo amministratore (poi si cambia dalla pagina Utenti)."""
    base = "Admin"
    if not db.scalar(select(User.id).where(func.lower(User.name) == base.lower())):
        return base
    base = email.split("@")[0][:100]
    name, n = base, 2
    while db.scalar(select(User.id).where(func.lower(User.name) == name.lower())):
        name, n = f"{base} {n}", n + 1
    return name


def main(argv: list[str]) -> int:
    if len(argv) < 2:
        print(__doc__)
        return 1
    cmd = argv[1]
    with SessionLocal() as db:
        if cmd == "create-admin" and len(argv) == 3:
            email = argv[2].strip().lower()
            if db.scalar(select(User).where(User.email == email)):
                print("Utente già esistente (usa reset-password).")
                return 1
            db.add(User(email=email, name=free_name(db, email), role="admin", password_hash=hash_password(_ask_password())))
            db.commit()
            print("Amministratore creato.")
        elif cmd == "reset-password" and len(argv) == 3:
            u = db.scalar(select(User).where(User.email == argv[2].strip().lower()))
            if not u:
                print("Utente non trovato.")
                return 1
            u.password_hash = hash_password(_ask_password())
            u.token_version += 1
            u.active = True
            db.commit()
            print("Password aggiornata.")
        elif cmd == "seed-demo":
            print(seed_demo(db))
        elif cmd == "process-collector":
            from .collector import process_pending
            print(process_pending(db))
        else:
            print(__doc__)
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
