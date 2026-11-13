import pytest
from conftest import Api
from fastapi.testclient import TestClient

from app.main import app


def make_user(admin, email, role, pw="Password-Valida-1"):
    r = admin.post("/api/users", {"email": email, "name": email.split("@")[0], "role": role, "password": pw})
    assert r.status_code == 201, r.text
    a = Api(TestClient(app))
    assert a.login(email, pw).status_code == 200
    return a


# ---------- accesso ----------
def test_requires_login(anon):
    assert anon.get("/api/datasets/inventory").status_code == 401
    assert anon.get("/api/assets").status_code == 401
    assert anon.get("/healthz").json() == {"ok": True}


def test_login_wrong_and_limit(anon):
    for _ in range(5):
        assert anon.login("admin@example.com", "sbagliata").status_code == 401
    assert anon.login("admin@example.com", "Admin-Password-1").status_code == 429  # bloccato dopo 5 errori
    from app.security import limiter
    limiter.hits.clear()


def test_csrf_required(admin):
    r = admin.tc.post("/api/technicians", json={"name": "Senza Token"})  # niente header
    assert r.status_code == 403
    assert admin.post("/api/technicians", {"name": "Con Token Prova"}).status_code == 201


def test_cookie_flags(client_app):
    r = TestClient(app).post("/api/auth/login", json={"email": "admin@example.com", "password": "Admin-Password-1"})
    sc = r.headers.get_list("set-cookie")
    assert any("session=" in c and "HttpOnly" in c and "SameSite=lax" in c for c in sc)


# ---------- ruoli ----------
def test_roles(admin):
    lettura = make_user(admin, "lettore@example.com", "lettura")
    tecnico = make_user(admin, "tecnico@example.com", "tecnico")
    assert lettura.get("/api/datasets/inventory").status_code == 200
    assert lettura.post("/api/technicians", {"name": "Non Posso"}).status_code == 403
    assert lettura.get("/api/users").status_code == 403
    assert tecnico.get("/api/users").status_code == 403
    assert tecnico.get("/api/audit").status_code == 403
    assert tecnico.post("/api/technicians", {"name": "Tecnico Nuovo Ok"}).status_code == 201
    assert admin.get("/api/audit").status_code == 200


def test_last_admin_protected(admin):
    users = admin.get("/api/users").json()
    me = next(u for u in users if u["email"] == "admin@example.com")
    assert admin.patch(f"/api/users/{me['id']}", {"role": "lettura"}).status_code == 409
    assert admin.patch(f"/api/users/{me['id']}", {"active": False}).status_code == 409


def test_password_policy_and_session_revocation(admin):
    assert admin.post("/api/users", {"email": "debole@example.com", "role": "lettura", "password": "corta"}).status_code == 422
    u = make_user(admin, "rev@example.com", "lettura", "Prima-Password-1")
    uid = next(x["id"] for x in admin.get("/api/users").json() if x["email"] == "rev@example.com")
    assert admin.patch(f"/api/users/{uid}", {"password": "Seconda-Password-2"}).status_code == 200
    assert u.get("/api/auth/me").status_code == 401  # la vecchia sessione non vale più
    assert admin.patch(f"/api/users/{uid}", {"active": False}).status_code == 200


# ---------- dati demo e dataset ----------
def test_seed_and_datasets(admin):
    inv = admin.get("/api/datasets/inventory").json()
    hosts = admin.get("/api/datasets/hosts").json()
    clients = admin.get("/api/clients").json()
    assert len(clients) == 30 and len(inv) > 250 and len(hosts) == 73
    row = inv[0]
    assert {"id", "client", "vendor", "product", "version", "server", "tipo", "host", "runs_on", "cluster", "collega", "link_mon", "dismessa"} <= set(row)
    assert row["id"].startswith("i") and hosts[0]["id"].startswith("h")
    assert hosts[0]["ilo"].startswith("iLO ")
    assert len(admin.get("/api/catalog").json()) > 50


# ---------- clienti / installazioni / host ----------
def test_client_lifecycle(admin):
    r = admin.post("/api/clients", {"code": "TST001", "name": "azienda prova", "technician": "Andrea Greco"})
    assert r.status_code == 201 and r.json()["client"] == "TST001-AZIENDA PROVA"
    assert admin.post("/api/clients", {"code": "tst001", "name": "x", "technician": "Andrea Greco"}).status_code == 409
    assert admin.post("/api/clients", {"code": "a!", "name": "x", "technician": "Andrea Greco"}).status_code == 422
    assert admin.post("/api/clients", {"code": "TST002", "name": "x", "technician": "Inesistente"}).status_code == 422
    full = "TST001-AZIENDA PROVA"
    i = admin.post("/api/installations", {"client": full, "vendor": "Palo Alto", "product": "PA-440", "version": "11.2.3", "server": "FW-01", "tipo": "HW", "host": "FW-01"})
    assert i.status_code == 201, i.text
    iid = i.json()["id"]
    assert admin.post("/api/installations", {"client": full, "vendor": "Palo Alto", "product": "PA-440", "version": "11.2.3", "server": "FW-01"}).status_code == 409
    assert admin.post("/api/installations", {"client": full, "vendor": "Altro", "product": "x", "version": "1", "server": "s"}).status_code == 422
    # modifica
    p = admin.patch(f"/api/installations/{iid}", {"version": "11.2.5", "server": "FW-02"})
    assert p.json()["version"] == "11.2.5" and p.json()["server"] == "FW-02"
    # eliminare senza dismettere non si può
    assert admin.delete(f"/api/installations/{iid}").status_code == 409
    assert admin.post(f"/api/installations/{iid}/dismiss").json()["dismessa"] is True
    assert admin.post(f"/api/installations/{iid}/restore").json()["dismessa"] is False
    admin.post(f"/api/installations/{iid}/dismiss")
    assert admin.delete(f"/api/installations/{iid}").status_code == 204
    assert not [x for x in admin.get("/api/datasets/inventory").json() if x["id"] == iid]
    # host
    h = admin.post("/api/hosts", {"client": full, "host": "HOST-01", "ilo": "iLO 6 1.64"})
    assert h.status_code == 201 and h.json()["ilo"] == "iLO 6 1.64"
    assert admin.post("/api/hosts", {"client": full, "host": "HOST-02", "ilo": "iLO 9 1.0"}).status_code == 422
    assert admin.post("/api/hosts", {"client": full, "host": "host-01", "ilo": "iLO 5 2.96"}).status_code == 409
    hid = h.json()["id"]
    assert admin.patch(f"/api/hosts/{hid}", {"ilo": "iLO 7 1.12"}).json()["ilo"] == "iLO 7 1.12"
    admin.post(f"/api/hosts/{hid}/dismiss")
    assert admin.delete(f"/api/hosts/{hid}").status_code == 204
    # attività
    a = admin.post("/api/activities", {"client": full, "first": "Mario", "last": "Rossi", "desc": "Prova", "date": "2026-11-05", "link": "https://t.example/1"})
    assert a.status_code == 201
    assert admin.post("/api/activities", {"client": full, "first": "M", "last": "R", "desc": "x", "date": "5/11/2026"}).status_code == 422
    assert admin.post("/api/activities", {"client": full, "first": "M", "last": "R", "desc": "x", "date": "2026-11-05", "link": "javascript:alert(1)"}).status_code == 422
    assert len(admin.get("/api/activities", params={"client": full}).json()) == 1
    # cliente vuoto → si elimina; con dati → prima dismettere
    assert admin.delete("/api/clients/TST001").status_code == 204
    assert admin.get("/api/clients").json().__len__() == 30


def test_delete_client_with_data_needs_dismiss(admin):
    code = "166094"
    c = next(x for x in admin.get("/api/clients").json() if x["code"] == code) if any(x["code"] == code for x in admin.get("/api/clients").json()) else admin.get("/api/clients").json()[0]
    assert admin.delete(f"/api/clients/{c['code']}").status_code in (409,)


def test_catalog(admin):
    r = admin.post("/api/catalog", {"vendor": "Palo Alto", "kind": "asset", "name": "PA-3410"})
    assert r.status_code == 201
    assert admin.post("/api/catalog", {"vendor": "Palo Alto", "kind": "asset", "name": "pa-3410"}).status_code == 409
    assert admin.post("/api/catalog", {"vendor": "Nessuno", "kind": "asset", "name": "x"}).status_code == 422
    assert admin.delete(f"/api/catalog/{r.json()['id']}").status_code == 204
    builtin = next(x for x in admin.get("/api/catalog").json() if x["builtin"])
    assert admin.delete(f"/api/catalog/{builtin['id']}").status_code == 409


# ---------- asset ----------
def test_asset_lifecycle_and_labels(admin):
    code = admin.get("/api/clients").json()[0]["code"]
    r = admin.post("/api/assets", {"vendor": "Fortinet", "model": "FortiGate 60F", "serial": "ZZ-TEST-0001", "warranty_end": "2026-12-01", "purchase_date": "2024-01-10"})
    assert r.status_code == 201, r.text
    a = r.json()
    assert a["tag"].startswith("AST-") and a["status"] == "magazzino"
    assert admin.post("/api/assets", {"vendor": "Fortinet", "model": "x", "serial": "zz-test-0001"}).status_code == 409
    assert admin.post("/api/assets", {"vendor": "Fortinet", "model": "x", "warranty_end": "domani"}).status_code == 422
    # in uso richiede il cliente
    assert admin.post(f"/api/assets/{a['id']}/status", {"to": "in_uso"}).status_code == 422
    r = admin.post(f"/api/assets/{a['id']}/status", {"to": "in_uso", "client": code, "note": "installato"})
    assert r.json()["status"] == "in_uso" and r.json()["client"]["code"] == code
    assert admin.post(f"/api/assets/{a['id']}/status", {"to": "in_riparazione"}).json()["client"]["code"] == code  # resta presso il cliente
    assert admin.post(f"/api/assets/{a['id']}/status", {"to": "magazzino"}).json()["client"] is None
    assert admin.post(f"/api/assets/{a['id']}/status", {"to": "magazzino"}).status_code == 409
    assert admin.post(f"/api/assets/{a['id']}/status", {"to": "dismesso"}).status_code == 200
    assert admin.post(f"/api/assets/{a['id']}/status", {"to": "in_uso", "client": code}).status_code == 409  # da dismesso solo a magazzino
    ev = admin.get(f"/api/assets/{a['id']}/events").json()
    assert [e["to"] for e in ev][::-1] == ["magazzino", "in_uso", "in_riparazione", "magazzino", "dismesso"]
    # ricerca per tag e per seriale
    assert admin.get("/api/assets", params={"q": a["tag"].lower()}).json()["total"] == 1
    assert admin.get("/api/assets", params={"q": "zz-test"}).json()["total"] == 1
    assert admin.get("/api/assets", params={"status": "dismesso"}).json()["total"] >= 1
    # QR ed etichette
    qr = admin.get(f"/api/assets/{a['tag']}/qr.svg")
    assert qr.status_code == 200 and qr.headers["content-type"].startswith("image/svg") and "<svg" in qr.text
    lab = admin.get("/api/assets/labels", params={"ids": f"{a['id']},{a['id'] + 0}", "w": 62, "h": 29})
    assert lab.status_code == 200 and a["tag"] in lab.text and "<svg" in lab.text
    assert admin.get("/api/assets/labels", params={"ids": "abc"}).status_code == 422
    x = admin.get("/api/assets/export.xlsx")
    assert x.status_code == 200 and x.content[:2] == b"PK"
    # eliminazione: solo admin e solo se dismesso
    tecnico = make_user(admin, "t2@example.com", "tecnico")
    assert tecnico.delete(f"/api/assets/{a['id']}").status_code == 403
    assert admin.delete(f"/api/assets/{a['id']}").status_code == 204
    assert admin.get(f"/api/assets/{a['id']}").status_code == 404


def test_asset_in_use_blocks_client_delete(admin):
    asset = next(x for x in admin.get("/api/assets", params={"status": "in_uso", "limit": 5}).json()["items"])
    assert admin.delete(f"/api/clients/{asset['client']['code']}").status_code == 409


def test_warranty_filter_and_summary(admin):
    s = admin.get("/api/assets/summary").json()
    assert s["total"] > 100 and set(s["byStatus"]) == {"magazzino", "in_uso", "in_riparazione", "dismesso"}
    soon = admin.get("/api/assets", params={"warranty_within": 90}).json()
    assert all(i["status"] != "dismesso" and i["warranty_days"] is not None and i["warranty_days"] <= 90 for i in soon["items"])


def test_security_headers(client_app):
    r = client_app.get("/healthz")
    assert r.headers["x-frame-options"] == "DENY" and "frame-ancestors 'none'" in r.headers["content-security-policy"]


# ---------- correzioni della revisione ----------
def test_failed_login_with_long_email_does_not_crash(anon):
    # il registro ha campi a lunghezza fissa: su PostgreSQL un'email lunga faceva rispondere «errore del server»
    long = ("a" * 150) + "@example.com"
    assert anon.login(long, "x").status_code == 401
    assert anon.login("b" * 500 + "@example.com", "x").status_code == 422   # oltre il limite del campo
    assert anon.login("admin@example.com", "p" * 5000).status_code == 422
    from app.security import limiter
    limiter.hits.clear()


def test_login_limit_per_ip(anon):
    from app.security import limiter
    limiter.hits.clear()
    codes = [anon.login(f"nessuno{i}@example.com", "sbagliata").status_code for i in range(32)]
    assert codes[:30] == [401] * 30 and codes[30:] == [429, 429]   # email sempre diverse: scatta il limite per indirizzo
    assert anon.login("admin@example.com", "Admin-Password-1").status_code == 429
    limiter.hits.clear()
    assert anon.login("admin@example.com", "Admin-Password-1").status_code == 200


def test_export_never_writes_formulas(admin):
    import io

    from openpyxl import load_workbook
    r = admin.post("/api/assets", {"vendor": "Fortinet", "model": "=1+1", "serial": "=HYPERLINK(\"http://x\")", "notes": "+cmd"})
    assert r.status_code == 201
    x = admin.get("/api/assets/export.xlsx", params={"q": "=1+1"})
    ws = load_workbook(io.BytesIO(x.content)).active
    cells = [c for row in ws.iter_rows(min_row=2) for c in row if c.value not in (None, "")]
    assert any(c.value == "=1+1" for c in cells) and all(c.data_type != "f" for c in cells)
    admin.post(f"/api/assets/{r.json()['id']}/status", {"to": "dismesso"})
    admin.delete(f"/api/assets/{r.json()['id']}")


def test_asset_cannot_go_to_dismissed_client(admin):
    admin.post("/api/clients", {"code": "DSM001", "name": "da dismettere", "technician": "Andrea Greco"})
    admin.post("/api/clients/DSM001/dismiss")
    a = admin.post("/api/assets", {"vendor": "HPE", "model": "DL380"}).json()
    assert admin.post(f"/api/assets/{a['id']}/status", {"to": "in_uso", "client": "DSM001"}).status_code == 409
    assert admin.post("/api/assets", {"vendor": "HPE", "model": "DL380", "client": "DSM001"}).status_code == 409
    admin.post(f"/api/assets/{a['id']}/status", {"to": "dismesso"})
    admin.delete(f"/api/assets/{a['id']}")
    assert admin.delete("/api/clients/DSM001").status_code == 204


def test_client_can_be_edited(admin):
    admin.post("/api/clients", {"code": "EDT001", "name": "prima", "technician": "Andrea Greco"})
    r = admin.patch("/api/clients/EDT001", {"name": "dopo", "technician": "Chiara Fontana", "link_mon": "https://mon.example/1"})
    assert r.status_code == 200 and r.json()["client"] == "EDT001-DOPO" and r.json()["collega"] == "Chiara Fontana" and r.json()["link_mon"] == "https://mon.example/1"
    assert admin.patch("/api/clients/EDT001", {"link_sp": "javascript:alert(1)"}).status_code == 422
    assert admin.patch("/api/clients/EDT001", {"technician": "Nessuno"}).status_code == 422
    assert admin.delete("/api/clients/EDT001").status_code == 204


def test_cli_creates_admin_without_prompt(admin, monkeypatch):
    # l'installazione guidata passa la password in una variabile d'ambiente, senza chiederla da tastiera
    from app import cli
    monkeypatch.setenv("INVENTORYONE_NEW_PASSWORD", "Da-Installazione-1")
    assert cli.main(["cli", "create-admin", "installato@example.com"]) == 0
    assert cli.main(["cli", "create-admin", "installato@example.com"]) == 1          # esiste già: non lo tocca
    a = Api(TestClient(app))
    assert a.login("installato@example.com", "Da-Installazione-1").status_code == 200
    monkeypatch.setenv("INVENTORYONE_NEW_PASSWORD", "debole")
    with pytest.raises(SystemExit):
        cli.main(["cli", "create-admin", "altro@example.com"])
