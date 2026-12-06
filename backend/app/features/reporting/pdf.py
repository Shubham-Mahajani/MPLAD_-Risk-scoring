"""Minimal pure-Python PDF writer (Helvetica, Latin-1, auto-wrapped, multi-page)."""
import textwrap

PAGE_W, PAGE_H, MARGIN, LEADING = 595, 842, 50, 13
WRAP = {10: 95, 13: 72, 16: 58}


def _esc(s: str) -> str:
    s = s.encode("latin-1", "replace").decode("latin-1")
    return s.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def build_pdf(blocks: list[tuple[str, str]]) -> bytes:
    """blocks: list of (style, text) where style is 'h1', 'h2' or 'p'."""
    sizes = {"h1": 16, "h2": 13, "p": 10}
    lines: list[tuple[int, str]] = []
    for style, text in blocks:
        size = sizes[style]
        if style != "p":
            lines.append((10, ""))
        for para in (text or "").split("\n"):
            for ln in textwrap.wrap(para, WRAP[size]) or [""]:
                lines.append((size, ln))
    pages, cur, used = [], [], 0
    for size, ln in lines:
        h = LEADING + (size - 10)
        if used + h > PAGE_H - 2 * MARGIN:
            pages.append(cur)
            cur, used = [], 0
        cur.append((size, ln))
        used += h
    pages = pages + [cur] if cur or not pages else pages
    objs = ["<< /Type /Catalog /Pages 2 0 R >>", None,
            "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
            "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"]
    kids = []
    for n, page in enumerate(pages, 1):
        y = PAGE_H - MARGIN
        ops = []
        for size, ln in page:
            font = "F2" if size > 10 else "F1"
            ops.append(f"BT /{font} {size} Tf {MARGIN} {y} Td ({_esc(ln)}) Tj ET")
            y -= LEADING + (size - 10)
        ops.append(f"BT /F1 8 Tf {MARGIN} 25 Td (Page {n} of {len(pages)} - synthetic data; human review required) Tj ET")
        stream = "\n".join(ops).encode("latin-1", "replace")
        objs.append(f"<< /Length {len(stream)} >>\nstream\n".encode() + stream + b"\nendstream")
        content_ref = len(objs)
        objs.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {PAGE_W} {PAGE_H}] "
                    f"/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents {content_ref} 0 R >>")
        kids.append(len(objs))
    objs[1] = f"<< /Type /Pages /Kids [{' '.join(f'{k} 0 R' for k in kids)}] /Count {len(kids)} >>"
    out, offsets = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n"), []
    for i, o in enumerate(objs, 1):
        offsets.append(len(out))
        body = o if isinstance(o, bytes) else o.encode("latin-1")
        out += f"{i} 0 obj\n".encode() + body + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode()
    out += "".join(f"{off:010d} 00000 n \n" for off in offsets).encode()
    out += f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    return bytes(out)
