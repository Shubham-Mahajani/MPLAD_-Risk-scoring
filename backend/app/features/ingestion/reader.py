"""Reads .xlsx/.csv bytes into plain rows. Never evaluates formulas or macros."""
import csv
import io
import re
from dataclasses import dataclass, field

from openpyxl import load_workbook

SHEETS = ("projects", "payments", "contractors", "progress", "documents")
XLSX_SIGNATURE = b"PK\x03\x04"


class FileRejected(Exception):
    def __init__(self, code: str, message: str):
        self.code, self.message = code, message


@dataclass
class Row:
    number: int
    values: dict
    formulas: set = field(default_factory=set)


@dataclass
class Sheet:
    name: str
    columns: list
    rows: list


def normalise_header(h) -> str:
    return re.sub(r"[^a-z0-9]+", "_", str(h or "").strip().lower()).strip("_")


def check_file(filename: str, data: bytes, max_bytes: int) -> str:
    ext = filename.lower().rsplit(".", 1)[-1] if "." in filename else ""
    if ext not in ("xlsx", "csv"):
        raise FileRejected("UNSUPPORTED_FILE_TYPE", "Only .xlsx and .csv files are accepted (.xlsm and others are rejected).")
    if len(data) == 0:
        raise FileRejected("VALIDATION_ERROR", "The uploaded file is empty.")
    if len(data) > max_bytes:
        raise FileRejected("FILE_TOO_LARGE", f"The file exceeds the {max_bytes // (1024 * 1024)} MB limit.")
    if ext == "xlsx" and not data.startswith(XLSX_SIGNATURE):
        raise FileRejected("UNSUPPORTED_FILE_TYPE", "The file content does not match the .xlsx format.")
    if ext == "csv" and b"\x00" in data[:4096]:
        raise FileRejected("UNSUPPORTED_FILE_TYPE", "The file content does not look like a text CSV.")
    return ext


def _sheet_from_matrix(name: str, matrix: list[tuple[int, list, set]]) -> Sheet:
    if not matrix:
        return Sheet(name, [], [])
    _, header, _ = matrix[0]
    columns = [normalise_header(h) for h in header]
    rows = []
    for number, cells, formula_idx in matrix[1:]:
        if all(c is None or str(c).strip() == "" for c in cells):
            continue
        values = {col: (cells[i] if i < len(cells) else None) for i, col in enumerate(columns) if col}
        rows.append(Row(number, values, {columns[i] for i in formula_idx if i < len(columns)}))
    return Sheet(name, [c for c in columns if c], rows)


def read_xlsx(data: bytes) -> tuple[dict, list[str]]:
    try:
        wb = load_workbook(io.BytesIO(data), read_only=True, data_only=False, keep_vba=False)
    except Exception:
        raise FileRejected("VALIDATION_ERROR", "The workbook could not be opened. It may be corrupted.")
    sheets, ignored = {}, []
    try:
        for ws in wb.worksheets:
            key = normalise_header(ws.title)
            if key not in SHEETS:
                ignored.append(ws.title)
                continue
            matrix = []
            for idx, row in enumerate(ws.iter_rows(), start=1):
                cells, formulas = [], set()
                for i, cell in enumerate(row):
                    v = cell.value
                    if getattr(cell, "data_type", None) == "f" or (isinstance(v, str) and v.startswith("=")):
                        formulas.add(i)
                    cells.append(v)
                matrix.append((idx, cells, formulas))
            sheets[key] = _sheet_from_matrix(key, matrix)
    finally:
        wb.close()
    return sheets, ignored


def read_csv(data: bytes) -> tuple[dict, list[str]]:
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise FileRejected("VALIDATION_ERROR", "CSV files must be UTF-8 encoded.")
    matrix = []
    for idx, cells in enumerate(csv.reader(io.StringIO(text)), start=1):
        formulas = {i for i, c in enumerate(cells) if c.startswith("=")}
        matrix.append((idx, [c if c != "" else None for c in cells], formulas))
    return {"projects": _sheet_from_matrix("projects", matrix)}, []


def read_file(ext: str, data: bytes) -> tuple[dict, list[str]]:
    return read_xlsx(data) if ext == "xlsx" else read_csv(data)
