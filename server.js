// حصن الحرب — سيرفر واحد يقدّم اللعبة ويربط اللاعبين (بدون أي مكتبات خارجية)
// v3: السيرفر هو الحكم الوحيد في المعارك (نتيجة واحدة عادلة للطرفين) + تقارير مضمونة التسليم + مراتب حقيقية
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PORT = process.env.PORT || 8080;
const DIR = process.env.DATA_DIR || path.join(__dirname, 'data'), FILE = path.join(DIR, 'players.json'), QFILE = path.join(DIR, 'queue.json');
try { fs.mkdirSync(DIR, { recursive: true }); } catch (e) {}
const MOF = path.join(DIR, 'mo.json'); let MO = []; try { MO = JSON.parse(fs.readFileSync(MOF, 'utf8')); } catch (e) {}
const sanMo = o => { const r = {}; if (o && typeof o === 'object') for (const k in o) { const x = o[k]; if (/^\w{1,6}$/.test(k) && ((typeof x === 'number' && isFinite(x)) || (typeof x === 'string' && x.length < 30))) r[k] = x; } return r; };
let P = {}; try { P = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) {}
const SDIR = path.join(DIR, 'saves'); try { fs.mkdirSync(SDIR, { recursive: true }); } catch (e) {}
const AFILE = path.join(DIR, 'alliances.json'), PFILE = path.join(DIR, 'pm.json');
let AL = {}; try { AL = JSON.parse(fs.readFileSync(AFILE, 'utf8')); } catch (e) {}   // التحالفات (المفتاح = الاسم بحروف صغيرة)
let PMQ = {}; try { PMQ = JSON.parse(fs.readFileSync(PFILE, 'utf8')); } catch (e) {}  // رسائل خاصة لم تصل بعد
const okId = s => typeof s === 'string' && /^[\w-]{4,30}$/.test(s), sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
let Q = {}; const RCT = {}; try { Q = JSON.parse(fs.readFileSync(QFILE, 'utf8')); } catch (e) {}   // تقارير المعارك التي لم يؤكد اللاعب استلامها بعد
// ---- تثبيت اللعبة كتطبيق (PWA) ----
const TAGS = '<link rel="manifest" href="/manifest.json"><meta name="theme-color" content="#3b2412"><link rel="apple-touch-icon" href="/icon-192.png"><script>if("serviceWorker" in navigator)navigator.serviceWorker.register("/sw.js");</script>';
const HTML = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8').replace('</head>', () => TAGS + '</head>');
const ICONS = { '/icon-192.png': Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAMAAAADACAMAAABlApw1AAAAYFBMVEX/4lP/4FP/3VL/2lH/2FD/1k//1U/+1E/9007800790k780k770k7zykvVsEKrijWDZChqTyFVOxpIMBZBKRQ/JxM+JxM9JhM8JRI7JBI5IhE4IRE1HxAyHA8uGQ4sFw7wlpmoAAADPklEQVR42u3c25KiMBAG4CQwhDGcFCEcArz/Wy5ydtTZIOxO2P37KtU1dvgSqwwtDskPHgQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA8wCZ7CJ7TMn35t6l4ApA1YeaJ8zKIfceYJeCuoCsiIM+ompcH1lFQy4us9XLv1NBbUAZC8IYs0jYpEMubUJitTlqXdR6wE4FVwD8D+G6Hr2bj3puG957gF0KrgHY3HHElwUTjuN8iDcBexQEAAAAVs9XX4ePy2u9D2BTwXd2QI0foXvtwJaCawEuC85zhNTdCthacC3A4Tabo8tsA2wtuBrgcHeOLrERsLHgesBjbARsKwgAAAAA8K8AnjQU5MtUZh4gU48Nheplqv17wwCyvAzHmWsx9R3GE85cJh0yl1IaBkiGhgKbGwqyCm4piwTFXMSjVt+JSMwDfG0otADWpjxrCZg6EQYCvh7lbwC3Oy8XT+4BAAAAAAD2BJSLjkiZ9seFRI2A8QCR5otWSm4SIG7KaQfisUuimhEwHilUfZ12oBzGJgAcfvtOYrxFD+boUtz2Fynx4UypbmwEwGGUUYtP4yGo3WfsOcP6a+ZtahwbAZg7Iv34rklylxr3bDE2AbBzAAAAAAAAAAAAAAAAAAAA/DyAL+/LDgfgon+KwG4HBwRwYROraz74FrHWEUwAuDbxw3NcVFUZn0Of2KdjAQTzo2tTlbmUeVE1SeRTcSSAIMGlKdL+sehMpnkTB0QcByBIWKpkeQmJqkJ9wU8DTjRQRXr/epnXITkdA8BtP1YPD9DLQgaWewjAiUZN8lghrc/sEACXBc+fnZdVQN0DAASJmvRZiXYLjgDgthc/nz0rrppr8KOA9h30anJZB/TTeMDt+6/0eY3x0WjjAc1LQAQAAAAAAAAAAAAAAAAAAAAAAAAA8D8CuPf5+1j+o4tHANMp0Rb5IwCXUI1g3+8A06lB2P6APE8izXg5eaYuujWm33LtCMhrzXi9eJnSraF9/WsAMtWLbzY/0yyR5n8CYGYAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAB/M34BqhfxwcOKWCkAAAAASUVORK5CYII=', 'base64'), '/icon-512.png': Buffer.from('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', 'base64') };
const MANIFEST = JSON.stringify({ id: '/', name: 'حصن الحرب', short_name: 'حصن الحرب', lang: 'ar', dir: 'rtl', start_url: '/', scope: '/', display: 'standalone', background_color: '#3b2412', theme_color: '#3b2412',
  icons: [192, 512].map(n => ({ src: '/icon-' + n + '.png', sizes: n + 'x' + n, type: 'image/png', purpose: 'any' })) });
const SW = "self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('fetch',()=>{});";
const num = (v, a, b) => Math.min(b, Math.max(a, +v || 0));
const clean = s => String(s || '').replace(/[<>&'"`$\\]/g, '').trim().slice(0, 14);
const clients = new Set();
const MAXP = 500, STALE = 90 * 864e5;
const VIEW_R = 22;   // نصف قطر الرؤية بالخانات حول مركز شاشة اللاعب

// ---- قواعد المعركة العادلة ----
// 1) القوة الفعلية = قوة الجيش × جودة الخصائص مقارنةً بالخصم، والأكبر يفوز
// 2) خسارة الفائز تتناسب مع قوة خصمه (بحد أقصى 40%)، والخاسر يفقد 70%
// 3) لا عشوائية ولا أفضلية للمهاجم أو للمدافع
const TIE = 0.03;
const KEYS = ['tk', 'ar', 'vh', 'pl', 'cv', 'wr'], MKEYS = ['tk', 'ar', 'vh', 'pl', 'wr'];
const cnt = o => { const r = {}; for (const k of KEYS) r[k] = Math.floor(num(o && o[k], 0, 1e8)); return r; };
const sumU = o => KEYS.reduce((s, k) => s + (o[k] || 0), 0);
const r2 = v => Math.round(v * 100) / 100;
const mlOf = o => ({ atk: r2(num(o && o.atk, 0, 1e5)), def: r2(num(o && o.def, 0, 1e5)), hp: r2(num(o && o.hp, 0, 1e5)) });
const muOf = o => { const r = {}; for (const k of MKEYS) r[k] = r2(num(o && o[k], 0, 1e5)); return r; };
const hpOf = v => (+v > 0 ? num(v, 0.4, 1) : 1);
const statOf = o => (o && typeof o === 'object') ? { s: r2(num(o.s, 0, 1e7)), pw: Math.round(num(o.pw, 0, 1e12)), hpf: hpOf(o.hpf), wl: Math.floor(num(o.wl, 0, 500)), u: cnt(o.u), ML: mlOf(o.ML), MU: muOf(o.MU) } : null;
const lossOf = (u, r) => { const o = {}; for (const k of KEYS) o[k] = u[k] ? Math.min(u[k], Math.ceil(u[k] * r)) : 0; return o; };

// ---- WebSocket بسيط ----
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
function frame(str) {
  const b = Buffer.from(str), n = b.length;
  let h;
  if (n < 126) h = Buffer.from([0x81, n]);
  else if (n < 65536) h = Buffer.from([0x81, 126, n >> 8, n & 255]);
  else { h = Buffer.alloc(10); h[0] = 0x81; h[1] = 127; h.writeUInt32BE(0, 2); h.writeUInt32BE(n, 6); }   // رسائل كبيرة (قائمة لاعبين طويلة)
  return Buffer.concat([h, b]);
}
function send(c, o) { if (!c.dead) try { c.socket.write(frame(JSON.stringify(o))); } catch (e) { drop(c); } }
function drop(c) { c.dead = true; clients.delete(c); try { c.socket.destroy(); } catch (e) {} }
const sendTo = (pid, o) => clients.forEach(x => { if (x.pid === pid && !x.dead) send(x, o); });

// ---- حفظ كامل لتقدم اللاعب (يرفعه الجهاز كل 20 ثانية) ويُسترجع برمز الحساب ----
function api(req, res) {
  let b = '', n = 0;
  req.on('data', d => { n += d.length; if (n > 4e5) { res.writeHead(413); res.end(); req.destroy(); } else b += d; });
  req.on('end', () => {
    const out = (c, o) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    let j; try { j = JSON.parse(b); } catch (e) { return out(400, {}); }
    if (!okId(j.id) || typeof j.k !== 'string' || j.k.length < 8) return out(400, {});
    const f = path.join(SDIR, j.id + '.json'); let cur = null; try { cur = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) {}
    if (req.url === '/api/save') {
      if (typeof j.d !== 'string' || j.d.length > 38e4) return out(400, {});
      if (cur && cur.kh !== sha(j.k)) return out(403, {});
      fs.writeFile(f, JSON.stringify({ kh: sha(j.k), ts: Date.now(), d: j.d }), () => {}); return out(200, { ok: 1 });
    }
    if (!cur) return out(404, {}); if (cur.kh !== sha(j.k)) return out(403, {});
    out(200, { ok: 1, d: cur.d });
  });
}
const server = http.createServer((req, res) => {
  if (req.url === '/health') { res.writeHead(200); return res.end('ok'); }
  if (req.method === 'POST' && (req.url === '/api/save' || req.url === '/api/load')) return api(req, res);
  if (req.url === '/manifest.json') { res.writeHead(200, { 'content-type': 'application/manifest+json' }); return res.end(MANIFEST); }
  if (req.url === '/sw.js') { res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-cache' }); return res.end(SW); }
  if (ICONS[req.url]) { res.writeHead(200, { 'content-type': 'image/png' }); return res.end(ICONS[req.url]); }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
  res.end(HTML);
});
server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key || clients.size >= 400) return socket.destroy();
  const acc = crypto.createHash('sha1').update(key + GUID).digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + acc + '\r\n\r\n');
  const c = { socket, buf: Buffer.alloc(0), pid: null, dead: false, cnt: 0, qs: 0 };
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

// حذف أقدم لاعب غير متصل لإفساح المجال للجدد
function purgeOne() {
  const on = new Set([...clients].map(c => c.pid));
  let oid = null, ot = Infinity;
  for (const id in P) if (!on.has(id) && (P[id].ts || 0) < ot) { ot = P[id].ts || 0; oid = id; }
  if (oid) { delete P[oid]; delete Q[oid]; return true; }
  return false;
}

// ---- الحكم: يحسم المعركة مرة واحدة ويرسل نفس النتيجة للطرفين ----
// ---- بطولة التحالفات: تفتح كل ساعتين وتدوم 30 دقيقة؛ النقاط = قوة العدو المدمَّرة في المعارك الحقيقية ----
const TN_P = 72e5, TN_D = 18e5, RCODE = process.env.RECHARGE_CODE || '';
let TS = { w: -1, sc: {}, done: 1 };
const tnW = () => Math.floor(Date.now() / TN_P), tnOn = () => Date.now() % TN_P < TN_D;
function tnScore(a, pts) { if (!a || !(pts > 0) || !tnOn()) return; if (TS.w !== tnW()) TS = { w: tnW(), sc: {}, done: 0 }; TS.sc[a.n] = (TS.sc[a.n] || 0) + Math.round(pts); }
const tnTop = () => (TS.w === tnW() ? Object.entries(TS.sc) : []).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n, s]) => ({ n, s }));
function tnTick() {
  if (TS.w >= 0 && !TS.done && (TS.w !== tnW() || !tnOn())) {
    TS.done = 1; const top = Object.entries(TS.sc).sort((a, b) => b[1] - a[1]).slice(0, 3), G = [3000, 1500, 800];
    top.forEach(([n, s], i) => { const a = AL[n.toLowerCase()]; if (a) for (const pid in a.m) { const msg = { t: 'trw', g: G[i], r: i + 1, n }; if (find(pid)) sendTo(pid, msg); else { const q = PMQ[pid] || (PMQ[pid] = []); q.push(msg); if (q.length > 50) q.shift(); } } });
    if (top.length) { const m = { t: 'c', id: 'sys', n: '📢 النظام', a: 0, m: '🏆 انتهت بطولة التحالفات! الفائز: ' + top[0][0] + (top[1] ? ' · الثاني: ' + top[1][0] : '') }; clients.forEach(x => send(x, m)); }
  }
  const t = Date.now() % TN_P, st = { t: 'tn', on: tnOn() ? 1 : 0, left: Math.round((tnOn() ? TN_D - t : TN_P - t) / 1000), top: tnTop() };
  clients.forEach(x => x.pid && send(x, st));
}
const DECO = {"dr": 6, "car": 4, "heli": 4, "gor": 4, "bird": 4, "lion": 5, "wolf": 4, "shark": 6, "ele": 6, "ufo": 10, "rkt": 8, "croc": 5, "scor": 5, "bike": 4, "horse": 4, "ape": 11, "monk": 6, "trex": 17, "drg2": 22, "phx": 27, "robo": 14, "zomb": 7, "ninja": 9, "genie": 20, "uni": 12, "spid": 8, "bear": 6, "tiger": 8, "skull": 30, "king": 30}; // زيادة الهجوم حسب الديكور
function resolveBattle(c, m) {
  const aid = c.pid, did = typeof m.to === 'string' ? m.to : '', att = P[aid], D = P[did];
  const off = why => send(c, { t: 'off', id: m.id, why });
  if (typeof m.id !== 'string' || m.id.length > 60) return;
  if (!att || !D) return off('gone');   // الهجوم مسموح حتى لو الخصم غير متصل
  if (aid === did) return off('self');
  const pal = !!m.pal;
  if (!pal && D.sh) return off('shield');               // الخصم محمي
  att.sh = 0;
  if (pal && !D.pal) return off('nopal');                       // القصر لم يعد بيده
  const base = (pal && D.sg && sumU(D.sg.u) > 0) ? D.sg : D.st;  // حامية القصر أو جيش القلعة
  if (!base) return off('old');                                   // نسخة قديمة من اللعبة عند الخصم
  const au = cnt(m.un); if (sumU(au) <= 0) return off('empty');
  const A = r2(num(m.s, 0, 1e7)), apw = Math.round(num(m.pw, 0, 1e12)), ahp = hpOf(m.hpf);
  const Ds = base.s, dpw = base.pw, du = Object.assign({}, base.u);   // نسخة: حتى يعرض التقرير أعداد ما قبل المعركة
  // قتال واقعي: القوة الفعلية = قوة الجيش (العدد) × جودة الخصائص نسبةً للخصم؛ جيش صغير لا يهزم جيشًا ضخمًا مهما علت خصائصه
  const qm = (A + Ds) / 2 || 1, Ea = apw * (A / qm) * (1 + (DECO[att.as] || 0) / 100), Ed = dpw * (Ds / qm), hi = Math.max(Ea, Ed), lo = Math.min(Ea, Ed);
  let aw, why = 'power', diff = 0;
  if (sumU(du) <= 0) { aw = true; why = 'empty'; } else { aw = Ea > Ed; diff = hi > 0 ? (hi - lo) / hi : 0; }
  const cr = why === 'empty' ? 0 : (hi > 0 ? lo / hi : 1);
  const wr = 0.4 * cr, lr = 0.7; // خسارة الفائز تتناسب مع قوة خصمه
  const ar = why === 'empty' ? 0 : (aw ? wr : lr), dr = why === 'empty' ? 0 : (aw ? lr : wr);
  const wipe = aw && why !== 'empty' && Ea >= 3 * Ed;   // أقوى 3 مرات: تصفير كامل
  const al = lossOf(au, ar), dl = wipe ? Object.assign({}, du) : lossOf(du, dr);
  { const aA = alOf(aid), dA = alOf(did); if (!(aA && dA && aA === dA)) { tnScore(aA, dpw * dr); tnScore(dA, apw * ar); } }
  const bt = {
    t: 'bt', id: m.id, ts: Date.now(), pal: pal ? 1 : 0, aw: aw ? 1 : 0, why, diff: Math.round(diff * 10000) / 10000,
    a: { id: aid, n: att.n, lv: att.lv, s: A, pw: apw, ML: mlOf(m.ML), MU: muOf(m.MU), u: au, l: al, r: ar },
    d: { id: did, n: D.n, lv: D.lv, s: Ds, pw: dpw, ML: base.ML, MU: base.MU, u: du, l: dl, r: wipe ? 1 : dr, wl: base.wl }
  };
  // نحدّث بيانات الخصم فورًا حتى لا تُحسم هجمات متتالية على أرقام قديمة
  const tgt = (pal && D.sg && sumU(D.sg.u) > 0) ? D.sg : D.st;
  if (tgt) {   // تنزل قوة الخصم فورًا في المراتب (حتى لو كان غير متصل) حسب قوة الوحدات التي خسرها فعلا
    const WP = { tk: 4, ar: 6, vh: 2.5, pl: 8, cv: 30, wr: 150 }, pwU = u => KEYS.reduce((a, k) => a + (u[k] || 0) * (WP[k] || 1), 0), p0 = tgt.pw, b0 = pwU(tgt.u);
    for (const k of KEYS) tgt.u[k] = Math.max(0, tgt.u[k] - dl[k]);
    const b1 = pwU(tgt.u); tgt.pw = b0 > 0 ? Math.round(tgt.pw * b1 / b0) : 0;
    D.pw = Math.max(0, Math.round(D.pw - (p0 - tgt.pw) * 1.5));   // القوة الكلية = قوة الجيش × 1.5 + المباني والكؤوس
  }
  if (pal && aw) {
    D.pal = 0; D.sg = null; att.pal = 1;
    const g = {}; for (const k of KEYS) g[k] = Math.floor((au[k] - al[k]) * 0.25);
    att.sg = { s: A, pw: Math.round(apw * (1 - ar) * 0.25), hpf: ahp, wl: 0, u: g, ML: bt.a.ML, MU: bt.a.MU };
  }
  // تسليم مضمون: يُحفظ في الطابور حتى يؤكد اللاعب الاستلام (حتى لو كان غير متصل لحظتها)
  for (const pid of [aid, did]) {
    const q = Q[pid] || (Q[pid] = []); q.push(bt); if (q.length > 40) q.shift();
    sendTo(pid, bt);
  }
}

// ---- التحالفات: من يصنع التحالف يصير قائده؛ القائد والضباط يرسلون الدعوات ----
const alOf = pid => Object.values(AL).find(a => a.m[pid]), MAXA = 60, DAY2 = 1728e5;
const onSet = () => new Set([...clients].map(x => x.pid));
function viewAl(a, pid, on) {
  const r = a.m[pid].r, mgr = r === 'l' || r === 'o';
  return { n: a.n, r, pol: a.pol, nt: a.nt, m: Object.keys(a.m).map(id => ({ id, n: P[id] ? P[id].n : '?', r: a.m[id].r, pw: P[id] ? P[id].pw : 0, on: on.has(id) ? 1 : 0 })),
    rq: mgr ? Object.keys(a.rq).filter(id => P[id]).map(id => ({ id, n: P[id].n, pw: P[id].pw })) : [] };
}
function sendAs(c, on) {
  const a = alOf(c.pid), iv = Object.values(AL).filter(x => x.inv[c.pid] && Date.now() - x.inv[c.pid].ts < DAY2).map(x => ({ n: x.n, by: P[x.inv[c.pid].by] ? P[x.inv[c.pid].by].n : '?' }));
  send(c, { t: 'as', a: a ? viewAl(a, c.pid, on || onSet()) : null, iv });
}
function syncAl() {
  for (const id in P) P[id].al = '';
  for (const a of Object.values(AL)) for (const id in a.m) if (P[id]) P[id].al = a.n;
  const on = onSet(); clients.forEach(c => c.pid && sendAs(c, on));
}
function alOp(c, m) {
  const pid = c.pid, a0 = alOf(pid), op = m.op, nm = clean(m.n).slice(0, 8), tg = typeof m.to === 'string' ? m.to : '';
  const r0 = a0 && a0.m[pid].r, mgr = r0 === 'l' || r0 === 'o', say = t => send(c, { t: 'at', m: t });
  const join = (a, id) => { a.m[id] = { r: 'm' }; delete a.inv[id]; delete a.rq[id]; };
  const drop0 = (a, id) => { delete a.m[id]; if (a.ld === id) { const ks = Object.keys(a.m), nx = ks.find(k => a.m[k].r === 'o') || ks[0]; if (nx) { a.ld = nx; a.m[nx].r = 'l'; } else delete AL[a.n.toLowerCase()]; } };
  if (op === 'create') {
    if (a0) return say('غادر تحالفك الحالي أولا'); if (nm.length < 2) return say('اسم التحالف قصير (حرفان على الأقل)'); if (AL[nm.toLowerCase()]) return say('هذا الاسم مستعمل');
    AL[nm.toLowerCase()] = { n: nm, ld: pid, m: { [pid]: { r: 'l' } }, pol: 'inv', nt: '', inv: {}, rq: {}, ts: Date.now() }; say('👑 صنعت تحالف ' + nm + ' وصرت قائده');
  } else if (op === 'invite') {
    if (!mgr || !P[tg] || alOf(tg) || Object.keys(a0.m).length >= MAXA) return say('لا يمكن إرسال الدعوة'); a0.inv[tg] = { by: pid, ts: Date.now() }; say('📨 أُرسلت الدعوة إلى ' + P[tg].n); sendTo(tg, { t: 'at', m: '📨 ' + P[pid].n + ' دعاك لتحالف ' + a0.n });
  } else if (op === 'accept' || op === 'decline') {
    const a = AL[nm.toLowerCase()]; if (!a || !a.inv[pid]) return;
    if (op === 'decline') delete a.inv[pid]; else { if (a0) return say('غادر تحالفك الحالي أولا'); if (Object.keys(a.m).length >= MAXA) return say('التحالف ممتلئ'); join(a, pid); say('🤝 انضممت لتحالف ' + a.n); }
  } else if (op === 'apply') {
    const a = AL[nm.toLowerCase()]; if (!a || a0) return say('غادر تحالفك الحالي أولا'); if (Object.keys(a.m).length >= MAXA) return say('التحالف ممتلئ');
    if (a.pol === 'open') { join(a, pid); say('🤝 انضممت لتحالف ' + a.n); } else if (Object.keys(a.rq).length < 30) { a.rq[pid] = Date.now(); say('📩 أُرسل طلبك لقادة ' + a.n); }
  } else if (op === 'approve' || op === 'deny') {
    if (!mgr || !a0.rq[tg]) return; if (op === 'deny') delete a0.rq[tg]; else if (!alOf(tg) && Object.keys(a0.m).length < MAXA) { join(a0, tg); sendTo(tg, { t: 'at', m: '🤝 قُبل طلبك في تحالف ' + a0.n }); } else delete a0.rq[tg];
  } else if (op === 'leave') { if (a0) drop0(a0, pid); }
  else if (op === 'kick') { if (!mgr || !a0.m[tg] || tg === pid || a0.m[tg].r === 'l' || (r0 === 'o' && a0.m[tg].r === 'o')) return; drop0(a0, tg); sendTo(tg, { t: 'at', m: '🚪 تم طردك من التحالف' }); }
  else if (op === 'promote' || op === 'demote') { if (r0 !== 'l' || !a0.m[tg] || tg === pid) return; const L = ['m', 'p', 'e', 'o'], MX = [24, 13, 16, 6], j = L.indexOf(a0.m[tg].r) + (op === 'promote' ? 1 : -1); if (!L[j]) return; if (Object.values(a0.m).filter(x => x.r === L[j]).length >= MX[j]) return say('الرتبة ممتلئة'); a0.m[tg].r = L[j]; }
  else if (op === 'transfer') { if (r0 !== 'l' || !a0.m[tg] || tg === pid) return; a0.m[tg].r = 'l'; a0.m[pid].r = 'o'; a0.ld = tg; sendTo(tg, { t: 'at', m: '👑 صرت قائد تحالف ' + a0.n }); }
  else if (op === 'policy') { if (!mgr) return; a0.pol = m.v === 'open' ? 'open' : 'inv'; }
  else if (op === 'notice') { if (!mgr) return; a0.nt = String(m.v || '').replace(/[<>&]/g, '').slice(0, 100); }
  else if (op === 'disband') { if (r0 !== 'l') return; delete AL[a0.n.toLowerCase()]; }
  else return;
  syncAl();
}

function onMsg(c, txt) {
  let m; try { m = JSON.parse(txt); } catch (e) { return; }
  if (m.t === 'i') {
    if (typeof m.id !== 'string' || m.id.length < 4 || m.id.length > 30) return;
    const n = clean(m.n); if (n.length < 2) return;
    if (!P[m.id] && Object.keys(P).length >= MAXP && !purgeOne()) return;
    c.pid = m.id;
    P[m.id] = { id: m.id, n, x: num(m.x, 0, 9999), y: num(m.y, 0, 9999), lv: num(m.lv, 1, 999), pw: num(m.pw, 0, 1e12), hf: num(m.hf, 0, 99),
      th: String(m.th || 'def').slice(0, 6), al: '', as: String(m.as || '').slice(0, 6), pal: m.pal ? 1 : 0, sh: m.sh ? 1 : 0, ts: Date.now(),
      st: statOf(m.st), sg: m.pal ? statOf(m.sg) : null,
      mv: (Array.isArray(m.mv) ? m.mv : []).slice(0, 5).map(q => ({ x: num(q.x, 0, 9999), y: num(q.y, 0, 9999), r: q.r ? 1 : 0, p: num(q.p, 0, 1), rem: num(q.rem, 0, 6e5) })) };
    if (!c.qs) {
      c.qs = 1; (Q[m.id] || []).forEach(b => send(c, b));   // أعد إرسال تقارير لم تصله بعد
      (PMQ[m.id] || []).forEach(b => send(c, b)); delete PMQ[m.id];   // رسائل خاصة وصلت وهو غائب
      // إذا ضاعت بيانات السيرفر (استضافة مجانية تُصفَّر) يعيد اللاعبون بناء التحالف من نسخهم المحفوظة
      const q = m.ac; if (q && typeof q.n === 'string' && !alOf(m.id)) {
        const nm = clean(q.n).slice(0, 8), k = nm.toLowerCase(), a = AL[k];
        if (nm.length >= 2) {
          if (!a) AL[k] = { n: nm, ld: m.id, m: { [m.id]: { r: 'l' } }, pol: 'inv', nt: '', inv: {}, rq: {}, ts: Date.now(), rc: Date.now() };
          else if (a.rc && Date.now() - a.rc < 864e5 && Object.keys(a.m).length < MAXA) { if (q.r === 'l') { if (a.m[a.ld]) a.m[a.ld].r = 'm'; a.ld = m.id; a.m[m.id] = { r: 'l' }; } else a.m[m.id] = { r: 'm' }; }
        }
      }
      const a1 = alOf(m.id); P[m.id].al = a1 ? a1.n : ''; syncAl();
    } else { const a1 = alOf(m.id); P[m.id].al = a1 ? a1.n : ''; }
  } else if (!c.pid) return;
  else if (m.t === 'atk') resolveBattle(c, m);
  else if (m.t === 'evj') evJoin(c);
  else if (m.t === 'eva') { evAtk(c.pid, String(m.to)); evPush(); }
  else if (m.t === 'cam') { const t = Date.now(); if (t - (c.lcam || 0) < 1200) return; c.lcam = t; c.cx = num(m.x, 0, 640); c.cy = num(m.y, 0, 640); }
  else if (m.t === 'ak') { if (Q[c.pid]) Q[c.pid] = Q[c.pid].filter(b => b.id !== m.id); }
  else if (m.t === 'ms') { if (!MO.length && Array.isArray(m.mo)) MO = m.mo.slice(0, 40).map(sanMo);
  } else if (m.t === 'md') { const q = MO[m.i | 0]; if (q && typeof q.hp === 'number') q.hp = Math.min(q.hp, +m.hp || 0);
  } else if (m.t === 'mr') { const i = m.i | 0, q = MO[i]; if (q && q.hp <= 0 && m.m) MO[i] = sanMo(m.m);
  } else if (m.t === 'rc') {
    const t = Date.now(), L = (RCT[c.pid] = (RCT[c.pid] || []).filter(x => t - x < 3e5));
    if (L.length >= 5) return send(c, { t: 'rc', ok: 0, m: 'محاولات كثيرة، حاول بعد 5 دقائق' }); L.push(t);
    if (!RCODE) return send(c, { t: 'rc', ok: 0, m: 'الشحن غير مفعّل في السيرفر' });
    const h = x => crypto.createHash('sha256').update(String(x)).digest(), ok = crypto.timingSafeEqual(h(m.code), h(RCODE));
    send(c, ok ? { t: 'rc', ok: 1, n: [1, 2, 3, 4].includes(m.n | 0) ? m.n | 0 : 1 } : { t: 'rc', ok: 0, m: 'كود الشحن غير صحيح' });
  } else if (m.t === 'al') { alOp(c, m);
  } else if (m.t === 'c') {
    const me = P[c.pid], a = alOf(c.pid); if (!me || Date.now() - (c.lc || 0) < 600 || (m.a && !a)) return; c.lc = Date.now();
    const msg = { t: 'c', id: c.pid, n: me.n, a: m.a ? 1 : 0, m: String(m.m || '').slice(0, 120).replace(/[<>&]/g, '') };
    clients.forEach(x => { if (!m.a || (x.pid && a.m[x.pid])) send(x, msg); });
  } else if (m.t === 'pm') {
    const to = typeof m.to === 'string' ? m.to : ''; if (!P[to] || to === c.pid || !P[c.pid] || Date.now() - (c.lp || 0) < 500) return; c.lp = Date.now();
    const msg = { t: 'pm', f: c.pid, fn: P[c.pid].n, to, m: String(m.m || '').slice(0, 120).replace(/[<>&]/g, ''), ts: Date.now() };
    if (!msg.m) return; send(c, Object.assign({ echo: 1 }, msg));
    if (find(to)) sendTo(to, msg); else { const q = PMQ[to] || (PMQ[to] = []); q.push(msg); if (q.length > 50) q.shift(); }
  }
}
setInterval(() => { clients.forEach(c => { c.cnt = 0; }); }, 1000);
let tk = 0;
setInterval(() => {
  const on = new Set([...clients].map(c => c.pid));
  if (++tk % 4 === 0) { clients.forEach(c => c.pid && sendAs(c, on)); tnTick(); }
  // قائمة خفيفة لكل اللاعبين (المتصلين وغير المتصلين) لتبنى عليها المراتب عند الجميع بنفس الأرقام
  const list = Object.values(P).map(p => ({ id: p.id, n: p.n, x: p.x, y: p.y, lv: p.lv, pw: p.pw, hf: p.hf, th: p.th, al: p.al, as: p.as, pal: p.pal, ts: p.ts,
    on: on.has(p.id) ? 1 : 0, mv: on.has(p.id) ? p.mv : [] }));
  // الخصوصية: كل لاعب يرى فقط من هم قريبون من المنطقة التي يعرضها على شاشته (أو أعضاء تحالفه)، والباقي بلا موقع
  const HID = {}; for (const q of list) HID[q.id] = Object.assign({}, q, { x: -999, y: -999, mv: [] });
  clients.forEach(c => {
    if (c.dead) return;
    const me = c.pid && alOf(c.pid), cx = c.cx, cy = c.cy, R = VIEW_R;
    const out = list.map(q => {
      if (q.id === c.pid) return q;
      const my = P[c.pid];   // المهاجم عليك يبان حتى لو قاعدته بعيدة
      if (my && q.mv.some(t => t.x === Math.round(my.x) && t.y === Math.round(my.y))) return q;
      if (me && me.m[q.id]) return q;
      if (cx != null && Math.abs(q.x - cx) <= R && Math.abs(q.y - cy) <= R) return q;
      return HID[q.id];
    });
    send(c, { t: 'list', p: out, mo: MO });
  });
}, 2500);
setInterval(() => { clients.forEach(c => { try { c.socket.write(Buffer.from([0x89, 0])); } catch (e) {} }); }, 25000);
// حذف اللاعبين المهجورين (أكثر من 30 يومًا بلا دخول)
setInterval(() => { const on = new Set([...clients].map(c => c.pid)), t = Date.now(); for (const id in P) if (!on.has(id) && t - (P[id].ts || 0) > STALE) { delete P[id]; delete Q[id]; } }, 600000);
const saveAll = () => { fs.writeFile(AFILE, JSON.stringify(AL), () => {}); fs.writeFile(PFILE, JSON.stringify(PMQ), () => {}); fs.writeFile(FILE, JSON.stringify(P), () => {}); fs.writeFile(MOF, JSON.stringify(MO), () => {}); fs.writeFile(QFILE, JSON.stringify(Q), () => {}); };
setInterval(saveAll, 30000);
process.on('SIGTERM', () => { try { fs.writeFileSync(FILE, JSON.stringify(P)); fs.writeFileSync(QFILE, JSON.stringify(Q)); fs.writeFileSync(AFILE, JSON.stringify(AL)); fs.writeFileSync(PFILE, JSON.stringify(PMQ)); } catch (e) {} process.exit(0); });
server.listen(PORT, () => console.log('حصن الحرب يعمل على المنفذ', PORT));

// ===== فعالية حرب المستودعات: كل ساعة عند الدقيقة 30 لمدة 10 دقائق =====
const EVLEN = 600000, EVPRIZE = [100000000, 50000000, 25000000], EVPART = 5000000, EVWIN = {};
const W9 = [[50,65],[25,40],[75,40],[25,90],[75,90],[50,35],[50,95],[18,65],[82,65]];
// 0 مستودعات · 1 ملك التلة · 2 النفط · 3 الكنوز · 4 الوحش
const EVT = [W9, [[50,65]], W9.slice(0,5), W9.slice(0,7), [[50,65]]];
const EVBS = [[10,12],[90,118],[90,12],[10,118],[50,9],[50,121],[7,88],[93,42],[7,42],[93,88],[30,12],[70,118]];
let EV = null;
const evNext = () => { const t = Date.now(), h = Math.floor(t / 36e5); let st = h * 36e5 + 18e5; if (t >= st + EVLEN) st += 36e5; return st; };
function evGet() { const st = evNext(); if (!EV || (EV.st !== st && (EV.done || st - EV.st > 36e5))) { const k = Math.floor(st / 36e5) % EVT.length; EV = { st, k, p: {}, w: EVT[k].map(() => null), d: EVT[k].map(() => 0), cd: EVT[k].map(() => 0), m: {}, done: false }; }; return EV; }
const evPw = id => (P[id] && +P[id].pw) || 1;
const evHeld = (e, id) => e.w.filter(o => o === id).length;
// ===== أرض المعركة: القلاع تنتقل لأرض أخرى، والنقاط = قوة الخصم اللي كسرتها =====
const EVQ = {}, evName = id => (P[id] && P[id].n) || '?', evMail = (id, o) => (EVQ[id] = EVQ[id] || []).push(o);
function evJoin(c) {
  const e = evGet();
  if (!e.p[c.pid]) { const n = Object.keys(e.p).length, a = n * 2.4, r = 14 + 34 * Math.sqrt((n % 30) / 30);
    e.p[c.pid] = { s: 0, x: 50 + r * Math.cos(a), y: 65 + r * 1.2 * Math.sin(a), max: evPw(c.pid), hp: evPw(c.pid), sh: 0 }; }
  evPush();
}
function evAtk(id, to) {
  const e = evGet(), me = e.p[id], D = e.p[to], t = Date.now();
  if (!me || !D || id === to || e.done || t < e.st || e.m[id] || D.sh > t || me.hp < 1) return;
  me.sh = 0;
  e.m[id] = { id, to, t0: t, t1: t + 3000 + Math.hypot(D.x - me.x, D.y - me.y) * 60 };
}
function evLand(e) {
  const t = Date.now();
  Object.values(e.m).filter(m => m.t1 <= t).sort((a, b) => a.t1 - b.t1).forEach(m => {
    delete e.m[m.id];
    const A = e.p[m.id], D = e.p[m.to];
    if (D.sh > t || A.hp < 1) return;
    const ap = A.hp, dp = D.hp, win = ap > dp, cr = Math.min(ap, dp) / (Math.max(ap, dp) || 1);
    const al = Math.round(ap * (win ? .4 * cr : .7)), dl = Math.round(dp * (win ? .7 : .4 * cr));
    A.hp -= al; D.hp -= dl; A.s += dl; D.s += al; D.sh = t + 20000;
    evMail(m.id, { t: 'evr', atk: 1, win, kill: dl, lost: al, foe: evName(m.to) });
    evMail(m.to, { t: 'evr', atk: 0, win: !win, kill: al, lost: dl, foe: evName(m.id) });
  });
}
function evView(e) {
  return { t: 'ev', now: Date.now(), k: 0, st: e.st, len: EVLEN, done: e.done, m: Object.values(e.m),
    p: Object.keys(e.p).map(id => Object.assign({ id, n: evName(id) }, e.p[id])).sort((a, b) => b.s - a.s), j: Object.keys(e.p) };
}
function evPush() { const v = evView(evGet()); clients.forEach(c => { if (c.pid) send(c, v); }); }
let evN = 0;
setInterval(() => {
  const e = evGet(), t = Date.now(), live = !e.done && t >= e.st;
  if (live && t < e.st + EVLEN) {
    clients.forEach(c => { if (c.pid && !e.p[c.pid]) evJoin(c); }); // كل المتصلين ينتقلو
    evLand(e);
    if (evN % 10 === 0) Object.values(e.p).forEach(p => { p.hp = Math.min(p.max, p.hp + Math.ceil(p.max * .05)); }); // المستشفى
  } else if (live) {
    evView(e).p.filter(p => p.s > 0).forEach((p, i) => EVWIN[p.id] = (EVWIN[p.id] || 0) + (EVPRIZE[i] || EVPART));
    e.done = true; e.m = {}; evPush();
  }
  for (const id in EVWIN) if (find(id)) { sendTo(id, { t: 'evg', n: EVWIN[id] }); delete EVWIN[id]; }
  for (const id in EVQ) if (find(id)) { EVQ[id].forEach(o => sendTo(id, o)); delete EVQ[id]; }
  if (++evN % 5 === 0 || live) evPush();
}, 1000);
