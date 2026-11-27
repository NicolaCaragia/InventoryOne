"""Rapporti degli agent (collector_reports) → clienti, macchine e storico delle versioni."""
import itertools
from datetime import datetime, timedelta, timezone

from conftest import Api
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.collector import process_pending
from app.db import SessionLocal
from app.main import app
from app.models import AuditLog, Client, CollectorReport, Machine, MachineVersion

_seq = itertools.count(1)
T0 = datetime(2026, 11, 27, 8, 0, tzinfo=timezone.utc)


def insert(code, name, machines, at=T0, host="SRV-MGMT01", agent_client=None):
    """Come fa la VM collector: una riga in collector_reports."""
    with SessionLocal() as db:
        r = CollectorReport(source=f"{code}/2026-11-27.jsonl:{next(_seq)}", client_code=code, client_name=name,
                            agent_client=agent_client or code, agent_id="agent-1", agent_host=host, received_at=at,
                            report={"schema": 1, "agent": {"id": "agent-1", "host": host}, "client": {"code": code, "name": name},
                                    "machines": machines, "checks": [{"name": "windows-locale", "ok": True}]})
        db.add(r)
        db.commit()
        return r.id


def run():
    with SessionLocal() as db:
        return process_pending(db)


def win(name="SRV-01", version="10.0.26100.1000", serial="SER-001", **kw):
    m = {"kind": "server", "vendor": "Microsoft", "name": name, "model": "VMware20,1", "serial": serial, "version": version,
         "check": "windows-locale", "extra": {"release": "24H2"}}
    m.update(kw)
    return m


def machines_of(code):
    with SessionLocal() as db:
        c = db.scalar(select(Client).where(Client.code == code))
        return list(db.scalars(select(Machine).where(Machine.client_id == c.id).order_by(Machine.id))) if c else []


def report(rid):
    with SessionLocal() as db:
        return db.get(CollectorReport, rid)


def test_new_client_is_created_with_machine(client_app):
    rid = insert("999999", "Nicolae Gmbh", [win()])
    assert run()["elaborati"] == 1
    with SessionLocal() as db:
        c = db.scalar(select(Client).where(Client.code == "999999"))
        assert c.name == "NICOLAE GMBH" and c.technician_id is None and c.status == "attivo"
        assert db.scalar(select(AuditLog).where(AuditLog.user_email == "agent:999999", AuditLog.entity == "client"))
    (m,) = machines_of("999999")
    assert (m.kind, m.vendor, m.name, m.version, m.serial, m.check_name, m.agent_host) == \
        ("server", "Microsoft", "SRV-01", "10.0.26100.1000", "SER-001", "windows-locale", "SRV-MGMT01")
    assert m.extra == {"release": "24H2"}
    r = report(rid)
    assert r.processed_at is not None and r.process_error is None
    assert run() == {"elaborati": 0, "con_avvisi": 0, "errori": 0}   # già elaborato: niente da fare


def test_same_serial_updates_and_keeps_history(client_app):
    insert("888001", "Storico Srl", [win(version="10.0.20348.100")], at=T0)
    insert("888001", "Storico Srl", [win(name="srv-01-rinominato", version="10.0.20348.200")], at=T0 + timedelta(days=1))
    insert("888001", "Storico Srl", [win(name="srv-01-rinominato", version="10.0.20348.200")], at=T0 + timedelta(days=2))
    run()
    (m,) = machines_of("888001")                     # stesso seriale: una sola macchina, anche se rinominata
    assert m.name == "srv-01-rinominato" and m.version == "10.0.20348.200"
    with SessionLocal() as db:
        hist = [(v.old_version, v.new_version) for v in db.scalars(select(MachineVersion).where(MachineVersion.machine_id == m.id).order_by(MachineVersion.id))]
    assert hist == [("", "10.0.20348.100"), ("10.0.20348.100", "10.0.20348.200")]   # il terzo rapporto non cambia niente


def test_older_report_does_not_overwrite(client_app):
    insert("888002", "Ritardo Srl", [win(version="NUOVA")], at=T0 + timedelta(days=5))
    run()
    insert("888002", "Ritardo Srl", [win(version="VECCHIA")], at=T0)    # arrivato dopo, ma letto prima
    run()
    (m,) = machines_of("888002")
    assert m.version == "NUOVA"


def test_without_serial_matched_by_vendor_and_name(client_app):
    insert("888003", "Senza Seriale", [win(serial="", name="FW-01", kind="firewall", vendor="Fortinet", version="7.4.4")])
    insert("888003", "Senza Seriale", [win(serial="", name="fw-01", kind="firewall", vendor="Fortinet", version="7.4.5")],
           at=T0 + timedelta(hours=1))
    run()
    (m,) = machines_of("888003")
    assert m.version == "7.4.5"


def test_invalid_rows_and_reports_do_not_block(client_app):
    bad_machine = insert("888004", "Avvisi Srl", [{"kind": "tostapane", "vendor": "X", "name": "Y"}, win()])
    bad_client = insert("../x", "Codice Sbagliato", [win()])
    good = insert("888005", "Dopo Errore", [win()])
    out = run()
    assert out == {"elaborati": 1, "con_avvisi": 1, "errori": 1}
    assert "tipo, vendor o nome" in report(bad_machine).process_error and len(machines_of("888004")) == 1
    assert report(bad_client).process_error.startswith("errore:") and report(bad_client).processed_at is not None
    assert len(machines_of("888005")) == 1


def test_existing_client_is_used_and_dismissed_client_is_skipped(admin):
    insert("301245", "Nome Diverso", [win(serial="SER-BERTOLI")])          # cliente di esempio, già esistente
    run()
    with SessionLocal() as db:
        assert db.scalar(select(func.count()).select_from(Client).where(Client.code == "301245")) == 1
        assert db.scalar(select(Client.name).where(Client.code == "301245")) == "BERTOLI MECCANICA"   # il nome non cambia
    assert any(m.serial == "SER-BERTOLI" for m in machines_of("301245"))

    insert("888006", "Da Dismettere", [win()])
    run()
    assert admin.post("/api/clients/888006/dismiss").status_code == 200
    rid = insert("888006", "Da Dismettere", [win(version="altra")], at=T0 + timedelta(days=1))
    run()
    assert "dismesso" in report(rid).process_error and machines_of("888006")[0].version == "10.0.26100.1000"


def test_api_machines_versions_and_status(admin):
    insert("888007", "Api Srl", [win(version="1.0")])
    insert("888007", "Api Srl", [win(version="2.0")], at=T0 + timedelta(days=1))
    run()
    rows = admin.get("/api/machines?client=888007").json()
    assert len(rows) == 1 and rows[0]["version"] == "2.0" and rows[0]["client"] == "888007-API SRL"
    assert [v["new"] for v in admin.get(f"/api/machines/{rows[0]['id']}/versions").json()] == ["2.0", "1.0"]
    assert admin.get("/api/machines/m999999/versions").status_code == 404
    st = admin.get("/api/collector/status").json()
    assert st["total"] >= 2 and st["pending"] == 0 and any(p["client"] == "../x" for p in st["problems"])

    anon = Api(TestClient(app))
    assert anon.get("/api/machines").status_code == 401
    r = admin.post("/api/users", {"email": "lettore.macchine@example.com", "name": "Lettore Macchine", "role": "tecnico",
                                  "password": "Password-Valida-1"})
    assert r.status_code == 201
    tec = Api(TestClient(app))
    assert tec.login("lettore.macchine@example.com", "Password-Valida-1").status_code == 200
    assert tec.get("/api/machines?client=888007").status_code == 200      # i tecnici vedono le macchine
    assert tec.get("/api/collector/status").status_code == 403            # lo stato è per gli amministratori


# ---------- Windows Server → installazione «Windows Server» (scheda cliente e Panoramica)
def installations_of(code):
    from app.models import Installation
    with SessionLocal() as db:
        c = db.scalar(select(Client).where(Client.code == code))
        return list(db.scalars(select(Installation).where(Installation.client_id == c.id, Installation.vendor == "Windows Server")))


def test_windows_server_becomes_installation(admin):
    from app.collector import windows_server_version
    assert windows_server_version("10.0.26100.4349", {}) == "2025 · 26100.4349"
    assert windows_server_version("10.0.20348.2849", {}) == "2022 · 20348.2849"
    assert windows_server_version("10.0.17763.6532", {}) == "2019 · 17763.6532"
    assert windows_server_version("10.0.99999.1", {"os": "Microsoft Windows Server 2028 Standard"}) == "2028 · 99999.1"
    assert windows_server_version("7.4.5", {}) is None
    # con il rilascio letto dall'agent
    assert windows_server_version("10.0.26100.4349", {"release": "24H2"}) == "2025 · 24H2 · 26100.4349"
    assert windows_server_version("10.0.20348.2849", {"release": "21h2"}) == "2022 · 21H2 · 20348.2849"
    assert windows_server_version("10.0.17763.6532", {"release": "1809"}) == "2019 · 1809 · 17763.6532"
    assert windows_server_version("10.0.26100.4349", {"release": "<script>"}) == "2025 · 26100.4349"   # valori strani: ignorati

    insert("888101", "Installazioni Srl", [win(name="ws2025-lab", version="10.0.26100.4349", extra={"virtual": True, "release": "24H2"}),
                                           win(name="PC-UFFICIO", serial="PC-1", kind="workstation", version="10.0.26200.9974")])
    run()
    (inst,) = installations_of("888101")              # il PC non diventa un'installazione
    assert (inst.server, inst.version, inst.tipo, inst.product) == ("WS2025-LAB", "2025 · 24H2 · 26100.4349", "VM", "Windows Server")
    row = next(r for r in admin.get("/api/datasets/inventory").json() if r["server"] == "WS2025-LAB")
    assert row["client"] == "888101-INSTALLAZIONI SRL" and row["version"] == "2025 · 24H2 · 26100.4349"   # come lo vede l'interfaccia

    # nuova patch: si aggiorna la stessa riga
    insert("888101", "Installazioni Srl", [win(name="WS2025-LAB", version="10.0.26100.4652", extra={"virtual": True, "release": "24H2"})],
           at=T0 + timedelta(days=30))
    run()
    (inst,) = installations_of("888101")
    assert inst.version == "2025 · 24H2 · 26100.4652"


def test_manual_installation_is_adopted_and_dismissed_stays(admin):
    assert admin.post("/api/clients", {"code": "888102", "name": "Manuale Srl", "technician": "Admin"}).status_code == 201
    r = admin.post("/api/installations", {"client": "888102", "vendor": "Windows Server", "version": "2022", "server": "srv-sql01", "tipo": "HW"})
    assert r.status_code == 201, r.text
    insert("888102", "Manuale Srl", [win(name="SRV-SQL01", version="10.0.20348.2849", extra={"virtual": True})])
    run()
    (inst,) = installations_of("888102")              # la riga a mano viene aggiornata, non duplicata
    assert inst.version == "2022 · 20348.2849" and inst.tipo == "VM"

    assert admin.post(f"/api/installations/i{inst.id}/dismiss").status_code == 200
    insert("888102", "Manuale Srl", [win(name="SRV-SQL01", version="10.0.20348.3000", extra={"virtual": True})], at=T0 + timedelta(days=1))
    run()
    (inst,) = installations_of("888102")
    assert inst.status == "dismesso" and inst.version == "2022 · 20348.2849"   # dismessa: resta com'è
