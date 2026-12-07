"""Create-path smoke on a REAL PostgreSQL (TEST_DATABASE_URL): every "create something new" path must succeed without
IntegrityError / 500, and the 0008 invariants must hold. Skipped unless TEST_DATABASE_URL is set."""
import hashlib
import os
from pathlib import Path

import pytest

pytestmark = pytest.mark.skipif(not os.environ.get("TEST_DATABASE_URL"), reason="TEST_DATABASE_URL not set")

import shubham_helpers as sh  # noqa: E402
from shubham_helpers import H, make_user, open_case  # noqa: E402
from sqlalchemy import func, select  # noqa: E402

from app.core.db import SessionLocal  # noqa: E402
from app.features.evidence_management.models import EvidenceDocument  # noqa: E402
from app.features.project_management.models import ImplementingAgency, Jurisdiction, ProgressUpdate  # noqa: E402
from app.shared.enums import Role  # noqa: E402

client, world = sh.client, sh.world
API = "/api/v1"
PDF1 = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"
PDF2 = PDF1 + b"%v2\n"
PDF3 = PDF1 + b"%v3\n"
WORKBOOK = Path(__file__).resolve().parents[3] / "sample_data" / "synthetic_mplads_workbook.xlsx"
ALL_DISTRICTS = ["Panchgangapur District", "Godavarwadi District", "Malnadpur District", "Tungabhadrapura District"]


def _ok(r, code=200):
    assert r.status_code == code, f"{r.request.method} {r.request.url} -> {r.status_code}: {r.text[:400]}"
    return r.json()["data"]


@pytest.fixture(scope="module")
def flow(client, world):
    """A project taken from recommendation to IN_PROGRESS with an agency, through the public API."""
    da = make_user("da_cp", Role.DISTRICT_AUTHORITY, ["Panchgangapur District"])
    da2 = make_user("da_cp2", Role.DISTRICT_AUTHORITY, ["Panchgangapur District"])
    mp = world["mp"]
    districts = _ok(client.get(f"{API}/jurisdictions", params={"jurisdiction_type": "DISTRICT"}, headers=H(world, "mp")))
    did = next(d["id"] for d in districts if d["name"] == "Panchgangapur District")
    with SessionLocal() as db:
        agency = db.scalar(select(ImplementingAgency).where(ImplementingAgency.source_agency_id == "SYN-IA-001"))
        agency_id = agency.id
    ia = make_user("ia_cp", Role.IMPLEMENTING_AGENCY, agency_src="SYN-IA-001")
    # recommendation (MP)
    p = _ok(client.post(f"{API}/projects", headers=mp["headers"], json={
        "title": "Create-path smoke road", "category": "Roads", "district_id": did, "estimated_amount": "250000.00",
        "quantity": "3", "unit_of_measure": "km"}), 201)
    pid = p["id"]
    _ok(client.post(f"{API}/projects/{pid}/feasibility", headers=da["headers"],
                    json={"decision": "FEASIBLE", "feasibility_notes": "Looks feasible"}))
    _ok(client.post(f"{API}/projects/{pid}/sanction", headers=da["headers"],
                    json={"decision": "SANCTION", "sanctioned_amount": "250000.00", "sanction_notes": "Sanctioned"}))
    # agency assignment
    _ok(client.post(f"{API}/projects/{pid}/assignments", headers=da["headers"],
                    json={"implementing_agency_id": agency_id, "reason": "Nearest division"}), 201)
    _ok(client.patch(f"{API}/projects/{pid}/status", headers=da["headers"],
                     json={"to_status": "IN_PROGRESS", "reason": "Work started"}))
    return {"pid": pid, "da": da, "da2": da2, "ia": ia, "agency_id": agency_id, "did": did}


def test_payment(client, world, flow):
    r = _ok(client.post(f"{API}/projects/{flow['pid']}/payments", headers=flow["da"]["headers"],
                        json={"amount": "50000.00", "payment_date": "2025-06-01", "payment_stage": "RA-1"}), 201)
    assert r["amount"] in (50000, 50000.0, "50000.00")


def test_progress_verification_paths(client, world, flow):
    pid, ia, da, da2 = flow["pid"], flow["ia"]["headers"], flow["da"]["headers"], flow["da2"]["headers"]

    def report(pct, day):
        return _ok(client.post(f"{API}/projects/{pid}/progress-updates", headers=ia,
                               json={"reported_physical_progress": pct, "progress_date": day,
                                     "milestone": "Stage"}), 201)

    def verify_url(u):
        return f"{API}/projects/{pid}/progress-updates/{u['id']}/verify"

    a, b, c, d = report("20.00", "2025-05-01"), report("40.00", "2025-05-10"), report("55.00", "2025-05-20"), \
        report("60.00", "2025-05-25")
    assert a["verification_status"] == "UNVERIFIED"
    # verify as reported
    v = _ok(client.post(verify_url(a), headers=da, json={"decision": "VERIFY"}))
    assert v["verification_status"] == "VERIFIED" and v["verified_physical_progress"] == 20.0
    assert v["verified_by_user_id"] == flow["da"]["id"] and v["verified_at"]
    # corrected verify needs a note
    assert client.post(verify_url(b), headers=da, json={"decision": "VERIFY", "verified_physical_progress": "35.00"}
                       ).status_code == 422
    v = _ok(client.post(verify_url(b), headers=da, json={"decision": "VERIFY", "verified_physical_progress": "35.00",
                                                         "note": "Re-measured on site"}))
    assert v["verified_physical_progress"] == 35.0 and v["verification_note"] == "Re-measured on site"
    # reject needs a reason
    assert client.post(verify_url(c), headers=da, json={"decision": "REJECT"}).status_code == 422
    v = _ok(client.post(verify_url(c), headers=da, json={"decision": "REJECT", "note": "Photos do not match"}))
    assert v["verification_status"] == "REJECTED" and v["verified_physical_progress"] is None
    # double decision -> 409
    assert client.post(verify_url(a), headers=da2, json={"decision": "REJECT", "note": "changed my mind"}
                       ).status_code == 409
    # an IA cannot decide
    assert client.post(verify_url(d), headers=ia, json={"decision": "VERIFY"}).status_code == 403
    # self-verification blocked: a progress row reported by the DA herself
    with SessionLocal() as db:
        row = db.get(ProgressUpdate, d["id"])
        row.reported_by_user_id = flow["da"]["id"]
        db.commit()
    assert client.post(verify_url(d), headers=da, json={"decision": "VERIFY"}).status_code == 403
    _ok(client.post(verify_url(d), headers=da2, json={"decision": "VERIFY"}))  # a different DA can
    queue = _ok(client.get(f"{API}/progress-updates", params={"status": "VERIFIED"}, headers=da))
    assert any(x["id"] == a["id"] for x in queue)
    with SessionLocal() as db:
        rows = db.scalars(select(ProgressUpdate).where(ProgressUpdate.project_id == pid)).all()
        assert {r.verification_status for r in rows} == {"VERIFIED", "REJECTED"}
        for r in rows:
            assert r.verified_by_user_id and r.verified_at
            assert (r.verified_physical_progress is None) == (r.verification_status == "REJECTED")


def _versions(client, w, evid, user):
    return _ok(client.get(f"{API}/evidence/{evid}/versions", headers=H(w, user)))


def test_evidence_first_upload_and_versions(client, world, flow):
    pid, da = flow["pid"], flow["da"]["headers"]
    up = lambda data, name="mb.pdf": client.post(  # noqa: E731
        f"{API}/evidence", files={"file": (name, data, "application/pdf")},
        data={"document_type": "MEASUREMENT_BOOK", "project_id": pid}, headers=da)
    v1 = _ok(up(PDF1), 201)
    with SessionLocal() as db:
        row = db.get(EvidenceDocument, v1["id"])
        assert row.document_group_id == row.id and row.is_current is True and row.version == 1
    v2 = _ok(client.post(f"{API}/evidence/{v1['id']}/versions", headers=da,
                         files={"file": ("mb2.pdf", PDF2, "application/pdf")}, data={"change_note": "corrected"}), 201)
    assert v2["version"] == 2 and v2["is_current"] is True
    # identical hash -> 409
    r = client.post(f"{API}/evidence/{v2['id']}/versions", headers=da,
                    files={"file": ("same.pdf", PDF2, "application/pdf")})
    assert r.status_code == 409
    v3 = _ok(client.post(f"{API}/evidence/{v1['id']}/versions", headers=da,  # anchored on a historical version
                         files={"file": ("mb3.pdf", PDF3, "application/pdf")}), 201)
    assert v3["version"] == 3
    vers = _ok(client.get(f"{API}/evidence/{v1['id']}/versions", headers=da))
    rows = vers if isinstance(vers, list) else vers.get("versions", vers)
    assert [x["version"] for x in rows][:3] in ([3, 2, 1], [1, 2, 3])
    assert sum(1 for x in rows if x["is_current"]) == 1 and next(x for x in rows if x["is_current"])["id"] == v3["id"]
    # historical download + verify
    dl = client.get(f"{API}/evidence/{v1['id']}/download", headers=da)
    assert dl.status_code == 200 and dl.content == PDF1 and dl.headers["X-Content-SHA256"] == hashlib.sha256(PDF1).hexdigest()
    assert _ok(client.post(f"{API}/evidence/{v1['id']}/verify", headers=da))["status"] == "MATCH"
    assert _ok(client.post(f"{API}/evidence/{v3['id']}/verify", headers=da))["status"] == "MATCH"
    # default list shows only current versions; history on request
    cur = _ok(client.get(f"{API}/evidence", params={"project_id": pid}, headers=da))
    assert [x["id"] for x in cur] == [v3["id"]]
    hist = _ok(client.get(f"{API}/evidence", params={"project_id": pid, "include_history": True}, headers=da))
    assert len(hist) == 3
    # progress update may reference current evidence of the project
    ok = client.post(f"{API}/projects/{pid}/progress-updates", headers=flow["ia"]["headers"],
                     json={"reported_physical_progress": "70.00", "progress_date": "2025-06-10",
                           "evidence_id": v3["id"]})
    assert ok.status_code == 201, ok.text
    with SessionLocal() as db:
        groups = db.execute(select(EvidenceDocument.document_group_id, func.count())
                            .where(EvidenceDocument.is_current.is_(True)).group_by(EvidenceDocument.document_group_id)
                            .having(func.count() > 1)).all()
        assert groups == []  # exactly one current version per group, database-wide


def test_investigation_note_outcome(client, world, flow):
    inv = open_case(client, world)
    n = _ok(client.post(f"{API}/investigations/{inv['id']}/notes", headers=H(world, "aud_k"),
                        json={"note_type": "REVIEW_NOTE", "note_text": "Reviewed the measurement book"}), 201)
    assert n["note_type"] == "REVIEW_NOTE"
    ev = client.post(f"{API}/evidence", files={"file": ("case.pdf", PDF1 + b"%case\n", "application/pdf")},
                     data={"document_type": "OTHER", "investigation_id": inv["id"]}, headers=H(world, "aud_k"))
    assert ev.status_code == 201, ev.text
    _ok(client.patch(f"{API}/investigations/{inv['id']}/assign", headers=H(world, "aud_k"),
                     json={"assigned_reviewer_id": world["aud_k"]["id"]}))
    done = _ok(client.post(f"{API}/investigations/{inv['id']}/outcome", headers=H(world, "aud_k"),
                           json={"outcome": "NOT_SUBSTANTIATED", "decision_rationale": "Documents are consistent."}))
    assert done["investigation_status"] == "CLOSED"
    # closed case: evidence cannot be changed
    cid = ev.json()["data"]["id"]
    r = client.post(f"{API}/evidence/{cid}/versions", headers=H(world, "aud_k"),
                    files={"file": ("x.pdf", PDF1 + b"%late\n", "application/pdf")})
    assert r.status_code == 409


def test_ingestion_preview_confirm_and_risk(client, world, flow):
    da_all = make_user("da_all", Role.DISTRICT_AUTHORITY, ALL_DISTRICTS)
    aud_all = make_user("aud_all", Role.DISTRICT_AUDITOR, ALL_DISTRICTS)
    data = WORKBOOK.read_bytes()
    prev = _ok(client.post(f"{API}/ingestion/preview", headers=da_all["headers"],
                           files={"file": (WORKBOOK.name, data, "application/octet-stream")}), 201)
    assert prev["summary"]["error_count"] == 3, prev["summary"]  # the 3 expected invalid project rows
    new_rows = sum(c["new"] for c in prev["summary"]["diff"].values())
    if new_rows:  # on a re-run against the same database the workbook is already imported: nothing to confirm
        done = _ok(client.post(f"{API}/ingestion/{prev['id']}/confirm", headers=da_all["headers"], json={}))
        assert done["status"] != "PREVIEWED"
    with SessionLocal() as db:
        # imported documents are their own group and current
        bad = db.scalar(select(func.count()).select_from(EvidenceDocument).where(
            EvidenceDocument.document_group_id.is_(None) | EvidenceDocument.is_current.is_(None)))
        assert bad == 0
        n_prog = db.scalar(select(func.count()).select_from(ProgressUpdate).where(
            ProgressUpdate.verification_status.is_(None)))
        assert n_prog == 0
    risk = _ok(client.post(f"{API}/risk-assessments", headers=aud_all["headers"], json={}), 201)
    assert risk["assessed"] >= 1
    # audit chain still valid after everything above
    chain = _ok(client.get(f"{API}/audit-events/verify", headers=aud_all["headers"]))
    assert chain["valid"] is True and chain["checked_events"] > 0
    with SessionLocal() as db:
        groups = db.execute(select(EvidenceDocument.document_group_id).where(EvidenceDocument.is_current.is_(True))
                            .group_by(EvidenceDocument.document_group_id).having(func.count() > 1)).all()
        assert groups == []
