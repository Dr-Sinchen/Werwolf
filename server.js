const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const rooms = {}, BOT_MS = +process.env.BOT_MS || 1500;
const rid = () => Math.random().toString(36).slice(2, 10);
const mkCode = () => { let c; do { c = Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.random() * 24 | 0]).join(''); } while (rooms[c]); return c; };
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const live = (r, role) => r.players.filter(p => p.alive && (!role || p.role === role));
const find = (r, id) => r.players.find(x => x.id === id);
const mate = (r, p) => r.lovers && r.lovers.includes(p.id) ? find(r, r.lovers.find(i => i !== p.id)) : null;
const RN = { wolf: 'Werwolf', seer: 'Seherin', witch: 'Hexe', villager: 'Dorfbewohner', cupid: 'Amor', hunter: 'Jäger' };
const BOTN = ['Anna', 'Ben', 'Clara', 'Dario', 'Elif', 'Finn', 'Gina', 'Hugo', 'Ines', 'Jonas', 'Kira', 'Leo'];

const server = http.createServer((q, s) => {
  fs.readFile(path.join(__dirname, 'index.html'), (e, d) => {
    s.writeHead(e ? 500 : 200, { 'Content-Type': 'text/html; charset=utf-8' });
    s.end(e ? 'Fehler' : d);
  });
});
const wss = new WebSocketServer({ server });

function view(r, p) {
  const reveal = x => r.phase === 'end' || !x.alive || x.id === p.id || (p.role === 'wolf' && x.role === 'wolf');
  const m = mate(r, p), hn = r.hq && r.hq[0] && find(r, r.hq[0]);
  const v = {
    code: r.code, phase: r.phase, night: r.night, winner: r.winner, log: r.log.slice(-8),
    me: { id: p.id, name: p.name, role: p.role, alive: p.alive, host: r.host === p.id, lover: m ? m.name : null },
    hunter: r.phase === 'hunter' && hn ? hn.name : null, shoot: r.phase === 'hunter' && hn === p,
    players: r.players.map(x => ({ id: x.id, name: x.name, alive: x.alive, bot: !!x.bot, online: !!x.ws, role: reveal(x) ? x.role : null, voted: r.phase === 'day' && x.id in r.votes }))
  };
  if (r.phase === 'night' && p.alive) {
    if (p.role === 'wolf') { v.done = p.id in r.acts.wolf; v.wolfVotes = r.acts.wolf; }
    if (p.role === 'seer') v.done = r.acts.seer != null;
    if (p.role === 'cupid') v.done = !!r.acts.cupid || r.night !== 1;
    if (p.role === 'witch') {
      v.done = !!r.acts.witch;
      if (r.victim) { v.victim = find(r, r.victim).name; v.heal = r.heal; v.poison = r.poison; }
    }
  }
  if (r.phase === 'day' && p.alive) v.done = p.id in r.votes;
  if (p.role === 'seer') v.seen = r.seen;
  return v;
}
function push(r) {
  r.t = Date.now();
  for (const p of r.players) if (p.ws && p.ws.readyState === 1) p.ws.send(JSON.stringify(view(r, p)));
  bots(r);
}
function beginNight(r) { r.phase = 'night'; r.night++; r.acts = { wolf: {} }; r.victim = null; r.seen = null; }
function checkWin(r) {
  const a = live(r), w = live(r, 'wolf').length, o = a.length - w;
  if (r.lovers && a.length === 2 && a.every(x => r.lovers.includes(x.id))) r.winner = 'lovers';
  else if (w === 0) r.winner = 'village'; else if (w >= o) r.winner = 'wolf'; else return false;
  r.phase = 'end'; return true;
}
function kill(r, p, out) {
  if (!p || !p.alive) return;
  p.alive = false; out.push(p);
  if (p.role === 'hunter') r.hq.push(p.id);
  const m = mate(r, p); if (m) kill(r, m, out);
}
function after(r, next) {
  if (checkWin(r)) return;
  if (r.hq.length) { r.phase = 'hunter'; r.next = next; return; }
  if (next === 'day') { r.phase = 'day'; r.votes = {}; } else beginNight(r);
}
function tally(ids) {
  const c = {}; ids.forEach(i => c[i] = (c[i] || 0) + 1);
  const m = Math.max(...Object.values(c));
  return Object.keys(c).filter(k => c[k] === m);
}
function checkNight(r) {
  const A = r.acts;
  if (!r.victim && live(r, 'wolf').every(p => p.id in A.wolf)) {
    const top = tally(Object.values(A.wolf)); r.victim = top[Math.random() * top.length | 0];
  }
  if (!r.victim) return;
  const ok = (role, done) => !live(r, role).length || done;
  if (!ok('seer', A.seer != null) || !ok('witch', (!r.heal && !r.poison) || A.witch) || !(r.night !== 1 || ok('cupid', A.cupid))) return;
  const w = A.witch || {}, out = [];
  if (w.heal) r.heal = false; else kill(r, find(r, r.victim), out);
  if (w.poison) { kill(r, find(r, w.poison), out); r.poison = false; }
  r.log.push(`Nacht ${r.night}: ` + (out.length ? out.map(x => x.name).join(' und ') + (out.length > 1 ? ' sind gestorben.' : ' ist gestorben.') : 'Niemand ist gestorben.'));
  after(r, 'day');
}
function checkDay(r) {
  if (!live(r).every(p => p.id in r.votes)) return;
  const ids = Object.values(r.votes).filter(v => v !== 'none'), out = [];
  if (ids.length) { const top = tally(ids); if (top.length === 1) kill(r, find(r, top[0]), out); }
  if (out.length) r.log.push(`Tag ${r.night}: ${out[0].name} wurde hingerichtet (${RN[out[0].role]}).` + (out.length > 1 ? ` Auch ${out.slice(1).map(x => x.name).join(', ')} ${out.length > 2 ? 'sind' : 'ist'} gestorben.` : ''));
  else r.log.push(`Tag ${r.night}: Das Dorf war sich uneinig. Niemand wurde hingerichtet.`);
  after(r, 'night');
}
function act(r, p, m) {
  if (!p.alive && r.phase !== 'hunter') return false;
  const t = r.players.find(x => x.id === m.target && x.alive), A = r.acts;
  if (r.phase === 'night') {
    if (m.a === 'cupid' && p.role === 'cupid' && r.night === 1 && !A.cupid) {
      const ids = [...new Set(m.targets || [])].filter(i => live(r).some(x => x.id === i));
      if (ids.length !== 2) return false; r.lovers = ids; A.cupid = 1;
    } else if (m.a === 'wolf' && p.role === 'wolf' && t && t.role !== 'wolf' && !(p.id in A.wolf)) A.wolf[p.id] = t.id;
    else if (m.a === 'seer' && p.role === 'seer' && t && t !== p && A.seer == null) { A.seer = t.id; r.seen = { name: t.name, wolf: t.role === 'wolf' }; }
    else if (m.a === 'witch' && p.role === 'witch' && r.victim && !A.witch) A.witch = { heal: !!(m.heal && r.heal), poison: (r.poison && t && t !== p) ? t.id : null };
    else return false;
    checkNight(r); return true;
  }
  if (r.phase === 'day' && m.a === 'vote' && !(p.id in r.votes)) { r.votes[p.id] = t && t !== p ? t.id : 'none'; checkDay(r); return true; }
  if (r.phase === 'hunter' && m.a === 'shoot' && r.hq[0] === p.id && t && t !== p) {
    r.hq.shift(); const out = []; kill(r, t, out);
    r.log.push(`${p.name} (Jäger) erschießt ${out.map(x => x.name).join(' und ')}.`);
    after(r, r.next); return true;
  }
  return false;
}
function bots(r) {
  if (r.bt || !r.players.some(p => p.bot) || r.phase === 'lobby' || r.phase === 'end') return;
  r.bt = setTimeout(() => {
    r.bt = 0; let ch = false;
    const pk = a => a.length ? a[Math.random() * a.length | 0].id : null;
    for (const b of r.players.filter(p => p.bot)) {
      const o = live(r).filter(x => x !== b); let m = null;
      if (r.phase === 'night') {
        if (b.role === 'cupid') m = { a: 'cupid', targets: shuffle(live(r)).slice(0, 2).map(x => x.id) };
        else if (b.role === 'wolf') m = { a: 'wolf', target: pk(o.filter(x => x.role !== 'wolf')) };
        else if (b.role === 'seer') m = { a: 'seer', target: pk(o) };
        else if (b.role === 'witch') m = { a: 'witch', heal: Math.random() < .5, target: Math.random() < .3 ? pk(o) : null };
      } else if (r.phase === 'day') m = { a: 'vote', target: pk(b.role === 'wolf' ? o.filter(x => x.role !== 'wolf') : o) };
      else if (r.phase === 'hunter') m = { a: 'shoot', target: pk(o) };
      if (m && act(r, b, m)) ch = true;
    }
    if (ch) push(r);
  }, BOT_MS);
}
function start(r, m) {
  const n = r.players.length, nw = Math.max(1, m.nw | 0), sp = ['seer', 'witch', 'cupid', 'hunter'].filter(k => m[k]);
  if (n < 5 || nw * 2 >= n || nw + sp.length >= n) return 'Mindestens 5 Spielende nötig und nicht zu viele Sonderrollen.';
  const roles = [...Array(nw).fill('wolf'), ...sp];
  while (roles.length < n) roles.push('villager');
  shuffle(roles); r.players.forEach((p, i) => { p.role = roles[i]; p.alive = true; });
  r.log = []; r.winner = null; r.lovers = null; r.hq = []; r.heal = r.poison = true; r.night = 0; beginNight(r);
}

wss.on('connection', ws => {
  let r = null, p = null;
  const err = e => ws.send(JSON.stringify({ err: e }));
  const join = (room, name) => { r = room; p = { id: rid(), name, ws, role: null, alive: true }; r.players.push(p); };
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    const name = String(m.name || '').trim().slice(0, 16);
    if (m.t === 'create') {
      if (!name) return err('Bitte einen Namen eingeben.');
      const room = { code: mkCode(), players: [], phase: 'lobby', night: 0, votes: {}, acts: {}, log: [], hq: [], t: Date.now() };
      rooms[room.code] = room; join(room, name); room.host = p.id; push(room);
    } else if (m.t === 'join') {
      const room = rooms[String(m.code || '').toUpperCase().trim()];
      if (!room) return err('Raum nicht gefunden.');
      if (room.phase !== 'lobby') return err('Das Spiel läuft bereits.');
      if (!name) return err('Bitte einen Namen eingeben.');
      if (room.players.length >= 20) return err('Raum ist voll.');
      if (room.players.some(x => x.name.toLowerCase() === name.toLowerCase())) return err('Name ist schon vergeben.');
      join(room, name); push(room);
    } else if (m.t === 'rejoin') {
      const room = rooms[m.code], q = room && room.players.find(x => x.id === m.id);
      if (!q) return err('Raum nicht gefunden.');
      r = room; p = q; p.ws = ws; push(r);
    } else if (r && p) {
      const host = r.host === p.id;
      if (m.t === 'start' && host && r.phase === 'lobby') { const e = start(r, m); if (e) return err(e); }
      else if (m.t === 'addbot' && host && r.phase === 'lobby' && r.players.length < 20) {
        const n = BOTN.find(x => !r.players.some(y => y.name === x)) || 'Bot' + r.players.length;
        r.players.push({ id: rid(), name: n, ws: null, bot: true, role: null, alive: true });
      }
      else if (m.t === 'rmbot' && host && r.phase === 'lobby') { const i = r.players.map(x => x.bot).lastIndexOf(true); if (i >= 0) r.players.splice(i, 1); }
      else if (m.t === 'again' && host && r.phase === 'end') { r.phase = 'lobby'; r.players.forEach(x => { x.role = null; x.alive = true; }); }
      else if (m.t === 'act') act(r, p, m);
      push(r);
    }
  });
  ws.on('close', () => { if (p && p.ws === ws) { p.ws = null; if (r) push(r); } });
});
setInterval(() => { for (const c in rooms) if (Date.now() - rooms[c].t > 6 * 3600e3) delete rooms[c]; }, 600e3);
server.listen(process.env.PORT || 3000, () => console.log('Werwolf läuft auf Port ' + (process.env.PORT || 3000)));
