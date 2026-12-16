const os = require('node:os');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const express = require('express');
const { WebSocketServer } = require('ws');
const config = require('./config');
const db = require('./db');
const auth = require('./auth');
const wings = require('./wings');
const { loginPage, dashPage } = require('./views');

auth.ensureAdmin();

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

// ── Cookie & sesi ───────────────────────────────────────────
function parseCookies(header = '') {
  const out = {};
  for (const part of String(header).split(';')) {
    const s = part.trim();
    if (!s) continue;
    const i = s.indexOf('=');
    if (i === -1) out[s] = '';
    else out[s.slice(0, i)] = decodeURIComponent(s.slice(i + 1));
  }
  return out;
}

app.use((req, res, next) => {
  req.cookies = parseCookies(req.headers.cookie || '');
  req.user = auth.getSession(req.cookies.sid)?.user || null;
  next();
});

const requireAuth = (req, res, next) => {
  if (req.user) return next();
  if (req.path.startsWith('/api')) return res.status(401).json({ error: 'Belum login' });
  return res.redirect('/login');
};

// ── Halaman ────────────────────────────────────────────────
app.get('/login', (req, res) => {
  if (req.user) return res.redirect('/');
  res.send(loginPage());
});

app.post('/login', (req, res) => {
  const user = auth.login(req.body.username, req.body.password);
  if (!user) return res.status(401).send(loginPage('Username atau password salah.'));
  const token = auth.createSession(user);
  res.setHeader(
    'Set-Cookie',
    `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(config.SESSION_TTL_MS / 1000)}`
  );
  res.redirect('/');
});

app.post('/logout', (req, res) => {
  auth.destroySession(req.cookies.sid);
  res.setHeader('Set-Cookie', 'sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
  res.json({ ok: true });
});

app.get('/', requireAuth, (req, res) => res.send(dashPage(req.user)));

// ── Info sistem ────────────────────────────────────────────
function safeRead(file, fallback) {
  try {
    return fs.readFileSync(file, 'utf8').trim();
  } catch {
    return fallback;
  }
}

const cpuUsage = () => {
  const m = safeRead('/sys/fs/cgroup/cpu.stat', '').match(/usage_usec (\d+)/);
  return Number(m?.[1] || 0);
};

let lastCpu = { usage: cpuUsage(), at: Date.now() };

// URL tunnel publik (dari tunnel.sh) bila sedang aktif
function tunnelUrl() {
  try {
    const log = fs.readFileSync(path.join(__dirname, '..', 'tunnel.log'), 'utf8');
    const found = [...log.matchAll(/https:\/\/[a-z0-9-]+\.(?:app\.)?lhr\.life/g)];
    return found.length ? found[found.length - 1][0] : null;
  } catch {
    return null;
  }
}

function sysInfo() {
  const now = Date.now();
  const usage = cpuUsage();
  const dtUsec = Math.max(now - lastCpu.at, 1) * 1000;
  const load = Math.max(0, (usage - lastCpu.usage) / dtUsec);
  lastCpu = { usage, at: now };

  const memTxt = safeRead('/sys/fs/cgroup/memory.stat', '');
  const memGet = (k) =>
    Number((memTxt.match(new RegExp('^' + k + ' (\\d+)', 'm')) || [])[1] || 0);
  const memUsed =
    memGet('anon') || Number(safeRead('/sys/fs/cgroup/memory.current', 0)) || os.totalmem() - os.freemem();
  const memCache = memGet('file');
  let memMax = safeRead('/sys/fs/cgroup/memory.max', String(os.totalmem()));
  if (memMax === 'max') memMax = os.totalmem();

  const st = fs.statfsSync('/');
  return {
    tunnel: tunnelUrl(),
    mem: { used: memUsed, cache: memCache, max: Number(memMax) },
    cpu: { load },
    disk: { total: st.blocks * st.bsize, free: st.bavail * st.bsize },
    uptime: Math.floor(process.uptime()),
  };
}

// ── API server ────────────────────────────────────────────
function serverRows() {
  return db
    .prepare('SELECT * FROM servers ORDER BY id')
    .all()
    .map((s) =>
      s.external ? { ...s, ...wings.statusExternal(s.match_cmd) } : { ...s, ...wings.status(s.id) }
    );
}

// ── Folder kerja per server (isolasi file antar server) ──
function serverDir(id) {
  return path.join(config.SERVERS_DIR, String(id));
}

function ensureServerDir(srv) {
  // Proses eksternal: file manager menunjuk folder kerja bot aslinya
  if (srv.external && srv.work_dir) return srv.work_dir;
  const dir = serverDir(srv.id);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
    const tpl = path.join(config.TEMPLATE_DIR, srv.template);
    if (fs.existsSync(tpl)) fs.cpSync(tpl, dir, { recursive: true });
  }
  return dir;
}

// migrasi: pastikan folder tiap server ada
for (const s of db.prepare('SELECT * FROM servers').all()) if (!s.external) ensureServerDir(s);

// Resolusi path aman di dalam folder server (anti path traversal)
function safeJoin(base, rel = '') {
  const full = path.resolve(base, '.' + path.sep + String(rel));
  if (full !== base && !full.startsWith(base + path.sep)) return null;
  return full;
}

function audit(user, action, detail) {
  db.prepare('INSERT INTO audit (user, action, detail) VALUES (?,?,?)').run(
    user,
    action,
    detail || null
  );
}

app.get('/api/status', requireAuth, (req, res) => res.json(sysInfo()));

app.get('/api/servers', requireAuth, (req, res) => res.json(serverRows()));

app.post('/api/servers', requireAuth, (req, res) => {
  const name = String(req.body.name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-');
  if (!name) return res.status(400).json({ error: 'Nama wajib diisi' });

  // Mode pantau proses eksternal (bot yang sudah jalan di luar panel)
  if (req.body.external) {
    const match = String(req.body.match_cmd || '').trim();
    if (!match) return res.status(400).json({ error: 'Pola command line wajib diisi' });
    const val = (k) => String(req.body[k] || '').trim() || null;
    try {
      db.prepare(
        'INSERT INTO servers (name, template, port, memory_mb, external, match_cmd, log_file, start_cmd, stop_cmd, restart_cmd, work_dir) VALUES (?,?,?,?,?,?,?,?,?,?,?)'
      ).run(name, 'external', 0, 0, 1, match, val('log_file'), val('start_cmd'), val('stop_cmd'), val('restart_cmd'), val('work_dir'));
    } catch {
      return res.status(400).json({ error: 'Nama sudah dipakai' });
    }
    audit(req.user.username, 'server.monitor', `${name} -> ${match}`);
    return res.json({ ok: true });
  }

  let template = String(req.body.template || 'hello');
  let eggRow = null;
  if (req.body.egg_id) {
    eggRow = db.prepare('SELECT * FROM eggs WHERE id = ?').get(Number(req.body.egg_id));
    if (!eggRow) return res.status(400).json({ error: 'Egg tidak ada' });
    template = 'egg';
  } else if (!fs.existsSync(path.join(config.TEMPLATE_DIR, template))) {
    return res.status(400).json({ error: 'Template tidak ada' });
  }

  const used = new Set(db.prepare('SELECT port FROM servers').all().map((r) => r.port));
  let port = Number(req.body.port) || 0;
  if (!port) {
    do {
      port = 3000 + Math.floor(Math.random() * 1000);
    } while (used.has(port));
  } else if (used.has(port)) {
    return res.status(400).json({ error: 'Port sudah dipakai server lain' });
  }

  const memory = Math.max(64, Math.min(2048, Number(req.body.memory) || 256));

  // Terjemahkan egg Pterodactyl: variabel -> env, startup -> perintah nyata
  let startupCmd = null;
  let envJson = null;
  if (eggRow) {
    const vars = JSON.parse(eggRow.variables || '[]');
    const input = req.body.variables || {};
    const env = {};
    for (const v of vars) env[v.env_variable] = input[v.env_variable] ?? v.default_value ?? '';
    env.SERVER_PORT = String(port);
    env.SERVER_MEMORY = String(memory);
    env.SERVER_IP = '0.0.0.0';
    env.TZ = 'Asia/Jakarta';
    startupCmd = String(eggRow.startup).replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (_, k) =>
      env[k] !== undefined ? env[k] : ''
    );
    envJson = JSON.stringify(env);
  }

  let id;
  try {
    const info = db
      .prepare(
        'INSERT INTO servers (name, template, port, memory_mb, egg_id, startup_cmd, env_json, entry_file, cpu_limit, disk_limit_mb, swap_mb, backups_limit) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)'
      )
      .run(
        name,
        template,
        port,
        memory,
        eggRow?.id || null,
        startupCmd,
        envJson,
        String(req.body.entry || '').trim() || null,
        Math.max(0, Number(req.body.cpu) || 0),
        Math.max(0, Number(req.body.disk) || 0),
        Math.max(0, Number(req.body.swap) || 0),
        Math.max(0, Number(req.body.backups) || 5)
      );
    id = Number(info.lastInsertRowid);
  } catch {
    return res.status(400).json({ error: 'Nama sudah dipakai' });
  }
  ensureServerDir({ id, template });
  audit(req.user.username, 'server.create', `${name} port ${port}${eggRow ? ` egg ${eggRow.name}` : ''}`);
  res.json({ ok: true, port });
});

app.patch('/api/servers/:id', requireAuth, (req, res) => {
  const s = getServer(req);
  if (!s) return res.status(404).json({ error: 'Server tidak ditemukan' });
  const intFields = ['memory_mb','cpu_limit','disk_limit_mb','swap_mb','backups_limit','max_restarts','auto_restart','port'];
  const strFields = ['entry_file','log_file','start_cmd','stop_cmd','restart_cmd','work_dir'];
  const patch = {};
  for (const k of intFields) if (req.body[k] !== undefined) patch[k] = Math.max(0, Number(req.body[k]) || 0);
  for (const k of strFields) if (req.body[k] !== undefined) patch[k] = String(req.body[k]).trim() || null;
  if (patch.auto_restart !== undefined) patch.auto_restart = patch.auto_restart ? 1 : 0;
  if (patch.port) {
    const used = db.prepare('SELECT id FROM servers WHERE port = ? AND id != ?').get(patch.port, s.id);
    if (used) return res.status(400).json({ error: 'Port sudah dipakai server lain' });
  }
  const keys = Object.keys(patch);
  if (!keys.length) return res.status(400).json({ error: 'Tidak ada yang diubah' });
  db.prepare(`UPDATE servers SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(
    ...keys.map((k) => patch[k]),
    s.id
  );
  audit(req.user.username, 'server.update', `${s.name}: ${keys.join(',')}`);
  res.json({ ok: true });
});

app.delete('/api/servers/:id', requireAuth, (req, res) => {
  const s = db.prepare('SELECT * FROM servers WHERE id = ?').get(Number(req.params.id));
  if (!s) return res.status(404).json({ error: 'Tidak ditemukan' });
  wings.stop(s.id);
  db.prepare('DELETE FROM servers WHERE id = ?').run(s.id);
  audit(req.user.username, 'server.delete', s.name);
  res.json({ ok: true });
});

app.post('/api/servers/:id/start', requireAuth, async (req, res) => {
  const s = db.prepare('SELECT * FROM servers WHERE id = ?').get(Number(req.params.id));
  if (!s) return res.status(404).json({ error: 'Tidak ditemukan' });
  if (s.external) {
    if (!s.start_cmd) return res.status(400).json({ error: 'start_cmd belum diatur untuk pantauan ini' });
    const r = await execAsync(s.start_cmd, s.work_dir || undefined);
    audit(req.user.username, 'server.start', s.name);
    return res.json(r);
  }
  const egg = s.egg_id ? db.prepare('SELECT * FROM eggs WHERE id = ?').get(s.egg_id) : null;
  const r = wings.start(s.id, ensureServerDir(s), s.port, s.memory_mb, {
    autoRestart: !!s.auto_restart,
    maxRestarts: s.max_restarts,
    startupCmd: s.startup_cmd || undefined,
    env: { ...(s.env_json ? JSON.parse(s.env_json) : {}), ...(s.entry_file ? { ENTRY_FILE: s.entry_file } : {}) },
    stopCommand: egg?.stop_command || undefined,
    cpuLimit: s.cpu_limit || 0,
  });
  audit(req.user.username, 'server.start', s.name);
  res.json(r);
});

app.post('/api/servers/:id/stop', requireAuth, async (req, res) => {
  const s = db.prepare('SELECT * FROM servers WHERE id = ?').get(Number(req.params.id));
  if (!s) return res.status(404).json({ error: 'Tidak ditemukan' });
  if (s.external) {
    if (!s.stop_cmd) return res.status(400).json({ error: 'stop_cmd belum diatur untuk pantauan ini' });
    const r = await execAsync(s.stop_cmd, s.work_dir || undefined);
    audit(req.user.username, 'server.stop', s.name);
    return res.json(r);
  }
  const r = wings.stop(s.id);
  audit(req.user.username, 'server.stop', s.name);
  res.json(r);
});

app.post('/api/servers/:id/restart', requireAuth, async (req, res) => {
  const s = db.prepare('SELECT * FROM servers WHERE id = ?').get(Number(req.params.id));
  if (!s) return res.status(404).json({ error: 'Tidak ditemukan' });
  if (s.external) {
    if (s.restart_cmd) {
      const r = await execAsync(s.restart_cmd, s.work_dir || undefined);
      audit(req.user.username, 'server.restart', s.name);
      return res.json(r);
    }
    if (s.stop_cmd) await execAsync(s.stop_cmd, s.work_dir || undefined);
    await new Promise((r) => setTimeout(r, 3000));
    if (s.start_cmd) {
      const r = await execAsync(s.start_cmd, s.work_dir || undefined);
      audit(req.user.username, 'server.restart', s.name);
      return res.json(r);
    }
    return res.status(400).json({ error: 'restart_cmd/start_cmd belum diatur' });
  }
  wings.stop(s.id);
  setTimeout(() => {
    const now = db.prepare('SELECT * FROM servers WHERE id = ?').get(s.id);
    if (now) {
      wings.start(now.id, ensureServerDir(now), now.port, now.memory_mb, {
        autoRestart: !!now.auto_restart,
        maxRestarts: now.max_restarts,
      });
    }
  }, 5000);
  audit(req.user.username, 'server.restart', s.name);
  res.json({ ok: true });
});

app.get('/api/servers/:id/logs', requireAuth, (req, res) => {
  res.json({ logs: wings.logs(Number(req.params.id)) });
});

// ── File manager per server ──────────────────────────────
function getServer(req) {
  return db.prepare('SELECT * FROM servers WHERE id = ?').get(Number(req.params.id));
}

// Jalankan perintah kontrol (start/stop/restart) untuk proses eksternal.
const { exec } = require('node:child_process');
const execAsync = (cmd, cwd) =>
  new Promise((resolve) => {
    exec(cmd, { timeout: 120000, cwd: cwd || '/' }, (err, stdout, stderr) => {
      resolve({
        ok: !err,
        output: String((stdout || '') + (stderr || '')).slice(-3000),
        error: err ? err.message : undefined,
      });
    });
  });

app.get('/api/servers/:id/files', requireAuth, (req, res) => {
  const s = getServer(req);
  if (!s) return res.status(404).json({ error: 'Server tidak ditemukan' });
  const base = ensureServerDir(s);
  const rel = String(req.query.path || '');
  const full = safeJoin(base, rel);
  if (!full) return res.status(400).json({ error: 'Path tidak valid' });
  let st;
  try {
    st = fs.statSync(full);
  } catch {
    return res.status(404).json({ error: 'Tidak ada' });
  }
  if (!st.isDirectory()) return res.json({ path: rel, entries: [] });
  const entries = fs
    .readdirSync(full, { withFileTypes: true })
    .map((e) => {
      let sz = 0;
      try {
        sz = fs.statSync(path.join(full, e.name)).size;
      } catch {
        /* abaikan */
      }
      return { name: e.name, dir: e.isDirectory(), size: sz };
    })
    .sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name));
  res.json({ path: rel, entries });
});

app.get('/api/servers/:id/files/read', requireAuth, (req, res) => {
  const s = getServer(req);
  if (!s) return res.status(404).json({ error: 'Server tidak ditemukan' });
  const full = safeJoin(ensureServerDir(s), String(req.query.path || ''));
  if (!full) return res.status(400).json({ error: 'Path tidak valid' });
  try {
    const st = fs.statSync(full);
    if (!st.isFile()) return res.status(400).json({ error: 'Bukan file' });
    if (st.size > 262144) return res.status(400).json({ error: 'File terlalu besar (maks 256 KB)' });
    res.json({ content: fs.readFileSync(full, 'utf8') });
  } catch {
    res.status(404).json({ error: 'Tidak ada' });
  }
});

app.post('/api/servers/:id/files/write', requireAuth, (req, res) => {
  const s = getServer(req);
  if (!s) return res.status(404).json({ error: 'Server tidak ditemukan' });
  const rel = String(req.body.path || '');
  const full = safeJoin(ensureServerDir(s), rel);
  if (!full || !rel) return res.status(400).json({ error: 'Path tidak valid' });
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, String(req.body.content ?? ''));
  audit(req.user.username, 'file.write', `${s.name}:${rel}`);
  res.json({ ok: true });
});

app.post('/api/servers/:id/files/mkdir', requireAuth, (req, res) => {
  const s = getServer(req);
  if (!s) return res.status(404).json({ error: 'Server tidak ditemukan' });
  const rel = String(req.body.path || '');
  const full = safeJoin(ensureServerDir(s), rel);
  if (!full || !rel) return res.status(400).json({ error: 'Path tidak valid' });
  fs.mkdirSync(full, { recursive: true });
  res.json({ ok: true });
});

app.delete('/api/servers/:id/files', requireAuth, (req, res) => {
  const s = getServer(req);
  if (!s) return res.status(404).json({ error: 'Server tidak ditemukan' });
  const rel = String(req.query.path || '');
  const full = safeJoin(ensureServerDir(s), rel);
  if (!full || !rel) return res.status(400).json({ error: 'Path tidak valid' });
  fs.rmSync(full, { recursive: true, force: true });
  audit(req.user.username, 'file.delete', `${s.name}:${rel}`);
  res.json({ ok: true });
});

// ── Backup ──────────────────────────────────────────────
const { execFileSync } = require('node:child_process');

function backupDir(id) {
  const d = path.join(config.BACKUP_DIR, String(id));
  fs.mkdirSync(d, { recursive: true });
  return d;
}

const stampName = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const validBackupName = (n) => /^[a-z0-9_.-]+\.tar\.gz$/i.test(String(n || ''));

function createBackup(id) {
  const s = db.prepare('SELECT * FROM servers WHERE id = ?').get(id);
  if (!s) return { error: 'Server tidak ditemukan' };
  const existing = listBackups(id);
  if (s.backups_limit > 0 && existing.length >= s.backups_limit) {
    return { error: `Batas backup tercapai (${s.backups_limit}). Hapus backup lama dulu.` };
  }
  const dir = ensureServerDir(s);
  const name = `${s.name}-${stampName()}.tar.gz`;
  const dest = path.join(backupDir(id), name);
  execFileSync('tar', ['czf', dest, '-C', dir, '.']);
  return { ok: true, name, size: fs.statSync(dest).size };
}

function listBackups(id) {
  const d = path.join(config.BACKUP_DIR, String(id));
  if (!fs.existsSync(d)) return [];
  return fs
    .readdirSync(d)
    .filter((f) => f.endsWith('.tar.gz'))
    .map((f) => ({ name: f, size: fs.statSync(path.join(d, f)).size }))
    .sort((a, b) => b.name.localeCompare(a.name));
}

async function uploadBackupGithub(id, name) {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPO;
  if (!token || !repo) return { error: 'GITHUB_TOKEN / GITHUB_REPO belum diatur' };
  const file = path.join(config.BACKUP_DIR, String(id), name);
  if (!fs.existsSync(file)) return { error: 'Backup tidak ada' };
  const content = fs.readFileSync(file).toString('base64');
  const res = await fetch(
    `https://api.github.com/repos/${repo}/contents/backups/${encodeURIComponent(name)}`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        'user-agent': 'pterolite',
      },
      body: JSON.stringify({ message: `backup ${name}`, content }),
    }
  );
  const data = await res.json();
  return res.ok
    ? { ok: true, url: data.content?.html_url }
    : { error: data.message || `HTTP ${res.status}` };
}

app.get('/api/servers/:id/backups', requireAuth, (req, res) =>
  res.json(listBackups(Number(req.params.id)))
);

app.post('/api/servers/:id/backups', requireAuth, (req, res) => {
  const r = createBackup(Number(req.params.id));
  if (r.ok) audit(req.user.username, 'backup.create', r.name);
  res.json(r);
});

app.post('/api/servers/:id/backups/:name/upload', requireAuth, async (req, res) => {
  if (!validBackupName(req.params.name)) return res.status(400).json({ error: 'Nama tidak valid' });
  const r = await uploadBackupGithub(Number(req.params.id), req.params.name);
  if (r.ok) audit(req.user.username, 'backup.github', req.params.name);
  res.json(r);
});

app.post('/api/servers/:id/backups/:name/restore', requireAuth, (req, res) => {
  if (!validBackupName(req.params.name)) return res.status(400).json({ error: 'Nama tidak valid' });
  const id = Number(req.params.id);
  if (wings.status(id).running) return res.status(400).json({ error: 'Hentikan server dulu' });
  const s = db.prepare('SELECT * FROM servers WHERE id = ?').get(id);
  if (!s) return res.status(404).json({ error: 'Server tidak ditemukan' });
  const file = path.join(config.BACKUP_DIR, String(id), req.params.name);
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'Backup tidak ada' });
  execFileSync('tar', ['xzf', file, '-C', ensureServerDir(s)]);
  audit(req.user.username, 'backup.restore', req.params.name);
  res.json({ ok: true });
});

app.delete('/api/servers/:id/backups/:name', requireAuth, (req, res) => {
  if (!validBackupName(req.params.name)) return res.status(400).json({ error: 'Nama tidak valid' });
  fs.rmSync(path.join(config.BACKUP_DIR, String(req.params.id), req.params.name), { force: true });
  res.json({ ok: true });
});

// ── Notifikasi ─────────────────────────────────────────
async function notify(text) {
  const results = [];
  const tg = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (tg && chat) {
    try {
      await fetch(`https://api.telegram.org/bot${tg}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: chat, text }),
      });
      results.push('telegram');
    } catch {
      /* abaikan */
    }
  }
  const wh = process.env.NOTIFY_WEBHOOK;
  if (wh) {
    try {
      await fetch(wh, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      results.push('webhook');
    } catch {
      /* abaikan */
    }
  }
  return results.length ? { ok: true, channels: results } : { error: 'Belum ada kanal notifikasi (TELEGRAM_BOT_TOKEN/CHAT_ID atau NOTIFY_WEBHOOK)' };
}

app.post('/api/notify/test', requireAuth, async (req, res) => {
  res.json(await notify('✅ Tes notifikasi dari PteroLite'));
});

wings.events.on('exit', ({ id, code }) => {
  const s = db.prepare('SELECT * FROM servers WHERE id = ?').get(id);
  if (s && code !== 0) notify(`⚠️ Server ${s.name} berhenti (exit ${code})`);
});

// ── Jadwal otomatis ────────────────────────────────────
app.get('/api/schedules', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      'SELECT s.*, sv.name AS server_name FROM schedules s LEFT JOIN servers sv ON sv.id = s.server_id ORDER BY s.id'
    )
    .all();
  res.json(rows);
});

app.post('/api/schedules', requireAuth, (req, res) => {
  const serverId = Number(req.body.server_id);
  const action = String(req.body.action || 'backup');
  const interval = Math.max(1, Number(req.body.interval_minutes) || 60);
  if (!['backup', 'restart', 'start', 'stop'].includes(action))
    return res.status(400).json({ error: 'Aksi tidak valid' });
  const s = db.prepare('SELECT id FROM servers WHERE id = ?').get(serverId);
  if (!s) return res.status(400).json({ error: 'Server tidak ada' });
  db.prepare('INSERT INTO schedules (server_id, action, interval_minutes) VALUES (?,?,?)').run(
    serverId,
    action,
    interval
  );
  audit(req.user.username, 'schedule.create', `${serverId}:${action}:${interval}m`);
  res.json({ ok: true });
});

app.delete('/api/schedules/:id', requireAuth, (req, res) => {
  db.prepare('DELETE FROM schedules WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

async function runSchedule(s) {
  const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(s.server_id);
  if (!srv) return;
  if (s.action === 'backup') {
    const r = createBackup(srv.id);
    if (r.ok && process.env.GITHUB_REPO && process.env.GITHUB_TOKEN) {
      await uploadBackupGithub(srv.id, r.name);
    }
    await notify(`🗄️ Backup ${srv.name}: ${r.ok ? r.name : r.error}`);
  } else if (s.action === 'start') {
    wings.start(srv.id, ensureServerDir(srv), srv.port, srv.memory_mb, {
      autoRestart: !!srv.auto_restart,
      maxRestarts: srv.max_restarts,
    });
  } else if (s.action === 'stop') {
    wings.stop(srv.id);
  } else if (s.action === 'restart') {
    wings.stop(srv.id);
    setTimeout(() => {
      const now = db.prepare('SELECT * FROM servers WHERE id = ?').get(srv.id);
      if (now) wings.start(now.id, ensureServerDir(now), now.port, now.memory_mb, { autoRestart: !!now.auto_restart, maxRestarts: now.max_restarts });
    }, 6000);
  }
}

setInterval(async () => {
  const due = db
    .prepare(
      "SELECT * FROM schedules WHERE enabled = 1 AND (last_run IS NULL OR datetime(last_run, '+' || interval_minutes || ' minutes') <= datetime('now'))"
    )
    .all();
  for (const s of due) {
    db.prepare("UPDATE schedules SET last_run = datetime('now') WHERE id = ?").run(s.id);
    try {
      await runSchedule(s);
    } catch (e) {
      console.error('[schedule]', e.message);
    }
  }
}, 60_000);

// ── Start ─────────────────────────────────────────────────
// ── Egg Pterodactyl ─────────────────────────────────────
function parseEgg(egg) {
  const meta = egg.meta || {};
  return {
    name: egg.name || meta.name || 'Egg tanpa nama',
    description: egg.description || meta.description || '',
    startup: egg.startup || '',
    stop: egg.config?.stop || egg.stop || '',
    install: egg.scripts?.installation?.script || '',
    variables: egg.variables || [],
  };
}

app.get('/api/eggs', requireAuth, (req, res) => {
  const rows = db
    .prepare('SELECT id, name, description, startup, stop_command, install_script, variables, created_at FROM eggs ORDER BY id')
    .all();
  res.json(rows.map((e) => ({ ...e, variables: e.variables ? JSON.parse(e.variables) : [] })));
});

app.post('/api/eggs', requireAuth, (req, res) => {
  try {
    const p = parseEgg(req.body || {});
    if (!p.startup) return res.status(400).json({ error: 'Egg harus punya field startup' });
    const info = db
      .prepare('INSERT INTO eggs (name, description, startup, stop_command, install_script, variables) VALUES (?,?,?,?,?,?)')
      .run(p.name, p.description, p.startup, p.stop, p.install, JSON.stringify(p.variables));
    audit(req.user.username, 'egg.create', p.name);
    res.json({ ok: true, id: Number(info.lastInsertRowid) });
  } catch (e) {
    res.status(400).json({ error: 'Egg tidak valid: ' + e.message });
  }
});

app.delete('/api/eggs/:id', requireAuth, (req, res) => {
  db.prepare('DELETE FROM eggs WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

app.post('/api/servers/:id/install', requireAuth, (req, res) => {
  const s = getServer(req);
  if (!s) return res.status(404).json({ error: 'Server tidak ditemukan' });
  const egg = s.egg_id ? db.prepare('SELECT * FROM eggs WHERE id = ?').get(s.egg_id) : null;
  if (!egg?.install_script) return res.status(400).json({ error: 'Egg ini tidak punya install script' });
  const { spawnSync } = require('node:child_process');
  const env = { ...process.env, ...(s.env_json ? JSON.parse(s.env_json) : {}) };
  const r = spawnSync('bash', ['-c', egg.install_script], {
    cwd: ensureServerDir(s),
    env,
    timeout: 180000,
    encoding: 'utf8',
  });
  audit(req.user.username, 'server.install', s.name);
  res.json({
    ok: r.status === 0,
    status: r.status,
    output: ((r.stdout || '') + (r.stderr || '')).slice(-6000) || '(tanpa output)',
  });
});

// ── Pemantau kuota disk per server (ala Pterodactyl) ────
setInterval(() => {
  for (const s of db.prepare('SELECT * FROM servers WHERE disk_limit_mb > 0 AND external = 0').all()) {
    if (!wings.status(s.id).running) continue;
    try {
      const { execFileSync } = require('node:child_process');
      const out = execFileSync('du', ['-sx', '--block-size=1', ensureServerDir(s)], {
        timeout: 20000,
        encoding: 'utf8',
      });
      const bytes = Number(out.split('\t')[0]) || 0;
      if (bytes > s.disk_limit_mb * 1048576) {
        wings.stop(s.id);
        console.error(`[disk] ${s.name} melewati kuota ${s.disk_limit_mb} MB (${Math.round(bytes / 1048576)} MB) - server dihentikan`);
        notify(`⚠️ Server ${s.name} dihentikan: disk ${Math.round(bytes / 1048576)} MB > kuota ${s.disk_limit_mb} MB`);
      }
    } catch {
      /* abaikan */
    }
  }
}, 60_000);

// ── WebSocket console ────────────────────────────────────
const httpServer = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

httpServer.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname !== '/ws/console') return socket.destroy();
  const cookies = parseCookies(req.headers.cookie || '');
  if (!auth.getSession(cookies.sid)) return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, 'http://localhost');
  const id = Number(url.searchParams.get('id'));
  const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(id);
  if (!srv) return ws.close();

  // Proses eksternal: console hanya membaca file log (read-only)
  if (srv.external) {
    const send = (line) => {
      if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'log', line }));
    };
    if (!srv.log_file) {
      send('Proses eksternal hanya dipantau. Isi "log file" saat membuat pantauan untuk melihat console.');
    } else if (!fs.existsSync(srv.log_file)) {
      send(`File log tidak ditemukan: ${srv.log_file}`);
    } else {
      let offset = 0;
      const pushNew = () => {
        try {
          const size = fs.statSync(srv.log_file).size;
          if (size < offset) offset = 0; // file diputar
          if (size === offset) return;
          const fd = fs.openSync(srv.log_file, 'r');
          const len = Math.min(size - offset, 65536);
          const buf = Buffer.alloc(len);
          fs.readSync(fd, buf, 0, len, offset);
          fs.closeSync(fd);
          offset += len;
          for (const line of buf.toString('utf8').split('\n')) {
            if (line.trim()) send(line.replace(/\x1b\[[0-9;]*m/g, ''));
          }
        } catch {
          /* abaikan */
        }
      };
      offset = fs.statSync(srv.log_file).size; // hanya log BARU yang tampil
      const timer = setInterval(pushNew, 1000);
      ws.on('close', () => clearInterval(timer));
    }
    const { spawn: spawnShell } = require('node:child_process');
    const allowed = (cmd) => {
      if (/[;&|`$><\n]/.test(cmd)) return false; // tanpa operator shell
      if (/^node\s+(--version|-v)$/.test(cmd)) return true;
      if (/^node\s+\S+/.test(cmd) && !/^node\s+(-e|--eval|-p|--print)\b/.test(cmd)) return true;
      if (/^npm\s+(update|upgrade|--version|-v)$/.test(cmd)) return true;
      return false;
    };
    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw));
        if (msg.type !== 'input' || !msg.data) return;
        const cmdText = String(msg.data).trim();
        send(`$ ${cmdText}`);
        if (!allowed(cmdText)) {
          send('ERR ditolak: console ini hanya mengizinkan "node <file>" dan "npm update/upgrade"');
          return;
        }
        const sh = spawnShell('bash', ['-c', cmdText], {
          cwd: srv.work_dir || process.cwd(),
          env: process.env,
        });
        sh.stdout.on('data', (d) => send(String(d).trimEnd()));
        sh.stderr.on('data', (d) => send('ERR ' + String(d).trimEnd()));
        sh.on('exit', (code) => send(`(selesai, exit ${code})`));
      } catch {
        /* abaikan */
      }
    });
    return;
  }

  // riwayat log
  for (const line of wings.logs(id)) ws.send(JSON.stringify({ type: 'log', line }));

  const onLog = ({ id: sid, line }) => {
    if (sid === id && ws.readyState === 1) ws.send(JSON.stringify({ type: 'log', line }));
  };
  wings.events.on('log', onLog);

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(String(raw));
      if (msg.type === 'input') {
        const r = wings.input(id, msg.data);
        if (r.error) ws.send(JSON.stringify({ type: 'log', line: 'ERR ' + r.error }));
      }
    } catch {
      /* abaikan pesan tidak valid */
    }
  });

  ws.on('close', () => wings.events.off('log', onLog));
});

httpServer.listen(config.PORT, config.HOST, () => {
  console.log(`[PANEL] ${config.PANEL_NAME} jalan di http://${config.HOST}:${config.PORT}`);
});
