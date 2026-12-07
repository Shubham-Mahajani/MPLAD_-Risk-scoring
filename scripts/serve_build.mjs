#!/usr/bin/env node
// Production-like static server for the CRA build (measurement / smoke / simple hosting).
//   node scripts/serve_build.mjs [buildDir=frontend/build] [port=3200]
// - gzip/brotli (pre-compressed once, cached in memory), correct Vary
// - hashed assets under /static/ and /fonts/: Cache-Control public, max-age=31536000, immutable
// - index.html + other root files: no-cache (always revalidated via ETag)
// - SPA fallback to index.html for extension-less paths; /api is NOT proxied (404 JSON)
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.argv[2] || path.join(here, "..", "frontend", "build"));
const port = Number(process.argv[3] || process.env.PORT || 3200);
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
  ".ico": "image/x-icon", ".woff2": "font/woff2", ".woff": "font/woff", ".txt": "text/plain; charset=utf-8", ".map": "application/json",
  ".webmanifest": "application/manifest+json",
};
const COMPRESSIBLE = new Set([".html", ".js", ".css", ".json", ".svg", ".txt", ".ico", ".map", ".webmanifest"]);
const cache = new Map(); // file -> {mtime, raw, gz, br, etag}

function load(file) {
  const st = fs.statSync(file);
  const hit = cache.get(file);
  if (hit && hit.mtime === st.mtimeMs) return hit;
  const raw = fs.readFileSync(file);
  const ext = path.extname(file).toLowerCase();
  const comp = COMPRESSIBLE.has(ext) && raw.length > 512;
  const entry = {
    mtime: st.mtimeMs, raw,
    gz: comp ? zlib.gzipSync(raw, { level: 9 }) : null,
    br: comp ? zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }) : null,
    etag: `"${crypto.createHash("sha1").update(raw).digest("base64url").slice(0, 20)}"`,
  };
  cache.set(file, entry);
  return entry;
}

function send(req, res, file, status = 200) {
  const ext = path.extname(file).toLowerCase();
  const rel = path.relative(root, file).split(path.sep).join("/");
  const immutable = rel.startsWith("static/") || rel.startsWith("fonts/");
  const e = load(file);
  const headers = {
    "Content-Type": TYPES[ext] || "application/octet-stream",
    "Cache-Control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
    ETag: e.etag,
    Vary: "Accept-Encoding",
    "X-Content-Type-Options": "nosniff",
  };
  if (req.headers["if-none-match"] === e.etag) { res.writeHead(304, headers); return res.end(); }
  const ae = String(req.headers["accept-encoding"] || "");
  let body = e.raw;
  if (e.br && /\bbr\b/.test(ae)) { body = e.br; headers["Content-Encoding"] = "br"; }
  else if (e.gz && /\bgzip\b/.test(ae)) { body = e.gz; headers["Content-Encoding"] = "gzip"; }
  headers["Content-Length"] = body.length;
  res.writeHead(status, headers);
  res.end(req.method === "HEAD" ? undefined : body);
}

http.createServer((req, res) => {
  try {
    const url = new URL(req.url, "http://x");
    let p = decodeURIComponent(url.pathname);
    if (p.startsWith("/api/")) { res.writeHead(404, { "Content-Type": "application/json" }); return res.end('{"error":"no api in static server"}'); }
    const file = path.join(root, p);
    if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return send(req, res, file);
    if (path.extname(p)) { res.writeHead(404); return res.end("not found"); }
    return send(req, res, path.join(root, "index.html")); // SPA fallback
  } catch (err) {
    res.writeHead(500); res.end(String(err && err.message));
  }
}).listen(port, () => console.log(`serving ${root} on http://localhost:${port}`));
