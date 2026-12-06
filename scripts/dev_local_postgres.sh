#!/bin/sh
# Dev-only: (re)starts a local PostgreSQL for the preview pod. Production must use an external DATABASE_URL.
set -e
# Requires MPLADS_DEV_DB_PASSWORD in the environment (see backend/.env; never committed).
: "${MPLADS_DEV_DB_PASSWORD:?set MPLADS_DEV_DB_PASSWORD}"
PGBIN=/usr/lib/postgresql/15/bin
if [ ! -x "$PGBIN/pg_ctl" ]; then
  apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq postgresql >/dev/null
  service postgresql stop >/dev/null 2>&1 || true
fi
chmod o+x /root
mkdir -p /root/pgdata && chown postgres:postgres /root/pgdata && chmod 700 /root/pgdata
if [ ! -f /root/pgdata/PG_VERSION ]; then
  su postgres -c "$PGBIN/initdb -D /root/pgdata -U postgres >/dev/null"
fi
su postgres -c "$PGBIN/pg_ctl -D /root/pgdata -l /root/pgdata/server.log -o '-k /tmp -p 5432' status >/dev/null" || \
  su postgres -c "$PGBIN/pg_ctl -D /root/pgdata -l /root/pgdata/server.log -o '-k /tmp -p 5432' start -w >/dev/null"
su postgres -c "psql -h /tmp -tc \"SELECT 1 FROM pg_roles WHERE rolname='mplads'\"" | grep -q 1 || \
  su postgres -c "psql -h /tmp -c \"CREATE USER mplads WITH PASSWORD '$MPLADS_DEV_DB_PASSWORD' CREATEDB;\""
for db in mplads_dev mplads_test; do
  su postgres -c "psql -h /tmp -tc \"SELECT 1 FROM pg_database WHERE datname='$db'\"" | grep -q 1 || \
    su postgres -c "createdb -h /tmp -O mplads $db"
done
echo "local postgres ready"
