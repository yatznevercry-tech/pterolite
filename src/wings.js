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

function start(id, template, port, memoryMb, opts = {}) {
  const prev = running.get(id);
  if (prev && !prev.exited) return { error: 'Server sudah berjalan' };

  const dir = path.join(config.TEMPLATE_DIR, template);
  if (!fs.existsSync(dir)) return { error: 'Template tidak ada' };

  const restarts = opts.restarts || 0;
  const maxRestarts = opts.maxRestarts ?? 5;
  const autoRestart = opts.autoRestart !== false;

  // Limit tanpa cgroup: heap V8 dibatasi + nice untuk prioritas CPU
  const proc = spawn(
    'nice',
    ['-n', '10', process.execPath, `--max-old-space-size=${Math.max(64, memoryMb)}`, 'index.js'],
    {
      cwd: dir,
      env: { ...process.env, PORT: String(port), MEMORY_MB: String(memoryMb) },
      stdio: ['pipe', 'pipe', 'pipe'],
    }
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
    template,
    port,
    memoryMb,
    exitCode: null,
  };
  running.set(id, rec);
  pushLog(
    id,
    rec,
    `Server dimulai (PID ${proc.pid}, template ${template}, port ${port}, RAM ${memoryMb} MB, restart ${restarts}/${maxRestarts})`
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
          start(id, rec.template, rec.port, rec.memoryMb, {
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

function stop(id) {
  const rec = running.get(id);
  if (!rec || rec.exited) return { error: 'Server tidak berjalan' };
  rec.manualStop = true;
  pushLog(id, rec, 'Stop diminta (SIGTERM)...');
  rec.proc.kill('SIGTERM');
  setTimeout(() => {
    if (!rec.exited) {
      pushLog(id, rec, 'Tidak berhenti, SIGKILL...');
      rec.proc.kill('SIGKILL');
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
    restarts: rec.restarts,
  };
}

const logs = (id) => running.get(id)?.logs || [];

function stopAll() {
  for (const [id, rec] of running) if (!rec.exited) stop(id);
}

module.exports = { start, stop, input, status, logs, events, stopAll };
