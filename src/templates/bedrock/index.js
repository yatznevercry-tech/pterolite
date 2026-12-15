// Template Minecraft Bedrock (BDS) - unduh resmi dari Mojang, jalankan native binary
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');

const port = Number(process.env.PORT || 19132);
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

async function latestUrl() {
  // Halaman minecraft.net dinamis; versi stabil dilacak di wiki resmi.
  // Wiki memblokir fetch Node, jadi pakai curl.
  const html = execFileSync(
    'curl',
    ['-sL', '-A', UA, 'https://minecraft.wiki/w/Bedrock_Dedicated_Server'],
    { maxBuffer: 20 * 1024 * 1024 }
  ).toString();
  const m = html.match(/bin-linux\/bedrock-server-([\d.]+)\.zip/);
  if (!m) throw new Error('Versi BDS tidak ditemukan');
  return `https://www.minecraft.net/bedrockdedicatedserver/bin-linux/bedrock-server-${m[1]}.zip`;
}

async function ensureServer() {
  if (fs.existsSync('bedrock_server')) return;
  console.log('[bedrock] Mengunduh Bedrock Dedicated Server dari Mojang...');
  const url = await latestUrl();
  console.log('[bedrock] Sumber:', url);
  execFileSync('curl', ['-sL', '-A', UA, '-o', 'bds.zip', url], { stdio: 'inherit' });
  const size = fs.statSync('bds.zip').size;
  console.log(`[bedrock] ${url.split('/').pop()} (${(size / 1048576).toFixed(1)} MB), mengekstrak...`);
  execFileSync('unzip', ['-o', '-q', 'bds.zip']);
  fs.rmSync('bds.zip', { force: true });
  console.log('[bedrock] Selesai diekstrak.');
}

function ensureProps() {
  const file = 'server.properties';
  if (!fs.existsSync(file)) return;
  let txt = fs.readFileSync(file, 'utf8');
  txt = txt.replace(/^server-port=.*/m, `server-port=${port}`);
  txt = txt.replace(/^online-mode=.*/m, 'online-mode=true');
  fs.writeFileSync(file, txt);
}

async function main() {
  await ensureServer();
  ensureProps();
  try {
    fs.chmodSync('bedrock_server', 0o755);
  } catch {
    /* abaikan */
  }

  console.log(`[bedrock] Menjalankan Bedrock server (UDP ${port})...`);
  const proc = spawn('./bedrock_server', [], {
    env: { ...process.env, LD_LIBRARY_PATH: '.' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  proc.stdout.on('data', (d) => process.stdout.write(d));
  proc.stderr.on('data', (d) => process.stderr.write(d));
  proc.on('exit', (code, signal) => {
    console.log(`[bedrock] Berhenti (code=${code}, signal=${signal || '-'})`);
    process.exit(code ?? 1);
  });

  // console dari panel -> stdin server
  process.stdin.on('data', (d) => {
    try {
      proc.stdin.write(d);
    } catch {
      /* abaikan */
    }
  });

  process.on('SIGTERM', () => {
    console.log('[bedrock] Mengirim "stop" ke server...');
    try {
      proc.stdin.write('stop\n');
    } catch {
      /* abaikan */
    }
    setTimeout(() => proc.kill('SIGKILL'), 30000);
  });
}

main().catch((e) => {
  console.error('[bedrock] Fatal:', e.message);
  process.exit(1);
});
