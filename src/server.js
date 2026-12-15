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
    .map((s) => ({ ...s, ...wings.status(s.id) }));
}

// ── Folder kerja per server (isolasi file antar server) ──
function serverDir(id) {
  return path.join(config.SERVERS_DIR, String(id));
}

function ensureServerDir(srv) {
  const dir = serverDir(srv.id);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
    const tpl = path.join(config.TEMPLATE_DIR, srv.template);
    if (fs.existsSync(tpl)) fs.cpSync(tpl, dir, { recursive: true });
  }
  return dir;
}

// migrasi: pastikan folder tiap server ada
for (const s of db.prepare('SELECT * FROM servers').all()) ensureServerDir(s);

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

  const template = String(req.body.template || 'hello');
  if (!fs.existsSync(path.join(config.TEMPLATE_DIR, template))) {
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
  let id;
  try {
    const info = db
      .prepare('INSERT INTO servers (name, template, port, memory_mb) VALUES (?,?,?,?)')
      .run(name, template, port, memory);
    id = Number(info.lastInsertRowid);
  } catch {
    return res.status(400).json({ error: 'Nama sudah dipakai' });
  }
  ensureServerDir({ id, template });
  audit(req.user.username, 'server.create', `${name} port ${port}`);
  res.json({ ok: true, port });
});

app.delete('/api/servers/:id', requireAuth, (req, res) => {
  const s = db.prepare('SELECT * FROM servers WHERE id = ?').get(Number(req.params.id));
  if (!s) return res.status(404).json({ error: 'Tidak ditemukan' });
  wings.stop(s.id);
  db.prepare('DELETE FROM servers WHERE id = ?').run(s.id);
  audit(req.user.username, 'server.delete', s.name);
  res.json({ ok: true });
});

app.post('/api/servers/:id/start', requireAuth, (req, res) => {
  const s = db.prepare('SELECT * FROM servers WHERE id = ?').get(Number(req.params.id));
  if (!s) return res.status(404).json({ error: 'Tidak ditemukan' });
  const r = wings.start(s.id, ensureServerDir(s), s.port, s.memory_mb, {
    autoRestart: !!s.auto_restart,
    maxRestarts: s.max_restarts,
  });
  audit(req.user.username, 'server.start', s.name);
  res.json(r);
});

app.post('/api/servers/:id/stop', requireAuth, (req, res) => {
  const s = db.prepare('SELECT * FROM servers WHERE id = ?').get(Number(req.params.id));
  if (!s) return res.status(404).json({ error: 'Tidak ditemukan' });
  const r = wings.stop(s.id);
  audit(req.user.username, 'server.stop', s.name);
  res.json(r);
});

app.get('/api/servers/:id/logs', requireAuth, (req, res) => {
  res.json({ logs: wings.logs(Number(req.params.id)) });
});

// ── File manager per server ──────────────────────────────
function getServer(req) {
  return db.prepare('SELECT * FROM servers WHERE id = ?').get(Number(req.params.id));
}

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

// ── Start ─────────────────────────────────────────────────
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
