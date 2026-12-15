#!/usr/bin/env bash
# Supervisor PteroLite: jalankan panel + jaga tunnel tetap hidup sampai ada .stop
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"

# Watchdog tunnel: URL bisa berganti, dashboard menampilkan yang terbaru
( while [ ! -f .stop ]; do
    ./tunnel.sh start >/dev/null 2>&1
    sleep 60
  done ) &
TUNNEL_WD=$!

while [ ! -f .stop ]; do
  node src/server.js
  sleep 2
done

kill "$TUNNEL_WD" 2>/dev/null
