# PteroLite

Panel manajemen server ala Pterodactyl, dirancang untuk jalan **tanpa Docker & systemd** (sandbox/VPS minimal).

## Stack

- Node.js + Express + SQLite bawaan (`node:sqlite`)
- Wings-lite: manajer proses berbasis `child_process` (bukan Docker)
- UI server-rendered (tanpa framework), Bahasa Indonesia, dark mode

## Jalankan

```bash
cd /root/projects/pterolite
npm install
./run.sh start      # supervisor 24 jam (auto-restart)
./run.sh status
```

Panel: `http://127.0.0.1:8080`

Akun admin dibuat otomatis saat pertama kali jalan; **password dicetak di `panel.log`**
(atau set `ADMIN_PASSWORD` sebelum pertama kali jalan). Username: `admin`.

## Instalasi cepat (satu baris)

```bash
bash <(curl -s https://raw.githubusercontent.com/yatznevercry-tech/pterolite/main/install.sh)
```

Installer interaktif: install/update, ubah password admin, start/stop/status panel.
Default login: `admin` / `pterolite` (ganti lewat opsi 2 di installer).

## Akses dari luar (tunnel otomatis)

Sandbox tidak punya port masuk, jadi panel diakses lewat tunnel keluar:

```bash
./tunnel.sh start     # URL muncul di dashboard & tunnel.log
./tunnel.sh status
./tunnel.sh stop
```

Installer menjalankan tunnel otomatis. URL berganti setiap tunnel direstart.

## Struktur

```
src/server.js      API + halaman panel
src/views.js       UI (login & dashboard)
src/wings.js       wings-lite: start/stop/status/log proses server
src/auth.js        login, hash scrypt, sesi
src/db.js          skema SQLite (users, servers, audit)
src/templates/     template server (hello = web demo)
```

## Status milestone

- [x] M1: panel, database, login, dashboard, wings-lite dasar (start/stop/log), tunnel
- [x] M2: limit resource (heap V8 + nice; cgroup tidak tersedia di sandbox), auto-restart server, console WebSocket + input perintah
- [x] M3: statistik per server (RAM/CPU), file manager per server (folder terisolasi, anti path-traversal)
- [x] M4: backup lokal + upload GitHub, jadwal otomatis (backup/restart/start/stop), notifikasi webhook/Telegram
- [ ] M5: template bot WA/TG, kuota disk per server, polish
  - [x] template `minecraft` (Java server via Mojang, console ke stdin, stop via perintah stop)
  - [x] template `bedrock` (Bedrock Dedicated Server resmi Mojang)
  - [x] template `node-bot` & `python-bot` (npm install / pip install otomatis, console ke stdin)
  - [x] pemantauan proses eksternal (cwd: atau potongan command line) di dashboard
  - [x] dukungan egg Pterodactyl (PTDL v1/v2): startup, variabel, stop command, install script

## Isolasi per server (tanpa Docker/namespace)

Di sandbox ini isolasi container tidak mungkin: Docker/Podman tidak ada,
`unshare`/`chroot`/`bwrap` ditolak (Operation not permitted), cgroup read-only,
dan proot bersarang gagal. Yang dipakai PteroLite adalah isolasi berlapis:

| Lapisan | Mekanisme |
|---|---|
| Filesystem | folder kerja sendiri per server (`data/servers/<id>`) + validasi path |
| Environment | allowlist env (key/token sandbox tidak bocor ke server) |
| Memori | limit heap V8 (`--max-old-space-size`) |
| CPU | `nice` (prioritas diturunkan) |
| Proses | process group sendiri; stop = SIGTERM/SIGKILL seluruh grup |
| Port | alokasi unik per server |

## Batasan sandbox

- Tanpa Docker/cgroup bertulis: limit hanya via heap V8 + `nice`
- Kapasitas: 4 GiB RAM, 1,25 CPU, 15 GiB disk
- Panel hanya bisa diakses lewat tunnel
