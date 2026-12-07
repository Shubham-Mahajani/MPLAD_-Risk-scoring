import enum
from datetime import date, datetime
from decimal import Decimal

import pytest
from sqlalchemy import (JSON, Boolean, Column, Date, DateTime, Enum, ForeignKey, Integer, LargeBinary, MetaData, Numeric, String,
                        Table, create_engine, insert, select, update)

from app.seed import reseed_backup as rb


class Color(enum.Enum):
    RED = "red"
    BLUE = "blue"


def _meta():
    m = MetaData()
    Table("parent", m, Column("id", String(10), primary_key=True), Column("d", Date), Column("amt", Numeric(10, 2)),
          Column("ts", DateTime(timezone=True)), Column("blob", LargeBinary), Column("js", JSON),
          Column("color", Enum(Color, values_callable=lambda e: [x.value for x in e], native_enum=False)))
    Table("child", m, Column("id", String(10), primary_key=True), Column("parent_id", ForeignKey("parent.id")),
          Column("n", Integer))
    Table("keep", m, Column("id", String(10), primary_key=True), Column("ref", String(10)))
    return m


@pytest.fixture()
def env():
    m = _meta()
    eng = create_engine("sqlite://")
    m.create_all(eng)
    with eng.begin() as c:
        c.execute(insert(m.tables["parent"]), [
            {"id": "p1", "d": date(2025, 3, 4), "amt": Decimal("12.50"),
             "ts": datetime(2025, 1, 2, 3, 4, 5), "blob": b"\x00\x01xyz", "js": {"a": [1, 2]}, "color": Color.RED},
            {"id": "p2", "d": None, "amt": None, "ts": None, "blob": None, "js": None, "color": None}])
        c.execute(insert(m.tables["child"]), [{"id": "c1", "parent_id": "p1", "n": 5}])
        c.execute(insert(m.tables["keep"]), [{"id": "k1", "ref": "p1"}])
    return m, eng


def _rows(c, m, name):
    t = m.tables[name]
    return [tuple(r) for r in c.execute(select(t).order_by(t.c.id))]


def test_round_trip(env, tmp_path):
    m, eng = env
    with eng.begin() as c:
        before = {n: _rows(c, m, n) for n in ("parent", "child", "keep")}
        man = rb.dump_tables(c, m, ["parent", "child"], tmp_path / "b")
        assert man["files"]["parent.json"]["row_count"] == 2
        c.execute(m.tables["child"].delete())
        c.execute(m.tables["parent"].delete())
        counts = rb.restore(c, m, tmp_path / "b", ["parent", "child"])
        assert counts == {"parent": 2, "child": 1}
        assert {n: _rows(c, m, n) for n in before} == before
    row = before["parent"][0]
    assert row[2] == Decimal("12.50") and row[1] == date(2025, 3, 4) and row[4] == b"\x00\x01xyz"


def test_tamper_detected(env, tmp_path):
    m, eng = env
    with eng.begin() as c:
        rb.dump_tables(c, m, ["parent"], tmp_path / "b")
        p = tmp_path / "b" / "parent.json"
        p.write_text(p.read_text().replace("p1", "pX"))
        with pytest.raises(rb.BackupError):
            rb.verify_backup(tmp_path / "b")
        with pytest.raises(rb.BackupError):
            rb.restore(c, m, tmp_path / "b", ["parent"])


def test_non_empty_dir_refused(env, tmp_path):
    m, eng = env
    (tmp_path / "x").mkdir()
    (tmp_path / "x" / "f").write_text("1")
    with eng.begin() as c, pytest.raises(rb.BackupError):
        rb.dump_tables(c, m, ["parent"], tmp_path / "x")


def test_outside_repo(tmp_path):
    repo = tmp_path / "repo"
    (repo / "sub").mkdir(parents=True)
    with pytest.raises(ValueError):
        rb.assert_outside_repo(repo / "sub", repo)
    with pytest.raises(ValueError):
        rb.assert_outside_repo(repo, repo)
    assert rb.assert_outside_repo(tmp_path / "other", repo) == (tmp_path / "other").resolve()


def test_patch_and_extra_manifest(env, tmp_path):
    m, eng = env
    with eng.begin() as c:
        man = rb.dump_tables(c, m, ["parent"], tmp_path / "b", patch_columns={"keep": ["ref"]},
                             extra_manifest={"note": "x"})
        assert man["note"] == "x" and "keep.patch.json" in man["files"] and man["storage_keys"] == []
        c.execute(update(m.tables["keep"]).values(ref=None))
        counts = rb.restore(c, m, tmp_path / "b", ["parent"])
        assert counts["keep(patched)"] == 1
        assert _rows(c, m, "keep") == [("k1", "p1")]


# ---- pre-0008 backups (no versioning / verification keys) and evidence version ordering --------------------------
def _evidence_meta():
    m = MetaData()
    Table("evidence_documents", m, Column("id", String(40), primary_key=True), Column("version", Integer),
          Column("document_group_id", String(40), nullable=False), Column("is_current", Boolean, nullable=False),
          Column("supersedes_id", ForeignKey("evidence_documents.id")), Column("change_note", String))
    Table("progress_updates", m, Column("id", String(40), primary_key=True), Column("verification_status", String(60)),
          Column("verified_physical_progress", Numeric(5, 2)), Column("verified_by_user_id", String(40)),
          Column("verified_at", DateTime(timezone=True)), Column("verification_note", String))
    return m


def _write_backup(d, evidence, progress):
    import hashlib
    import json
    files = {}
    for name, rows in (("evidence_documents", evidence), ("progress_updates", progress)):
        data = json.dumps(rows, indent=1, sort_keys=True).encode()
        (d / f"{name}.json").write_bytes(data)
        files[f"{name}.json"] = {"table": name, "row_count": len(rows), "sha256": hashlib.sha256(data).hexdigest()}
    (d / "manifest.json").write_text(json.dumps({"tables": ["evidence_documents", "progress_updates"],
                                                 "files": files, "storage_keys": []}))


def test_restore_pre_0008_backup_uses_defaults(tmp_path):
    m = _evidence_meta()
    eng = create_engine("sqlite://")
    m.create_all(eng)
    d = tmp_path / "old"
    d.mkdir()
    _write_backup(d, [{"id": "evd_1", "version": 1}, {"id": "evd_2", "version": 1}],
                  [{"id": "prog_1", "verification_status": "VERIFIED"}, {"id": "prog_2", "verification_status": None}])
    with eng.begin() as c:
        counts = rb.restore(c, m, d, ["evidence_documents", "progress_updates"])
        assert counts == {"evidence_documents": 2, "progress_updates": 2}
        ev = {r.id: r for r in c.execute(select(m.tables["evidence_documents"]))}
        assert ev["evd_1"].document_group_id == "evd_1" and ev["evd_1"].is_current
        assert ev["evd_2"].supersedes_id is None and ev["evd_2"].change_note is None
        pr = {r.id: r for r in c.execute(select(m.tables["progress_updates"]))}
        assert pr["prog_1"].verification_status == "VERIFIED"
        assert pr["prog_2"].verification_status == "UNVERIFIED"  # NULL legacy status normalised
        assert pr["prog_1"].verified_by_user_id is None and pr["prog_1"].verified_physical_progress is None


def test_restore_unknown_missing_column_is_an_error(tmp_path):
    m = _evidence_meta()
    eng = create_engine("sqlite://")
    m.create_all(eng)
    d = tmp_path / "bad"
    d.mkdir()
    _write_backup(d, [{"id": "evd_1"}], [])  # 'version' is not a 0008 column -> no silent default
    with eng.begin() as c, pytest.raises(rb.BackupError, match="version"):
        rb.restore(c, m, d, ["evidence_documents", "progress_updates"])


def test_evidence_versions_dumped_and_restored_parent_first(tmp_path):
    m = _evidence_meta()
    t = m.tables["evidence_documents"]
    eng = create_engine("sqlite://")
    m.create_all(eng)
    with eng.begin() as c:
        c.execute(insert(t), [
            {"id": "z", "version": 1, "document_group_id": "g", "is_current": False, "supersedes_id": None},
            {"id": "a", "version": 2, "document_group_id": "g", "is_current": False, "supersedes_id": "z"},
            {"id": "m", "version": 3, "document_group_id": "g", "is_current": True, "supersedes_id": "a"}])
        rb.dump_tables(c, m, ["evidence_documents"], tmp_path / "b")
        import json
        dumped = json.loads((tmp_path / "b" / "evidence_documents.json").read_text())
        assert [r["id"] for r in dumped] == ["z", "a", "m"]  # version order, not id order
        before = [tuple(r) for r in c.execute(select(t).order_by(t.c.id))]
        rb.restore(c, m, tmp_path / "b", ["evidence_documents"])
        assert [tuple(r) for r in c.execute(select(t).order_by(t.c.id))] == before


def test_restore_keeps_sql_null_in_json_columns(tmp_path):
    from sqlalchemy.dialects.postgresql import JSONB
    m = MetaData()
    t = Table("j", m, Column("id", String(10), primary_key=True), Column("js", JSON), Column("n", Integer))
    eng = create_engine("sqlite://")
    m.create_all(eng)
    with eng.begin() as c:
        c.execute(t.insert(), [{"id": "a", "js": None, "n": 1}, {"id": "b", "js": {"x": 1}, "n": 2}])
        c.execute(__import__("sqlalchemy").text("UPDATE j SET js = NULL WHERE id='a'"))
        rb.dump_tables(c, m, ["j"], tmp_path / "b")
        rb.restore(c, m, tmp_path / "b", ["j"])
        raw = dict(c.execute(__import__("sqlalchemy").text("SELECT id, js FROM j")).all())
        assert raw["a"] is None and raw["b"] == '{"x": 1}'  # SQL NULL stayed NULL (not the JSON literal 'null')


def test_json_literal_null_and_sql_null_are_both_preserved(tmp_path):
    import sqlalchemy as sa
    m = MetaData()
    t = Table("j2", m, Column("id", String(10), primary_key=True), Column("js", JSON))
    eng = create_engine("sqlite://")
    m.create_all(eng)
    with eng.begin() as c:
        c.execute(t.insert(), [{"id": "lit", "js": None}, {"id": "val", "js": [1]}, {"id": "sql", "js": None}])
        c.execute(sa.text("UPDATE j2 SET js = NULL WHERE id='sql'"))
        rb.dump_tables(c, m, ["j2"], tmp_path / "b")
        rb.restore(c, m, tmp_path / "b", ["j2"])
        raw = dict(c.execute(sa.text("SELECT id, js FROM j2")).all())
    assert raw == {"lit": "null", "val": "[1]", "sql": None}
