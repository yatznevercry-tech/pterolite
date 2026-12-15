// Template Minecraft (vanilla) - wrapper Node untuk server Java
const { spawn } = require('node:child_process');
const fs = require('node:fs');

const port = Number(process.env.PORT || 25565);
const memory = Math.max(512, Number(process.env.MEMORY_MB || 1024));
const jar = 'server.jar';

async function ensureJar() {
  if (fs.existsSync(jar)) return;
  console.log('[minecraft] Mengunduh server.jar terbaru dari Mojang...');
  const man = await (await fetch('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json')).json();
  const id = man.latest.release;
  const v = man.versions.find((x) => x.id === id);
  const meta = await (await fetch(v.url)).json();
  const buf = Buffer.from(await (await fetch(meta.downloads.server.url)).arrayBuffer());
  fs.writeFileSync(jar, buf);
  console.log(`[minecraft] Selesai: ${id} (${(buf.length / 1048576).toFixed(1)} MB)`);
}

async function main() {
  // Dengan menjalankan server ini Anda menyetujui EULA Mojang
  fs.writeFileSync('eula.txt', 'eula=true\n');
  if (!fs.existsSync('server.properties')) {
    fs.writeFileSync(
      'server.properties',
      [
        'motd=PteroLite Minecraft Server',
        `server-port=${port}`,
        'max-players=10',
        'online-mode=true',
        'view-distance=5',
        'simulation-distance=4',
        'spawn-protection=0',
      ].join('\n') + '\n'
    );
  }

  await ensureJar();

  const jvmMem = Math.max(512, memory - 128);
  console.log(`[minecraft] Menjalankan server di port ${port} dengan -Xmx${jvmMem}M`);
  const java = spawn('java', ['-Xms128M', `-Xmx${jvmMem}M`, '-jar', jar, 'nogui'], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  java.stdout.on('data', (d) => process.stdout.write(d));
  java.stderr.on('data', (d) => process.stderr.write(d));
  java.on('exit', (code, signal) => {
    console.log(`[minecraft] Java berhenti (code=${code}, signal=${signal || '-'})`);
    process.exit(code ?? 1);
  });

  // console dari panel -> stdin server Minecraft
  process.stdin.on('data', (d) => {
    try {
      java.stdin.write(d);
    } catch {
      /* abaikan */
    }
  });

  process.on('SIGTERM', () => {
    console.log('[minecraft] Mengirim "stop" ke server...');
    try {
      java.stdin.write('stop\n');
    } catch {
      /* abaikan */
    }
    setTimeout(() => java.kill('SIGKILL'), 30000);
  });
}

main().catch((e) => {
  console.error('[minecraft] Fatal:', e.message);
  process.exit(1);
});
