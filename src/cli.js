#!/usr/bin/env node
// CLI manajemen PteroLite: ensure-admin, passwd, list
const readline = require('node:readline/promises');
const db = require('./db');
const { hashPassword } = require('./auth');

const [, , cmd, ...args] = process.argv;

function ask(q, silent = false) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  if (silent) {
    // sembunyikan input password
    rl._writeToOutput = () => {};
  }
  return rl.question(q).finally(() => rl.close());
}

function setPassword(username, password) {
  const u = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  if (!u) {
    console.error(`User "${username}" tidak ditemukan.`);
    process.exit(1);
  }
  const { salt, hash } = hashPassword(password);
  db.prepare('UPDATE users SET salt = ?, hash = ? WHERE id = ?').run(salt, hash, u.id);
  console.log(`Password untuk "${username}" berhasil diubah.`);
}

async function main() {
  switch (cmd) {
    case 'ensure-admin': {
      const row = db.prepare('SELECT COUNT(*) AS n FROM users').get();
      if (row.n > 0) {
        console.log('Admin sudah ada, tidak ada perubahan.');
        return;
      }
      const pw = args[0] || process.env.ADMIN_PASSWORD || 'pterolite';
      const { salt, hash } = hashPassword(pw);
      db.prepare('INSERT INTO users (username, salt, hash, role) VALUES (?,?,?,?)').run(
        'admin',
        salt,
        hash,
        'admin'
      );
      console.log(`Admin dibuat -> username: admin | password: ${pw}`);
      return;
    }
    case 'passwd': {
      const username = args[0] || 'admin';
      let pw = args[1];
      if (!pw) {
        pw = await ask(`Password baru untuk "${username}": `, true);
        console.log('');
        const again = await ask('Ulangi password: ', true);
        console.log('');
        if (pw !== again) {
          console.error('Password tidak sama, batal.');
          process.exit(1);
        }
      }
      if (!pw || pw.length < 5) {
        console.error('Password minimal 5 karakter.');
        process.exit(1);
      }
      setPassword(username, pw);
      return;
    }
    case 'list': {
      for (const u of db.prepare('SELECT username, role, created_at FROM users').all()) {
        console.log(`${u.username.padEnd(16)} ${u.role.padEnd(8)} ${u.created_at}`);
      }
      return;
    }
    default:
      console.log('Pemakaian: node src/cli.js ensure-admin [password] | passwd [user] [password] | list');
  }
}

main();
