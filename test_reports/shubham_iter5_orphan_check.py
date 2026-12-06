# Iteration 5: orphaned blob cleanup when DB/ledger write fails (in-process, mocks only, no DB writes)
import tempfile
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from app.features.evidence_management import service, storage


def run(fail_on):
    root = tempfile.mkdtemp()
    store = storage.LocalStorage(root)
    db = mock.MagicMock()
    if fail_on == "flush":
        db.flush.side_effect = RuntimeError("db down")
    proj = SimpleNamespace(id="prj_x", district_id="d", is_synthetic=True)
    user = SimpleNamespace(id="usr_x", role="DISTRICT_AUDITOR")
    with mock.patch.object(service, "_resolve_target", return_value=(proj, None)), \
         mock.patch.object(storage, "default_store", return_value=store), \
         mock.patch.object(service.ledger, "record", side_effect=RuntimeError("ledger down") if fail_on == "ledger" else None):
        try:
            service.upload(db, user, filename="a.txt", client_mime="text/plain", data=b"hello", document_type="TEST",
                           project_id="prj_x", investigation_id=None, source_description=None, document_date=None)
            raised = False
        except RuntimeError:
            raised = True
    files = [p for p in Path(root).rglob("*") if p.is_file()]
    print(fail_on, "raised:", raised, "rollback:", db.rollback.called, "files left:", files)
    return raised, files


for f in ("flush", "ledger"):
    raised, files = run(f)
    assert raised and not files
r, files = run(None)
assert not r and len(files) == 1
print("OK")
