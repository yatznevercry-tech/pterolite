#!/usr/bin/env bash
# Supervisor PteroLite: jalankan panel + jaga tunnel tetap hidup sampai ada .stop
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"

# Watchdog tunnel: hanya start kalau memang tidak ada proses tunnel sama sekali
# (menghindari URL berganti-ganti karena restart berulang).
( ./tunnel.sh start >/dev/null 2>&1
  while [ ! -f .stop ]; do
    sleep 300
    if ! pgrep -x cloudflared >/dev/null 2>&1 && ! pgrep -f '[l]ocalhost.run' >/dev/null 2>&1; then
      ./tunnel.sh start >/dev/null 2>&1
    fi
  done ) &
TUNNEL_WD=$!

while [ ! -f .stop ]; do
  node src/server.js
  sleep 2
done

kill "$TUNNEL_WD" 2>/dev/null
