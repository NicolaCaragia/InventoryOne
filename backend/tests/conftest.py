import os
import tempfile
from pathlib import Path

_tmp = tempfile.mkdtemp()
os.environ.setdefault("DEV_MODE", "1")
os.environ.setdefault("DATABASE_URL", f"sqlite:///{Path(_tmp) / 'test.db'}")
os.environ["ADMIN_EMAIL"] = "admin@example.com"
os.environ["ADMIN_PASSWORD"] = "Admin-Password-1"
os.environ["SEED_DEMO"] = "1"
os.environ["AUTO_CREATE_TABLES"] = "1"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


class Api:
    def __init__(self, tc: TestClient):
        self.tc = tc

    def login(self, email="admin@example.com", password="Admin-Password-1"):
        r = self.tc.post("/api/auth/login", json={"email": email, "password": password})
        return r

    def _h(self):
        return {"X-CSRF-Token": self.tc.cookies.get("csrf", "")}

    def get(self, url, **kw): return self.tc.get(url, **kw)
    def post(self, url, json=None, **kw): return self.tc.post(url, json=json, headers=self._h(), **kw)
    def patch(self, url, json=None, **kw): return self.tc.patch(url, json=json, headers=self._h(), **kw)
    def delete(self, url, **kw): return self.tc.delete(url, headers=self._h(), **kw)


@pytest.fixture(scope="session")
def client_app():
    with TestClient(app) as tc:  # avvia lo startup: tabelle, catalogo, admin, dati demo
        yield tc


@pytest.fixture()
def admin(client_app):
    tc = TestClient(app)
    a = Api(tc)
    assert a.login().status_code == 200
    return a


@pytest.fixture()
def anon(client_app):
    return Api(TestClient(app))
