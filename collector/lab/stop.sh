#!/usr/bin/env bash
# Ferma il laboratorio della VM collector
pkill -x tornado_engine 2>/dev/null || true
pkill -f tornado_webhook_collector 2>/dev/null || true
pkill -f /tmp/collector-lab/forwarder.py 2>/dev/null || true
pkill -f fake_inventoryone.py 2>/dev/null || true
sleep 1
echo "laboratorio fermato"
