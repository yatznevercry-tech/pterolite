// Template server demo: web server sederhana + heartbeat
const http = require('node:http');

const port = Number(process.env.PORT || 3000);
const memory = process.env.MEMORY_MB || '?';

console.log(`Hello template jalan di port ${port} (batas memori ${memory} MB)`);
console.log('Waktu mulai:', new Date().toLocaleString('id-ID'));

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
  res.end(`Halo dari PteroLite!\nPort: ${port}\nWaktu: ${new Date().toLocaleString('id-ID')}\n`);
});

server.listen(port, '0.0.0.0', () => {
  console.log(`Listening di http://0.0.0.0:${port}`);
});

setInterval(() => {
  const rss = Math.round(process.memoryUsage().rss / 1048576);
  console.log(`heartbeat ${new Date().toLocaleTimeString('id-ID')} | RSS ${rss} MB`);
}, 15000);

process.on('SIGTERM', () => {
  console.log('SIGTERM diterima, menutup server...');
  server.close(() => process.exit(0));
});
