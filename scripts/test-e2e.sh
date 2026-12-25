#!/bin/bash
# ═══════════════════════════════════════════════════════════════
# STANDARD — test-e2e bootstrap (works from a cold checkout)
# يوفر ما كان يتطلبه `bun test tests/` يدوياً: بيئة + قاعدة مبذورة +
# خادم حي. مرآة لوظيفة CI لكن SQLite (لا pg — مُلغى بموجة W38):
#   1) self-heal (بيئة .env + بذر القاعدة الفارغة — idempotent)
#   2) prisma db push (مخطط محدّث)
#   3) إقلاع خادم التطوير إن لم يكن حياً، وانتظار /api/health
#   4) bun test tests/
# الخادم الذي يُشغّله هذا السكربت يُوقف عند الخروج؛ خادم مشغّل مسبقاً
# يبقى يعمل كما هو.
# ═══════════════════════════════════════════════════════════════
set -u
PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$PROJECT_DIR"
BASE_URL="${TEST_BASE_URL:-http://127.0.0.1:3000}"

# 1) البيئة والبذر — نفس مسار الإقلاع التطويري
bash scripts/self-heal.sh

# 2) المخطط
NODE_ENV=development bunx prisma db push --skip-generate >/dev/null 2>&1 || {
  echo "[test-e2e] prisma db push فشل — أوقف التشغيل"; exit 1; }

# 3) خادم حي؟
probe() { curl -s -o /dev/null -m 2 -w "%{http_code}" "$BASE_URL/api/health" 2>/dev/null; }
if [ "$(probe)" = "200" ]; then
  STARTED_BY_US=0
  echo "[test-e2e] الخادم حي مسبقاً على $BASE_URL"
else
  STARTED_BY_US=1
  echo "[test-e2e] إقلاع الخادم..."
  NODE_ENV=development bun run dev >/tmp/standard-test-dev.log 2>&1 &
  DEV_PID=$!
  for i in $(seq 1 60); do
    [ "$(probe)" = "200" ] && break
    sleep 1
  done
  if [ "$(probe)" != "200" ]; then
    echo "[test-e2e] الخادم لم يستجب خلال 60ث — السجل: /tmp/standard-test-dev.log"
    kill "$DEV_PID" 2>/dev/null
    exit 1
  fi
  echo "[test-e2e] الخادم حي (pid $DEV_PID)"
fi

# 4) الاختبارات
trap '[ "$STARTED_BY_US" = "1" ] && kill "${DEV_PID:-}" 2>/dev/null' EXIT
NODE_ENV=development bun test tests/
