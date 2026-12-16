// Template bot WhatsApp / aplikasi Node.js
// - otomatis `npm install` bila package.json ada tapi node_modules belum
// - menjalankan ENTRY_FILE (dipilih di panel), `npm start`, atau entry package.json/index.js
// - console panel terhubung ke stdin/stdout proses
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');

function log(msg) {
  console.log('[node-bot] ' + msg);
}

function prepare() {
  if (fs.existsSync('package.json') && !fs.existsSync('node_modules')) {
    log('package.json ditemukan, menjalankan npm install...');
    try {
      execFileSync('npm', ['install', '--no-audit', '--no-fund'], { stdio: 'inherit' });
    } catch (e) {
      log('npm install gagal: ' + e.message);
    }
  }
}

function resolveCommand() {
  // 1) entry file pilihan dari panel (main.js / index.js / ...)
  const entry = process.env.ENTRY_FILE;
  if (entry && fs.existsSync(entry)) return { bin: process.execPath, args: [entry] };

  // 2) script start dari package.json
  if (fs.existsSync('package.json')) {
    try {
      const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
      if (pkg.scripts && pkg.scripts.start) return { bin: 'npm', args: ['start'] };
      if (pkg.main && fs.existsSync(pkg.main)) return { bin: process.execPath, args: [pkg.main] };
    } catch {
      /* abaikan package.json rusak */
    }
  }

  // 3) tebak entry point umum
  for (const f of ['index.js', 'main.js', 'bot.js', 'app.js']) {
    if (fs.existsSync(f)) return { bin: process.execPath, args: [f] };
  }
  return null;
}

prepare();
const cmd = resolveCommand();
if (!cmd) {
  console.error('[node-bot] Tidak ada file entry. Upload bot Anda lewat File Manager lalu start lagi.');
  process.exit(1);
}

log(`Menjalankan: ${cmd.bin} ${cmd.args.join(' ')}`);
const proc = spawn(cmd.bin, cmd.args, { stdio: ['pipe', 'pipe', 'pipe'] });

proc.stdout.on('data', (d) => process.stdout.write(d));
proc.stderr.on('data', (d) => process.stderr.write(d));
proc.on('exit', (code, signal) => {
  log(`proses berhenti (code=${code}, signal=${signal || '-'})`);
  process.exit(code ?? 1);
});

process.stdin.on('data', (d) => {
  try {
    proc.stdin.write(d);
  } catch {
    /* abaikan */
  }
});

process.on('SIGTERM', () => {
  try {
    proc.kill('SIGTERM');
  } catch {
    /* abaikan */
  }
  setTimeout(() => proc.kill('SIGKILL'), 15000);
});
