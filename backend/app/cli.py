"""Comandi di servizio:  python -m app.cli create-admin EMAIL | reset-password EMAIL | seed-demo"""
import getpass
import os
import sys

from sqlalchemy import select

from .db import SessionLocal
from .models import User
from .security import check_password_policy, hash_password
from .seed import ensure_catalog, seed_demo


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
            db.add(User(email=email, name="Admin", role="admin", password_hash=hash_password(_ask_password())))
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
            ensure_catalog(db)
            print(seed_demo(db))
        else:
            print(__doc__)
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
