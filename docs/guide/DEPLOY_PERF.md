# Serving the frontend fast (DEPLOY_PERF)

The CRA build in `frontend/build` is fully static. Speed in production depends mostly on how it is served.

## Quick production-like server

```
cd frontend && npm run build
node scripts/serve_build.mjs frontend/build 3200
```

`scripts/serve_build.mjs` does what a real host should: brotli/gzip, `immutable` one-year caching for hashed assets,
`no-cache` (ETag revalidation) for `index.html`, SPA fallback. It does not proxy `/api`.

## Header rules (any host)

| Path | Header |
| --- | --- |
| `/static/js/*`, `/static/css/*`, `/static/media/*` (content-hashed) | `Cache-Control: public, max-age=31536000, immutable` |
| `/fonts/*.woff2` (self-hosted fonts, stable names) | `Cache-Control: public, max-age=31536000, immutable` |
| `/index.html`, `/manifest.json`, `/favicon*`, `/` and every SPA route | `Cache-Control: no-cache` |
| text assets (js, css, html, json, svg) | `Content-Encoding: br` (fallback gzip), `Vary: Accept-Encoding` |
| `/api/*` | never cache at the edge unless the response says so |

Fonts are first-party (`/fonts`), so there are no third-party requests on the critical path.
If fonts are ever re-subset, rename the files (they are `immutable`).

## nginx

```nginx
gzip on; gzip_types text/css application/javascript application/json image/svg+xml; gzip_min_length 512;
# brotli_static on;  (ngx_brotli) or `brotli on; brotli_types ...;`
root /var/www/mplads/build;

location /static/ { add_header Cache-Control "public, max-age=31536000, immutable"; try_files $uri =404; }
location /fonts/  { add_header Cache-Control "public, max-age=31536000, immutable"; add_header Access-Control-Allow-Origin "*"; try_files $uri =404; }
location /api/    { proxy_pass http://backend:8000; }
location / {
  add_header Cache-Control "no-cache";
  try_files $uri /index.html;
}
```

## CDN (Cloudflare / CloudFront / Netlify / Vercel)

* Enable Brotli + HTTP/2 (or HTTP/3).
* Cache rule 1: path `/static/*` and `/fonts/*` -> Edge TTL 1 year, Browser TTL 1 year (immutable).
* Cache rule 2: `/index.html` and `/` -> Browser TTL 0 / revalidate; edge may cache with revalidation, but purge on deploy.
* SPA rewrite: any non-file path -> `/index.html` with status 200.
* Netlify `_headers`: `/static/*` and `/fonts/*` with `Cache-Control: public, max-age=31536000, immutable`; `/*` with `Cache-Control: no-cache`.
* Put the API on the same origin (`/api`) when possible: it avoids a CORS preflight on every request.

## Backend latency (not covered by the frontend measurements)

Frontend perf numbers in `PERF_RESULTS.md` were taken against the in-browser mock API (about 140 ms per call), so real
API latency, Clerk/CDN load time and database speed come on top. Keep `/auth/me` and `/dashboard/summary` fast (they gate the first screen),
and keep responses small (`gzip` on the API too).
