#!/bin/sh
# Health check for the home server, run every minute by legendin-watchdog.timer.
# After a power cut the services start on their own; this catches the rarer
# case where one comes up but hangs (or dies in a way Restart= misses).
# Restarts only after 3 failed checks in a row, so a slow start isn't punished.
PORT="${PORT:-3000}"
STATE=/run/legendin-watchdog.fails

ok_app()   { curl -fsS -m 10 -o /dev/null "http://127.0.0.1:$PORT/api/auth/config"; }
ok_nginx() { curl -sS -m 10 -o /dev/null "http://127.0.0.1/"; }

if ok_app && ok_nginx; then
  rm -f "$STATE"
  exit 0
fi

fails=$(( $(cat "$STATE" 2>/dev/null || echo 0) + 1 ))
echo "$fails" > "$STATE"
echo "legendin-watchdog: health check failed ($fails/3)"
[ "$fails" -lt 3 ] && exit 0

rm -f "$STATE"
if ! ok_app; then
  echo "legendin-watchdog: restarting legendin"
  systemctl restart legendin
fi
if ! ok_nginx; then
  echo "legendin-watchdog: restarting nginx"
  systemctl restart nginx
fi
