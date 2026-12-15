// OpenKrillion Party Dive: real-time multiplayer for a static site.
// Players talk through a free public MQTT broker over secure WebSocket, so it
// works on phones and strict networks where direct browser links are blocked.
// Room code = topic name. // server only brokers the first handshake for a room code; game traffic goes
// directly between browsers. The host's browser runs the clock and scoring.
import mqttLib from 'https://cdn.jsdelivr.net/npm/mqtt@5.10.4/dist/mqtt.esm.js';
import { TIERS, matchAnswer, ROUND_MS, PREVIEW_MS, ROUNDS } from '../rules.mjs';
import { tierImage } from '../presentation.mjs';

const BANK = new URL('../bank/', import.meta.url);
const PLAN = ['word', 'word', 'word', 'category', 'category', 'geo', '*'];
const mqtt = mqttLib.connect ? mqttLib : mqttLib.default;
const QS = new URLSearchParams(location.search);
// Two public brokers; the room code's first letter says which one the host used.
const BROKERS = QS.get('broker') ? [QS.get('broker')] : ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
const topic = (code, leaf) => `agamer21/okparty/v1/${code}/${leaf}`;
const REVEAL_MS = 9000;
const MAX_PLAYERS = 12;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SEEN_KEY = 'ok:party:seen';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const cleanName = s => String(s || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 16) || 'Diver';
const readLS = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const writeLS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* blocked */ } };

// ---------- question bank ----------
let indexPromise = null;
const shards = new Map();
const index = () => (indexPromise ||= fetch(new URL('index.json', BANK)).then(r => { if (!r.ok) throw new Error('Question bank unavailable.'); return r.json(); }));
async function prompt(id) {
  const { shardSize } = await index();
  const shard = Math.floor((Number(id.slice(1)) - 1) / shardSize);
  if (!shards.has(shard)) shards.set(shard, fetch(new URL(`shard-${String(shard).padStart(3, '0')}.json`, BANK)).then(r => r.json()));
  return (await shards.get(shard))[id];
}
async function drawPrompts() {
  const { groups } = await index();
  const all = Object.values(groups).flat(), seen = new Set(readLS(SEEN_KEY, [])), picked = [];
  for (const want of PLAN) {
    const pool = want === '*' ? all : groups[want] || all;
    for (let tries = 0; tries < 60; tries++) {
      const id = 'e' + String(pool[Math.floor(Math.random() * pool.length)]).padStart(5, '0');
      if (picked.includes(id) || (seen.has(id) && tries < 50)) continue;
      picked.push(id); break;
    }
  }
  for (let i = picked.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [picked[i], picked[j]] = [picked[j], picked[i]]; }
  writeLS(SEEN_KEY, [...seen, ...picked].slice(-600));
  return picked;
}

// ---------- shared state ----------
// state: { phase: 'lobby'|'ready'|'round'|'reveal'|'over', round, promptIds, players: [{ id, name, score, results, online }] }
let state = null;
let endsAt = 0;            // local clock deadline for the current phase
let me = null;             // my player id
let isHost = false;
let roomCode = '';
let client = null;         // MQTT client
let joined = false;        // client side: host has welcomed me
let lastKey = '';
let lockedRound = -1;      // round I've already scored in

function net(msg) { $('net-status').textContent = msg || ''; }
function show(screen) {
  for (const s of ['start', 'lobby', 'round', 'reveal', 'over']) $('screen-' + s).hidden = s !== screen;
}
function startError(msg) { const e = $('start-error'); e.textContent = msg; e.hidden = !msg; }

// ---------- host ----------
const hostTimer = { id: 0 };
function broadcast() {
  const msg = { t: 'state', s: state, remaining: Number.isFinite(endsAt) ? Math.max(0, Math.round(endsAt - Date.now())) : 0 };
  pub('down', msg);
  applyState(state, msg.remaining);
}
function setPhase(phase, ms) {
  state.phase = phase; endsAt = Date.now() + ms; broadcast();
}
async function hostStart() {
  if (!isHost || !['lobby', 'over'].includes(state.phase)) return;
  $('go-btn').disabled = $('again-btn').disabled = true;
  try {
    state.promptIds = await drawPrompts();
    await Promise.all(state.promptIds.map(prompt));
  } catch (e) { net('Could not load prompts: ' + e.message); $('go-btn').disabled = $('again-btn').disabled = false; return; }
  state.players = state.players.filter(p => p.online);
  for (const p of state.players) { p.score = 0; p.results = []; }
  state.round = 0;
  setPhase('ready', PREVIEW_MS);
  $('go-btn').disabled = $('again-btn').disabled = false;
}
async function hostAnswer(playerId, round, raw) {
  if (state.phase !== 'round' || round !== state.round) return;
  const p = state.players.find(x => x.id === playerId);
  if (!p || p.results[round]) return;
  const q = await prompt(state.promptIds[round]);
  const match = matchAnswer(String(raw || '').slice(0, 80), q.answers);
  if (!match) return;
  p.results[round] = { answer: match.answer, tier: match.tier, score: TIERS[match.tier].score };
  p.score = p.results.reduce((s, r) => s + (r?.score || 0), 0);
  // everyone still here has answered: end the round early
  if (state.players.filter(x => x.online).every(x => x.results[round])) endsAt = Math.min(endsAt, Date.now() + 1200);
  broadcast();
}
function hostTick() {
  if (!state || Date.now() < endsAt) return;
  if (state.phase === 'ready') setPhase('round', ROUND_MS);
  else if (state.phase === 'round') {
    for (const p of state.players) p.results[state.round] ||= { answer: null, tier: null, score: 0 };
    setPhase('reveal', REVEAL_MS);
  } else if (state.phase === 'reveal') {
    if (state.round >= ROUNDS - 1) { state.phase = 'over'; endsAt = Infinity; broadcast(); }
    else { state.round += 1; setPhase('ready', PREVIEW_MS); }
  }
}
// ---------- transport ----------
const myClientId = 'c' + Array.from(crypto.getRandomValues(new Uint8Array(8)), n => (n % 36).toString(36)).join('');
const validId = id => typeof id === 'string' && /^[a-z0-9]{6,16}$/.test(id);
function pub(leaf, obj, retain = false) {
  if (!client) return;
  try { client.publish(topic(roomCode, leaf), JSON.stringify(obj), { qos: 0, retain }); } catch (e) { console.warn('publish failed', e); }
}
function connectBroker(url, options = {}) {
  return new Promise((resolve, reject) => {
    const c = mqtt.connect(url, { clean: true, keepalive: 15, reconnectPeriod: 2000, connectTimeout: 8000, clientId: myClientId + Math.random().toString(36).slice(2, 6), ...options });
    const timer = setTimeout(() => { c.end(true); reject(new Error('timeout')); }, 10000);
    c.once('connect', () => { clearTimeout(timer); resolve(c); });
    c.once('error', e => { clearTimeout(timer); c.end(true); reject(e); });
  });
}
let clientTimers = [];
function leaveRoom() {
  clientTimers.forEach(clearInterval); clientTimers = [];
  if (client) { try { client.end(true); } catch { /* already closed */ } }
  client = null; joined = false; isHost = false; me = null; state = null; lastKey = '';
  clearInterval(hostTimer.id);
}

// ---------- connection check ----------
// Tries each relay once so a blocked network is obvious before anyone hosts or joins.
const relayName = url => { try { return new URL(url).hostname.replace(/^broker\./, '').split('.')[0].toUpperCase(); } catch { return 'RELAY'; } };
let checking = false;
async function checkRelays() {
  if (checking) return;
  checking = true;
  const box = $('relay-check');
  box.className = 'party-check wait';
  box.innerHTML = 'Checking connection…';
  const results = await Promise.all(BROKERS.map(async url => {
    const t0 = performance.now();
    try {
      const c = await connectBroker(url, { reconnectPeriod: 0, connectTimeout: 6000 });
      c.end(true);
      return { name: relayName(url), ok: true, ms: Math.round(performance.now() - t0) };
    } catch { return { name: relayName(url), ok: false }; }
  }));
  const up = results.filter(r => r.ok).length;
  const list = results.map(r => `${r.ok ? '✓' : '✕'} ${esc(r.name)}${r.ok ? ` ${r.ms} ms` : ''}`).join(' · ');
  if (up === results.length) { box.className = 'party-check ok'; box.innerHTML = `Connection OK. ${list}`; }
  else if (up) { box.className = 'party-check warn'; box.innerHTML = `Partly connected. ${list}<br>Rooms hosted on the blocked relay won't open for you. You can still host and join the rest.`; }
  else { box.className = 'party-check bad'; box.innerHTML = `Can't reach the relay. ${list}<br>Your network, VPN or ad blocker is blocking it. Try mobile data, turn off the ad blocker, or switch networks. <button type="button" id="recheck" class="linkish">Check again</button>`; }
  const re = $('recheck'); if (re) re.onclick = () => { checking = false; checkRelays(); };
  checking = false;
}
checkRelays();

// ---------- host ----------
function hostHandle(msg) {
  if (!msg || typeof msg !== 'object' || !validId(msg.id)) return;
  if (msg.t === 'hello') {
    let p = state.players.find(x => x.id === msg.id);
    if (!p && state.players.filter(x => x.online).length >= MAX_PLAYERS) { pub('down', { t: 'full', to: msg.id }); return; }
    if (!p) { p = { id: msg.id, name: cleanName(msg.name), score: 0, results: [], online: true }; state.players.push(p); }
    p.online = true; p.name = cleanName(msg.name);
    pub('down', { t: 'welcome', to: msg.id });
    broadcast();
  } else if (msg.t === 'answer') hostAnswer(msg.id, msg.round, msg.answer);
  else if (msg.t === 'bye') {
    const p = state.players.find(x => x.id === msg.id);
    if (!p) return;
    if (state.phase === 'lobby' || state.phase === 'over') state.players = state.players.filter(x => x !== p);
    else p.online = false;
    broadcast();
  }
}
const makeCode = brokerIndex => {
  const pool = [...CODE_CHARS].filter((_, i) => i % BROKERS.length === brokerIndex);
  const first = pool[crypto.getRandomValues(new Uint8Array(1))[0] % pool.length];
  return first + Array.from(crypto.getRandomValues(new Uint8Array(4)), n => CODE_CHARS[n % CODE_CHARS.length]).join('');
};
const brokerFor = code => BROKERS[CODE_CHARS.indexOf(code[0]) % BROKERS.length];
async function host(name) {
  leaveRoom();
  net('Opening a room…');
  for (let i = 0; i < BROKERS.length && !client; i++) {
    roomCode = makeCode(i);
    try {
      client = await connectBroker(BROKERS[i], { will: { topic: topic(roomCode, 'down'), payload: JSON.stringify({ t: 'closed' }), qos: 0 } });
    } catch (e) { console.warn('broker failed', BROKERS[i], e); }
  }
  if (!client) { startError('Could not reach the game relay. Check your connection and try again.'); net(''); return; }
  isHost = true; me = 'host';
  state = { phase: 'lobby', round: 0, promptIds: [], players: [{ id: me, name, score: 0, results: [], online: true }] };
  endsAt = Infinity;
  client.on('message', (tp, payload) => {
    if (tp !== topic(roomCode, 'up')) return;
    let msg; try { msg = JSON.parse(payload.toString()); } catch { return; }
    hostHandle(msg);
  });
  client.subscribe(topic(roomCode, 'up'));
  client.on('reconnect', () => net('Reconnecting to the relay…'));
  client.on('connect', () => { net('Room open. Keep this tab open: you are the host.'); broadcast(); });
  hostTimer.id = setInterval(() => { hostTick(); if (Date.now() - lastBeat > 5000) { lastBeat = Date.now(); pub('down', { t: 'hb' }); } }, 200);
  history.replaceState(null, '', '?room=' + roomCode + (QS.get('broker') ? '&broker=' + encodeURIComponent(QS.get('broker')) : ''));
  net('Room open. Share the code. Keep this tab open: you are the host.');
  broadcast();
}
let lastBeat = 0;

// ---------- client ----------
async function join(name, code) {
  leaveRoom();
  roomCode = code;
  net('Looking for room ' + code + '…');
  try {
    client = await connectBroker(brokerFor(code), { will: { topic: topic(code, 'up'), payload: JSON.stringify({ t: 'bye', id: myClientId }), qos: 0 } });
  } catch (e) { startError('Could not reach the game relay. Check your connection and try again.'); net(''); return; }
  let welcomed = false, lastSeen = Date.now();
  const mine = client;
  const stop = () => { clearInterval(knock); clearInterval(watch); };
  const fail = msg => { if (welcomed) return; stop(); startError(msg); net(''); if (client === mine) leaveRoom(); };
  const closed = () => { stop(); net('The host left, so the room closed.'); if (client === mine) leaveRoom(); show('start'); startError('The host closed the room.'); };
  client.on('message', (tp, payload) => {
    if (tp !== topic(code, 'down')) return;
    let msg; try { msg = JSON.parse(payload.toString()); } catch { return; }
    if (msg.t === 'welcome' && msg.to === myClientId) {
      welcomed = true; joined = true; me = myClientId; lastSeen = Date.now(); clearInterval(knock);
      net('Connected to room ' + code + '.');
      history.replaceState(null, '', '?room=' + code + (QS.get('broker') ? '&broker=' + encodeURIComponent(QS.get('broker')) : ''));
    } else if (msg.t === 'full' && msg.to === myClientId) fail('That room is full.');
    else if (msg.t === 'closed') { if (welcomed) closed(); }
    else if ((msg.t === 'state' || msg.t === 'hb') && joined) { lastSeen = Date.now(); if (msg.t === 'state') applyState(msg.s, msg.remaining); }
  });
  client.on('connect', () => { if (welcomed) pub('up', { t: 'hello', id: myClientId, name }); }); // after a dropped connection
  // no retained messages on free brokers, so knock until the host answers
  const started = Date.now();
  const knock = setInterval(() => {
    if (welcomed) return clearInterval(knock);
    if (Date.now() - started > 9000) return fail('No room with code ' + code + ' answered. Check the code, and make sure the host still has the page open.');
    pub('up', { t: 'hello', id: myClientId, name });
  }, 1500);
  const watch = setInterval(() => { if (welcomed && Date.now() - lastSeen > 20000) closed(); }, 4000);
  clientTimers.push(knock, watch);
  client.subscribe(topic(code, 'down'), () => pub('up', { t: 'hello', id: myClientId, name }));
}
function sendAnswer(round, answer) {
  if (isHost) hostAnswer(me, round, answer);
  else pub('up', { t: 'answer', id: myClientId, round, answer });
}
// tell the room when this tab closes (a clean disconnect skips the broker's last-will message)
window.addEventListener('pagehide', () => {
  if (!client) return;
  if (isHost) pub('down', { t: 'closed' });
  else if (joined) pub('up', { t: 'bye', id: myClientId });
});

// ---------- rendering ----------
function playersList(el, compact) {
  const round = state.round;
  el.innerHTML = state.players.map(p => {
    const answered = state.phase === 'round' && p.results[round];
    const tag = !p.online ? 'LEFT' : compact ? (answered ? 'LOCKED IN' : 'THINKING…') : [p.id === 'host' ? 'HOST' : '', p.score || ''].filter(Boolean).join(' · ');
    return `<li class="${p.id === me ? 'me' : ''} ${answered ? 'locked' : ''}"><span>${esc(p.name)}${p.id === me ? ' (you)' : ''}</span><span class="tag">${tag}</span></li>`;
  }).join('');
}
function board(el) {
  const sorted = [...state.players].sort((a, b) => b.score - a.score);
  el.innerHTML = sorted.map(p => `<li>${esc(p.name)}${p.id === me ? ' (you)' : ''}${p.online ? '' : ' · left'}<span>${p.score}</span></li>`).join('');
}
async function applyState(s, remaining) {
  state = s;
  endsAt = s.phase === 'over' || s.phase === 'lobby' ? Infinity : Date.now() + remaining;
  $('room-tag').hidden = false; $('room-tag').textContent = 'ROOM ' + roomCode;
  const key = s.phase + ':' + s.round + ':' + (s.promptIds[0] || '');
  const entering = key !== lastKey; lastKey = key;

  if (s.phase === 'lobby') {
    show('lobby');
    $('lobby-code').textContent = roomCode;
    playersList($('lobby-players'), false);
    $('go-btn').hidden = !isHost; $('lobby-wait').hidden = isHost;
    $('go-btn').textContent = state.players.length < 2 ? '▼ START (SOLO FOR NOW) ▼' : '▼ START DIVE ▼';
  } else if (s.phase === 'ready' || s.phase === 'round') {
    show('round');
    $('round-label').textContent = `ROUND ${s.round + 1}/${ROUNDS}`;
    playersList($('round-players'), true);
    const mine = s.players.find(p => p.id === me)?.results[s.round];
    const input = $('answer');
    if (entering) {
      $('prompt-text').textContent = s.phase === 'ready' ? 'Get ready…' : '…';
      input.value = ''; setMsg('');
      if (s.phase === 'round') { input.disabled = false; lockedRound = -1; prompt(s.promptIds[s.round]).then(q => { if (state.phase === 'round' && state.round === s.round) $('prompt-text').textContent = q.text; }); setTimeout(() => input.focus(), 30); }
      else { input.disabled = true; prompt(s.promptIds[s.round]); }
    }
    if (mine) { input.disabled = true; setMsg(`Locked in: ${mine.answer} · ${TIERS[mine.tier].name} +${mine.score}`, 'good'); }
  } else if (s.phase === 'reveal') {
    show('reveal');
    $('reveal-label').textContent = `ROUND ${s.round + 1} RESULTS`;
    const q = await prompt(s.promptIds[s.round]);
    if (state !== s) return;
    $('reveal-prompt').textContent = q.text;
    const rows = s.players.map(p => ({ p, r: p.results[s.round] || { answer: null, tier: null, score: 0 } })).sort((a, b) => b.r.score - a.r.score);
    $('reveal-list').innerHTML = rows.map(({ p, r }) => `<li style="--c:${TIERS[r.tier]?.color || '#43556b'}">${tierImage(r.tier)}<span>${esc(r.answer || 'no answer')} <span class="who">· ${esc(p.name)}${p.id === me ? ' (you)' : ''}</span></span><span class="pts">${r.tier ? TIERS[r.tier].name + ' +' + r.score : '+0'}</span></li>`).join('');
    const given = new Set(rows.map(x => x.r.answer));
    const gems = q.answers.filter(a => (a.tier === 'krillion' || a.tier === 'deepcut') && !given.has(a.answer)).slice(0, 4);
    $('reveal-gems').innerHTML = gems.length ? gems.map(a => `<b style="color:${TIERS[a.tier].color}">${esc(a.answer)}</b>`).join(' · ') : 'You found them all.';
    board($('reveal-board'));
  } else if (s.phase === 'over') {
    show('over');
    const top = [...s.players].sort((a, b) => b.score - a.score)[0];
    $('over-title').textContent = top ? `${top.name} wins!` : 'Dive complete';
    board($('over-board'));
    $('again-btn').hidden = !isHost; $('over-wait').hidden = isHost;
  }
  tickTimer();
}
function setMsg(text, cls = '') { const m = $('answer-msg'); m.textContent = text; m.className = 'party-msg ' + cls; }
function tickTimer() {
  if (!state) return;
  const left = Math.max(0, endsAt - Date.now());
  if (state.phase === 'round' || state.phase === 'ready') {
    const total = state.phase === 'round' ? ROUND_MS : PREVIEW_MS;
    const secs = Math.ceil(left / 1000);
    $('timer').textContent = state.phase === 'ready' ? '…' + secs : secs;
    $('timer').classList.toggle('hurry', state.phase === 'round' && secs <= 5);
    $('timer-bar').style.transform = `scaleX(${state.phase === 'round' ? left / total : 1})`;
  } else if (state.phase === 'reveal') {
    $('reveal-timer').textContent = state.round >= ROUNDS - 1 ? 'final in ' + Math.ceil(left / 1000) : 'next in ' + Math.ceil(left / 1000);
  }
}
setInterval(tickTimer, 200);

// ---------- UI wiring ----------
const params = new URLSearchParams(location.search);
$('name').value = readLS('ok:party:name', '');
if (params.get('room')) $('code').value = params.get('room').toUpperCase().slice(0, 5);

function ensureName() {
  const name = cleanName($('name').value);
  $('name').value = name; writeLS('ok:party:name', name);
  return name;
}
$('host-btn').addEventListener('click', () => { startError(''); host(ensureName()); });
$('join-form').addEventListener('submit', e => {
  e.preventDefault(); startError('');
  const code = $('code').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 5) { startError('Room codes are 5 characters.'); return; }
  join(ensureName(), code);
});
$('go-btn').addEventListener('click', hostStart);
$('again-btn').addEventListener('click', hostStart);
$('copy-link').addEventListener('click', async () => {
  const url = location.origin + location.pathname + '?room=' + roomCode;
  try { await navigator.clipboard.writeText(url); $('copy-link').textContent = 'Copied!'; }
  catch { window.prompt('Copy this invite link:', url); }
  setTimeout(() => { $('copy-link').textContent = 'Copy invite link'; }, 1600);
});
$('answer-form').addEventListener('submit', async e => {
  e.preventDefault();
  if (!state || state.phase !== 'round' || lockedRound === state.round) return;
  const raw = $('answer').value.trim();
  if (!raw) return;
  const round = state.round;
  const q = await prompt(state.promptIds[round]);
  const match = matchAnswer(raw, q.answers);
  if (!match) { setMsg(`“${raw}”: no echo. try again`, 'bad'); $('answer').select(); return; }
  lockedRound = round;
  $('answer').disabled = true;
  setMsg(`Locked in: ${match.answer} · ${TIERS[match.tier].name} +${TIERS[match.tier].score}`, 'good');
  sendAnswer(round, raw);
});
window.addEventListener('beforeunload', e => { if (isHost && state && state.players.length > 1) { e.preventDefault(); e.returnValue = ''; } });
index().catch(() => net('Question bank failed to load. Refresh to try again.'));
