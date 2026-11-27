#!/usr/bin/env python3
"""InventoryOne finto per il laboratorio: riceve POST /api/collector/reports e li scrive in un file.

    fake_inventoryone.py PORTA TOKEN FILE_RICEVUTI FILE_SPENTO
Se FILE_SPENTO esiste risponde 503 (InventoryOne «fermo»): serve a provare che il forwarder recupera.
"""
import json
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT, TOKEN, OUT, DOWN = int(sys.argv[1]), sys.argv[2], sys.argv[3], sys.argv[4]


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def reply(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        if self.path != "/api/collector/reports":
            return self.reply(404, {"detail": "non trovato"})
        if os.path.exists(DOWN):
            return self.reply(503, {"detail": "InventoryOne fermo (simulato)"})
        if self.headers.get("Authorization") != "Bearer " + TOKEN:
            return self.reply(401, {"detail": "token di servizio non valido"})
        data = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
        with open(OUT, "a", encoding="utf-8") as f:
            f.write(json.dumps(data, ensure_ascii=False) + "\n")
        self.reply(200, {"ok": True, "machines": len(data["report"].get("machines", []))})


ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
