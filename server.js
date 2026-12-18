const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const rooms = {}, BOT_MS = +process.env.BOT_MS || 1500, SP = +process.env.TIME_SCALE || 1, MINT = 10, MAXT = 45;
const rid = () => Math.random().toString(36).slice(2, 10);
const mkCode = () => { let c; do { c = Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.random() * 24 | 0]).join(''); } while (rooms[c]); return c; };
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const live = (r, role) => r.players.filter(p => p.alive && (!role || p.role === role));
const find = (r, id) => r.players.find(x => x.id === id);
const mate = (r, p) => r.lovers && r.lovers.includes(p.id) ? find(r, r.lovers.find(i => i !== p.id)) : null;
const RN = { wolf: 'Werwolf', seer: 'Seherin', witch: 'Hexe', villager: 'Dorfbewohner', cupid: 'Amor', hunter: 'Jäger', mayor: 'Bürgermeister', fool: 'Narr', doctor: 'Doktor', goose: 'Gansi', poet: 'Dichter & Döner', jamilia: 'Jamilia', lasse: 'Lasse', fish: 'Fisch' };
const BOTN = ['Anna', 'Ben', 'Clara', 'Dario', 'Elif', 'Finn', 'Gina', 'Hugo', 'Ines', 'Jonas', 'Kira', 'Leo'];

const server = http.createServer((q, s) => {
  const mc = /^\/cards\/([a-z]+)\.webp$/.exec(q.url);
  fs.readFile(path.join(__dirname, mc ? 'cards/' + mc[1] + '.webp' : q.url.startsWith('/recht') ? 'recht.html' : 'index.html'), (e, d) => {
    s.writeHead(e ? 404 : 200, { 'Content-Type': mc ? 'image/webp' : 'text/html; charset=utf-8', 'Cache-Control': mc ? 'public, max-age=86400' : 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
    s.end(e ? 'Fehler' : d);
  });
});
const wss = new WebSocketServer({ server });

function view(r, p) {
  const reveal = x => r.phase === 'end' || x.id === p.id || p.narr || x.narr || (r.rev && r.rev[x.id]) || (p.role === 'jamilia' && r.jseen && r.jseen[x.id]) || (p.role === 'wolf' && x.role === 'wolf');
  const m = mate(r, p), hn = r.hq && r.hq[0] && find(r, r.hq[0]);
  const v = {
    code: r.code, phase: r.phase, night: r.night, winner: r.winner, log: r.log.slice(-8),
    me: { id: p.id, name: p.name, role: p.role, alive: p.alive, host: r.host === p.id, lover: m ? m.name : null, narr: !!p.narr },
    hunter: r.phase === 'hunter' && hn ? hn.name : null, shoot: r.phase === 'hunter' && hn === p,
    players: r.players.map(x => ({ id: x.id, name: x.name, alive: x.alive, bot: !!x.bot, narr: !!x.narr, rev: !!(r.rev && r.rev[x.id]), poop: !!(((p.role === 'lasse' || p.narr) && r.poop && r.poop[x.id]) || (x.id === p.id && r.poopPub && r.poopPub[x.id])), doner: !!(r.phase === 'day' && r.doner === x.id && (p.narr || p.role === 'poet' || p.id === x.id)), mark: (p.role === 'seer' || p.narr) && r.seenAll && x.id in r.seenAll ? (r.seenAll[x.id] ? 'wolf' : 'safe') : null, vin: p.narr && r.phase === 'day' ? Object.entries(r.votes).reduce((n, [k, t]) => n + (t === x.id ? vw(r, k) : 0), 0) : 0, love: !!(r.lovers && r.lovers.includes(x.id) && (p.narr || r.lovers.includes(p.id))), online: !!x.ws, role: reveal(x) ? x.role : null, voted: r.phase === 'day' && x.id in r.votes }))
  };
  if (r.phase === 'night' && p.alive) {
    if (p.role === 'wolf') { v.done = p.id in r.acts.wolf; v.wolfVotes = r.acts.wolf; }
    if (p.role === 'seer') v.done = r.acts.seer != null;
    if (p.role === 'doctor') v.done = r.acts.doctor != null;
    if (p.role === 'poet') v.done = r.acts.poet != null;
    if (p.role === 'lasse') v.done = r.acts.lasse != null;
    if (p.role === 'fish') v.done = r.acts.fish != null;
    if (p.role === 'jamilia') v.done = !!(r.acts.jam && r.acts.jam.done);
    if (p.role === 'cupid') v.done = !!r.acts.cupid || r.night !== 1;
    if (p.role === 'witch') {
      v.done = !!r.acts.witch;
      if (r.victim) { v.victim = find(r, r.victim).name; v.heal = r.heal; v.poison = r.poison; }
    }
  }
  if (r.phase === 'day' && p.alive) v.done = p.id in r.votes;
  if (p.role === 'seer') v.seen = r.seen;
  if (p.role === 'jamilia') v.jam = { coins: p.coins || 0, items: p.items || {}, st: (r.acts && r.acts.jam) || {} };
  if (p.role === 'fish') v.fishSeen = r.fishSeen;
  v.note = r.phase === 'day' && r.notes ? r.notes[p.id] || null : null; v.rhyme = r.phase === 'day' && r.doner === p.id;
  const st = r.phase === 'night' ? r.steps[r.step] : null;
  v.step = st; v.manual = !!r.manual; v.left = st && !r.manual ? Math.max(0, r.stepEnd - Date.now()) : 0; v.dur = st && !r.manual ? MAXT * 1000 * SP : 0;
  v.turn = !!st && p.alive && st === p.role;
  if (st === 'witch' && p.role === 'witch' && p.alive) { v.heal = r.heal; v.poison = r.poison; } else { delete v.victim; delete v.heal; delete v.poison; }
  if (p.narr && r.phase !== 'lobby') {
    const nm = id => find(r, id).name, A = r.acts || {};
    v.nar = { potions: { heal: r.heal, poison: r.poison }, victim: r.victim ? nm(r.victim) : null,
      wolfVotes: Object.fromEntries(Object.entries(A.wolf || {}).map(([k, t]) => [nm(k), nm(t)])),
      seer: A.seer ? { name: nm(A.seer), wolf: !!(r.seen && r.seen.wolf) } : null,
      witch: A.witch ? { heal: A.witch.heal, poison: A.witch.poison ? nm(A.witch.poison) : null } : null,
      lovers: r.lovers ? r.lovers.map(nm) : null,
      votes: Object.fromEntries(Object.entries(r.votes || {}).map(([k, t]) => [nm(k), t === 'none' ? '–' : nm(t)])) };
  }
  v.fx = r.fx.filter(e => p.narr || e.vis === 'all' || e.vis.includes(p.id)); v.fxn = r.fxn;
  v.chan = chanOf(r, p);
  v.chat = r.chat.filter(m => p.narr || m.ch === 'all' || (m.ch === 'wolf' && p.role === 'wolf') || (m.ch === 'dead' && !p.alive)).slice(-60);
  return v;
}
function push(r) {
  r.t = Date.now();
  for (const p of r.players) if (p.ws && p.ws.readyState === 1) p.ws.send(JSON.stringify(view(r, p)));
  bots(r);
}
function beginNight(r) {
  r.phase = 'night'; r.night++; r.acts = { wolf: {} }; r.victim = null; r.seen = null; r.wsaid = 0; r.acted = {}; r.notes = {}; r.doner = null;
  const has = k => r.players.some(p => p.role === k);
  r.steps = [...(r.night === 1 && has('cupid') ? ['cupid'] : []), ...(has('doctor') ? ['doctor'] : []), 'wolf', ...(has('seer') ? ['seer'] : []), ...(has('witch') ? ['witch'] : []), ...(has('poet') ? ['poet'] : []), ...(has('jamilia') ? ['jamilia'] : []), ...(has('lasse') ? ['lasse'] : []), ...(has('fish') ? ['fish'] : [])];
  r.step = -1; nextStep(r);
}
function nextStep(r) {
  clearTimeout(r.tm); if (r.phase !== 'night') return;
  if (r.steps[r.step] === 'wolf') { const v = Object.values(r.acts.wolf); if (v.length) { const top = tally(v); r.victim = top[Math.random() * top.length | 0]; fx(r, 'bite', live(r, 'wolf').map(x => x.id), { to: r.victim }); } }
  r.step++; if (r.step >= r.steps.length) return resolveNight(r);
  const now = Date.now(); r.manual = r.players.some(p => p.narr);
  r.minEnd = now + MINT * 1000 * SP; r.stepEnd = now + MAXT * 1000 * SP;
  if (!r.manual) { r.tm = setTimeout(() => { nextStep(r); push(r); }, MAXT * 1000 * SP); stepCheck(r); }
}
function stepCheck(r) {
  if (r.manual || r.phase !== 'night') return;
  const st = r.steps[r.step], who = live(r, st);
  const done = st === 'wolf' ? who.every(p => p.id in r.acts.wolf) : !who.length || nightDone(r, st);
  if (!done) return;
  r.stepEnd = Math.max(Date.now(), r.minEnd); clearTimeout(r.tm);
  r.tm = setTimeout(() => { nextStep(r); push(r); }, Math.max(0, r.minEnd - Date.now()));
}
const GEN = ['Hmm, schwer zu sagen …', 'Wer war letzte Nacht auffällig still?', 'Ich traue hier niemandem so richtig.', 'Lasst uns in Ruhe nachdenken.', 'Irgendwer lügt, das spüre ich.'];
const DEF = ['Ich bin unschuldig, {n}! Schau lieber genauer hin.', 'Wie kommst du darauf, {n}? Ich bin ein ehrlicher Dorfbewohner!', 'Das ist ein Fehler, {n}. Warum ausgerechnet ich?'];
function chanOf(r, p) {
  if (p.narr) return 'all';
  if (r.phase === 'lobby' || r.phase === 'end') return 'all';
  if (!p.alive) return 'dead';
  if (r.phase === 'night') return p.role === 'wolf' ? 'wolf' : null;
  return 'all';
}
const vw = (r, id) => { const q = find(r, id); return r.blocked === id ? 0 : (q.role === 'mayor' || (q.role === 'jamilia' && q.items && q.items.earrings > 0)) ? 2 : 1; };
const nightDone = (r, st) => { const A = r.acts; return st === 'cupid' ? A.cupid : st === 'doctor' ? A.doctor != null : st === 'seer' ? A.seer != null : st === 'witch' ? A.witch : st === 'poet' ? A.poet != null : st === 'jamilia' ? !!(A.jam && A.jam.done) : st === 'lasse' ? A.lasse != null : st === 'fish' ? A.fish != null : false; };
function jamAct(r, p, m, t) {
  const J = r.acts.jam = r.acts.jam || {}, it = p.items = p.items || { shield: 0, earrings: 0, glasses: 0, chain: 0 };
  if (m.a === 'jsteal' && !J.steal && t && t !== p) { J.steal = t.id; p.coins = (p.coins || 0) + 1; r.notes[t.id] = 'Dir fehlt Kleingeld!'; fx(r, 'coin', [p.id], { from: t.id, to: p.id }); return true; }
  if (m.a === 'jshop' && !J.shop && (p.coins || 0) >= 1) { p.coins--; J.shop = true; const k = ['fake', 'fake', 'shield', 'earrings', 'glasses', 'chain'][Math.random() * 6 | 0]; J.bag = k; if (k !== 'fake') it[k]++; fx(r, 'bag', [p.id], { kind: k, to: p.id }); return true; }
  if (m.a === 'jglasses' && it.glasses > 0 && !J.glasses && t && t !== p) { it.glasses--; J.glasses = 1; (r.jseen = r.jseen || {})[t.id] = 1; fx(r, 'look', [p.id], { to: t.id }); return true; }
  if (m.a === 'jchain' && it.chain > 0 && !J.chain && t && t !== p) { it.chain--; J.chain = 1; r.blocked = t.id; fx(r, 'chain', [p.id], { to: t.id }); return true; }
  if (m.a === 'jdone' && !J.done) { J.done = 1; return true; }
  return false;
}
function fx(r, type, vis, d) { r.fxn++; r.fx.push({ id: r.fxn, type, vis, ...d }); if (r.fx.length > 40) r.fx.shift(); }
function say(r, p, ch, text) { r.chat.push({ ch, name: p.name, bot: !!p.bot, narr: !!p.narr, text }); if (r.chat.length > 120) r.chat.shift(); }
function chatReact(r, p, ch, tx) {
  const low = tx.toLowerCase(), acc = /werwolf|verdächtig|lüg|schuldig|abstimm|raus mit/.test(low);
  if (acc) r.players.forEach(x => { if (x.alive && x !== p && low.includes(x.name.toLowerCase())) r.susp[x.id] = (r.susp[x.id] || 0) + 2; });
  for (const b of r.players.filter(x => x.bot && x.alive && x !== p)) {
    const men = low.includes(b.name.toLowerCase());
    if (!(men || Math.random() < .25)) continue;
    setTimeout(() => {
      if (chanOf(r, b) !== ch) return;
      say(r, b, ch, men ? (acc ? DEF[Math.random() * DEF.length | 0].replace('{n}', p.name) : `Ja, ${p.name}? Was meinst du?`) : GEN[Math.random() * GEN.length | 0]);
      push(r);
    }, (1200 + Math.random() * 2500) * Math.min(1, SP * 10 + .02));
  }
}
function checkWin(r) {
  const a = live(r), w = live(r, 'wolf').length, o = a.length - w;
  if (r.lovers && a.length === 2 && a.every(x => r.lovers.includes(x.id))) r.winner = 'lovers';
  else if (a.some(x => x.role === 'lasse') && a.length > 1 && a.filter(x => x.role !== 'lasse').every(x => r.poop && r.poop[x.id])) r.winner = 'lasse';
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
  if (next === 'day') { r.phase = 'day'; r.votes = {}; r.dayStart = Date.now(); r.bs = {}; } else beginNight(r);
}
function tally(ids) {
  const c = {}; ids.forEach(i => c[i] = (c[i] || 0) + 1);
  const m = Math.max(...Object.values(c));
  return Object.keys(c).filter(k => c[k] === m);
}
function resolveNight(r) {
  const w = r.acts.witch || {}, out = [];
  if (r.victim) { const jv = find(r, r.victim), sh = jv.role === 'jamilia' && jv.items && jv.items.shield > 0, other = w.heal || r.acts.doctor === r.victim; if (w.heal) r.heal = false; if (sh && !other) jv.items.shield--; if (!other && !sh) kill(r, jv, out); }
  if (w.poison) { kill(r, find(r, w.poison), out); r.poison = false; }
  r.log.push(`Nacht ${r.night}: ` + (out.length ? out.map(x => x.name).join(' und ') + (out.length > 1 ? ' sind gestorben.' : ' ist gestorben.') : 'Niemand ist gestorben.'));
  out.filter(x => x.role === 'goose').forEach(g => gooseDeath(r, g, Object.entries(r.acts.wolf || {}).filter(([k, t]) => t === g.id).map(([k]) => k)));
  const po = r.players.find(x => x.role === 'poet');
  r.doner = r.acts.poet || null; if (r.doner && po) fx(r, 'doner', [po.id, r.doner], { to: r.doner });
  Object.keys(r.poop).forEach(id => { if (!r.poopPub[id]) { r.poopPub[id] = 1; fx(r, 'poop', [id], { to: id }); } });
  Object.keys(r.notes).forEach(id => fx(r, 'kleingeld', [id], { to: id }));
  after(r, 'day');
}
function gooseDeath(r, g, ids) {
  const ws = ids.map(i => find(r, i)).filter(x => x && x.role === 'wolf'), w = ws.length ? ws[Math.random() * ws.length | 0] : null;
  if (w) { r.rev = r.rev || {}; r.rev[w.id] = 1; }
  fx(r, 'goose', 'all', { from: g.id, to: w ? w.id : null });
  r.log.push(w ? `🪿 ${g.name} war Gansi! Sie schnattert, beißt ${w.name} und enthüllt: ${w.name} ist ein Werwolf!` : `🪿 ${g.name} war Gansi und schnattert laut. Kein Werwolf hatte für sie gestimmt.`);
}
function checkDay(r, force) {
  if (!force && !live(r).every(p => p.id in r.votes)) return;
  fx(r, 'tally', 'all', { votes: Object.entries(r.votes).filter(([k, v]) => v !== 'none').map(([k, v]) => ({ from: k, to: v, w: vw(r, k) })).filter(e => e.w > 0) });
  const ids = Object.entries(r.votes).filter(([k, v]) => v !== 'none').flatMap(([k, v]) => Array(vw(r, k)).fill(v)), out = [];
  r.blocked = null;
  if (ids.length) { const top = tally(ids); if (top.length === 1) kill(r, find(r, top[0]), out); }
  if (out.length) r.log.push(`Tag ${r.night}: ${out[0].name} wurde hingerichtet.` + (out.length > 1 ? ` Auch ${out.slice(1).map(x => x.name).join(', ')} ${out.length > 2 ? 'sind' : 'ist'} gestorben.` : ''));
  else r.log.push(`Tag ${r.night}: Das Dorf war sich uneinig. Niemand wurde hingerichtet.`);
  out.filter(x => x.role === 'goose').forEach(g => gooseDeath(r, g, Object.entries(r.votes).filter(([k, t]) => t === g.id).map(([k]) => k)));
  if (out.length && out[0].role === 'fool' && r.night === 1) { r.log.push(`🃏 ${out[0].name} war der Narr und gewinnt!`); r.winner = 'fool'; r.phase = 'end'; return; }
  after(r, 'night');
}
function act(r, p, m) {
  if (!p.alive && r.phase !== 'hunter') return false;
  const t = r.players.find(x => x.id === m.target && x.alive), A = r.acts;
  if (r.phase === 'night') {
    const st = r.steps[r.step];
    if (m.a === 'cupid' && st === 'cupid' && p.role === 'cupid' && !A.cupid) {
      const ids = [...new Set(m.targets || [])].filter(i => live(r).some(x => x.id === i));
      if (ids.length !== 2) return false; r.lovers = ids; A.cupid = 1; fx(r, 'cupid', [p.id, ...ids], { from: p.id, to: ids });
    } else if (m.a === 'wolf' && st === 'wolf' && p.role === 'wolf' && t && t.role !== 'wolf' && !(p.id in A.wolf)) A.wolf[p.id] = t.id;
    else if (m.a === 'poet' && st === 'poet' && p.role === 'poet' && t && t !== p && A.poet == null) A.poet = t.id;
    else if (m.a === 'lasse' && st === 'lasse' && p.role === 'lasse' && t && t !== p && A.lasse == null) { A.lasse = t.id; r.poop[t.id] = 1; fx(r, 'poop', [p.id], { to: t.id }); }
    else if (m.a === 'fish' && st === 'fish' && p.role === 'fish' && t && t !== p && A.fish == null) { const yes = !!r.acted[t.id]; A.fish = t.id; r.fishSeen = { name: t.name, yes }; fx(r, 'fish', [p.id], { to: t.id, yes }); }
    else if (st === 'jamilia' && p.role === 'jamilia' && /^j/.test(String(m.a))) { if (!jamAct(r, p, m, t)) return false; }
    else if (m.a === 'doctor' && st === 'doctor' && p.role === 'doctor' && t && A.doctor == null) { A.doctor = t.id; fx(r, 'heal', [p.id], { to: t.id }); }
    else if (m.a === 'seer' && st === 'seer' && p.role === 'seer' && t && t !== p && A.seer == null) { A.seer = t.id; r.seen = { name: t.name, wolf: t.role === 'wolf' }; r.seenAll[t.id] = t.role === 'wolf'; fx(r, 'seer', [p.id], { to: t.id, wolf: t.role === 'wolf' }); if (p.bot && t.role === 'wolf') (p.known = p.known || {})[t.id] = 1; }
    else if (m.a === 'witch' && st === 'witch' && p.role === 'witch' && !A.witch) A.witch = { heal: !!(m.heal && r.heal && r.victim), poison: (r.poison && t && t !== p) ? t.id : null };
    else return false;
    if (m.a !== 'fish' && m.a !== 'jdone' && !(m.a === 'witch' && !A.witch.heal && !A.witch.poison)) r.acted[p.id] = 1;
    if (m.a === 'witch') { const w = A.witch; if (w.heal && r.victim) fx(r, 'heal', [p.id], { to: r.victim }); if (w.poison) fx(r, 'poison', [p.id], { to: w.poison }); }
    stepCheck(r); return true;
  }
  if (r.phase === 'day' && m.a === 'vote' && !(p.id in r.votes)) { if (!t || t === p) return false; r.votes[p.id] = t.id; fx(r, 'vote', [], { from: p.id, to: t.id }); checkDay(r); return true; }
  if (r.phase === 'hunter' && m.a === 'shoot' && r.hq[0] === p.id && t && t !== p) {
    r.hq.shift(); const out = []; kill(r, t, out);
    r.log.push(`${p.name} (Jäger) erschießt ${out.map(x => x.name).join(' und ')}.`);
    out.filter(x => x.role === 'goose').forEach(g => gooseDeath(r, g, []));
    after(r, r.next); return true;
  }
  return false;
}
function bots(r) {
  if (r.bt || !r.players.some(p => p.bot) || !['night', 'day', 'hunter'].includes(r.phase) || !r.players.some(p => p.ws)) return;
  r.bt = setTimeout(() => {
    r.bt = 0; let ch = false;
    for (const b of r.players.filter(p => p.bot)) {
      const o = live(r).filter(x => x !== b), nw = o.filter(x => x.role !== 'wolf'); let m = null;
      const pk = list => {
        if (!list.length) return null;
        const w = list.map(x => 1 + 1.5 * (r.susp[x.id] || 0) + (b.known && b.known[x.id] ? 20 : 0));
        let k = Math.random() * w.reduce((a, c) => a + c, 0), i = 0;
        while (i < list.length - 1 && (k -= w[i]) > 0) i++;
        return list[i].id;
      };
      if (r.phase === 'night' && b.alive) {
        if (b.role === 'cupid') m = { a: 'cupid', targets: shuffle(live(r)).slice(0, 2).map(x => x.id) };
        else if (b.role === 'wolf') {
          m = { a: 'wolf', target: pk(nw) };
          const t = find(r, m.target);
          if (t && r.steps[r.step] === 'wolf' && !r.wsaid && Math.random() < .4) { r.wsaid = 1; say(r, b, 'wolf', `Ich würde ${t.name} nehmen.`); ch = true; }
        }
        else if (b.role === 'doctor') m = { a: 'doctor', target: pk(live(r)) };
        else if (b.role === 'poet') m = { a: 'poet', target: pk(o) };
        else if (b.role === 'lasse') m = { a: 'lasse', target: pk(o.filter(x => !r.poop[x.id]).length ? o.filter(x => !r.poop[x.id]) : o) };
        else if (b.role === 'fish') m = { a: 'fish', target: pk(o) };
        else if (b.role === 'jamilia') [{ a: 'jsteal', target: pk(o) }, { a: 'jshop' }, { a: 'jglasses', target: pk(o) }, { a: 'jchain', target: pk(o) }, { a: 'jdone' }].forEach(mm => { if (act(r, b, mm)) ch = true; });
        else if (b.role === 'seer') m = { a: 'seer', target: pk(o) };
        else if (b.role === 'witch') m = { a: 'witch', heal: Math.random() < .5, target: Math.random() < .3 ? pk(o) : null };
      } else if (r.phase === 'day' && b.alive) {
        const tg = pk(b.role === 'wolf' ? nw : o), tn = tg && find(r, tg);
        if (tn && (r.bs[b.id] || 0) < 2 && Math.random() < .2) { r.bs[b.id] = (r.bs[b.id] || 0) + 1; r.susp[tg] = (r.susp[tg] || 0) + 1; say(r, b, 'all', `Ich finde ${tn.name} verdächtig.`); ch = true; }
        if (Date.now() - r.dayStart > 12000 * SP && Math.random() < .5) m = { a: 'vote', target: tg };
      } else if (r.phase === 'hunter') m = { a: 'shoot', target: pk(o) };
      if (m && act(r, b, m)) ch = true;
    }
    if (ch) push(r); else bots(r);
  }, BOT_MS * (.6 + Math.random() * .8));
}
function start(r, m) {
  const pl = r.players.filter(p => !p.narr), n = pl.length, nw = Math.max(1, m.nw | 0), sp = ['seer', 'witch', 'cupid', 'hunter', 'mayor', 'fool', 'doctor', 'goose', 'poet', 'jamilia', 'lasse', 'fish'].filter(k => m[k]);
  if (n < 5 || nw * 2 >= n || nw + sp.length >= n) return 'Mindestens 5 Spielende (ohne Erzähler) nötig und nicht zu viele Sonderrollen.';
  const roles = [...Array(nw).fill('wolf'), ...sp];
  while (roles.length < n) roles.push('villager');
  shuffle(roles); pl.forEach((p, i) => { p.role = roles[i]; p.alive = true; });
  r.players.forEach(p => { if (p.narr) { p.role = 'narrator'; p.alive = false; } });
  clearTimeout(r.tm); r.rev = {}; r.poop = {}; r.poopPub = {}; r.jseen = {}; r.blocked = null; r.doner = null; r.notes = {}; r.acted = {}; r.fishSeen = null; r.players.forEach(p => { p.coins = 0; p.items = { shield: 0, earrings: 0, glasses: 0, chain: 0 }; }); r.fx = []; r.seenAll = {}; r.chat = []; r.susp = {}; r.players.forEach(p => p.known = null); r.log = []; r.winner = null; r.lovers = null; r.hq = []; r.heal = r.poison = true; r.night = 0; beginNight(r);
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
      const room = { code: mkCode(), players: [], phase: 'lobby', night: 0, votes: {}, acts: {}, log: [], hq: [], chat: [], susp: {}, steps: [], step: 0, fx: [], fxn: 0, seenAll: {}, t: Date.now() };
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
      else if (m.t === 'again' && host && r.phase === 'end') { r.phase = 'lobby'; r.players.forEach(x => { x.role = null; x.alive = !x.narr; }); }
      else if (m.t === 'narr' && host && r.phase === 'lobby') { const q = find(r, m.id); if (q && !q.bot) { const on = !q.narr; r.players.forEach(x => x.narr = false); q.narr = on; } }
      else if (m.t === 'ncmd' && p.narr) {
        if (m.c === 'skip' && r.phase === 'night') nextStep(r);
        else if (m.c === 'tally' && r.phase === 'day') checkDay(r, true);
      }
      else if (m.t === 'chat') {
        const ch = chanOf(r, p), tx = String(m.text || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 200);
        if (!ch || !tx || Date.now() - (p.lc || 0) < 1000) return;
        p.lc = Date.now(); say(r, p, ch, tx); if (!p.narr) chatReact(r, p, ch, tx);
      }
      else if (m.t === 'act') act(r, p, m);
      push(r);
    }
  });
  ws.on('close', () => { if (p && p.ws === ws) { p.ws = null; if (r) push(r); } });
});
setInterval(() => { for (const c in rooms) if (Date.now() - rooms[c].t > 6 * 3600e3) { clearTimeout(rooms[c].tm); clearTimeout(rooms[c].bt); delete rooms[c]; } }, 600e3);
server.listen(process.env.PORT || 3000, () => console.log('Werwolf läuft auf Port ' + (process.env.PORT || 3000)));
