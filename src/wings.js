// ── Wings-lite: manajer proses server tanpa Docker ─────────
const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');
const path = require('node:path');
const fs = require('node:fs');
const config = require('./config');

const events = new EventEmitter();
const running = new Map(); // serverId -> record
const MAX_LOG_LINES = 400;

const stamp = () => new Date().toLocaleTimeString('id-ID');

function pushLog(id, rec, line) {
  const entry = `[${stamp()}] ${line}`;
  rec.logs.push(entry);
  if (rec.logs.length > MAX_LOG_LINES) rec.logs.shift();
  events.emit('log', { id, line: entry });
}

function rssOf(pid) {
  try {
    const m = fs.readFileSync(`/proc/${pid}/status`, 'utf8').match(/VmRSS:\s+(\d+) kB/);
    return m ? Number(m[1]) * 1024 : 0;
  } catch {
    return 0;
  }
}

function cpuOf(pid, rec) {
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    const rest = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    const ticks = Number(rest[11]) + Number(rest[12]); // utime + stime
    const now = Date.now();
    let pct = 0;
    if (rec.cpuLast) {
      const dt = (now - rec.cpuLast.at) / 1000;
      if (dt > 0) pct = Math.max(0, ((ticks - rec.cpuLast.ticks) / 100 / dt) * 100);
    }
    rec.cpuLast = { ticks, at: now };
    return pct;
  } catch {
    return 0;
  }
}

function start(id, dir, port, memoryMb, opts = {}) {
  const prev = running.get(id);
  if (prev && !prev.exited) return { error: 'Server sudah berjalan' };

  if (!fs.existsSync(dir)) return { error: 'Folder server tidak ada' };

  const restarts = opts.restarts || 0;
  const maxRestarts = opts.maxRestarts ?? 5;
  const autoRestart = opts.autoRestart !== false;

  // Limit tanpa cgroup: heap V8 dibatasi + nice untuk prioritas CPU.
  // Isolasi yang tersedia tanpa namespace:
  //  - filesystem : folder kerja sendiri per server
  //  - resource   : heap V8 + nice
  //  - proses     : process group sendiri (bisa dimatikan sekaligus)
  //  - environment: allowlist (key/token sandbox tidak bocor ke server)
  const envAllow = ['PATH', 'HOME', 'USER', 'LANG', 'TZ', 'NODE_ENV', 'SHELL', 'TERM'];
  const env = {};
  for (const k of envAllow) if (process.env[k] !== undefined) env[k] = process.env[k];
  env.PORT = String(port);
  env.MEMORY_MB = String(memoryMb);

  const proc = spawn(
    'nice',
    ['-n', '10', process.execPath, `--max-old-space-size=${Math.max(64, memoryMb)}`, 'index.js'],
    { cwd: dir, env, detached: true, stdio: ['pipe', 'pipe', 'pipe'] }
  );

  const rec = {
    proc,
    logs: prev?.logs || [],
    pid: proc.pid,
    startedAt: Date.now(),
    exited: false,
    manualStop: false,
    restarts,
    maxRestarts,
    autoRestart,
    template: path.basename(dir),
    dir,
    port,
    memoryMb,
    exitCode: null,
  };
  running.set(id, rec);
  pushLog(
    id,
    rec,
    `Server dimulai (PID ${proc.pid}, folder ${path.basename(dir)}, port ${port}, RAM ${memoryMb} MB, restart ${restarts}/${maxRestarts})`
  );

  const onData = (buf, tag = '') => {
    for (const line of String(buf).split('\n')) if (line.trim()) pushLog(id, rec, tag + line);
  };
  proc.stdout.on('data', (d) => onData(d));
  proc.stderr.on('data', (d) => onData(d, 'ERR '));

  proc.on('error', (e) => pushLog(id, rec, 'Gagal spawn: ' + e.message));

  proc.on('exit', (code, signal) => {
    rec.exited = true;
    rec.exitCode = code;
    pushLog(id, rec, `Proses berhenti (code=${code}, signal=${signal || '-'})`);
    events.emit('exit', { id, code });
    if (!rec.manualStop && rec.autoRestart && rec.restarts < rec.maxRestarts) {
      pushLog(id, rec, `Auto-restart ${rec.restarts + 1}/${rec.maxRestarts} dalam 3 detik...`);
      setTimeout(() => {
        if (running.get(id) === rec) {
          start(id, rec.dir, rec.port, rec.memoryMb, {
            restarts: rec.restarts + 1,
            maxRestarts: rec.maxRestarts,
            autoRestart: true,
          });
        }
      }, 3000);
    }
  });

  return { ok: true, pid: proc.pid };
}

function killTree(rec, signal) {
  try {
    process.kill(-rec.pid, signal); // seluruh process group
  } catch {
    try {
      rec.proc.kill(signal);
    } catch {
      /* sudah mati */
    }
  }
}

function stop(id) {
  const rec = running.get(id);
  if (!rec || rec.exited) return { error: 'Server tidak berjalan' };
  rec.manualStop = true;
  pushLog(id, rec, 'Stop diminta (SIGTERM)...');
  killTree(rec, 'SIGTERM');
  setTimeout(() => {
    if (!rec.exited) {
      pushLog(id, rec, 'Tidak berhenti, SIGKILL...');
      killTree(rec, 'SIGKILL');
    }
  }, 5000);
  return { ok: true };
}

function input(id, data) {
  const rec = running.get(id);
  if (!rec || rec.exited) return { error: 'Server tidak berjalan' };
  try {
    rec.proc.stdin.write(String(data) + '\n');
    pushLog(id, rec, `> ${data}`);
    return { ok: true };
  } catch (e) {
    return { error: e.message };
  }
}

function status(id) {
  const rec = running.get(id);
  if (!rec) return { running: false };
  return {
    running: !rec.exited,
    pid: rec.pid,
    uptime: rec.exited ? 0 : Math.floor((Date.now() - rec.startedAt) / 1000),
    rss: rec.exited ? 0 : rssOf(rec.pid),
    cpu: rec.exited ? 0 : cpuOf(rec.pid, rec),
    restarts: rec.restarts,
  };
}

const logs = (id) => running.get(id)?.logs || [];

function stopAll() {
  for (const [id, rec] of running) if (!rec.exited) stop(id);
}

module.exports = { start, stop, input, status, logs, events, stopAll };
