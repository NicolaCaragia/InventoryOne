import pytest
from conftest import Api
from fastapi.testclient import TestClient

from app.main import app


def make_user(admin, email, role="tecnico", pw="Password-Valida-1", name=None):
    r = admin.post("/api/users", {"email": email, "name": name or email.split("@")[0].replace(".", " ").title(), "role": role, "password": pw})
    assert r.status_code == 201, r.text
    a = Api(TestClient(app))
    assert a.login(email, pw).status_code == 200
    a.id = r.json()["id"]
    a.name = r.json()["name"]
    return a


# ---------- accesso ----------
def test_requires_login(anon):
    assert anon.get("/api/datasets/inventory").status_code == 401
    assert anon.get("/api/clients").status_code == 401
    assert anon.get("/healthz").json() == {"ok": True}


def test_login_wrong_and_limit(anon):
    for _ in range(5):
        assert anon.login("admin@example.com", "sbagliata").status_code == 401
    assert anon.login("admin@example.com", "Admin-Password-1").status_code == 429  # bloccato dopo 5 errori
    from app.security import limiter
    limiter.hits.clear()


def test_csrf_required(admin):
    body = {"email": "csrf@example.com", "name": "Prova Csrf", "role": "tecnico", "password": "Password-Valida-1"}
    assert admin.tc.post("/api/users", json=body).status_code == 403   # senza il token di sicurezza
    assert admin.post("/api/users", body).status_code == 201


def test_cookie_flags(client_app):
    r = TestClient(app).post("/api/auth/login", json={"email": "admin@example.com", "password": "Admin-Password-1"})
    sc = r.headers.get_list("set-cookie")
    assert any("session=" in c and "HttpOnly" in c and "SameSite=lax" in c for c in sc)


# ---------- ruoli ----------
def test_roles(admin):
    tecnico = make_user(admin, "tecnico@example.com")
    assert tecnico.get("/api/datasets/inventory").status_code == 200      # legge tutto
    assert tecnico.get("/api/clients").status_code == 200
    assert tecnico.get("/api/users").status_code == 403                    # la gestione degli utenti è dell'amministratore
    assert tecnico.get("/api/audit").status_code == 403
    assert tecnico.post("/api/users", {"email": "x@example.com", "name": "X", "role": "tecnico", "password": "Password-Valida-1"}).status_code == 403
    assert admin.get("/api/audit").status_code == 200
    # esistono solo due ruoli: tecnico e amministratore
    assert admin.post("/api/users", {"email": "l@example.com", "name": "Lettore", "role": "lettura", "password": "Password-Valida-1"}).status_code == 422


def test_last_admin_protected(admin):
    users = admin.get("/api/users").json()
    me = next(u for u in users if u["email"] == "admin@example.com")
    assert admin.patch(f"/api/users/{me['id']}", {"role": "tecnico"}).status_code == 409
    assert admin.delete(f"/api/users/{me['id']}").status_code == 409
    assert admin.patch(f"/api/users/{me['id']}", {"active": False}).status_code == 409


def test_password_policy_and_session_revocation(admin):
    assert admin.post("/api/users", {"email": "debole@example.com", "name": "Debole", "role": "tecnico", "password": "corta"}).status_code == 422
    assert admin.post("/api/users", {"email": "senzanome@example.com", "name": " ", "role": "tecnico", "password": "Password-Valida-1"}).status_code == 422
    u = make_user(admin, "rev@example.com", pw="Prima-Password-1")
    assert admin.patch(f"/api/users/{u.id}", {"password": "Seconda-Password-2"}).status_code == 200
    assert u.get("/api/auth/me").status_code == 401  # la vecchia sessione non vale più
    assert admin.patch(f"/api/users/{u.id}", {"active": False}).status_code == 200


# ---------- dati demo e dataset ----------
def test_seed_and_datasets(admin):
    inv = admin.get("/api/datasets/inventory").json()
    hosts = admin.get("/api/datasets/hosts").json()
    clients = admin.get("/api/clients").json()
    # un solo cliente dimostrativo, assegnato all'amministratore (nessun utente finto)
    assert len(clients) == 1 and len(inv) == 30 and len(hosts) == 8
    assert clients[0]["client"] == "301245-BERTOLI MECCANICA" and clients[0]["collega"] == "Admin"
    assert {r["vendor"] for r in inv} == {"Fortinet", "Palo Alto", "SonicWall", "Windows Server", "Linux", "Citrix", "Veeam", "Broadcom ESXi", "Proxmox", "Hyper-V"}
    row = inv[0]
    assert {"id", "client", "vendor", "product", "version", "server", "tipo", "host", "runs_on", "cluster", "collega", "link_mon", "dismessa"} <= set(row)
    assert row["id"].startswith("i") and hosts[0]["id"].startswith("h")
    assert hosts[0]["ilo"].startswith("iLO ")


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
    # il modello serve sempre, tranne per Windows Server; per Linux è la distribuzione
    assert admin.post("/api/installations", {"client": full, "vendor": "Fortinet", "version": "7.4.5", "server": "FW-09"}).status_code == 422
    w = admin.post("/api/installations", {"client": full, "vendor": "Windows Server", "version": "2025", "server": "SRV-01", "tipo": "VM"})
    assert w.status_code == 201 and w.json()["product"] == "Windows Server"
    assert admin.patch(f"/api/installations/{w.json()['id']}", {"product": "", "version": "2022"}).json()["product"] == "Windows Server"
    lx = admin.post("/api/installations", {"client": full, "vendor": "Linux", "product": "Debian", "version": "12", "server": "SRV-LNX01", "tipo": "VM"})
    assert lx.status_code == 201 and lx.json()["vendor"] == "Linux" and lx.json()["product"] == "Debian"
    for x in (w, lx):
        admin.post(f"/api/installations/{x.json()['id']}/dismiss")
        assert admin.delete(f"/api/installations/{x.json()['id']}").status_code == 204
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
    assert admin.get("/api/clients").json().__len__() == 1


def test_delete_client_with_data_needs_dismiss(admin):
    code = "166094"
    c = next(x for x in admin.get("/api/clients").json() if x["code"] == code) if any(x["code"] == code for x in admin.get("/api/clients").json()) else admin.get("/api/clients").json()[0]
    assert admin.delete(f"/api/clients/{c['code']}").status_code in (409,)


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


def test_asset_and_catalog_sections_are_gone(admin):
    # le sezioni «Asset» e «Catalogo asset» sono state tolte: le loro pagine e API non esistono più
    for url in ("/api/assets", "/api/assets/summary", "/api/catalog", "/asset/AST-000001", "/api/assets/labels?ids=1"):
        assert admin.get(url).status_code == 404, url


# ---------- tecnici = utenti ----------
def test_technician_writes_only_own_clients(admin):
    t = make_user(admin, "mario.verdi@example.com")                      # un tecnico con il suo accesso
    assert admin.post("/api/clients", {"code": "OWN001", "name": "suo cliente", "technician": t.name}).status_code == 201
    assert admin.post("/api/clients", {"code": "OTH001", "name": "cliente altrui", "technician": "Andrea Greco"}).status_code == 201
    mine, other = "OWN001-SUO CLIENTE", "OTH001-CLIENTE ALTRUI"
    inst = {"vendor": "Fortinet", "product": "FortiGate 60F", "version": "7.4.5", "server": "FW-01", "tipo": "HW"}
    host = {"host": "HOST-01", "ilo": "iLO 5 2.96"}
    act = {"first": "Mario", "last": "Verdi", "desc": "prova", "date": "2026-11-10"}

    # sul SUO cliente può scrivere
    i = t.post("/api/installations", {"client": mine, **inst})
    assert i.status_code == 201, i.text
    assert t.patch(f"/api/installations/{i.json()['id']}", {"version": "7.4.8"}).status_code == 200
    h = t.post("/api/hosts", {"client": mine, **host})
    assert h.status_code == 201
    assert t.post("/api/activities", {"client": mine, **act}).status_code == 201
    assert t.patch("/api/clients/OWN001", {"link_mon": "https://mon.example/own"}).json()["link_mon"] == "https://mon.example/own"

    # sui clienti degli altri no: né aggiungere, né modificare ciò che c'è già
    assert t.post("/api/installations", {"client": other, **inst}).status_code == 403
    assert t.post("/api/hosts", {"client": other, **host}).status_code == 403
    assert t.post("/api/activities", {"client": other, **act}).status_code == 403
    assert t.patch("/api/clients/OTH001", {"name": "mio"}).status_code == 403
    oi = admin.post("/api/installations", {"client": other, **inst}).json()["id"]
    oh = admin.post("/api/hosts", {"client": other, **host}).json()["id"]
    assert t.patch(f"/api/installations/{oi}", {"version": "9"}).status_code == 403
    assert t.post(f"/api/installations/{oi}/dismiss").status_code == 403
    assert t.patch(f"/api/hosts/{oh}", {"host": "X"}).status_code == 403
    assert t.post(f"/api/hosts/{oh}/dismiss").status_code == 403

    # creare, assegnare, dismettere ed eliminare clienti spetta all'amministratore
    assert t.post("/api/clients", {"code": "NEW001", "name": "x", "technician": t.name}).status_code == 403
    assert t.patch("/api/clients/OWN001", {"technician": "Andrea Greco"}).status_code == 403
    assert t.post("/api/clients/OWN001/dismiss").status_code == 403
    assert t.delete("/api/clients/OWN001").status_code == 403

    # l'amministratore riassegna il cliente: il tecnico perde la scrittura su quello e la ottiene sull'altro
    assert admin.patch("/api/clients/OWN001", {"technician": "Andrea Greco"}).json()["collega"] == "Andrea Greco"
    assert admin.patch("/api/clients/OTH001", {"technician": t.name}).json()["technician_id"] == t.id
    assert t.post("/api/hosts", {"client": mine, "host": "HOST-02", "ilo": "iLO 5 2.96"}).status_code == 403
    assert t.patch(f"/api/installations/{oi}", {"version": "9"}).status_code == 200

    for code in ("OWN001", "OTH001"):
        admin.post(f"/api/clients/{code}/dismiss")
        assert admin.delete(f"/api/clients/{code}").status_code == 204


def test_admin_manages_technicians(admin):
    t = make_user(admin, "anna.neri@example.com")
    names = [x["name"] for x in admin.get("/api/technicians").json()]
    assert "Anna Neri" in names and "Andrea Greco" in names           # ogni utente attivo è assegnabile
    # nome ed email senza doppioni
    assert admin.post("/api/users", {"email": "altra@example.com", "name": "anna  NERI", "role": "tecnico", "password": "Password-Valida-1"}).status_code == 409
    assert admin.post("/api/users", {"email": "anna.neri@example.com", "name": "Altra", "role": "tecnico", "password": "Password-Valida-1"}).status_code == 409
    # modifica di nome ed email
    r = admin.patch(f"/api/users/{t.id}", {"name": "Anna Neri Rossi", "email": "anna@example.com"})
    assert r.status_code == 200 and r.json()["name"] == "Anna Neri Rossi" and r.json()["email"] == "anna@example.com"
    assert admin.patch(f"/api/users/{t.id}", {"name": "Andrea Greco"}).status_code == 409
    # il nome nuovo compare subito sui suoi clienti
    admin.post("/api/clients", {"code": "ADM001", "name": "cliente di anna", "technician": "Anna Neri Rossi"})
    assert next(c for c in admin.get("/api/clients").json() if c["code"] == "ADM001")["collega"] == "Anna Neri Rossi"
    assert next(u for u in admin.get("/api/users").json() if u["id"] == t.id)["clients"] == 1
    t.post("/api/activities", {"client": "ADM001", "first": "Anna", "last": "Neri", "desc": "fatto", "date": "2026-11-10"})
    # non si elimina un tecnico che ha clienti: prima si riassegnano
    assert admin.delete(f"/api/users/{t.id}").status_code == 409
    assert admin.patch("/api/clients/ADM001", {"technician": "Andrea Greco"}).status_code == 200
    assert admin.delete(f"/api/users/{t.id}").status_code == 204
    assert t.get("/api/auth/me").status_code == 401                    # la sua sessione non vale più
    assert "Anna Neri Rossi" not in [x["name"] for x in admin.get("/api/technicians").json()]
    assert len(admin.get("/api/activities", params={"client": "ADM001"}).json()) == 1   # le sue attività restano
    # un tecnico disattivato non è più assegnabile
    d = make_user(admin, "disattivato@example.com")
    admin.patch(f"/api/users/{d.id}", {"active": False})
    assert admin.post("/api/clients", {"code": "ADM002", "name": "x", "technician": d.name}).status_code == 422
    admin.post("/api/clients/ADM001/dismiss")
    assert admin.delete("/api/clients/ADM001").status_code == 204


def test_technician_without_password_cannot_log_in_until_given_one(admin, anon):
    u = next(x for x in admin.get("/api/users").json() if x["name"] == "Andrea Greco")
    assert u["role"] == "tecnico" and u["hasPassword"] is False
    assert anon.login(u["email"], "qualunque").status_code == 401
    assert admin.patch(f"/api/users/{u['id']}", {"password": "Ora-Posso-Entrare-1"}).status_code == 200
    assert anon.login(u["email"], "Ora-Posso-Entrare-1").status_code == 200
    from app.security import limiter
    limiter.hits.clear()
