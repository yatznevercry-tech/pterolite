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
  try {
    db.prepare('INSERT INTO servers (name, template, port, memory_mb) VALUES (?,?,?,?)').run(
      name,
      template,
      port,
      memory
    );
  } catch {
    return res.status(400).json({ error: 'Nama sudah dipakai' });
  }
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
  const r = wings.start(s.id, s.template, s.port, s.memory_mb, {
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
