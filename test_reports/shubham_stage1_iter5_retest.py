# Iteration 5 retest: sync evidence upload (201/sha/413/422), 'Investigation opened' note, closed-case PATCH message
import concurrent.futures
import hashlib
import json
import os

import pytest
import requests

BASE = os.environ["PREVIEW_URL"].rstrip("/") + "/api/v1"
TOK = json.load(open("/tmp/dev_tokens.json"))
AUD = "auditor.kestrel"
S = {}


def H(who=AUD):
    return {"Authorization": f"Bearer {TOK[who + '+clerk_test@example.com']['token']}"}


@pytest.fixture(scope="module", autouse=True)
def setup():
    S["me"] = requests.get(BASE + "/auth/me", headers=H(), timeout=60).json()["data"]["id"]
    S["proj"] = requests.get(BASE + "/projects", headers=H(), params={"page_size": 5}, timeout=60).json()["data"][0]["id"]
    r = requests.post(BASE + "/investigations", headers=H(), timeout=60,
                      json={"project_id": S["proj"], "title": "TEST_iter5 inv", "reason_for_review": "TEST_iter5"})
    assert r.status_code == 201, r.text
    S["inv"] = r.json()["data"]["id"]


# Fix 3: first system note
def test_first_note_investigation_opened():
    d = requests.get(BASE + f"/investigations/{S['inv']}", headers=H(), timeout=60).json()["data"]
    sys_notes = [n for n in d["notes"] if n["note_type"] == "SYSTEM_TRANSITION"]
    assert sys_notes, d["notes"]
    first = sorted(sys_notes, key=lambda n: n["created_at"])[0]
    print("first note:", first["note_text"])
    assert first["note_text"] == "Investigation opened"
    assert "→" not in first["note_text"]


# Fix 1: sync upload still works
def test_upload_sha_201():
    body = b"TEST_iter5 evidence content\n" * 50
    r = requests.post(BASE + "/evidence", headers=H(), timeout=90,
                      files={"file": ("TEST_iter5.txt", body, "text/plain")},
                      data={"document_type": "TEST_doc", "investigation_id": S["inv"]})
    assert r.status_code == 201, r.text
    d = r.json()["data"]
    assert d["sha256"] == hashlib.sha256(body).hexdigest()
    assert d["file_size"] == len(body) and d["investigation_id"] == S["inv"]
    S["ev"] = d["id"]
    dl = requests.get(BASE + f"/evidence/{d['id']}/download", headers=H(), timeout=60)
    assert dl.status_code == 200 and dl.content == body
    v = requests.post(BASE + f"/evidence/{d['id']}/verify", headers=H(), timeout=60).json()["data"]
    assert v["status"] == "MATCH"


def test_upload_413():
    big = b"a" * (10 * 1024 * 1024 + 10)
    r = requests.post(BASE + "/evidence", headers=H(), timeout=120,
                      files={"file": ("TEST_big.txt", big, "text/plain")},
                      data={"document_type": "TEST_doc", "project_id": S["proj"]})
    print("413:", r.status_code, r.text[:200])
    assert r.status_code == 413 and r.json()["error"]["code"] == "FILE_TOO_LARGE"


def test_upload_422s():
    cases = [("TEST_x.exe", b"MZ..", "application/octet-stream"), ("TEST_bad.pdf", b"notpdf", "application/pdf"),
             ("TEST_empty.txt", b"", "text/plain"), ("TEST_mime.png", b"\x89PNG\r\n\x1a\n", "application/pdf")]
    for name, body, mime in cases:
        r = requests.post(BASE + "/evidence", headers=H(), timeout=60, files={"file": (name, body, mime)},
                          data={"document_type": "TEST_doc", "project_id": S["proj"]})
        assert r.status_code == 422, (name, r.status_code, r.text)
    # missing document_type
    r = requests.post(BASE + "/evidence", headers=H(), timeout=60, files={"file": ("TEST_a.txt", b"hi", "text/plain")},
                      data={"project_id": S["proj"]})
    assert r.status_code == 422
    # no target
    r = requests.post(BASE + "/evidence", headers=H(), timeout=60, files={"file": ("TEST_a.txt", b"hi", "text/plain")},
                      data={"document_type": "TEST_doc"})
    assert r.status_code == 422


def test_concurrent_uploads_not_blocking():
    def up(i):
        b = f"TEST_conc {i}\n".encode() * 100
        r = requests.post(BASE + "/evidence", headers=H(), timeout=90, files={"file": (f"TEST_c{i}.txt", b, "text/plain")},
                          data={"document_type": "TEST_doc", "investigation_id": S["inv"]})
        return r.status_code, r.json()["data"]["sha256"] == hashlib.sha256(b).hexdigest()
    with concurrent.futures.ThreadPoolExecutor(4) as ex:
        res = list(ex.map(up, range(4)))
    assert all(c == 201 and ok for c, ok in res), res


# Fix 4: closed case
def test_closed_patch_message():
    r = requests.post(BASE + f"/investigations/{S['inv']}/outcome", headers=H(), timeout=60,
                      json={"outcome": "NOT_SUBSTANTIATED", "decision_rationale": "TEST_iter5 rationale ok"})
    assert r.status_code == 200, r.text
    for to in ("UNDER_REVIEW", "CLOSED", "ESCALATED"):
        r = requests.patch(BASE + f"/investigations/{S['inv']}/status", headers=H(), timeout=60,
                           json={"to_status": to, "reason": "TEST reopen"})
        print(to, r.status_code, r.text[:200])
        assert r.status_code == 409
        assert r.json()["error"]["message"] == "This investigation is closed."
