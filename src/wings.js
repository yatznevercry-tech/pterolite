// ── Wings-lite: manajer proses server tanpa Docker ─────────
const { spawn } = require('node:child_process');
const path = require('node:path');
const config = require('./config');

const running = new Map(); // serverId -> record
const MAX_LOG_LINES = 300;

function stamp() {
  return new Date().toLocaleTimeString('id-ID');
}

function pushLog(rec, line) {
  rec.logs.push(`[${stamp()}] ${line}`);
  if (rec.logs.length > MAX_LOG_LINES) rec.logs.shift();
}

function start(id, template, port, memoryMb) {
  if (running.has(id) && !running.get(id).exited) {
    return { error: 'Server sudah berjalan' };
  }
  const dir = path.join(config.TEMPLATE_DIR, template);
  const proc = spawn(process.execPath, ['index.js'], {
    cwd: dir,
    env: { ...process.env, PORT: String(port), MEMORY_MB: String(memoryMb) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const rec = { proc, logs: [], pid: proc.pid, startedAt: Date.now(), exited: false };
  running.set(id, rec);
  pushLog(rec, `Server dimulai (PID ${proc.pid}, template ${template}, port ${port})`);

  const onData = (buf, tag = '') => {
    for (const line of String(buf).split('\n')) {
      if (line.trim()) pushLog(rec, tag + line);
    }
  };
  proc.stdout.on('data', (d) => onData(d));
  proc.stderr.on('data', (d) => onData(d, 'ERR '));
  proc.on('exit', (code, signal) => {
    rec.exited = true;
    pushLog(rec, `Proses berhenti (code=${code}, signal=${signal || '-'})`);
    setTimeout(() => {
      if (running.get(id) === rec) running.delete(id);
    }, 60_000);
  });

  return { ok: true, pid: proc.pid };
}

function stop(id) {
  const rec = running.get(id);
  if (!rec || rec.exited) return { error: 'Server tidak berjalan' };
  pushLog(rec, 'Stop diminta (SIGTERM)...');
  rec.proc.kill('SIGTERM');
  setTimeout(() => {
    if (!rec.exited) {
      pushLog(rec, 'Tidak berhenti, SIGKILL...');
      rec.proc.kill('SIGKILL');
    }
  }, 5000);
  return { ok: true };
}

function status(id) {
  const rec = running.get(id);
  if (!rec) return { running: false };
  return {
    running: !rec.exited,
    pid: rec.pid,
    uptime: rec.exited ? 0 : Math.floor((Date.now() - rec.startedAt) / 1000),
  };
}

function logs(id) {
  return running.get(id)?.logs || [];
}

function stopAll() {
  for (const [id, rec] of running) if (!rec.exited) stop(id);
}

module.exports = { start, stop, status, logs, stopAll };
