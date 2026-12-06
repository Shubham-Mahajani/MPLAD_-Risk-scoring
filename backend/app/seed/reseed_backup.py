"""Backup / restore of table rows to JSON files for the synthetic reseed. Pure SQLAlchemy Core, no commits.

Layout of a backup dir: <table>.json (list of row dicts), optional <table>.patch.json (id + patched columns only),
manifest.json (written last: per-file row_count + sha256, storage_keys, extra info)."""
import base64
import hashlib
import json
from datetime import date, datetime, timezone
from decimal import Decimal
from pathlib import Path

from sqlalchemy import Date, DateTime, Enum, LargeBinary, MetaData, Numeric, delete, insert, select, update

MANIFEST = "manifest.json"


class BackupError(Exception):
    pass


def assert_outside_repo(path, repo_root) -> Path:
    p, r = Path(path).resolve(), Path(repo_root).resolve()
    if p == r or r in p.parents:
        raise ValueError(f"backup dir {p} must be outside the repository {r}")
    return p


def _ser(v):
    if v is None or isinstance(v, (bool, int, float, str, list, dict)):
        return v
    if isinstance(v, Decimal):
        return str(v)
    if isinstance(v, (datetime, date)):
        return v.isoformat()
    if isinstance(v, (bytes, bytearray, memoryview)):
        return base64.b64encode(bytes(v)).decode("ascii")
    if hasattr(v, "value"):
        return v.value
    raise TypeError(f"cannot serialise {type(v)}")


def _de(col, v):
    if v is None:
        return None
    t = col.type
    if isinstance(t, DateTime):
        return datetime.fromisoformat(v)
    if isinstance(t, Date):
        return date.fromisoformat(v)
    if isinstance(t, Numeric):
        return Decimal(v)
    if isinstance(t, LargeBinary):
        return base64.b64decode(v)
    if isinstance(t, Enum) and getattr(t, "enum_class", None):
        return t.enum_class(v)
    return v


def _write(path: Path, payload) -> dict:
    data = json.dumps(payload, indent=1, sort_keys=True, ensure_ascii=False).encode("utf-8")
    path.write_bytes(data)
    return {"row_count": len(payload), "sha256": hashlib.sha256(data).hexdigest()}


def dump_tables(conn, metadata: MetaData, table_names, backup_dir, patch_columns=None, extra_manifest=None) -> dict:
    d = Path(backup_dir)
    if d.exists() and any(d.iterdir()):
        raise BackupError(f"backup dir {d} is not empty")
    d.mkdir(parents=True, exist_ok=True)
    files, storage_keys = {}, []
    for name in table_names:
        t = metadata.tables[name]
        rows = [{c.name: _ser(r._mapping[c.name]) for c in t.columns}
                for r in conn.execute(select(t).order_by(*t.primary_key.columns))]
        files[f"{name}.json"] = {"table": name, **_write(d / f"{name}.json", rows)}
        if name == "evidence_documents" and "storage_key" in t.columns:
            storage_keys = sorted({r["storage_key"] for r in rows if r.get("storage_key")})
    for name, cols in (patch_columns or {}).items():
        t = metadata.tables[name]
        rows = [{"id": r._mapping["id"], **{c: _ser(r._mapping[c]) for c in cols}}
                for r in conn.execute(select(t).order_by(*t.primary_key.columns))]
        files[f"{name}.patch.json"] = {"table": name, "patch_columns": list(cols),
                                       **_write(d / f"{name}.patch.json", rows)}
    manifest = {"created_at": datetime.now(timezone.utc).isoformat(), "tables": list(table_names), "files": files,
                "storage_keys": storage_keys, **(extra_manifest or {})}
    (d / MANIFEST).write_text(json.dumps(manifest, indent=1, sort_keys=True), encoding="utf-8")
    return manifest


def verify_backup(backup_dir) -> dict:
    d = Path(backup_dir)
    try:
        manifest = json.loads((d / MANIFEST).read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        raise BackupError(f"manifest unreadable: {e}")
    for fname, info in manifest["files"].items():
        try:
            data = (d / fname).read_bytes()
        except OSError as e:
            raise BackupError(f"{fname} missing: {e}")
        if hashlib.sha256(data).hexdigest() != info["sha256"]:
            raise BackupError(f"{fname}: sha256 mismatch")
        if len(json.loads(data)) != info["row_count"]:
            raise BackupError(f"{fname}: row count mismatch")
    return manifest


def restore(conn, metadata: MetaData, backup_dir, insert_order) -> dict:
    manifest = verify_backup(backup_dir)
    d = Path(backup_dir)
    backed = set(manifest["tables"])
    order = [n for n in insert_order if n in backed]
    if set(order) != backed:
        raise BackupError(f"insert_order misses backed-up tables: {sorted(backed - set(order))}")
    counts = {}
    for name in reversed(order):
        conn.execute(delete(metadata.tables[name]))
    for name in order:
        t = metadata.tables[name]
        rows = json.loads((d / f"{name}.json").read_text(encoding="utf-8"))
        batch = [{c.name: _de(c, r[c.name]) for c in t.columns} for r in rows]
        if batch:
            conn.execute(insert(t), batch)
        counts[name] = len(batch)
    for fname, info in manifest["files"].items():
        if not fname.endswith(".patch.json"):
            continue
        t = metadata.tables[info["table"]]
        n = 0
        for r in json.loads((d / fname).read_text(encoding="utf-8")):
            vals = {c: _de(t.columns[c], r[c]) for c in info["patch_columns"]}
            conn.execute(update(t).where(t.c.id == r["id"]).values(**vals))
            n += 1
        counts[f"{info['table']}(patched)"] = n
    return counts
