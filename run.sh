#!/usr/bin/env bash
# Kelola panel PteroLite: start | stop | restart | status
set -u
DIR="$(cd "$(dirname "$0")" && pwd)"
PIDFILE="$DIR/supervisor.pid"
LOG="$DIR/panel.log"

# Muat konfigurasi tambahan bila ada
if [ -f "$DIR/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  . "$DIR/.env"
  set +a
fi

is_running() {
  [ -f "$PIDFILE" ] || return 1
  local pid; pid=$(cat "$PIDFILE" 2>/dev/null)
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null
}

case "${1:-}" in
  start)
    if is_running; then echo "Bot sudah berjalan (supervisor PID $(cat "$PIDFILE"))."; exit 0; fi
    rm -f "$DIR/.stop"
    setsid nohup "$DIR/supervise.sh" >>"$LOG" 2>&1 </dev/null &
    echo $! >"$PIDFILE"
    sleep 2
    if is_running; then echo "Bot dimulai (supervisor PID $!). Log: $LOG"; else echo "Gagal start, cek $LOG"; exit 1; fi
    ;;
  stop)
    touch "$DIR/.stop"
    if is_running; then
      kill "$(cat "$PIDFILE")" 2>/dev/null
      echo "Supervisor dihentikan."
    else
      echo "Supervisor tidak berjalan."
    fi
    self_tree=" $$ "
    p=$$
    while [ -n "$p" ] && [ "$p" != "0" ]; do
      self_tree="$self_tree $p "
      p=$(awk '{print $4}' "/proc/$p/stat" 2>/dev/null)
    done
    for pid in $(ps -eo pid=); do
      case " $self_tree " in *" $pid "*) continue ;; esac
      [ "$(readlink "/proc/$pid/cwd" 2>/dev/null)" = "$DIR" ] || continue
      # jangan sentuh proses tunnel (ssh)
      case "$(tr '\0' ' ' <"/proc/$pid/cmdline" 2>/dev/null)" in *ssh*) continue ;; esac
      kill "$pid" 2>/dev/null
    done
    rm -f "$PIDFILE"
    ;;
  restart) "$0" stop; sleep 2; "$0" start ;;
  status)
    if is_running; then
      echo "Bot BERJALAN (supervisor PID $(cat "$PIDFILE"))."
      tail -n 5 "$LOG" 2>/dev/null
    else
      echo "Bot tidak berjalan."; exit 1
    fi
    ;;
  *) echo "Pemakaian: $0 start|stop|restart|status"; exit 1 ;;
esac
