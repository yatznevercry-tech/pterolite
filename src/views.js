const config = require('./config');

const css = `
:root{--bg:#0f1218;--card:#171c26;--line:#232b3a;--txt:#e6e9ef;--mut:#8b93a5;--acc:#4f8cff;--ok:#2ecc71;--warn:#f1c40f;--err:#e74c3c}
*{box-sizing:border-box}body{margin:0;font-family:system-ui,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--txt)}
a{color:var(--acc);text-decoration:none}
.app{display:flex;min-height:100vh}
.side{width:230px;background:var(--card);border-right:1px solid var(--line);padding:18px 12px;display:flex;flex-direction:column;gap:6px;position:sticky;top:0;height:100vh;flex-shrink:0}
.side .brand{font-weight:800;font-size:18px;letter-spacing:.5px;padding:4px 12px 14px}.side .brand span{color:var(--acc)}
.side nav{display:flex;flex-direction:column;gap:4px}
.side nav a{display:block;padding:10px 12px;border-radius:9px;color:var(--mut);font-size:14px;font-weight:600}
.side nav a:hover{background:rgba(255,255,255,.04);color:var(--txt)}
.side nav a.active{background:rgba(79,140,255,.14);color:var(--acc)}
.side .foot{margin-top:auto;padding:10px 12px;font-size:13px;color:var(--mut);border-top:1px solid var(--line)}
.main{flex:1;padding:24px 28px;max-width:1150px;width:100%}
.page h1{font-size:20px;margin:0 0 4px}.page .sub{color:var(--mut);font-size:13px;margin:0 0 18px}
.hidden{display:none!important}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin-bottom:20px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px 16px}
.card .k{color:var(--mut);font-size:12px;text-transform:uppercase;letter-spacing:.6px}
.card .v{font-size:22px;font-weight:700;margin-top:6px}
.card .s{color:var(--mut);font-size:12px;margin-top:4px}
h2{font-size:15px;margin:22px 0 10px}
table{width:100%;border-collapse:collapse;background:var(--card);border:1px solid var(--line);border-radius:12px;overflow:hidden}
th,td{padding:10px 12px;text-align:left;border-bottom:1px solid var(--line);font-size:14px}
th{color:var(--mut);font-weight:600;font-size:12px;text-transform:uppercase;letter-spacing:.5px}
tr:last-child td{border-bottom:none}
.badge{padding:3px 9px;border-radius:20px;font-size:12px;font-weight:600}
.b-on{background:rgba(46,204,113,.15);color:var(--ok)}.b-off{background:rgba(139,147,165,.15);color:var(--mut)}
button{background:var(--acc);color:#fff;border:0;border-radius:8px;padding:8px 13px;font-size:13px;font-weight:600;cursor:pointer}
button.ghost{background:transparent;border:1px solid var(--line);color:var(--txt)}
button.danger{background:transparent;border:1px solid var(--err);color:var(--err)}
button:disabled{opacity:.4;cursor:not-allowed}
input,select,textarea{background:#0d1016;border:1px solid var(--line);color:var(--txt);border-radius:8px;padding:9px 11px;font-size:14px;width:100%}
label{font-size:12px;color:var(--mut);display:block;margin-bottom:4px}
form.row{display:grid;gap:8px;align-items:end;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px;margin-bottom:8px}
.login{max-width:360px;margin:14vh auto;background:var(--card);border:1px solid var(--line);border-radius:14px;padding:26px}
.login h1{margin:0 0 6px;font-size:20px}.login p{color:var(--mut);font-size:13px;margin:0 0 18px}
.login input{margin-bottom:10px}.login button{width:100%;padding:10px}
.err{color:var(--err);font-size:13px;margin-bottom:8px}
pre.console{background:#0a0d12;border:1px solid var(--line);border-radius:12px;padding:12px;height:300px;overflow:auto;font-size:12.5px;line-height:1.5;white-space:pre-wrap;margin:0}
.mut{color:var(--mut)}.right{text-align:right}
.toolbar{display:flex;gap:8px;align-items:center;margin-bottom:10px;flex-wrap:wrap}
.toolbar select{width:auto;min-width:200px}
@media(max-width:760px){.app{flex-direction:column}.side{width:100%;height:auto;position:static;flex-direction:row;flex-wrap:wrap;align-items:center}.side nav{flex-direction:row;flex-wrap:wrap}.side .foot{margin-left:auto;border:0;padding:0}.main{padding:16px}}
`;

const layout = (title, body, user) => `<!doctype html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} - ${config.PANEL_NAME}</title><style>${css}</style></head>
<body>
${body}
${user ? `<script>
async function logout(){await fetch('/logout',{method:'POST'});location.href='/login'}
document.querySelectorAll('[data-logout]').forEach(b => b.onclick = logout);
</script>` : ''}
</body></html>`;

const loginPage = (error = '') => layout(
  'Masuk',
  `<div class="login">
    <h1>Masuk Panel</h1>
    <p>Kelola server Anda dari sandbox.</p>
    ${error ? `<div class="err">${error}</div>` : ''}
    <form method="post" action="/login">
      <label>Username</label><input name="username" value="admin" autocomplete="username">
      <label>Password</label><input name="password" type="password" autocomplete="current-password" autofocus>
      <button type="submit">Masuk</button>
    </form>
  </div>`
);

const dashPage = (user) => layout(
  'Dashboard',
  `<div class="app">
  <aside class="side">
    <div class="brand">Ptero<span>Lite</span></div>
    <nav>
      <a href="#dashboard" data-page="dashboard" class="active">Dashboard</a>
      <a href="#servers" data-page="servers">Servers</a>
      <a href="#console" data-page="console">Console</a>
      <a href="#files" data-page="files">Files</a>
      <a href="#backup" data-page="backup">Backup &amp; Jadwal</a>
      <a href="#eggs" data-page="eggs">Eggs</a>
    </nav>
    <div class="foot">${user.username} · <a href="#" data-logout>keluar</a></div>
  </aside>

  <main class="main">

  <!-- DASHBOARD -->
  <section id="page-dashboard" class="page">
    <h1>Dashboard</h1>
    <p class="sub">Ringkasan sandbox dan panel PteroLite.</p>
    <div class="grid">
      <div class="card"><div class="k">RAM</div><div class="v" id="s-ram">-</div><div class="s" id="s-ram2">memuat...</div></div>
      <div class="card"><div class="k">CPU</div><div class="v" id="s-cpu">-</div><div class="s">limit 1,25 core</div></div>
      <div class="card"><div class="k">Disk</div><div class="v" id="s-disk">-</div><div class="s" id="s-disk2">memuat...</div></div>
      <div class="card"><div class="k">Uptime Panel</div><div class="v" id="s-up">-</div><div class="s">PteroLite v0.2</div></div>
      <div class="card"><div class="k">Akses Publik</div><div class="v" id="s-tunnel" style="font-size:13px">-</div><div class="s">tunnel otomatis</div></div>
    </div>
  </section>

  <!-- SERVERS -->
  <section id="page-servers" class="page hidden">
    <h1>Servers</h1>
    <p class="sub">Buat dan kelola server atau pantau proses yang sudah jalan.</p>

    <h2>Buat Server</h2>
    <form class="row" style="grid-template-columns:1.4fr 1.2fr 1.2fr .7fr .7fr auto" onsubmit="return createServer(event)">
      <div><label>Nama</label><input name="name" placeholder="bot-wa" required></div>
      <div><label>Template</label><select name="template"><option value="hello">hello (web demo)</option><option value="minecraft">minecraft (Java)</option><option value="bedrock">bedrock (Bedrock)</option><option value="node-bot">node-bot (bot WA JS)</option><option value="python-bot">python-bot (bot WA Python)</option></select></div>
      <div><label>Egg (opsional)</label><select name="egg_id" id="egg-select" onchange="renderEggVars()"><option value="">-</option></select></div>
      <div><label>Port</label><input name="port" type="number" placeholder="auto"></div>
      <div><label>RAM (MB)</label><input name="memory" type="number" value="256"></div>
      <div><button type="submit">Buat</button></div>
      <div id="egg-vars" style="grid-column:1/-1;display:flex;gap:10px;flex-wrap:wrap"></div>
    </form>
    <p class="sub" style="margin-top:-2px">Setelan lain (entry file, CPU, disk, backup, dll.) diatur per server lewat tombol Pengaturan di tabel.</p>

    <h2>Pantau Proses Eksternal</h2>
    <form class="row" style="grid-template-columns:repeat(3,1fr)" onsubmit="return addExternal(event)">
      <div><label>Nama pantauan</label><input name="name" placeholder="bot-xorizn" required></div>
      <div><label>Pola command line</label><input name="match" placeholder="npm start" required></div>
      <div><label>Folder kerja</label><input name="workdir" placeholder="/root/projects/xorizn-bot"></div>
      <div><label>Log file (opsional)</label><input name="logfile" placeholder="/root/projects/xorizn-bot/bot.log"></div>
      <div><label>Start</label><input name="startcmd" placeholder="./run.sh start"></div>
      <div><label>Stop</label><input name="stopcmd" placeholder="./run.sh stop"></div>
      <div><label>Restart</label><input name="restartcmd" placeholder="./run.sh restart"></div>
      <div style="display:flex;align-items:end"><button type="submit" class="ghost">Pantau</button></div>
    </form>

    <h2>Daftar</h2>
    <table>
      <thead><tr><th>Nama</th><th>Tipe</th><th>Port</th><th>RAM · CPU</th><th>Status</th><th class="right">Aksi</th></tr></thead>
      <tbody id="servers"><tr><td colspan="6" class="mut">memuat...</td></tr></tbody>
    </table>

    <h2>Pengaturan Server</h2>
    <div class="card" id="settings-card" style="display:none">
      <div style="display:flex;justify-content:space-between;margin-bottom:10px">
        <b id="set-title">-</b><span id="set-type" class="mut"></span>
      </div>
      <div class="row" id="set-fields" style="grid-template-columns:repeat(3,1fr);background:transparent;border:0;padding:0;margin:0"></div>
      <div style="display:flex;gap:8px;margin-top:12px">
        <button onclick="saveSettings()">Simpan</button>
        <button class="danger" onclick="hapusDariSettings()">Hapus Server</button>
      </div>
    </div>
  </section>

  <!-- CONSOLE -->
  <section id="page-console" class="page hidden">
    <h1>Console</h1>
    <p class="sub">Log live dan kirim perintah ke proses server.</p>
    <div class="toolbar">
      <select id="console-server" onchange="openConsole(this.value, this.selectedOptions[0]?.textContent)"><option value="">pilih server...</option></select>
      <span id="c-state" class="badge b-off">offline</span>
      <span id="c-title" class="mut"></span>
      <button class="ghost" style="margin-left:auto" onclick="document.getElementById('console').textContent=''">Bersihkan</button>
    </div>
    <pre class="console" id="console">(kosong)</pre>
    <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
      <button data-act="start" onclick="actConsole(this.dataset.act)">Start</button>
      <button class="danger" data-act="stop" onclick="actConsole(this.dataset.act)">Stop</button>
      <button class="ghost" data-act="restart" onclick="actConsole(this.dataset.act)">Restart</button>
    </div>
    <div style="display:flex;gap:8px;margin-top:8px">
      <input id="c-input" placeholder="kirim perintah ke server..." onkeydown="if(event.key==='Enter') sendInput()">
      <button onclick="sendInput()">Kirim</button>
    </div>
  </section>

  <!-- FILES -->
  <section id="page-files" class="page hidden">
    <h1>File Manager</h1>
    <p class="sub">Jelajahi dan edit file tiap server.</p>
    <div class="toolbar">
      <select id="files-server" onchange="openFiles(this.value, this.selectedOptions[0]?.textContent)"><option value="">pilih server...</option></select>
      <span id="f-path" class="mut" style="font-size:12px"></span>
      <span id="f-title" class="mut"></span>
    </div>
    <div class="card">
      <div id="f-list" class="mut" style="max-height:240px;overflow:auto">(kosong)</div>
      <div style="display:flex;gap:8px;margin-top:10px">
        <input id="f-new" placeholder="nama file/folder baru">
        <button onclick="newFile()">Buat File</button>
        <button class="ghost" onclick="newFolder()">Folder</button>
      </div>
      <textarea id="f-editor" class="console" style="height:150px;margin-top:8px;font-family:monospace" placeholder="pilih file untuk diedit..."></textarea>
      <div style="display:flex;gap:8px;margin-top:8px">
        <button onclick="saveFile()">Simpan</button>
        <button class="danger" onclick="deletePath()">Hapus</button>
      </div>
    </div>
  </section>

  <!-- BACKUP & JADWAL -->
  <section id="page-backup" class="page hidden">
    <h1>Backup &amp; Jadwal</h1>
    <p class="sub">Backup per server (lokal / GitHub) dan tugas otomatis.</p>
    <div class="toolbar">
      <select id="backup-server" onchange="openBackup(this.value, this.selectedOptions[0]?.textContent)"><option value="">pilih server...</option></select>
      <button onclick="doBackup()">Buat Backup</button>
      <button class="ghost" onclick="testNotify()">Tes Notifikasi</button>
    </div>
    <div class="card"><div id="b-list" class="mut">(kosong)</div></div>

    <h2>Jadwal Otomatis</h2>
    <form class="row" style="grid-template-columns:2fr 1.2fr .8fr auto" onsubmit="return addSchedule(event)">
      <div><label>Server</label><select name="server_id" id="sch-server"></select></div>
      <div><label>Aksi</label><select name="action"><option value="backup">backup</option><option value="restart">restart</option><option value="start">start</option><option value="stop">stop</option></select></div>
      <div><label>Interval (menit)</label><input name="interval" type="number" value="60" min="1"></div>
      <div><button type="submit">Tambah</button></div>
    </form>
    <div id="sch-list" class="mut">(belum ada jadwal)</div>
  </section>

  <!-- EGGS -->
  <section id="page-eggs" class="page hidden">
    <h1>Eggs</h1>
    <p class="sub">Egg Pterodactyl (PTDL v1/v2): startup, variabel, stop command, dan install script otomatis diterjemahkan.</p>
    <textarea id="egg-json" class="console" style="height:140px;font-family:monospace" placeholder='{"name":"Paper","startup":"java -Xmx{{SERVER_MEMORY}}M -jar {{SERVER_JARFILE}}","config":{"stop":"stop"},"variables":[{"env_variable":"SERVER_JARFILE","default_value":"server.jar"}]}'></textarea>
    <div style="display:flex;gap:8px;margin-top:8px"><button onclick="uploadEgg()">Upload Egg</button></div>
    <div id="egg-list" class="mut" style="margin-top:12px">(belum ada egg)</div>
  </section>

  </main>
</div>

<script>
// ── Navigasi halaman ─────────────────────────────────────
function showPage(name){
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('hidden', p.id !== 'page-' + name));
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('active', a.dataset.page === name));
  if (history.replaceState) history.replaceState(null, '', '#' + name);
}
document.querySelectorAll('nav a').forEach(a => a.onclick = (e) => { e.preventDefault(); showPage(a.dataset.page); });
showPage((location.hash || '#dashboard').slice(1));

let current = null, ws = null;
const api = async (url, opts) => (await fetch(url, opts)).json();
function fmtBytes(b){ const u=['B','KB','MB','GB','TB']; let i=0; while(b>=1024&&i<u.length-1){b/=1024;i++} return b.toFixed(1)+' '+u[i]; }

// ── Statistik ────────────────────────────────────────────
async function loadStats(){
  const s = await api('/api/status');
  document.getElementById('s-ram').textContent = fmtBytes(s.mem.used);
  document.getElementById('s-ram2').textContent = 'dari ' + fmtBytes(s.mem.max) + ' • cache ' + fmtBytes(s.mem.cache);
  document.getElementById('s-cpu').textContent = s.cpu.load.toFixed(2);
  document.getElementById('s-disk').textContent = fmtBytes(s.disk.free);
  document.getElementById('s-disk2').textContent = 'sisa dari ' + fmtBytes(s.disk.total);
  document.getElementById('s-up').textContent = Math.floor(s.uptime/60) + ' menit';
  document.getElementById('s-tunnel').innerHTML = s.tunnel
    ? '<a href="' + s.tunnel + '" target="_blank">' + s.tunnel.replace('https://','') + '</a>'
    : '<span class="mut">tidak aktif</span>';
}

// ── Daftar server ───────────────────────────────────────
async function loadServers(){
  const list = await api('/api/servers');
  const tb = document.getElementById('servers');
  if(!list.length){ tb.innerHTML = '<tr><td colspan="6" class="mut">belum ada server</td></tr>'; }
  else tb.innerHTML = list.map(s => {
    const ram = s.running ? Math.round((s.rss||0)/1048576) + ' MB · ' + Math.round(s.cpu||0) + '%' : '-';
    const badge = s.running ? '<span class="badge b-on">running</span>' : '<span class="badge b-off">stopped</span>';
    let acts = '';
    if (s.external) {
      acts = '<button data-id="' + s.id + '" data-act="start" onclick="act(this.dataset.id,this.dataset.act)">Start</button>' +
             '<button class="danger" data-id="' + s.id + '" data-act="stop" onclick="act(this.dataset.id,this.dataset.act)">Stop</button>' +
             '<button class="ghost" data-id="' + s.id + '" data-act="restart" onclick="act(this.dataset.id,this.dataset.act)">Restart</button>' +
             '<button class="ghost" data-id="' + s.id + '" data-n="' + s.name + '" onclick="openConsole(this.dataset.id,this.dataset.n);showPage(this.dataset.page)" data-page="console">Console</button>' +
             '<button class="ghost" data-id="' + s.id + '" onclick="openSettings(this.dataset.id)">Pengaturan</button>' +
             '<button class="danger" data-id="' + s.id + '" onclick="del(this.dataset.id)">Hapus</button>';
    } else {
      acts = (s.running
          ? '<button class="danger" data-id="' + s.id + '" data-act="stop" onclick="act(this.dataset.id,this.dataset.act)">Stop</button>'
          : '<button data-id="' + s.id + '" data-act="start" onclick="act(this.dataset.id,this.dataset.act)">Start</button>') +
        '<button class="ghost" data-id="' + s.id + '" data-n="' + s.name + '" onclick="openConsole(this.dataset.id,this.dataset.n);showPage(\\'console\\')">Console</button>' +
        '<button class="ghost" data-id="' + s.id + '" data-n="' + s.name + '" onclick="openFiles(this.dataset.id,this.dataset.n);showPage(\\'files\\')">Files</button>' +
        '<button class="ghost" data-id="' + s.id + '" data-n="' + s.name + '" onclick="openBackup(this.dataset.id,this.dataset.n);showPage(\\'backup\\')">Backup</button>' +
        (s.egg_id ? '<button class="ghost" data-id="' + s.id + '" onclick="installServer(this.dataset.id)">Install</button>' : '') +
        '<button class="ghost" data-id="' + s.id + '" onclick="openSettings(this.dataset.id)">Pengaturan</button>' +
        '<button class="danger" data-id="' + s.id + '" onclick="del(this.dataset.id)">Hapus</button>';
    }
    return '<tr><td><a href="#" data-id="' + s.id + '" onclick="openSettings(this.dataset.id);return false"><b>' + esc(s.name) + '</b></a></td><td>' + (s.external ? 'external' : s.template) + '</td><td>' + (s.external ? '-' : s.port) + '</td><td>' + ram + '</td><td>' + badge + '</td><td class="right" style="white-space:nowrap">' + acts + '</td></tr>';
  }).join('');

  // isi pemilih server di tiap halaman
  for (const [selId, fn] of [['console-server','openConsole'],['files-server','openFiles'],['backup-server','openBackup']]) {
    const sel = document.getElementById(selId);
    if (!sel) continue;
    const cur = sel.value;
    sel.innerHTML = '<option value="">pilih server...</option>' +
      list.map(s => '<option value="' + s.id + '">' + esc(s.name) + '</option>').join('');
    sel.value = cur;
  }
  document.getElementById('sch-server').innerHTML =
    list.filter(s => !s.external).map(s => '<option value="' + s.id + '">' + esc(s.name) + '</option>').join('');
}

async function createServer(ev){
  ev.preventDefault(); const f = ev.target;
  const vars = {};
  document.querySelectorAll('#egg-vars input').forEach(i => { vars[i.dataset.env] = i.value; });
  const res = await api('/api/servers', {method:'POST', headers:{'content-type':'application/json'},
    body: JSON.stringify({name:f.name.value, template:f.template.value, port:f.port.value, memory:f.memory.value, egg_id: f.egg_id.value || undefined, variables: vars})});
  if(res.error) alert(res.error); else { f.reset(); document.getElementById('egg-vars').innerHTML = ''; loadServers(); }
  return false;
}

async function addExternal(ev){
  ev.preventDefault();
  const f = ev.target;
  const r = await api('/api/servers', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({name:f.name.value, external:true, match_cmd:f.match.value, log_file:f.logfile.value, start_cmd:f.startcmd.value, stop_cmd:f.stopcmd.value, restart_cmd:f.restartcmd.value, work_dir:f.workdir.value})});
  if (r.error) alert(r.error); else { f.reset(); loadServers(); }
  return false;
}

async function act(id, action){
  const res = await api('/api/servers/'+id+'/'+action, {method:'POST'});
  if(res.error) alert(res.error);
  loadServers();
}
async function del(id){ if(!confirm('Hapus server?')) return; await api('/api/servers/'+id,{method:'DELETE'}); loadServers(); }

// ── Console ─────────────────────────────────────────────
function openConsole(id, name){
  if (!id) return;
  current = id;
  document.getElementById('console-server').value = id;
  document.getElementById('c-title').textContent = name || '';
  const c = document.getElementById('console'); c.textContent = '';
  if (ws) { try { ws.close(); } catch {} }
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(proto + '://' + location.host + '/ws/console?id=' + id);
  const st = document.getElementById('c-state');
  ws.onopen = () => { st.textContent = 'live'; st.className = 'badge b-on'; };
  ws.onclose = () => { st.textContent = 'offline'; st.className = 'badge b-off'; };
  ws.onmessage = (ev) => {
    const d = JSON.parse(ev.data);
    if (d.line) { c.textContent += d.line + '\\n'; c.scrollTop = c.scrollHeight; }
  };

  // bersihkan console otomatis tiap 5 menit
  clearInterval(window._autoClear);
  window._autoClear = setInterval(() => {
    const cc = document.getElementById('console');
    if (cc && ws && ws.readyState === 1) cc.textContent = '[console dibersihkan otomatis]\\n';
  }, 300000);
}
function sendInput(){
  const inp = document.getElementById('c-input');
  if (!ws || ws.readyState !== 1 || !inp.value.trim()) return;
  ws.send(JSON.stringify({ type: 'input', data: inp.value }));
  inp.value = '';
}

// ── File manager ────────────────────────────────────────
let fServer = null, fDir = '', fFile = '';
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function openFiles(id, name){
  if (!id) return;
  fServer = id; fDir = ''; fFile = '';
  document.getElementById('files-server').value = id;
  document.getElementById('f-title').textContent = name || '';
  document.getElementById('f-editor').value = '';
  loadFiles();
}
async function loadFiles(){
  if (fServer === null) return;
  const r = await api('/api/servers/' + fServer + '/files?path=' + encodeURIComponent(fDir));
  document.getElementById('f-path').textContent = '/' + fDir;
  const el = document.getElementById('f-list');
  if (!r.entries) { el.textContent = r.error || '(kosong)'; return; }
  const rows = [];
  if (fDir) rows.push('<div style="padding:3px 0"><a href="#" data-n=".." onclick="navDir(this.dataset.n);return false">.. (naik)</a></div>');
  for (const e of r.entries) {
    rows.push(
      '<div style="display:flex;gap:8px;padding:3px 0;border-bottom:1px solid #1c2230">' +
      '<a href="#" style="flex:1" data-n="' + esc(e.name) + '" onclick="' + (e.dir ? 'navDir' : 'editFile') + '(this.dataset.n);return false">' +
      (e.dir ? '[dir] ' : '[file] ') + esc(e.name) + '</a>' +
      '<span class="mut" style="font-size:12px">' + fmtBytes(e.size) + '</span></div>'
    );
  }
  el.innerHTML = rows.join('') || '(folder kosong)';
}
function navDir(name){
  if (name === '..') fDir = fDir.split('/').slice(0, -1).join('/');
  else fDir = fDir ? fDir + '/' + name : name;
  loadFiles();
}
async function editFile(name){
  fFile = fDir ? fDir + '/' + name : name;
  const r = await api('/api/servers/' + fServer + '/files/read?path=' + encodeURIComponent(fFile));
  document.getElementById('f-editor').value = r.content ?? (r.error || '');
}
async function saveFile(){
  if (!fFile) return alert('Pilih file dulu');
  const r = await api('/api/servers/' + fServer + '/files/write', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({path: fFile, content: document.getElementById('f-editor').value})});
  if (r.error) alert(r.error); else loadFiles();
}
async function deletePath(){
  const target = fFile || fDir;
  if (!target) return alert('Pilih file/folder dulu');
  if (!confirm('Hapus ' + target + '?')) return;
  await api('/api/servers/' + fServer + '/files?path=' + encodeURIComponent(target), {method:'DELETE'});
  if (fFile === target) { fFile = ''; document.getElementById('f-editor').value = ''; }
  loadFiles();
}
async function newFile(){
  const name = document.getElementById('f-new').value.trim();
  if (!name) return;
  const target = fDir ? fDir + '/' + name : name;
  const r = await api('/api/servers/' + fServer + '/files/write', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({path: target, content: ''})});
  if (!r.error) { fFile = target; document.getElementById('f-new').value = ''; document.getElementById('f-editor').value = ''; loadFiles(); }
}
async function newFolder(){
  const name = document.getElementById('f-new').value.trim();
  if (!name) return;
  await api('/api/servers/' + fServer + '/files/mkdir', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({path: fDir ? fDir + '/' + name : name})});
  document.getElementById('f-new').value = '';
  loadFiles();
}

// ── Backup & jadwal ─────────────────────────────────────
let bServer = null;
async function openBackup(id, name){
  if (!id) return;
  bServer = id;
  document.getElementById('backup-server').value = id;
  document.getElementById('b-list').dataset.name = name || '';
  loadBackups();
}
async function loadBackups(){
  if (bServer === null) return;
  const list = await api('/api/servers/' + bServer + '/backups');
  const el = document.getElementById('b-list');
  el.innerHTML = list.length ? list.map(b =>
    '<div style="display:flex;gap:8px;align-items:center;padding:4px 0;border-bottom:1px solid #1c2230">' +
    '<span style="flex:1">' + esc(b.name) + '</span><span class="mut">' + fmtBytes(b.size) + '</span>' +
    '<button class="ghost" data-n="' + b.name + '" onclick="restoreBackup(this.dataset.n)">Restore</button>' +
    '<button class="ghost" data-n="' + b.name + '" onclick="uploadBackup(this.dataset.n)">Ke GitHub</button>' +
    '<button class="danger" data-n="' + b.name + '" onclick="delBackup(this.dataset.n)">Hapus</button></div>'
  ).join('') : '(belum ada backup)';
}
async function doBackup(){
  if (!bServer) return alert('Pilih server dulu');
  const r = await api('/api/servers/' + bServer + '/backups', {method:'POST'});
  if (r.error) alert(r.error);
  loadBackups();
}
async function uploadBackup(name){ const r = await api('/api/servers/' + bServer + '/backups/' + encodeURIComponent(name) + '/upload', {method:'POST'}); alert(r.error || ('Ter-upload: ' + r.url)); }
async function restoreBackup(name){ if (!confirm('Restore ' + name + '? File server akan ditimpa.')) return; const r = await api('/api/servers/' + bServer + '/backups/' + encodeURIComponent(name) + '/restore', {method:'POST'}); alert(r.error || 'Restore selesai'); }
async function delBackup(name){ if (!confirm('Hapus backup?')) return; await api('/api/servers/' + bServer + '/backups/' + encodeURIComponent(name), {method:'DELETE'}); loadBackups(); }
async function testNotify(){ const r = await api('/api/notify/test', {method:'POST'}); alert(r.error || ('Terkirim via ' + (r.channels || []).join(', '))); }
async function loadSchedules(){
  const list = await api('/api/schedules');
  const el = document.getElementById('sch-list');
  el.innerHTML = list.length ? list.map(s =>
    '<div style="display:flex;gap:8px;align-items:center;padding:4px 0;border-bottom:1px solid #1c2230">' +
    '<span style="flex:1">' + esc(s.server_name || ('#' + s.server_id)) + ' · ' + s.action + ' tiap ' + s.interval_minutes + ' menit</span>' +
    '<span class="mut" style="font-size:12px">terakhir: ' + (s.last_run || '-') + '</span>' +
    '<button class="danger" data-id="' + s.id + '" onclick="delSchedule(this.dataset.id)">Hapus</button></div>'
  ).join('') : '(belum ada jadwal)';
}
async function addSchedule(ev){
  ev.preventDefault();
  const f = ev.target;
  const r = await api('/api/schedules', {method:'POST', headers:{'content-type':'application/json'},
    body: JSON.stringify({server_id: Number(f.server_id.value), action: f.action.value, interval_minutes: Number(f.interval.value)})});
  if (r.error) alert(r.error);
  loadSchedules();
  return false;
}
async function delSchedule(id){ await api('/api/schedules/' + id, {method:'DELETE'}); loadSchedules(); }

// ── Egg ─────────────────────────────────────────────────
let eggCache = [];
async function loadEggs(){
  eggCache = await api('/api/eggs');
  const sel = document.getElementById('egg-select');
  const cur = sel.value;
  sel.innerHTML = '<option value="">-</option>' + eggCache.map(e => '<option value="' + e.id + '">' + esc(e.name) + '</option>').join('');
  sel.value = cur;
  const el = document.getElementById('egg-list');
  el.innerHTML = eggCache.length ? eggCache.map(e =>
    '<div style="display:flex;gap:8px;align-items:center;padding:4px 0;border-bottom:1px solid #1c2230">' +
    '<span style="flex:1">' + esc(e.name) + ' <span class="mut" style="font-size:12px">' + (e.variables || []).length + ' variabel' + (e.install_script ? ' · ada install' : '') + '</span></span>' +
    '<button class="danger" data-id="' + e.id + '" onclick="delEgg(this.dataset.id)">Hapus</button></div>'
  ).join('') : '(belum ada egg)';
}
function renderEggVars(){
  const id = Number(document.getElementById('egg-select').value);
  const egg = eggCache.find(e => e.id === id);
  const el = document.getElementById('egg-vars');
  if (!egg) { el.innerHTML = ''; return; }
  el.innerHTML = (egg.variables || []).filter(v => v.user_viewable !== false).map(v =>
    '<div style="min-width:180px;flex:1"><label>' + esc(v.name || v.env_variable) + '</label>' +
    '<input data-env="' + esc(v.env_variable) + '" value="' + esc(v.default_value ?? '') + '"></div>'
  ).join('');
}
async function uploadEgg(){
  const raw = document.getElementById('egg-json').value.trim();
  if (!raw) return;
  let egg;
  try { egg = JSON.parse(raw); } catch (e) { return alert('JSON tidak valid: ' + e.message); }
  const r = await api('/api/eggs', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify(egg)});
  if (r.error) return alert(r.error);
  document.getElementById('egg-json').value = '';
  loadEggs();
}
async function delEgg(id){ if (!confirm('Hapus egg?')) return; await api('/api/eggs/' + id, {method:'DELETE'}); loadEggs(); }
async function installServer(id){
  const c = document.getElementById('console');
  c.textContent = 'Menjalankan install script...';
  const r = await api('/api/servers/' + id + '/install', {method:'POST'});
  c.textContent = r.output || r.error || '(selesai)';
  c.scrollTop = c.scrollHeight;
}

async function actConsole(action){
  if (current === null) return alert('Pilih server dulu');
  const r = await api('/api/servers/' + current + '/' + action, {method:'POST'});
  if (r.error) alert(r.error);
  else if (r.output) document.getElementById('console').textContent += '\\n' + r.output;
  loadServers();
}

// ── Pengaturan per server (field menyesuaikan jenis) ────
let settingsId = null;
async function openSettings(id){
  const list = await api('/api/servers');
  const s = list.find(x => String(x.id) === String(id));
  if (!s) return;
  settingsId = s.id;
  document.getElementById('settings-card').style.display = '';
  document.getElementById('set-title').textContent = s.name;
  document.getElementById('set-type').textContent = s.external ? 'proses eksternal' : ('template ' + s.template);
  const field = (name, label, val) => '<div><label>' + label + '</label><input name="' + name + '" value="' + esc(val ?? '') + '"></div>';
  const f = [];
  if (s.external) {
    f.push(field('work_dir','Folder kerja', s.work_dir));
    f.push(field('log_file','Log file', s.log_file));
    f.push(field('start_cmd','Start command', s.start_cmd));
    f.push(field('stop_cmd','Stop command', s.stop_cmd));
    f.push(field('restart_cmd','Restart command', s.restart_cmd));
  } else {
    f.push(field('port','Port', s.port));
    f.push(field('entry_file','Entry file', s.entry_file));
  }
  f.push(field('memory_mb','RAM (MB)', s.memory_mb));
  f.push(field('cpu_limit','CPU limit (%)', s.cpu_limit));
  f.push(field('disk_limit_mb','Disk (MB)', s.disk_limit_mb));
  f.push(field('backups_limit','Maks backup', s.backups_limit));
  f.push('<div><label>Auto-restart</label><select name="auto_restart"><option value="1"' + (s.auto_restart ? ' selected' : '') + '>aktif</option><option value="0"' + (!s.auto_restart ? ' selected' : '') + '>mati</option></select></div>');
  document.getElementById('set-fields').innerHTML = f.join('');
  document.getElementById('settings-card').scrollIntoView({behavior:'smooth'});
}
async function saveSettings(){
  const data = {};
  document.querySelectorAll('#set-fields input, #set-fields select').forEach(i => { data[i.name] = i.value; });
  const r = await api('/api/servers/' + settingsId, {method:'PATCH', headers:{'content-type':'application/json'}, body: JSON.stringify(data)});
  alert(r.error || 'Setelan tersimpan');
  loadServers();
}
async function hapusDariSettings(){
  if (!confirm('Hapus server ini?')) return;
  await api('/api/servers/' + settingsId, {method:'DELETE'});
  document.getElementById('settings-card').style.display = 'none';
  loadServers();
}

loadStats(); loadServers(); loadSchedules(); loadEggs();
setInterval(loadStats, 5000);
setInterval(loadServers, 10000);
</script>`,
  user
);

module.exports = { loginPage, dashPage };
