# Evidence storage on Emergent object storage: upload, download bytes, versions, persistence across restart.
import hashlib
import json
import os
import subprocess
import time

import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/")
if not BASE_URL:
    for line in open("/app/frontend/.env"):
        if line.startswith("REACT_APP_BACKEND_URL="):
            BASE_URL = line.split("=", 1)[1].strip().rstrip("/")
API = f"{BASE_URL}/api/v1"
STATE = "/tmp/t1_emergent_evidence_state.json"
EMAILS = ["admin+clerk_test@example.com", "auditor.panchganga+clerk_test@example.com"]


def _tokens(refresh=False):
    if refresh or not os.path.exists("/tmp/dev_tokens.json"):
        env = {k: v for k, v in os.environ.items() if k not in ("DATABASE_URL", "CLERK_SECRET_KEY")}
        subprocess.run(["/root/.venv/bin/python", "scripts/dev_test_users.py"], cwd="/app", check=True,
                       capture_output=True, env=env)  # conftest overrides these for unit tests
    return json.load(open("/tmp/dev_tokens.json"))


def _pdf(tag: str) -> bytes:
    return (b"%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\n"
            b"% TEST upload " + tag.encode() + b" " + str(time.time()).encode() + b"\ntrailer<</Root 1 0 R>>\n%%EOF\n")


class Client:
    def __init__(self):
        self.refresh()

    def refresh(self):
        toks = _tokens(refresh=True)
        self.headers = {"Authorization": f"Bearer {toks[EMAILS[1]]['token']}"}

    def req(self, method, path, **kw):
        r = requests.request(method, f"{API}{path}", headers=self.headers, timeout=120, **kw)
        if r.status_code == 401:
            self.refresh()
            r = requests.request(method, f"{API}{path}", headers=self.headers, timeout=120, **kw)
        return r


@pytest.fixture(scope="module")
def c():
    return Client()


@pytest.fixture(scope="module")
def project_id(c):
    r = c.req("GET", "/projects", params={"page_size": 5})
    assert r.status_code == 200, r.text
    items = r.json()["data"]
    assert items
    return items[0]["id"]


state = {}


def test_upload_emergent(c, project_id):
    data = _pdf("v1")
    r = c.req("POST", "/evidence", files={"file": ("TEST_emergent_v1.pdf", data, "application/pdf")},
              data={"document_type": "TEST upload", "project_id": project_id,
                    "source_description": "TEST upload by T1 testing agent"})
    assert r.status_code == 201, r.text
    d = r.json()["data"]
    assert d["storage_backend"] == "EMERGENT"
    assert d["sha256"] == hashlib.sha256(data).hexdigest()
    assert d["version"] == 1
    state.update(id=d["id"], sha1=d["sha256"])


def test_download_same_bytes(c):
    r = c.req("GET", f"/evidence/{state['id']}/download")
    assert r.status_code == 200, r.text
    assert hashlib.sha256(r.content).hexdigest() == state["sha1"]
    assert r.headers.get("X-Content-SHA256") == state["sha1"]


def test_verify_match(c):
    r = c.req("POST", f"/evidence/{state['id']}/verify")
    assert r.status_code == 200, r.text
    assert r.json()["data"]["status"] == "MATCH"


def test_new_version(c):
    data = _pdf("v2")
    r = c.req("POST", f"/evidence/{state['id']}/versions",
              files={"file": ("TEST_emergent_v2.pdf", data, "application/pdf")}, data={"change_note": "TEST v2"})
    assert r.status_code == 201, r.text
    d = r.json()["data"]
    assert d["storage_backend"] == "EMERGENT" and d["version"] == 2
    assert d["sha256"] == hashlib.sha256(data).hexdigest() != state["sha1"]
    state.update(id2=d["id"], sha2=d["sha256"])
    r = c.req("GET", f"/evidence/{d['id']}/download")
    assert r.status_code == 200 and hashlib.sha256(r.content).hexdigest() == state["sha2"]


def test_versions_list_v1_still_downloadable(c):
    r = c.req("GET", f"/evidence/{state['id2']}/versions")
    assert r.status_code == 200, r.text
    vs = r.json()["data"]
    vs = vs.get("versions", vs) if isinstance(vs, dict) else vs
    by_v = {v["version"]: v for v in vs}
    assert {1, 2} <= set(by_v)
    assert by_v[1]["id"] == state["id"]
    r = c.req("GET", f"/evidence/{by_v[1]['id']}/download")
    assert r.status_code == 200 and hashlib.sha256(r.content).hexdigest() == state["sha1"]
    json.dump(state, open(STATE, "w"))


def test_list_evidence_mixed_backends(c):
    r = c.req("GET", "/evidence", params={"page_size": 100, "include_history": "true"})
    assert r.status_code == 200, r.text
    backends = {e["storage_backend"] for e in r.json()["data"]}
    print("backends seen:", backends, "total:", r.json()["meta"])
    assert "EMERGENT" in backends


def test_auditor_can_upload_and_download(c, project_id):
    tok = json.load(open("/tmp/dev_tokens.json"))[EMAILS[1]]["token"]
    h = {"Authorization": f"Bearer {tok}"}
    pr = requests.get(f"{API}/projects", headers=h, params={"page_size": 1}, timeout=60)
    assert pr.status_code == 200, pr.text
    data = b"TEST upload auditor text " + str(time.time()).encode()
    r = requests.post(f"{API}/evidence", headers=h, timeout=120,
                      files={"file": ("TEST_auditor.txt", data, "text/plain")},
                      data={"document_type": "TEST upload", "project_id": pr.json()["data"][0]["id"]})
    assert r.status_code == 201, r.text
    assert r.json()["data"]["storage_backend"] == "EMERGENT"
    dl = requests.get(f"{API}/evidence/{r.json()['data']['id']}/download", headers=h, timeout=60)
    assert dl.status_code == 200 and dl.content == data


def test_bad_file_type_rejected(c, project_id):
    r = c.req("POST", "/evidence", files={"file": ("TEST_bad.pdf", b"not a pdf", "application/pdf")},
              data={"document_type": "TEST upload", "project_id": project_id})
    assert r.status_code == 422, r.text
    assert r.json()["error"]["code"] == "UNSUPPORTED_FILE_TYPE"


@pytest.mark.skipif(not os.environ.get("T1_AFTER_RESTART"), reason="run with T1_AFTER_RESTART=1 after restart")
def test_after_restart_downloads(c):
    s = json.load(open(STATE))
    for eid, sha in ((s["id"], s["sha1"]), (s["id2"], s["sha2"])):
        r = c.req("GET", f"/evidence/{eid}/download")
        assert r.status_code == 200, r.text
        assert hashlib.sha256(r.content).hexdigest() == sha
