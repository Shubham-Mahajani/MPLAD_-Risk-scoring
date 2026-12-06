import enum
from datetime import date, datetime
from decimal import Decimal

import pytest
from sqlalchemy import (JSON, Column, Date, DateTime, Enum, ForeignKey, Integer, LargeBinary, MetaData, Numeric, String,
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
