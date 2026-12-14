// OpenKrillion Party Dive: real-time multiplayer for a static site.
// Players connect peer to peer over WebRTC (PeerJS). The free PeerJS cloud
// server only brokers the first handshake for a room code; game traffic goes
// directly between browsers. The host's browser runs the clock and scoring.
import { Peer } from 'https://cdn.jsdelivr.net/npm/peerjs@1.5.5/+esm';
import { TIERS, matchAnswer, ROUND_MS, PREVIEW_MS, ROUNDS } from '../rules.mjs';
import { tierImage } from '../presentation.mjs';

const BANK = new URL('../bank/', import.meta.url);
const PLAN = ['word', 'word', 'word', 'category', 'category', 'geo', '*'];
const PREFIX = 'agamer21-okparty-';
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
let peer = null;
let hostConn = null;       // client side: connection to host
const conns = new Map();   // host side: player id -> DataConnection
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
  for (const c of conns.values()) if (c.open) { try { c.send(msg); } catch (e) { console.warn('send failed', e); } }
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
function hostOnConnection(conn) {
  conn.on('data', msg => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'hello') {
      if (state.players.filter(p => p.online).length >= MAX_PLAYERS) { conn.send({ t: 'full' }); setTimeout(() => conn.close(), 300); return; }
      const name = cleanName(msg.name);
      let p = state.players.find(x => x.id === conn.peer);
      if (!p) { p = { id: conn.peer, name, score: 0, results: [], online: true }; state.players.push(p); }
      p.online = true; p.name = name;
      conns.set(conn.peer, conn);
      conn.send({ t: 'welcome', id: conn.peer });
      broadcast();
    } else if (msg.t === 'answer') hostAnswer(conn.peer, msg.round, msg.answer);
  });
  conn.on('close', () => {
    conns.delete(conn.peer);
    const p = state.players.find(x => x.id === conn.peer);
    if (!p) return;
    if (state.phase === 'lobby' || state.phase === 'over') state.players = state.players.filter(x => x !== p);
    else p.online = false;
    broadcast();
  });
}
function makeCode() { return Array.from(crypto.getRandomValues(new Uint8Array(5)), n => CODE_CHARS[n % CODE_CHARS.length]).join(''); }
function host(name, attempt = 0) {
  roomCode = makeCode();
  net('Opening a room…');
  peer = new Peer(PREFIX + roomCode);
  peer.on('open', () => {
    isHost = true; me = 'host';
    state = { phase: 'lobby', round: 0, promptIds: [], players: [{ id: me, name, score: 0, results: [], online: true }] };
    endsAt = Infinity;
    peer.on('connection', hostOnConnection);
    hostTimer.id = setInterval(hostTick, 200);
    history.replaceState(null, '', '?room=' + roomCode);
    net('Room open. Share the code. Keep this tab open: you are the host.');
    broadcast();
  });
  peer.on('error', err => {
    if (err.type === 'unavailable-id' && attempt < 4) { peer.destroy(); host(name, attempt + 1); return; }
    if (!isHost) { startError('Could not open a room: ' + (err.message || err.type)); net(''); show('start'); }
    else net('Connection problem: ' + (err.message || err.type));
  });
  peer.on('disconnected', () => { if (isHost && !peer.destroyed) peer.reconnect(); });
}

// ---------- client ----------
function join(name, code) {
  roomCode = code;
  net('Looking for room ' + code + '…');
  peer = new Peer();
  peer.on('open', () => {
    hostConn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
    const timeout = setTimeout(() => { if (!me) { startError('Room ' + code + ' did not answer. Check the code, or the host may have left.'); net(''); } }, 12000);
    hostConn.on('open', () => hostConn.send({ t: 'hello', name }));
    hostConn.on('data', msg => {
      if (msg?.t === 'welcome') { me = msg.id; clearTimeout(timeout); history.replaceState(null, '', '?room=' + code); net('Connected to room ' + code + '.'); }
      else if (msg?.t === 'full') { startError('That room is full.'); net(''); }
      else if (msg?.t === 'state') applyState(msg.s, msg.remaining);
    });
    hostConn.on('close', () => { if (me) { net('The host left, so the room closed.'); state = null; me = null; show('start'); startError('The host closed the room.'); } });
  });
  peer.on('error', err => {
    if (err.type === 'peer-unavailable') startError('No room with code ' + code + '. Check the code and try again.');
    else startError('Connection problem: ' + (err.message || err.type));
    net('');
  });
}
function sendAnswer(round, answer) {
  if (isHost) hostAnswer(me, round, answer);
  else if (hostConn?.open) hostConn.send({ t: 'answer', round, answer });
}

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
$('host-btn').addEventListener('click', () => { startError(''); if (peer) peer.destroy(); host(ensureName()); });
$('join-form').addEventListener('submit', e => {
  e.preventDefault(); startError('');
  const code = $('code').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 5) { startError('Room codes are 5 characters.'); return; }
  if (peer) peer.destroy();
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
