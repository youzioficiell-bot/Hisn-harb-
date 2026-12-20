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
let Q = {}; try { Q = JSON.parse(fs.readFileSync(QFILE, 'utf8')); } catch (e) {}   // تقارير المعارك التي لم يؤكد اللاعب استلامها بعد
const HTML = fs.readFileSync(path.join(__dirname, 'index.html'));
const num = (v, a, b) => Math.min(b, Math.max(a, +v || 0));
const clean = s => String(s || '').replace(/[<>&'"`$\\]/g, '').trim().slice(0, 14);
const clients = new Set();
const MAXP = 500, STALE = 90 * 864e5;

// ---- قواعد المعركة العادلة ----
// 1) الفوز للأقوى خصائصًا (مجموع الخصائص لكل طرف، بنفس الدالة للطرفين)
// 2) إذا تقاربت الخصائص (فرق ≤ 3%) يفوز الأكثر قوة جيش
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
function resolveBattle(c, m) {
  const aid = c.pid, did = typeof m.to === 'string' ? m.to : '', att = P[aid], D = P[did];
  const off = why => send(c, { t: 'off', id: m.id, why });
  if (typeof m.id !== 'string' || m.id.length > 60) return;
  if (!att || !D || !find(did)) return off('gone');
  if (aid === did) return off('self');
  const pal = !!m.pal;
  if (pal && !D.pal) return off('nopal');                       // القصر لم يعد بيده
  const base = (pal && D.sg && sumU(D.sg.u) > 0) ? D.sg : D.st;  // حامية القصر أو جيش القلعة
  if (!base) return off('old');                                   // نسخة قديمة من اللعبة عند الخصم
  const au = cnt(m.un); if (sumU(au) <= 0) return off('empty');
  const A = r2(num(m.s, 0, 1e7)), apw = Math.round(num(m.pw, 0, 1e12)), ahp = hpOf(m.hpf);
  const Ds = base.s, dpw = base.pw, du = base.u;
  const hi = Math.max(A, Ds), lo = Math.min(A, Ds);
  let aw, why, diff = 0;
  if (sumU(du) <= 0) { aw = true; why = 'empty'; }
  else {
    diff = hi > 0 ? (hi - lo) / hi : 0;
    if (diff <= TIE) { aw = apw > dpw; why = 'army'; }           // خصائص متقاربة → الأكثر جيشًا
    else { aw = A > Ds; why = 'stats'; }                         // الأقوى خصائصًا
  }
  const cr = why === 'empty' ? 0 : (hi > 0 ? lo / hi : 1);       // مدى تقارب الطرفين
  const wr = 0.04 + 0.26 * cr * cr, lr = 0.30 + 0.25 * (1 - cr); // خسارة الفائز تقل كلما كان أقوى بوضوح
  const ar = Math.min(0.9, (aw ? wr : lr) * ahp), dr = Math.min(0.9, (aw ? lr : wr) * base.hpf);
  const al = lossOf(au, ar), dl = lossOf(du, dr);
  const bt = {
    t: 'bt', id: m.id, ts: Date.now(), pal: pal ? 1 : 0, aw: aw ? 1 : 0, why, diff: Math.round(diff * 10000) / 10000,
    a: { id: aid, n: att.n, lv: att.lv, s: A, pw: apw, ML: mlOf(m.ML), MU: muOf(m.MU), u: au, l: al, r: ar },
    d: { id: did, n: D.n, lv: D.lv, s: Ds, pw: dpw, ML: base.ML, MU: base.MU, u: du, l: dl, r: dr, wl: base.wl }
  };
  // نحدّث بيانات الخصم فورًا حتى لا تُحسم هجمات متتالية على أرقام قديمة
  const tgt = (pal && D.sg && sumU(D.sg.u) > 0) ? D.sg : D.st;
  if (tgt) { const b0 = sumU(tgt.u); for (const k of KEYS) tgt.u[k] = Math.max(0, tgt.u[k] - dl[k]); const b1 = sumU(tgt.u); tgt.pw = b0 > 0 ? Math.round(tgt.pw * b1 / b0) : 0; }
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
const alOf = pid => Object.values(AL).find(a => a.m[pid]), MAXA = 50, DAY2 = 1728e5;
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
  else if (op === 'promote' || op === 'demote') { if (r0 !== 'l' || !a0.m[tg] || tg === pid) return; a0.m[tg].r = op === 'promote' ? 'o' : 'm'; }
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
      th: String(m.th || 'def').slice(0, 6), al: '', as: String(m.as || '').slice(0, 6), pal: m.pal ? 1 : 0, ts: Date.now(),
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
  else if (m.t === 'ak') { if (Q[c.pid]) Q[c.pid] = Q[c.pid].filter(b => b.id !== m.id); }
  else if (m.t === 'ms') { if (!MO.length && Array.isArray(m.mo)) MO = m.mo.slice(0, 40).map(sanMo);
  } else if (m.t === 'md') { const q = MO[m.i | 0]; if (q && typeof q.hp === 'number') q.hp = Math.min(q.hp, +m.hp || 0);
  } else if (m.t === 'mr') { const i = m.i | 0, q = MO[i]; if (q && q.hp <= 0 && m.m) MO[i] = sanMo(m.m);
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
  if (++tk % 4 === 0) clients.forEach(c => c.pid && sendAs(c, on));
  // قائمة خفيفة لكل اللاعبين (المتصلين وغير المتصلين) لتبنى عليها المراتب عند الجميع بنفس الأرقام
  const list = Object.values(P).map(p => ({ id: p.id, n: p.n, x: p.x, y: p.y, lv: p.lv, pw: p.pw, hf: p.hf, th: p.th, al: p.al, as: p.as, pal: p.pal, ts: p.ts,
    on: on.has(p.id) ? 1 : 0, mv: on.has(p.id) ? p.mv : [] }));
  clients.forEach(c => send(c, { t: 'list', p: list, mo: MO }));
}, 2500);
setInterval(() => { clients.forEach(c => { try { c.socket.write(Buffer.from([0x89, 0])); } catch (e) {} }); }, 25000);
// حذف اللاعبين المهجورين (أكثر من 30 يومًا بلا دخول)
setInterval(() => { const on = new Set([...clients].map(c => c.pid)), t = Date.now(); for (const id in P) if (!on.has(id) && t - (P[id].ts || 0) > STALE) { delete P[id]; delete Q[id]; } }, 600000);
const saveAll = () => { fs.writeFile(AFILE, JSON.stringify(AL), () => {}); fs.writeFile(PFILE, JSON.stringify(PMQ), () => {}); fs.writeFile(FILE, JSON.stringify(P), () => {}); fs.writeFile(MOF, JSON.stringify(MO), () => {}); fs.writeFile(QFILE, JSON.stringify(Q), () => {}); };
setInterval(saveAll, 30000);
process.on('SIGTERM', () => { try { fs.writeFileSync(FILE, JSON.stringify(P)); fs.writeFileSync(QFILE, JSON.stringify(Q)); fs.writeFileSync(AFILE, JSON.stringify(AL)); fs.writeFileSync(PFILE, JSON.stringify(PMQ)); } catch (e) {} process.exit(0); });
server.listen(PORT, () => console.log('حصن الحرب يعمل على المنفذ', PORT));
