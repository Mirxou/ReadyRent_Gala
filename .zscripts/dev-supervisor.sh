#!/bin/bash

# ═══════════════════════════════════════════════════════════════
# STANDARD.Rent — Dev Server Supervisor (v2, memory-adaptive)
# ═══════════════════════════════════════════════════════════════
# Problem (measured 2026-12-03): Turbopack dev memory grows toward
# ~2.5GB RSS while compiling this app's ~70 routes; the 4GB sandbox
# kernel then OOM-kills next-server mid-browsing — the user-visible
# "التطبيق يموت سريعا" / "لقد توقف السيرفر" failure. Without
# supervision the dev server stays dead until the next container boot.
#
# This supervisor:
#   1. Restarts `bun run dev` within 5s whenever it dies (any cause).
#   2. Recycles it PREEMPTIVELY — before the kernel OOM killer fires —
#      based on actual memory pressure, so caddy / notifications /
#      the notifications mini-service are never the OOM victim.
#      Triggers (5s polling):
#        - any next-server process RSS  > DEV_RSS_LIMIT_MB (2600)
#        - system MemAvailable          < DEV_MEMAVAIL_MB   (700)
#      MemAvailable adapts automatically: when an in-sandbox browser
#      is running (agent testing) the recycle happens at lower RSS;
#      in real user sessions (no local chrome) it happens later.
# ═══════════════════════════════════════════════════════════════

cd /home/z/my-project
LOG=/home/z/my-project/dev.log
DEV_RSS_LIMIT_MB=${DEV_RSS_LIMIT_MB:-2600}
DEV_MEMAVAIL_MB=${DEV_MEMAVAIL_MB:-700}

max_next_rss_kb() {
  local best=0 pid rss
  for pid in $(pgrep -f "next-server" 2>/dev/null); do
    [ -r "/proc/$pid/status" ] || continue
    rss=$(awk '/^VmRSS/ {print $2}' "/proc/$pid/status" 2>/dev/null || echo 0)
    [ "${rss:-0}" -gt "$best" ] && best=$rss
  done
  echo "$best"
}

mem_available_kb() {
  awk '/^MemAvailable/ {print $2}' /proc/meminfo 2>/dev/null || echo 999999999
}

while true; do
  echo "=== [SUPERVISOR] dev server starting at $(date) (rss_limit=${DEV_RSS_LIMIT_MB}MB, memavail_limit=${DEV_MEMAVAIL_MB}MB) ===" >> "$LOG"
  bun run dev >> "$LOG" 2>&1 &
  CHILD=$!

  # Watch the child while it lives; recycle on memory-pressure breach.
  while kill -0 "$CHILD" 2>/dev/null; do
    RSS_KB=$(max_next_rss_kb)
    AVAIL_KB=$(mem_available_kb)
    if [ "${RSS_KB:-0}" -gt $((DEV_RSS_LIMIT_MB * 1024)) ]; then
      echo "=== [SUPERVISOR] next-server RSS ${RSS_KB}KB > ${DEV_RSS_LIMIT_MB}MB — recycling at $(date) ===" >> "$LOG"
      break
    fi
    if [ "${AVAIL_KB:-999999999}" -lt $((DEV_MEMAVAIL_MB * 1024)) ]; then
      echo "=== [SUPERVISOR] MemAvailable ${AVAIL_KB}KB < ${DEV_MEMAVAIL_MB}MB (next-server RSS ${RSS_KB}KB) — recycling at $(date) ===" >> "$LOG"
      break
    fi
    sleep 5
  done

  kill "$CHILD" 2>/dev/null
  pkill -f "next dev" 2>/dev/null
  pkill -f "next-server" 2>/dev/null
  wait "$CHILD" 2>/dev/null
  echo "=== [SUPERVISOR] dev server died/recycled — restarting in 5s ===" >> "$LOG"
  sleep 5
done
