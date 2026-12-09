#!/bin/bash
# ═══════════════════════════════════════════════════════════════
# STANDARD.Rent — Embedded PostgreSQL bootstrap (idempotent)
# Ensures the team's PostgreSQL server (port 5432) is running
# before the Next.js dev server starts. Uses self-contained
# zonky binaries (no root/docker required).
# ═══════════════════════════════════════════════════════════════
PGBIN=/home/z/pg-zonky/bin
PGDATA=/home/z/pgdata
PGLOG=/home/z/pg.log

if [ ! -x "$PGBIN/pg_ctl" ]; then
  echo "[pg-up] PostgreSQL binaries missing — skipping (will fall back to DATABASE_URL as-is)"
  exit 0
fi

# Init cluster on first ever run
if [ ! -d "$PGDATA" ]; then
  echo "[pg-up] Initializing PostgreSQL cluster..."
  echo "password" > /tmp/pgpw
  "$PGBIN/initdb" -D "$PGDATA" -U user -A scram-sha-256 --pwfile=/tmp/pgpw -E UTF8 --no-locale > /dev/null 2>&1
fi

# Start server if not running
if ! "$PGBIN/pg_ctl" -D "$PGDATA" status > /dev/null 2>&1; then
  echo "[pg-up] Starting PostgreSQL on port 5432..."
  "$PGBIN/pg_ctl" -D "$PGDATA" -l "$PGLOG" -o "-p 5432 -c listen_addresses=127.0.0.1" start > /dev/null 2>&1
  for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
    "$PGBIN/pg_ctl" -D "$PGDATA" status > /dev/null 2>&1 && break
    sleep 0.5
  done
fi

if "$PGBIN/pg_ctl" -D "$PGDATA" status > /dev/null 2>&1; then
  echo "[pg-up] PostgreSQL is running ✓"
else
  echo "[pg-up] WARNING: PostgreSQL failed to start — see $PGLOG"
fi
exit 0
