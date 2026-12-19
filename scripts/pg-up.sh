#!/bin/bash
# ═══════════════════════════════════════════════════════════════
# STANDARD — Embedded PostgreSQL bootstrap (idempotent)
# Ensures the team's PostgreSQL server (port 5432) is running
# before the Next.js dev server starts. Uses self-contained
# zonky binaries (no root/docker required).
# ═══════════════════════════════════════════════════════════════
PGBIN=/home/z/pg-zonky/bin
PGDATA=/home/z/pgdata
PGLOG=/home/z/pg.log

# ═══════════════════════════════════════════════════════════════
# SELF-HEAL (sandbox-reset recovery — idempotent, runs every dev boot)
# Root cause: container reboots wipe untracked files (.env secrets,
# seeded SQLite data). This script is git-tracked and chained into
# `bun run dev` on every start, so it is the durable recovery hook.
#   1) restores .env / NEXTAUTH_SECRET (dev-only value — production
#      must inject its own secret; startup-checks enforce it there)
#   2) reseeds the demo database when the users table is empty
# ═══════════════════════════════════════════════════════════════
PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
DEV_SECRET="std_dev_5f3a9c17e2b48d60a1f7c2e5b9d4a8e3f6c1b70d29e4a5f8c3d6e9b2a4f7c1e8"

# -- 1) .env restore -------------------------------------------------
if [ ! -f "$PROJECT_DIR/.env" ]; then
  echo "[self-heal] .env missing — recreating with DATABASE_URL"
  printf 'DATABASE_URL=file:%s/db/custom.db\n' "$PROJECT_DIR" > "$PROJECT_DIR/.env"
fi
if ! grep -qE '^NEXTAUTH_SECRET=.+' "$PROJECT_DIR/.env" 2>/dev/null; then
  echo "[self-heal] Restoring dev NEXTAUTH_SECRET into .env"
  printf 'NEXTAUTH_SECRET=%s\n' "$DEV_SECRET" >> "$PROJECT_DIR/.env"
fi

# -- 2) DB reseed when empty (guarded by a lock to avoid races) ------
if mkdir /tmp/standard-selfheal.lock 2>/dev/null; then
  HEAL_LOCK="/tmp/standard-selfheal.lock"
  trap 'rmdir "$HEAL_LOCK" 2>/dev/null' EXIT
  if [ -f "$PROJECT_DIR/db/custom.db" ] && command -v bun >/dev/null 2>&1; then
    USER_COUNT="$(cd "$PROJECT_DIR" && NODE_ENV=development bun -e "
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
p.user.count().then(c => { console.log(c); return p.\$disconnect(); }).catch(() => { console.log('ERR'); });
" 2>/dev/null || echo ERR)"
    if [ "$USER_COUNT" = "0" ]; then
      echo "[self-heal] Database is empty — reseeding demo data"
      (cd "$PROJECT_DIR" && NODE_ENV=development bun prisma/seed.ts > /tmp/standard-selfheal-seed.log 2>&1)
      echo "[self-heal] Reseed done — see /tmp/standard-selfheal-seed.log"
    elif [ "$USER_COUNT" = "ERR" ]; then
      echo "[self-heal] WARNING: could not read user count (prisma client not generated?)"
    fi
  fi
fi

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
