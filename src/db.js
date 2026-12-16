const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');

fs.mkdirSync(config.DATA_DIR, { recursive: true });

const db = new DatabaseSync(path.join(config.DATA_DIR, 'panel.db'));

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  salt TEXT NOT NULL,
  hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS servers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT UNIQUE NOT NULL,
  template TEXT NOT NULL,
  port INTEGER NOT NULL,
  memory_mb INTEGER NOT NULL DEFAULT 256,
  autostart INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL DEFAULT (datetime('now')),
  user TEXT,
  action TEXT NOT NULL,
  detail TEXT
);
CREATE TABLE IF NOT EXISTS schedules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  server_id INTEGER NOT NULL,
  action TEXT NOT NULL,
  interval_minutes INTEGER NOT NULL DEFAULT 60,
  enabled INTEGER NOT NULL DEFAULT 1,
  last_run TEXT
);
CREATE TABLE IF NOT EXISTS eggs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT,
  startup TEXT NOT NULL,
  stop_command TEXT,
  install_script TEXT,
  variables TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

// Migrasi kolom baru (aman dijalankan berulang)
const cols = db.prepare('PRAGMA table_info(servers)').all().map((c) => c.name);
if (!cols.includes('auto_restart'))
  db.exec('ALTER TABLE servers ADD COLUMN auto_restart INTEGER NOT NULL DEFAULT 1');
if (!cols.includes('max_restarts'))
  db.exec('ALTER TABLE servers ADD COLUMN max_restarts INTEGER NOT NULL DEFAULT 5');
if (!cols.includes('egg_id')) db.exec('ALTER TABLE servers ADD COLUMN egg_id INTEGER');
if (!cols.includes('startup_cmd')) db.exec('ALTER TABLE servers ADD COLUMN startup_cmd TEXT');
if (!cols.includes('env_json')) db.exec('ALTER TABLE servers ADD COLUMN env_json TEXT');
if (!cols.includes('external')) db.exec('ALTER TABLE servers ADD COLUMN external INTEGER NOT NULL DEFAULT 0');
if (!cols.includes('match_cmd')) db.exec('ALTER TABLE servers ADD COLUMN match_cmd TEXT');
if (!cols.includes('log_file')) db.exec('ALTER TABLE servers ADD COLUMN log_file TEXT');
if (!cols.includes('start_cmd')) db.exec('ALTER TABLE servers ADD COLUMN start_cmd TEXT');
if (!cols.includes('stop_cmd')) db.exec('ALTER TABLE servers ADD COLUMN stop_cmd TEXT');
if (!cols.includes('restart_cmd')) db.exec('ALTER TABLE servers ADD COLUMN restart_cmd TEXT');
if (!cols.includes('work_dir')) db.exec('ALTER TABLE servers ADD COLUMN work_dir TEXT');
if (!cols.includes('entry_file')) db.exec('ALTER TABLE servers ADD COLUMN entry_file TEXT');
if (!cols.includes('cpu_limit')) db.exec('ALTER TABLE servers ADD COLUMN cpu_limit INTEGER NOT NULL DEFAULT 0');
if (!cols.includes('disk_limit_mb')) db.exec('ALTER TABLE servers ADD COLUMN disk_limit_mb INTEGER NOT NULL DEFAULT 0');
if (!cols.includes('swap_mb')) db.exec('ALTER TABLE servers ADD COLUMN swap_mb INTEGER NOT NULL DEFAULT 0');
if (!cols.includes('backups_limit')) db.exec('ALTER TABLE servers ADD COLUMN backups_limit INTEGER NOT NULL DEFAULT 5');

module.exports = db;
