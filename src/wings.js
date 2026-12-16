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
  if (opts.env) Object.assign(env, opts.env); // variabel egg
  env.PORT = String(port);
  env.SERVER_PORT = String(port);
  env.MEMORY_MB = String(memoryMb);
  env.SERVER_MEMORY = String(memoryMb);
  env.SERVER_IP = '0.0.0.0';

  let bin = 'nice';
  let binArgs;
  if (opts.startupCmd) {
    // Egg Pterodactyl: startup command dijalankan via bash
    binArgs = ['-n', '10', 'bash', '-c', opts.startupCmd];
  } else {
    binArgs = ['-n', '10', process.execPath, `--max-old-space-size=${Math.max(64, memoryMb)}`, 'index.js'];
  }

  const proc = spawn(bin, binArgs, { cwd: dir, env, detached: true, stdio: ['pipe', 'pipe', 'pipe'] });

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
    stopCommand: opts.stopCommand || null,
    startupCmd: opts.startupCmd || null,
    envVars: opts.env || null,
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
            startupCmd: rec.startupCmd || undefined,
            env: rec.envVars || undefined,
            stopCommand: rec.stopCommand || undefined,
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
  if (rec.stopCommand) {
    // Egg dengan perintah stop khusus (mis. "stop" untuk Minecraft)
    pushLog(id, rec, `Mengirim perintah stop "${rec.stopCommand}"...`);
    try {
      rec.proc.stdin.write(rec.stopCommand + '\n');
    } catch {
      /* abaikan */
    }
    setTimeout(() => {
      if (!rec.exited) {
        pushLog(id, rec, 'Masih hidup, SIGTERM...');
        killTree(rec, 'SIGTERM');
      }
    }, 15000);
    setTimeout(() => {
      if (!rec.exited) killTree(rec, 'SIGKILL');
    }, 35000);
    return { ok: true };
  }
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

// ── Pantau proses eksternal (mis. bot WhatsApp yang sudah jalan) ──
const extCpu = new Map();

function findPidByMatch(pattern) {
  if (!pattern) return null;
  const byCwd = pattern.startsWith('cwd:');
  const target = byCwd ? pattern.slice(4) : pattern;
  let dirs = [];
  try {
    dirs = fs.readdirSync('/proc');
  } catch {
    return null;
  }
  let bestPid = null;
  let bestRss = -1;
  const cands = [];
  for (const d of dirs) {
    if (!/^\d+$/.test(d)) continue;
    const pid = Number(d);
    let cmd = '';
    try {
      cmd = fs.readFileSync(`/proc/${d}/cmdline`, 'utf8').replace(/\0/g, ' ').trim();
    } catch {
      continue;
    }
    if (byCwd) {
      let cwd = '';
      try {
        cwd = fs.readlinkSync(`/proc/${d}/cwd`);
      } catch {
        continue;
      }
      if (cwd !== target) continue;
      // untuk satu folder bisa banyak proses: pilih pemakai memori terbesar
      const rss = rssOf(pid);
      if (rss > bestRss) {
        bestRss = rss;
        bestPid = pid;
      }
      continue;
    }
    if (!cmd) continue;
    if (!cmd.includes(target)) continue;
    // hindari menangkap proses pencari pola itu sendiri
    if (/grep|awk|sed /.test(cmd) && !cmd.includes('node ')) continue;
    cands.push(pid);
  }
  return byCwd ? bestPid : cands;
}

function statusExternal(pattern) {
  const cands = findPidByMatch(pattern) || [];
  if (!cands.length) return { running: false };

  // Peta ppid untuk menelusuri pohon proses tiap kandidat.
  const ppid = new Map();
  try {
    for (const d of fs.readdirSync('/proc')) {
      if (!/^\d+$/.test(d)) continue;
      try {
        const st = fs.readFileSync(`/proc/${d}/stat`, 'utf8');
        const rest = st.slice(st.lastIndexOf(')') + 2).split(' ');
        ppid.set(Number(d), Number(rest[1]));
      } catch {
        /* abaikan */
      }
    }
  } catch {
    /* abaikan */
  }

  // Pilih proses terberat dari semua kandidat (bot asli, bukan shell sementara).
  let target = null;
  let bestRss = -1;
  for (const cand of cands) {
    const inTree = new Set([cand]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const [p, pp] of ppid) {
        if (!inTree.has(p) && inTree.has(pp)) {
          inTree.add(p);
          changed = true;
        }
      }
    }
    for (const p of inTree) {
      const r = rssOf(p);
      if (r > bestRss) {
        bestRss = r;
        target = p;
      }
    }
  }
  if (!target) return { running: false };

  let rec = extCpu.get(pattern);
  if (!rec) {
    rec = {};
    extCpu.set(pattern, rec);
  }
  let cpu = 0;
  let uptime = 0;
  try {
    const stat = fs.readFileSync(`/proc/${target}/stat`, 'utf8');
    const rest = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    const ticks = Number(rest[11]) + Number(rest[12]);
    const now = Date.now();
    if (rec.last) {
      const dt = (now - rec.last.at) / 1000;
      if (dt > 0) cpu = Math.max(0, ((ticks - rec.last.ticks) / 100 / dt) * 100);
    }
    rec.last = { ticks, at: now };
    const startTicks = Number(rest[19]);
    const btime = Number((fs.readFileSync('/proc/stat', 'utf8').match(/btime (\d+)/) || [])[1] || 0);
    if (btime) uptime = Math.max(0, Math.floor(Date.now() / 1000 - (btime + startTicks / 100)));
  } catch {
    /* abaikan */
  }
  return { running: true, pid: target, rss: bestRss, cpu, uptime };
}

function stopAll() {
  for (const [id, rec] of running) if (!rec.exited) stop(id);
}

module.exports = { start, stop, input, status, logs, events, stopAll, statusExternal };
