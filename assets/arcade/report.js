// "Game not working?" button. Saves a short report to the arcade's Firebase database
// (gameReports/*). Visitors can write a report but nobody can read reports from the site;
// the owner reads them in the Firebase console.
import { initializeApp, getApps, getAuth, signInAnonymously, getDatabase, ref, set, serverTimestamp } from './firebase-sdk.js';
import { firebaseConfig } from './firebase-config.js';

const PROBLEMS = [
  ['wont-load', "Won't load / stuck loading"],
  ['black-screen', 'Black or blank screen'],
  ['controls', "Controls don't work"],
  ['laggy', 'Very slow or laggy'],
  ['crash', 'Crashes or freezes'],
  ['no-sound', 'No sound'],
  ['other', 'Something else'],
];
const isHome = location.pathname === '/' || location.pathname === '/index.html';
const COOLDOWN_KEY = 'agArcade.reportSent.v1';

function css() {
  const s = document.createElement('style');
  s.textContent = `
.agr-fab{position:fixed;left:10px;bottom:10px;z-index:2147483000;display:inline-flex;align-items:center;gap:6px;padding:7px 11px;border-radius:999px;border:1px solid rgba(255,255,255,.22);background:rgba(15,18,28,.72);backdrop-filter:blur(8px);color:#fff;font:600 12px/1 system-ui,sans-serif;cursor:pointer;opacity:.7;transition:opacity .15s}
.agr-fab:hover,.agr-fab:focus-visible{opacity:1}
.agr-back{position:fixed;inset:0;z-index:2147483001;display:grid;place-items:center;padding:16px;background:rgba(0,0,0,.6)}
.agr-box{width:min(400px,100%);max-height:calc(100vh - 32px);overflow:auto;padding:20px;border-radius:18px;background:#141824;color:#f3f5fa;border:1px solid rgba(255,255,255,.14);box-shadow:0 24px 60px rgba(0,0,0,.5);font:14px/1.4 system-ui,sans-serif}
.agr-box h2{margin:0 0 4px;font-size:19px}
.agr-box p{margin:0 0 12px;color:#aab1c2;font-size:13px}
.agr-box label{display:block;margin:10px 0 4px;font-weight:700;font-size:12px;letter-spacing:.3px;color:#cfd5e2}
.agr-box select,.agr-box textarea{width:100%;box-sizing:border-box;padding:10px;border-radius:10px;border:1px solid rgba(255,255,255,.18);background:#0c0f17;color:#fff;font:14px system-ui,sans-serif}
.agr-box textarea{min-height:76px;resize:vertical}
.agr-opts{display:grid;gap:6px}
.agr-opts label{display:flex;align-items:center;gap:8px;margin:0;padding:9px 10px;border-radius:10px;border:1px solid rgba(255,255,255,.12);font-weight:600;font-size:13px;cursor:pointer}
.agr-opts input{accent-color:#ffd23f}
.agr-opts label:has(input:checked){border-color:#ffd23f;background:rgba(255,210,63,.08)}
.agr-row{display:flex;gap:8px;margin-top:14px}
.agr-row button{flex:1;padding:11px;border-radius:11px;border:1px solid rgba(255,255,255,.18);background:transparent;color:#fff;font:700 14px system-ui,sans-serif;cursor:pointer}
.agr-row .agr-send{background:#ffd23f;color:#111;border-color:transparent}
.agr-row button:disabled{opacity:.5;cursor:wait}
.agr-msg{margin-top:10px;min-height:18px;font-size:13px;font-weight:600}
.agr-msg.ok{color:#5ed58b}.agr-msg.err{color:#ff7a8a}`;
  document.head.append(s);
}

function gameName() {
  const t = (document.title || '').split(/\s[—|-]\s/)[0].trim();
  return t || location.pathname;
}

function homeGames() {
  const seen = new Set(), list = [];
  for (const a of document.querySelectorAll('.games-grid .game-card, .originals-grid a')) {
    const name = a.querySelector('h3')?.textContent?.trim();
    if (!name || seen.has(name)) continue;
    seen.add(name); list.push({ name, path: new URL(a.href, location.href).pathname });
  }
  return list.sort((a, b) => a.name.localeCompare(b.name));
}

async function send(report) {
  const app = getApps().find(a => a.name === 'ag-arcade-presence') ?? initializeApp(firebaseConfig, 'ag-arcade-presence');
  const auth = getAuth(app);
  if (!auth.currentUser) await signInAnonymously(auth);
  const uid = auth.currentUser.uid;
  const id = `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  await set(ref(getDatabase(app), `gameReports/${id}`), { ...report, uid, at: serverTimestamp() });
}

function open() {
  const back = document.createElement('div');
  back.className = 'agr-back';
  const games = isHome ? homeGames() : [];
  back.innerHTML = `<form class="agr-box" role="dialog" aria-modal="true" aria-labelledby="agr-title">
    <h2 id="agr-title">Game not working?</h2>
    <p>Tell us what went wrong and we'll take a look. No personal info is sent.</p>
    ${isHome ? `<label for="agr-game">Which game?</label><select id="agr-game" required><option value="">Choose a game…</option>${games.map((g, i) => `<option value="${i}"></option>`).join('')}</select>` : ''}
    <label>What's wrong?</label>
    <div class="agr-opts">${PROBLEMS.map(([v, t], i) => `<label><input type="radio" name="agr-p" value="${v}" ${i === 0 ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div>
    <label for="agr-note">More details (optional)</label>
    <textarea id="agr-note" maxlength="500" placeholder="What happened? What device or browser?"></textarea>
    <div class="agr-msg" role="status"></div>
    <div class="agr-row"><button type="button" class="agr-cancel">Cancel</button><button type="submit" class="agr-send">Send report</button></div>
  </form>`;
  if (isHome) [...back.querySelectorAll('#agr-game option')].slice(1).forEach((o, i) => { o.textContent = games[i].name; });
  document.body.append(back);
  const form = back.querySelector('form'), msg = back.querySelector('.agr-msg'), btn = back.querySelector('.agr-send');
  const close = () => back.remove();
  back.addEventListener('click', e => { if (e.target === back) close(); });
  back.querySelector('.agr-cancel').addEventListener('click', close);
  back.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') close(); });
  back.addEventListener('keyup', e => e.stopPropagation());
  back.addEventListener('pointerdown', e => e.stopPropagation());
  form.querySelector('input,select').focus();
  form.addEventListener('submit', async e => {
    e.preventDefault();
    let last = 0; try { last = Number(localStorage.getItem(COOLDOWN_KEY)) || 0; } catch {}
    if (Date.now() - last < 30000) { msg.className = 'agr-msg err'; msg.textContent = 'Thanks! Please wait a few seconds before sending another.'; return; }
    let game = gameName(), page = location.pathname;
    if (isHome) {
      const g = games[Number(form.querySelector('#agr-game').value)];
      if (!g) { msg.className = 'agr-msg err'; msg.textContent = 'Pick the game first.'; return; }
      game = g.name; page = g.path;
    }
    const report = {
      game: game.slice(0, 120), page: page.slice(0, 300),
      problem: form.querySelector('input[name=agr-p]:checked').value,
      note: form.querySelector('#agr-note').value.trim().slice(0, 500),
      device: `${/Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) ? 'mobile' : 'desktop'} · ${navigator.userAgent}`.slice(0, 300),
    };
    btn.disabled = true; msg.className = 'agr-msg'; msg.textContent = 'Sending…';
    try {
      await Promise.race([send(report), new Promise((_, r) => setTimeout(() => r(new Error('timeout')), 12000))]);
      try { localStorage.setItem(COOLDOWN_KEY, String(Date.now())); } catch {}
      msg.className = 'agr-msg ok'; msg.textContent = 'Report sent. Thank you!';
      setTimeout(close, 1400);
    } catch {
      msg.className = 'agr-msg err'; msg.textContent = "Couldn't send right now. Check your connection and try again.";
      btn.disabled = false;
    }
  });
}

function init() {
  if (window.top !== window) return; // only on the page the visitor sees, not inside game frames
  css();
  if (isHome) {
    const footer = document.querySelector('.arcade-footer div');
    if (!footer) return;
    const b = document.createElement('a');
    b.href = '#'; b.textContent = '⚠ Report a broken game';
    b.addEventListener('click', e => { e.preventDefault(); open(); });
    footer.prepend(b);
    return;
  }
  const fab = document.createElement('button');
  fab.type = 'button'; fab.className = 'agr-fab';
  fab.innerHTML = '<span aria-hidden="true">⚠</span>Not working?';
  fab.title = 'Report a problem with this game';
  fab.addEventListener('click', e => { e.stopPropagation(); open(); });
  fab.addEventListener('pointerdown', e => e.stopPropagation());
  document.body.append(fab);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
