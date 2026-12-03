#!/usr/bin/env bash
# Starts a private Postgres for local testing in ./.localdb (port 54329). Usage: local-db.sh [start|stop]
set -euo pipefail
cd "$(dirname "$0")/.."
PORT=54329
DATA="$PWD/.localdb"
export LC_ALL=C

BIN="${PGBIN:-}"
if [ -z "$BIN" ]; then
  if command -v pg_ctl >/dev/null; then BIN="$(dirname "$(command -v pg_ctl)")"
  else BIN="$(ls -d /opt/homebrew/opt/postgresql*/bin /usr/local/opt/postgresql*/bin /usr/lib/postgresql/*/bin 2>/dev/null | tail -1 || true)"; fi
fi
if [ -z "$BIN" ] || [ ! -x "$BIN/pg_ctl" ]; then
  echo "PostgreSQL is not installed. Install it (macOS: brew install postgresql) or set DATABASE_URL to another database." >&2
  exit 1
fi

if [ "${1:-start}" = "stop" ]; then "$BIN/pg_ctl" -D "$DATA" stop; exit 0; fi
[ -f "$DATA/PG_VERSION" ] || "$BIN/initdb" -D "$DATA" -U postgres -A trust -E UTF8 --locale=C >/dev/null
if ! "$BIN/pg_ctl" -D "$DATA" status >/dev/null 2>&1; then
  if "$BIN/pg_isready" -h 127.0.0.1 -p $PORT >/dev/null 2>&1; then
    echo "Another database is already using port $PORT. Stop it first." >&2; exit 1
  fi
  "$BIN/pg_ctl" -D "$DATA" -o "-p $PORT -k /tmp -c listen_addresses=127.0.0.1" -l "$DATA/server.log" -w start >/dev/null
fi
for db in hoa_demo hoa_test hoa_real hoa_dummy; do
  "$BIN/psql" -h 127.0.0.1 -p $PORT -U postgres -d postgres -tAc "select 1 from pg_database where datname='$db'" | grep -q 1 ||
    "$BIN/createdb" -h 127.0.0.1 -p $PORT -U postgres "$db"
done
echo "Local Postgres is running on 127.0.0.1:$PORT (databases: hoa_demo, hoa_test, hoa_real, hoa_dummy)."
