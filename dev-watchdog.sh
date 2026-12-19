#!/bin/bash
# ═══════════════════════════════════════════════════════════════════
# STANDARD.Rent — Dev Server Watchdog
# Problem it solves: Next.js dev server sometimes HANGS (process alive,
# port open, but requests time out). Restart-on-death scripts don't
# help because the process never actually exits.
#
# This watchdog health-checks /api/health every 60s. After 2
# consecutive failed checks it kills ONLY the Next.js processes and
# restarts `bun run dev` — the notifications mini-service (bun --hot,
# port 3004) is never touched.
# ═══════════════════════════════════════════════════════════════════

cd /home/z/my-project
LOG=/home/z/my-project/watchdog.log
FAILS=0

echo "[$(date '+%Y-%m-%d %H:%M:%S')] Watchdog started (60s interval, restart after 2 fails)" >> "$LOG"

while true; do
  CODE=$(curl -s -o /dev/null -m 10 -w "%{http_code}" http://localhost:3000/api/health 2>/dev/null)

  if [ "$CODE" = "200" ]; then
    FAILS=0
  else
    FAILS=$((FAILS + 1))
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] Health check failed (code='$CODE', streak=$FAILS)" >> "$LOG"

    if [ "$FAILS" -ge 2 ]; then
      echo "[$(date '+%Y-%m-%d %H:%M:%S')] Server unresponsive — killing Next.js processes and restarting" >> "$LOG"

      # Kill the Next.js dev server tree ONLY (never 'bun --hot' notifications service)
      pkill -f "node .*next dev" 2>/dev/null
      pkill -f "next-server" 2>/dev/null
      pkill -f "next dev -p 3000" 2>/dev/null
      sleep 3

      # Restart the dev server in the background, appended to dev.log
      nohup bun run dev >> /home/z/my-project/dev.log 2>&1 &
      echo "[$(date '+%Y-%m-%d %H:%M:%S')] Restart issued (bun run dev)" >> "$LOG"

      FAILS=0
      sleep 45   # give it time to boot before the next check
    fi
  fi

  sleep 60
done
