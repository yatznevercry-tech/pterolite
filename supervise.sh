#!/usr/bin/env bash
# Supervisor PteroLite: jalankan panel terus-menerus sampai ada .stop
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"
while [ ! -f .stop ]; do
  node src/server.js
  sleep 2
done
