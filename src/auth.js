const crypto = require('node:crypto');
const db = require('./db');
const config = require('./config');

const sessions = new Map();

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(pw, salt, hash) {
  const h = crypto.scryptSync(pw, salt, 64);
  const stored = Buffer.from(hash, 'hex');
  return h.length === stored.length && crypto.timingSafeEqual(h, stored);
}

function createSession(user) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { user, exp: Date.now() + config.SESSION_TTL_MS });
  return token;
}

function getSession(token) {
  if (!token) return null;
  const s = sessions.get(token);
  if (!s) return null;
  if (s.exp < Date.now()) {
    sessions.delete(token);
    return null;
  }
  return s;
}

const destroySession = (token) => sessions.delete(token);

function ensureAdmin() {
  const row = db.prepare('SELECT COUNT(*) AS n FROM users').get();
  if (row.n > 0) return;
  const pw = process.env.ADMIN_PASSWORD || crypto.randomBytes(6).toString('hex');
  const { salt, hash } = hashPassword(pw);
  db.prepare('INSERT INTO users (username, salt, hash, role) VALUES (?,?,?,?)').run(
    'admin',
    salt,
    hash,
    'admin'
  );
  console.log(`[PANEL] Akun admin dibuat -> username: admin | password: ${pw}`);
}

function login(username, password) {
  const u = db.prepare('SELECT * FROM users WHERE username = ?').get(String(username || ''));
  if (!u) return null;
  if (!verifyPassword(String(password || ''), u.salt, u.hash)) return null;
  return { id: u.id, username: u.username, role: u.role };
}

module.exports = {
  hashPassword,
  verifyPassword,
  createSession,
  getSession,
  destroySession,
  ensureAdmin,
  login,
};
