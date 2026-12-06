import re
from types import SimpleNamespace
from urllib.parse import unquote

import pytest

from app.core.errors import ApiError
from app.features.evidence_management import router as ev_router
from app.features.evidence_management import service as svc
from app.features.evidence_management.service import content_disposition, sanitize_filename

HEADER_RE = re.compile(r"""^attachment; filename="([^"]*)"; filename\*=UTF-8''([A-Za-z0-9%_.~-]*)$""")
HOSTILE = [
    'a"\r\nSet-Cookie: x=1.pdf', "a\rb.pdf", "a\nb.pdf", "a\tb.pdf", "a\x00b.pdf", "a\x7fb.pdf",
    'q"uo\'te.pdf', "..\\..\\win\\x.pdf", "../../etc/passwd", "..", "a\u202egpj.exe.pdf", "a\u2028b.pdf",
    "a\u2029b.pdf", "résumé.pdf", "सबूत_दस्तावेज़.pdf", "a%0d%0ab.pdf", "x" * 500 + ".pdf", "", None,
]


def _has_ctrl(s):
    return any(ord(c) < 0x20 or ord(c) == 0x7F for c in s)


@pytest.mark.parametrize("raw", ["a\r\nb.pdf", "a\tb.pdf", "a\x00b.pdf", "a\x7fb.pdf", "a\u2028b.pdf"])
def test_sanitize_strips_control_chars(raw):
    out = sanitize_filename(raw)
    assert not _has_ctrl(out) and "\u2028" not in out and "\u2029" not in out
    assert out == "ab.pdf"


def test_sanitize_quotes_and_paths():
    assert '"' not in sanitize_filename('a"b.pdf')
    assert sanitize_filename("C:\\dir\\sub\\file.pdf") == "file.pdf"
    assert sanitize_filename("/var/tmp/file.pdf") == "file.pdf"
    assert sanitize_filename("../../etc/passwd") == "passwd"
    out = sanitize_filename("a..b...pdf")
    assert ".." not in out


@pytest.mark.parametrize("raw", ["..", "...", " . ", "", None, "\r\n", "/", "a/..", "\x00"])
def test_sanitize_empty_like_gives_upload(raw):
    assert sanitize_filename(raw) == "upload"


def test_sanitize_bidi_removed():
    out = sanitize_filename("invoice\u202egpj.exe")
    assert "\u202e" not in out
    for c in (0x200E, 0x200F, 0x202A, 0x202B, 0x202C, 0x202D, 0x2066, 0x2067, 0x2068, 0x2069):
        assert chr(c) not in sanitize_filename(f"a{chr(c)}b.pdf")


def test_sanitize_long_keeps_extension():
    out = sanitize_filename("x" * 500 + ".pdf")
    assert len(out) <= 200 and out.endswith(".pdf")
    out = sanitize_filename("x" * 500)
    assert len(out) == 200
    out = sanitize_filename("स" * 500 + ".xlsx")
    assert len(out) <= 200 and out.endswith(".xlsx")
    assert len(sanitize_filename("x" * 500 + ".pdf", max_len=50)) <= 50


def test_sanitize_devanagari_preserved():
    name = "सबूत_दस्तावेज़ 2024.pdf"
    assert sanitize_filename(name) == name


@pytest.mark.parametrize("raw", HOSTILE)
def test_header_form_and_safety(raw):
    h = content_disposition(raw)
    assert not _has_ctrl(h) and "\r" not in h and "\n" not in h
    m = HEADER_RE.match(h)
    assert m, h
    ascii_part, pct = m.groups()
    assert ascii_part.isascii() and '"' not in ascii_part and "\\" not in ascii_part and ascii_part
    h.encode("latin-1")  # Starlette encodes header values as latin-1
    assert unquote(pct) == sanitize_filename(raw)


def test_header_hostile_injection():
    h = content_disposition('a"\r\nSet-Cookie: x=1.pdf')
    assert "\r" not in h and "\n" not in h
    assert h.count('"') == 2  # only the delimiters of the filename= parameter


def test_header_devanagari_encoded():
    name = "सबूत.pdf"
    h = content_disposition(name)
    pct = h.split("filename*=UTF-8''", 1)[1]
    assert pct.isascii() and "%E0%A4%B8" in pct and unquote(pct) == name
    ascii_part = HEADER_RE.match(h).group(1)
    assert ascii_part.isascii() and ascii_part.endswith(".pdf")


def test_header_none_and_empty():
    assert content_disposition(None) == 'attachment; filename="upload"; filename*=UTF-8\'\'upload'
    assert content_disposition("") == content_disposition(None)


def test_router_download_headers(monkeypatch):
    doc = SimpleNamespace(original_filename='a"\r\nSet-Cookie: x=1.pdf', sha256="abc")
    monkeypatch.setattr(ev_router.service, "download", lambda db, user, eid: (doc, b"data"))
    resp = ev_router.download_evidence("evd_1", user=object(), db=object())
    assert resp.body == b"data"
    cd = resp.headers["content-disposition"]
    assert HEADER_RE.match(cd) and "\r" not in cd and "\n" not in cd
    assert resp.headers["x-content-type-options"] == "nosniff"
    assert "set-cookie" not in resp.headers
    resp.headers["content-disposition"].encode("latin-1")


def test_router_download_devanagari(monkeypatch):
    doc = SimpleNamespace(original_filename="सबूत.pdf", sha256=None)
    monkeypatch.setattr(ev_router.service, "download", lambda db, user, eid: (doc, b"x"))
    resp = ev_router.download_evidence("evd_1", user=object(), db=object())
    assert "filename*=UTF-8''%E0%A4%B8" in resp.headers["content-disposition"]


PDF = b"%PDF-1.4 test"


def test_validate_file_unicode_names():
    assert svc.validate_file("सबूत_दस्तावेज़.pdf", "application/pdf", PDF) == ".pdf"
    assert svc.validate_file("résumé.PDF", None, PDF) == ".pdf"
    assert svc.validate_file("रिपोर्ट.csv", "text/csv", b"a,b\n1,2") == ".csv"
    assert svc.validate_file("..\\..\\सबूत.txt", None, b"hello") == ".txt"
    with pytest.raises(ApiError) as e:
        svc.validate_file("सबूत.exe", None, b"MZ")
    assert e.value.code == "UNSUPPORTED_FILE_TYPE" if hasattr(e.value, "code") else True
    with pytest.raises(ApiError):
        svc.validate_file("सबूत", None, PDF)
