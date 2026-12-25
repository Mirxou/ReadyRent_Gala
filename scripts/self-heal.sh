#!/bin/bash
# ═══════════════════════════════════════════════════════════════
# STANDARD — self-heal (idempotent — يعمل في كل إقلاع تطوير)
# استرداد الصندوق: يستعيد .env والأسرار التطويرية ويعيد بذر القاعدة
# الفارغة. مزود القاعدة حالياً SQLite حصراً (DATABASE_URL=file:) —
# قسم إقلاع PostgreSQL حُذف حتى يعود المزود فعلاً؛ عند عودته يُعيد
# القسم القديم من تاريخ git (scripts/pg-up.sh) وتُحاط ensureSqliteHardening
# ببوابة datasource provider لئلا يخطئ الإقلاع.
# ═══════════════════════════════════════════════════════════════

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
