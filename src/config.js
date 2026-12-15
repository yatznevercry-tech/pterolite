const path = require('node:path');

module.exports = {
  PANEL_NAME: process.env.PANEL_NAME || 'PteroLite',
  HOST: process.env.PANEL_HOST || '127.0.0.1',
  PORT: Number(process.env.PANEL_PORT || 8080),
  DATA_DIR: process.env.PANEL_DATA_DIR || path.join(__dirname, '..', 'data'),
  TEMPLATE_DIR: path.join(__dirname, 'templates'),
  SERVERS_DIR: path.join(process.env.PANEL_DATA_DIR || path.join(__dirname, '..', 'data'), 'servers'),
  BACKUP_DIR: path.join(process.env.PANEL_DATA_DIR || path.join(__dirname, '..', 'data'), 'backups'),
  SESSION_TTL_MS: 12 * 60 * 60 * 1000,
};
