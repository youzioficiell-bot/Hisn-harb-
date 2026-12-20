// حصن الحرب — سيرفر واحد يقدّم اللعبة ويربط اللاعبين (بدون أي مكتبات خارجية)
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PORT = process.env.PORT || 8080;
const DIR = process.env.DATA_DIR || path.join(__dirname, 'data'), FILE = path.join(DIR, 'players.json');
try { fs.mkdirSync(DIR, { recursive: true }); } catch (e) {}
const MOF = path.join(DIR, 'mo.json'); let MO = []; try { MO = JSON.parse(fs.readFileSync(MOF, 'utf8')); } catch (e) {}
const sanMo = o => { const r = {}; if (o && typeof o === 'object') for (const k in o) { const x = o[k]; if (/^\w{1,6}$/.test(k) && ((typeof x === 'number' && isFinite(x)) || (typeof x === 'string' && x.length < 30))) r[k] = x; } return r; };
let P = {}; try { P = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) {}
const HTML = fs.readFileSync(path.join(__dirname, 'index.html'));
const num = (v, a, b) => Math.min(b, Math.max(a, +v || 0));
const clean = s => String(s || '').replace(/[<>&'"`$\\]/g, '').trim().slice(0, 14);
const clients = new Set();

// ---- WebSocket بسيط ----
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
function frame(str) {
  const b = Buffer.from(str), n = b.length;
  const h = n < 126 ? Buffer.from([0x81, n]) : Buffer.from([0x81, 126, n >> 8, n & 255]);
  return Buffer.concat([h, b]);
}
function send(c, o) { if (!c.dead) try { c.socket.write(frame(JSON.stringify(o))); } catch (e) { drop(c); } }
function drop(c) { c.dead = true; clients.delete(c); try { c.socket.destroy(); } catch (e) {} }

const server = http.createServer((req, res) => {
  if (req.url === '/health') { res.writeHead(200); return res.end('ok'); }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
  res.end(HTML);
});
server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key || clients.size >= 400) return socket.destroy();
  const acc = crypto.createHash('sha1').update(key + GUID).digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + acc + '\r\n\r\n');
  const c = { socket, buf: Buffer.alloc(0), pid: null, dead: false, cnt: 0 };
  clients.add(c);
  socket.on('data', d => {
    c.buf = Buffer.concat([c.buf, d]);
    if (c.buf.length > 20000) return drop(c);
    for (;;) {
      const b = c.buf; if (b.length < 2) return;
      const op = b[0] & 15; let len = b[1] & 127, off = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
      else if (len === 127) return drop(c);
      if (!(b[1] & 128)) return drop(c);
      if (b.length < off + 4 + len) return;
      const mask = b.slice(off, off + 4), data = Buffer.alloc(len);
      for (let i = 0; i < len; i++) data[i] = b[off + 4 + i] ^ mask[i & 3];
      c.buf = b.slice(off + 4 + len);
      if (op === 8) return drop(c);
      if (op === 9) { try { socket.write(Buffer.concat([Buffer.from([0x8A, len]), data])); } catch (e) {} continue; }
      if (op === 1 && ++c.cnt <= 40) onMsg(c, data.toString());
    }
  });
  socket.on('close', () => drop(c)); socket.on('error', () => drop(c));
});
const find = id => [...clients].find(c => c.pid === id && !c.dead);
function onMsg(c, txt) {
  let m; try { m = JSON.parse(txt); } catch (e) { return; }
  if (m.t === 'i') {
    if (typeof m.id !== 'string' || m.id.length < 4 || m.id.length > 30) return;
    const n = clean(m.n); if (n.length < 2) return;
    if (!P[m.id] && Object.keys(P).length >= 500) return;
    c.pid = m.id;
    P[m.id] = { id: m.id, n, x: num(m.x, 0, 9999), y: num(m.y, 0, 9999), lv: num(m.lv, 1, 999), pw: num(m.pw, 0, 1e9), hf: num(m.hf, 0, 99),
      th: String(m.th || 'def').slice(0, 6), al: clean(m.al).slice(0, 8), as: String(m.as || '').slice(0, 6), pal: m.pal ? 1 : 0, ts: Date.now(),
      mv: (Array.isArray(m.mv) ? m.mv : []).slice(0, 5).map(q => ({ x: num(q.x, 0, 9999), y: num(q.y, 0, 9999), r: q.r ? 1 : 0, p: num(q.p, 0, 1), rem: num(q.rem, 0, 6e5) })) };
  } else if (!c.pid) return;
  else if (m.t === 'atk' || m.t === 'res') {
    const to = find(m.to); delete m.mv;
    if (to) { m.from = c.pid; send(to, m); } else send(c, { t: 'off', id: m.id });
  } else if (m.t === 'ms') { if (!MO.length && Array.isArray(m.mo)) MO = m.mo.slice(0, 40).map(sanMo);
  } else if (m.t === 'md') { const q = MO[m.i | 0]; if (q && typeof q.hp === 'number') q.hp = Math.min(q.hp, +m.hp || 0);
  } else if (m.t === 'mr') { const i = m.i | 0, q = MO[i]; if (q && q.hp <= 0 && m.m) MO[i] = sanMo(m.m);
  } else if (m.t === 'c') {
    const msg = { t: 'c', id: c.pid, n: P[c.pid] && P[c.pid].n, a: m.a ? 1 : 0, m: String(m.m || '').slice(0, 80).replace(/[<>&]/g, '') };
    clients.forEach(x => { if (!m.a || (P[c.pid] && P[c.pid].al && P[x.pid] && P[x.pid].al === P[c.pid].al)) send(x, msg); });
  }
}
setInterval(() => { clients.forEach(c => { c.cnt = 0; }); }, 1000);
setInterval(() => {
  const on = new Set([...clients].map(c => c.pid));
  const list = Object.values(P).map(p => ({ ...p, on: on.has(p.id) ? 1 : 0 }));
  clients.forEach(c => send(c, { t: 'list', p: list, mo: MO }));
}, 2500);
setInterval(() => { clients.forEach(c => { try { c.socket.write(Buffer.from([0x89, 0])); } catch (e) {} }); }, 25000);
setInterval(() => { fs.writeFile(FILE, JSON.stringify(P), () => {}); fs.writeFile(MOF, JSON.stringify(MO), () => {}); }, 30000);
process.on('SIGTERM', () => { try { fs.writeFileSync(FILE, JSON.stringify(P)); } catch (e) {} process.exit(0); });
server.listen(PORT, () => console.log('حصن الحرب يعمل على المنفذ', PORT));
