#!/bin/sh
set -e

# 1) attende il database (al primo avvio PostgreSQL ci mette qualche secondo)
python - <<'PY'
import sys, time
from sqlalchemy import create_engine, text
from app.config import settings
for _ in range(60):
    try:
        with create_engine(settings.database_url).connect() as c:
            c.execute(text("select 1"))
        break
    except Exception:
        time.sleep(1)
else:
    sys.exit("Database non raggiungibile")
PY

# 2) crea/aggiorna le tabelle (migrazioni)
alembic upgrade head

# 3) avvia il servizio. Un solo processo: il limite dei tentativi di login è tenuto in memoria.
exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --proxy-headers --forwarded-allow-ips='*' --log-level info
