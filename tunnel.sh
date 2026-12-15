#!/usr/bin/env bash
# Tunnel otomatis untuk panel (tanpa port masuk / port forwarding).
# Pakai: ./tunnel.sh start | stop | restart | status | url
set -u
DIR="$(cd "$(dirname "$0")" && pwd)"
PIDFILE="$DIR/.tunnel.pid"
LOG="$DIR/tunnel.log"

panel_port() {
  if [ -f "$DIR/.env" ]; then
    # shellcheck disable=SC1091
    . "$DIR/.env" >/dev/null 2>&1
  fi
  echo "${PANEL_PORT:-8080}"
}

get_url() {
  grep -aoE 'https://[a-z0-9-]+\.(trycloudflare\.com|app\.lhr\.life|lhr\.life)' "$LOG" 2>/dev/null | tail -1
}

is_running() {
  [ -f "$PIDFILE" ] || return 1
  local pid; pid=$(cat "$PIDFILE" 2>/dev/null)
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null
}

start() {
  if is_running; then
    echo "Tunnel sudah berjalan: $(get_url || true)"
    return 0
  fi
  : >"$LOG"
  if command -v cloudflared >/dev/null 2>&1; then
    # Pilihan utama: Cloudflare quick tunnel (lebih stabil)
    setsid nohup cloudflared tunnel --url "http://127.0.0.1:$(panel_port)" >>"$LOG" 2>&1 </dev/null &
  else
    # Fallback: SSH tunnel lokal tanpa akun
    setsid nohup ssh \
      -o StrictHostKeyChecking=no \
      -o UserKnownHostsFile=/dev/null \
      -o ServerAliveInterval=30 \
      -o ExitOnForwardFailure=yes \
      -R 80:localhost:"$(panel_port)" \
      nokey@localhost.run >>"$LOG" 2>&1 </dev/null &
  fi
  echo $! >"$PIDFILE"

  local url=""
  for _ in $(seq 1 25); do
    sleep 1
    url=$(get_url || true)
    [ -n "$url" ] && break
  done

  # Cloudflare bisa menolak (429) dari IP bersama -> fallback ke localhost.run
  if [ -z "$url" ] && command -v cloudflared >/dev/null 2>&1; then
    echo "Cloudflare tidak memberi URL, beralih ke localhost.run..."
    kill "$(cat "$PIDFILE" 2>/dev/null)" 2>/dev/null
    : >"$LOG"
    setsid nohup ssh \
      -o StrictHostKeyChecking=no \
      -o UserKnownHostsFile=/dev/null \
      -o ServerAliveInterval=30 \
      -o ExitOnForwardFailure=yes \
      -R 80:localhost:"$(panel_port)" \
      nokey@localhost.run >>"$LOG" 2>&1 </dev/null &
    echo $! >"$PIDFILE"
    for _ in $(seq 1 25); do
      sleep 1
      url=$(get_url || true)
      [ -n "$url" ] && break
    done
  fi

  if [ -n "$url" ]; then
    echo "Tunnel aktif: $url"
  else
    echo "Tunnel belum mendapat URL, cek $LOG"
  fi
}

stop() {
  if is_running; then
    kill "$(cat "$PIDFILE")" 2>/dev/null
    echo "Tunnel dihentikan."
  else
    echo "Tunnel tidak berjalan."
  fi
  rm -f "$PIDFILE"
}

case "${1:-start}" in
  start) start ;;
  stop) stop ;;
  restart) stop; sleep 1; start ;;
  url) get_url || true ;;
  status)
    if is_running; then
      echo "Tunnel BERJALAN: $(get_url || echo '(URL belum ada)')"
    else
      echo "Tunnel tidak berjalan."; exit 1
    fi
    ;;
  *) echo "Pemakaian: $0 start|stop|restart|status|url"; exit 1 ;;
esac
