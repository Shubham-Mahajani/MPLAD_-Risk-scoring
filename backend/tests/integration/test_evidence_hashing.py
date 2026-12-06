"""Evidence upload validation, SHA-256 fingerprint, download headers, verify MATCH/MISMATCH/MISSING, IA scope."""
import hashlib
from pathlib import Path

import shubham_helpers as sh
from app.core import config
from app.core.db import SessionLocal
from app.features.evidence_management.models import EvidenceDocument
from shubham_helpers import H, open_case

client, world = sh.client, sh.world

API = "/api/v1/evidence"
PDF = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"


def _upload(client, w, user, data=PDF, name="mb.pdf", mime="application/pdf", **form):
    fields = {"document_type": "MEASUREMENT_BOOK", **form}
    return client.post(API, files={"file": (name, data, mime)}, data=fields, headers=H(w, user))


def test_upload_hash_and_metadata(client, world):
    r = _upload(client, world, "auth_k", project_id=world["proj_k"]["id"], source_description="MB p1-3")
    assert r.status_code == 201, r.text
    d = r.json()["data"]
    assert d["sha256"] == hashlib.sha256(PDF).hexdigest() and d["hash_algorithm"] == "SHA-256"
    assert d["has_file"] is True and d["is_reference_only"] is False and d["storage_backend"] == "LOCAL"
    assert d["file_size"] == len(PDF) and d["mime_type"] == "application/pdf"
    with SessionLocal() as db:
        row = db.get(EvidenceDocument, d["id"])
        assert row.storage_key == f"evidence/{d['id']}/v1" and "mb.pdf" not in row.storage_key


def test_path_traversal_filename_is_not_trusted(client, world):
    r = _upload(client, world, "auth_k", name="../../etc/passwd.txt", data=b"hello", mime="text/plain",
                project_id=world["proj_k"]["id"])
    assert r.status_code == 201
    d = r.json()["data"]
    assert d["original_filename"] == "passwd.txt"
    assert not (Path(config.LOCAL_STORAGE_DIR).parent / "etc").exists()


def test_validation_rejections(client, world):
    pid = world["proj_k"]["id"]
    assert _upload(client, world, "auth_k", name="x.exe", data=b"MZ", mime="application/octet-stream",
                   project_id=pid).status_code == 422
    assert _upload(client, world, "auth_k", name="fake.pdf", data=b"not a pdf", project_id=pid).status_code == 422
    assert _upload(client, world, "auth_k", name="img.png", data=PDF, mime="image/png", project_id=pid).status_code == 422
    assert _upload(client, world, "auth_k", name="a.pdf", data=PDF, mime="text/html", project_id=pid).status_code == 422
    assert _upload(client, world, "auth_k").status_code == 422
    big = b"%PDF-" + b"0" * (config.MAX_UPLOAD_BYTES + 1)
    assert _upload(client, world, "auth_k", data=big, project_id=pid).status_code == 413


def test_text_extraction(client, world):
    r = _upload(client, world, "auth_k", name="notes.csv", data=b"item,qty\nbitumen,40\n", mime="text/csv",
                project_id=world["proj_k"]["id"])
    with SessionLocal() as db:
        assert "bitumen" in db.get(EvidenceDocument, r.json()["data"]["id"]).extracted_text


def test_download_headers(client, world):
    d = _upload(client, world, "auth_k", project_id=world["proj_k"]["id"]).json()["data"]
    r = client.get(f"{API}/{d['id']}/download", headers=H(world, "auth_k"))
    assert r.status_code == 200 and r.content == PDF
    assert r.headers["x-content-sha256"] == d["sha256"]
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["content-disposition"].startswith("attachment")


def test_verify_match_mismatch_missing(client, world):
    d = _upload(client, world, "aud_k", project_id=world["proj_k"]["id"]).json()["data"]
    r = client.post(f"{API}/{d['id']}/verify", headers=H(world, "aud_k")).json()["data"]
    assert r["status"] == "MATCH" and r["computed_sha256"] == r["recorded_sha256"] and r["note"]
    with SessionLocal() as db:
        key = db.get(EvidenceDocument, d["id"]).storage_key
    path = Path(config.LOCAL_STORAGE_DIR) / key
    path.write_bytes(PDF + b"tampered")
    r = client.post(f"{API}/{d['id']}/verify", headers=H(world, "aud_k")).json()["data"]
    assert r["status"] == "MISMATCH"
    path.unlink()
    r = client.post(f"{API}/{d['id']}/verify", headers=H(world, "aud_k")).json()["data"]
    assert r["status"] == "MISSING" and r["computed_sha256"] is None
    listed = client.get(API, params={"project_id": world["proj_k"]["id"]}, headers=H(world, "aud_k")).json()["data"]
    row = next(x for x in listed if x["id"] == d["id"])
    assert row["last_verify_status"] == "MISSING" and row["last_verified_at"]
    assert client.get(f"{API}/{d['id']}/download", headers=H(world, "aud_k")).status_code == 404


def test_reference_only_rows(client, world):
    with SessionLocal() as db:
        ref = EvidenceDocument(project_id=world["proj_k"]["id"], document_type="WORK_ORDER", original_filename="WO-1",
                               is_reference_only=True)
        db.add(ref)
        db.commit()
        rid = ref.id
    assert client.get(f"{API}/{rid}/download", headers=H(world, "auth_k")).status_code == 422
    assert client.post(f"{API}/{rid}/verify", headers=H(world, "auth_k")).json()["data"]["status"] == "MISSING"
    listed = client.get(API, params={"project_id": world["proj_k"]["id"]}, headers=H(world, "auth_k")).json()["data"]
    assert next(x for x in listed if x["id"] == rid)["has_file"] is False


def test_ia_scope(client, world):
    assert _upload(client, world, "ia_1", project_id=world["proj_k"]["id"]).status_code == 201
    assert _upload(client, world, "ia_2", project_id=world["proj_k"]["id"]).status_code == 404
    assert _upload(client, world, "ia_1", project_id=world["proj_n"]["id"]).status_code == 404
    inv = open_case(client, world)
    assert _upload(client, world, "ia_1", investigation_id=inv["id"]).status_code == 404
    case_ev = _upload(client, world, "aud_k", investigation_id=inv["id"]).json()["data"]
    assert case_ev["project_id"] == world["proj_k"]["id"] and case_ev["investigation_id"] == inv["id"]
    ia_list = [x["id"] for x in client.get(API, headers=H(world, "ia_1")).json()["data"]]
    assert case_ev["id"] not in ia_list
    assert client.get(f"{API}/{case_ev['id']}/download", headers=H(world, "ia_1")).status_code == 404
    assert client.get(f"{API}/{case_ev['id']}/download", headers=H(world, "aud_n")).status_code == 404
    for user in ("mp", "admin"):
        assert client.get(API, headers=H(world, user)).status_code == 403
    detail = client.get(f"/api/v1/investigations/{inv['id']}", headers=H(world, "aud_k")).json()["data"]
    assert case_ev["id"] in [e["id"] for e in detail["evidence"]]
