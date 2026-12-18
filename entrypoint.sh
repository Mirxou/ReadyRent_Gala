#!/bin/sh
# ═══════════════════════════════════════════════════════════════
# STANDARD — container entrypoint (P0-3)
# 1. Bootstrap the SQLite schema with `prisma db push` (idempotent:
#    already-in-sync is a no-op, so it is safe on every boot).
#    Without this the first boot on an empty volume served
#    "table does not exist" on every query.
# 2. Optionally create the first admin from env (BOOTSTRAP_ADMIN_*)
#    — the shipped test DB with known demo credentials is gone;
#    the ONLY way to get an admin is a deliberate env-provided one.
# 3. exec the Next.js standalone server.
# ═══════════════════════════════════════════════════════════════
set -e

# DATABASE_URL=file:/app/data/custom.db → ensure the directory exists
DB_PATH="${DATABASE_URL#file:}"
DB_DIR=$(dirname "$DB_PATH")
if [ -n "$DB_DIR" ]; then
  mkdir -p "$DB_DIR"
fi

echo "[entrypoint] Applying Prisma schema (db push, idempotent)..."
node node_modules/prisma/build/index.js db push --skip-generate

echo "[entrypoint] Optional admin bootstrap..."
node bootstrap-admin.mjs || echo "[entrypoint] admin bootstrap skipped/failed (non-fatal)"

exec node server.js
