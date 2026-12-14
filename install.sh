#!/usr/bin/env bash
# PteroLite Installer
# Pakai: bash <(curl -s https://raw.githubusercontent.com/yatznevercry-tech/pterolite/main/install.sh)
set -u

REPO_URL="https://github.com/yatznevercry-tech/pterolite.git"
DIR="${PTEROLITE_DIR:-/root/projects/pterolite}"
DEFAULT_USER="admin"
DEFAULT_PASS="pterolite"
YES="${PTEROLITE_YES:-0}"

c() { printf '\033[%sm%s\033[0m' "$1" "$2"; }
line() { printf '%s\n' '──────────────────────────────────────────────'; }

need_root() {
  [ "$(id -u)" = "0" ] || { echo "Jalankan sebagai root."; exit 1; }
}

ensure_repo() {
  if [ -f "$DIR/package.json" ]; then
    echo "Folder $DIR sudah ada, memakai yang ada."
  else
    mkdir -p "$(dirname "$DIR")"
    git clone --depth 1 "$REPO_URL" "$DIR" || { echo "Gagal clone repo."; exit 1; }
  fi
}

do_install() {
  need_root
  ensure_repo
  cd "$DIR" || exit 1
  echo "Memasang dependency..."
  npm install --no-audit --no-fund >/dev/null 2>&1 || { echo "npm install gagal."; exit 1; }

  node src/cli.js ensure-admin "$DEFAULT_PASS"

  [ -f .env ] || printf 'PANEL_PORT=%s\n' "${PANEL_PORT:-8080}" > .env
  ./run.sh stop >/dev/null 2>&1
  ./run.sh start
  sleep 2
  ./tunnel.sh start

  line
  echo "$(c '1;32' 'PteroLite siap!')"
  echo "  Folder    : $DIR"
  echo "  Panel     : http://127.0.0.1:$(grep -oE 'PANEL_PORT=[0-9]+' .env | cut -d= -f2)"
  echo "  Publik    : $(./tunnel.sh url 2>/dev/null || echo '(tunnel belum siap)')"
  echo "  Username  : $DEFAULT_USER"
  echo "  Password  : $DEFAULT_PASS"
  echo
  echo "  Ganti password kapan saja lewat menu installer ini (opsi 2)."
  line
}

do_passwd() {
  [ -f "$DIR/package.json" ] || { echo "PteroLite belum terpasang di $DIR."; return; }
  cd "$DIR" || return
  node src/cli.js passwd
}

do_start() {
  [ -f "$DIR/package.json" ] || { echo "Belum terpasang."; return; }
  cd "$DIR" && ./run.sh start
}

do_stop() {
  [ -f "$DIR/package.json" ] || { echo "Belum terpasang."; return; }
  cd "$DIR" && ./run.sh stop
}

do_status() {
  [ -f "$DIR/package.json" ] || { echo "Belum terpasang."; return; }
  cd "$DIR" && ./run.sh status
}

menu() {
  while true; do
    line
    echo " $(c '1;36' 'PteroLite Installer')  ($DIR)"
    line
    echo "  1) Install / Update"
    echo "  2) Ubah password admin"
    echo "  3) Start / Restart panel"
    echo "  4) Stop panel"
    echo "  5) Status"
    echo "  q) Keluar"
    line
    printf 'Pilih [1]: '
    if [ "$YES" = "1" ]; then echo "1 (mode non-interaktif)"; choice=1; else read -r choice; fi
    choice="${choice:-1}"
    case "$choice" in
      1) do_install; [ "$YES" = "1" ] && break ;;
      2) do_passwd ;;
      3) do_start ;;
      4) do_stop ;;
      5) do_status ;;
      q|Q) break ;;
      *) echo "Pilihan tidak dikenal." ;;
    esac
    [ "$YES" = "1" ] && break
  done
}

menu
