// Template bot WhatsApp / aplikasi Python
// - otomatis `pip install -r requirements.txt` bila ada
// - menjalankan main.py / bot.py / index.py
// - console panel terhubung ke stdin/stdout proses
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');

function log(msg) {
  console.log('[python-bot] ' + msg);
}

if (fs.existsSync('requirements.txt')) {
  log('requirements.txt ditemukan, menjalankan pip install...');
  try {
    execFileSync('python3', ['-m', 'pip', 'install', '--quiet', '-r', 'requirements.txt'], {
      stdio: 'inherit',
    });
  } catch (e) {
    log('pip install gagal: ' + e.message);
  }
}

const entry = ['main.py', 'bot.py', 'index.py', 'app.py'].find((f) => fs.existsSync(f));
if (!entry) {
  console.error('[python-bot] Tidak ada main.py/bot.py/index.py. Upload bot Anda lewat File Manager lalu start lagi.');
  process.exit(1);
}

log(`Menjalankan: python3 ${entry}`);
const proc = spawn('python3', ['-u', entry], { stdio: ['pipe', 'pipe', 'pipe'] });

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
