#!/usr/bin/env bash
# Ferma il laboratorio della VM collector (i dati del PostgreSQL di prova restano in /var/tmp/collector-lab-pg)
pkill -x tornado_engine 2>/dev/null || true
pkill -f tornado_webhook_collector 2>/dev/null || true
pkill -f /tmp/collector-lab/forwarder.py 2>/dev/null || true
PGBIN=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)
[ -f /var/tmp/collector-lab-pg/data/postmaster.pid ] && runuser -u postgres -- "$PGBIN/pg_ctl" -D /var/tmp/collector-lab-pg/data -m fast stop >/dev/null
sleep 1
echo "laboratorio fermato"
