const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const rooms = {};
const rid = () => Math.random().toString(36).slice(2, 10);
const mkCode = () => { let c; do { c = Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.random() * 24 | 0]).join(''); } while (rooms[c]); return c; };
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const live = (r, role) => r.players.filter(p => p.alive && (!role || p.role === role));
const RN = { wolf: 'Werwolf', seer: 'Seherin', witch: 'Hexe', villager: 'Dorfbewohner' };

const server = http.createServer((q, s) => {
  fs.readFile(path.join(__dirname, 'index.html'), (e, d) => {
    s.writeHead(e ? 500 : 200, { 'Content-Type': 'text/html; charset=utf-8' });
    s.end(e ? 'Fehler' : d);
  });
});
const wss = new WebSocketServer({ server });

function view(r, p) {
  const reveal = x => r.phase === 'end' || !x.alive || x.id === p.id || (p.role === 'wolf' && x.role === 'wolf');
  const v = {
    code: r.code, phase: r.phase, night: r.night, winner: r.winner, log: r.log.slice(-8),
    me: { id: p.id, name: p.name, role: p.role, alive: p.alive, host: r.host === p.id },
    players: r.players.map(x => ({ id: x.id, name: x.name, alive: x.alive, online: !!x.ws, role: reveal(x) ? x.role : null, voted: r.phase === 'day' && x.id in r.votes }))
  };
  if (r.phase === 'night' && p.alive) {
    if (p.role === 'wolf') { v.done = p.id in r.acts.wolf; v.wolfVotes = r.acts.wolf; }
    if (p.role === 'seer') v.done = r.acts.seer != null;
    if (p.role === 'witch') {
      v.done = !!r.acts.witch;
      if (r.victim) { v.victim = r.players.find(x => x.id === r.victim).name; v.heal = r.heal; v.poison = r.poison; }
    }
  }
  if (r.phase === 'day' && p.alive) v.done = p.id in r.votes;
  if (p.role === 'seer') v.seen = r.seen;
  return v;
}
function push(r) {
  r.t = Date.now();
  for (const p of r.players) if (p.ws && p.ws.readyState === 1) p.ws.send(JSON.stringify(view(r, p)));
}
function beginNight(r) {
  r.phase = 'night'; r.night++; r.acts = { wolf: {} }; r.victim = null; r.seen = null;
}
function checkWin(r) {
  const w = live(r, 'wolf').length, o = live(r).length - w;
  if (w === 0) r.winner = 'village'; else if (w >= o) r.winner = 'wolf'; else return false;
  r.phase = 'end'; return true;
}
function tally(ids) {
  const c = {}; ids.forEach(i => c[i] = (c[i] || 0) + 1);
  const m = Math.max(...Object.values(c)), top = Object.keys(c).filter(k => c[k] === m);
  return { top, m };
}
function checkNight(r) {
  const wolves = live(r, 'wolf');
  if (!r.victim && wolves.every(p => p.id in r.acts.wolf)) {
    const { top } = tally(Object.values(r.acts.wolf));
    r.victim = top[Math.random() * top.length | 0];
  }
  if (!r.victim) return;
  const seerOk = !live(r, 'seer').length || r.acts.seer != null;
  const witchOk = !live(r, 'witch').length || (!r.heal && !r.poison) || r.acts.witch;
  if (!seerOk || !witchOk) return;
  const w = r.acts.witch || {}, dead = new Set();
  if (w.heal) r.heal = false; else dead.add(r.victim);
  if (w.poison) { dead.add(w.poison); r.poison = false; }
  const names = [...dead].map(id => { const p = r.players.find(x => x.id === id); p.alive = false; return p.name; });
  r.log.push(`Nacht ${r.night}: ` + (names.length ? names.join(' und ') + (names.length > 1 ? ' sind gestorben.' : ' ist gestorben.') : 'Niemand ist gestorben.'));
  r.phase = 'day'; r.votes = {};
  checkWin(r);
}
function checkDay(r) {
  const voters = live(r);
  if (!voters.every(p => p.id in r.votes)) return;
  const ids = Object.values(r.votes).filter(v => v !== 'none');
  let ex = null;
  if (ids.length) { const { top } = tally(ids); if (top.length === 1) ex = r.players.find(p => p.id === top[0]); }
  if (ex) { ex.alive = false; r.log.push(`Tag ${r.night}: ${ex.name} wurde hingerichtet (${RN[ex.role]}).`); }
  else r.log.push(`Tag ${r.night}: Das Dorf konnte sich nicht einigen, niemand wurde hingerichtet.`);
  if (!checkWin(r)) beginNight(r);
}
function act(r, p, m) {
  if (!p.alive) return;
  const t = r.players.find(x => x.id === m.target && x.alive);
  if (r.phase === 'night') {
    if (m.a === 'wolf' && p.role === 'wolf' && t && t.role !== 'wolf' && !(p.id in r.acts.wolf)) r.acts.wolf[p.id] = t.id;
    else if (m.a === 'seer' && p.role === 'seer' && t && t !== p && r.acts.seer == null) { r.acts.seer = t.id; r.seen = { name: t.name, wolf: t.role === 'wolf' }; }
    else if (m.a === 'witch' && p.role === 'witch' && r.victim && !r.acts.witch) {
      r.acts.witch = { heal: !!(m.heal && r.heal), poison: (r.poison && t && t !== p) ? t.id : null };
    } else return;
    checkNight(r);
  } else if (r.phase === 'day' && m.a === 'vote' && !(p.id in r.votes)) {
    r.votes[p.id] = t && t !== p ? t.id : 'none';
    checkDay(r);
  }
}
function start(r, m) {
  const n = r.players.length, nw = Math.max(1, m.nw | 0), sp = (m.seer ? 1 : 0) + (m.witch ? 1 : 0);
  if (n < 5 || nw * 2 >= n || nw + sp >= n) return 'Mindestens 5 Spielende nötig und nicht zu viele Sonderrollen.';
  const roles = [...Array(nw).fill('wolf'), ...(m.seer ? ['seer'] : []), ...(m.witch ? ['witch'] : [])];
  while (roles.length < n) roles.push('villager');
  shuffle(roles); r.players.forEach((p, i) => { p.role = roles[i]; p.alive = true; });
  r.log = []; r.winner = null; r.heal = r.poison = true; r.night = 0; beginNight(r);
}

wss.on('connection', ws => {
  let r = null, p = null;
  const err = e => ws.send(JSON.stringify({ err: e }));
  const join = (room, name) => {
    r = room; p = { id: rid(), name, ws, role: null, alive: true }; r.players.push(p);
  };
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    const name = String(m.name || '').trim().slice(0, 16);
    if (m.t === 'create') {
      if (!name) return err('Bitte einen Namen eingeben.');
      const room = { code: mkCode(), players: [], phase: 'lobby', night: 0, votes: {}, acts: {}, log: [], t: Date.now() };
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
      if (m.t === 'start' && r.host === p.id && r.phase === 'lobby') { const e = start(r, m); if (e) return err(e); }
      else if (m.t === 'again' && r.host === p.id && r.phase === 'end') { r.phase = 'lobby'; r.players.forEach(x => { x.role = null; x.alive = true; }); }
      else if (m.t === 'act') act(r, p, m);
      push(r);
    }
  });
  ws.on('close', () => { if (p && p.ws === ws) { p.ws = null; if (r) push(r); } });
});
setInterval(() => { for (const c in rooms) if (Date.now() - rooms[c].t > 6 * 3600e3) delete rooms[c]; }, 600e3);
server.listen(process.env.PORT || 3000, () => console.log('Werwolf läuft auf Port ' + (process.env.PORT || 3000)));
