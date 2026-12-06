# Test credentials (preview / Clerk development instance only)

Sign-in is Emergent-managed Clerk (Google only in the UI). Test users below are created via the Clerk Backend API
by `python /app/scripts/dev_test_users.py [--tickets]`, which also assigns their app role in PostgreSQL and writes
session tokens (and sign-in tickets with --tickets) to `/tmp/dev_tokens.json`.

Use tokens as `Authorization: Bearer <token>`; for the UI open `<preview>/sign-in?__clerk_ticket=<ticket>`.

| Email | App role | Scope |
|---|---|---|
| admin+clerk_test@example.com | PLATFORM_ADMIN | — |
| auditor.panchganga+clerk_test@example.com | DISTRICT_AUDITOR | Panchgangapur District |
| authority.panchganga+clerk_test@example.com | DISTRICT_AUTHORITY | Maharashtra (Panchgangapur + Godavarwadi) |
| auditor.malnad+clerk_test@example.com | DISTRICT_AUDITOR | Malnadpur District |
| ia.panchganga1+clerk_test@example.com | IMPLEMENTING_AGENCY | SYN-IA-001 Panchgangapur Zilla Parishad Public Works Division |
| ia.panchganga2+clerk_test@example.com | IMPLEMENTING_AGENCY | SYN-IA-002 Panchgangapur Municipal Corporation Engineering Cell |
| mp.panchganga+clerk_test@example.com | MP_OFFICE | Panchgangapur Lok Sabha Constituency (Synthetic) (→ Panchgangapur District) |
| pending+clerk_test@example.com | none (awaiting access) | — |

Password for all test users (not usable in UI, Google-only): read from DEV_TEST_USER_PASSWORD in backend/.env (never committed).

Bootstrap admin: set ADMIN_EMAIL in backend/.env to the real admin's Google address (not committed) (becomes PLATFORM_ADMIN on first verified Google sign-in).

Local dev DB (preview pod only): connection string is `<local-dev-db-url>`, set as DATABASE_URL in backend/.env (never committed); database `mplads_dev`. (start with `sh /app/scripts/dev_local_postgres.sh`).
