// Noodle Arena online: one shared arena for everyone on AG Arcade.
// Each player writes only their own head position (noodleArena/players/<uid>/<tab>) about 8 times a
// second; other browsers rebuild the body from the head's path. Firebase removes a player's
// entry when they disconnect.
import { initializeApp, getApps, getAuth, signInAnonymously, getDatabase, ref, set, remove, onValue, onDisconnect, serverTimestamp } from '/assets/arcade/firebase-sdk.js';
import { firebaseConfig } from '/assets/arcade/firebase-config.js';

let db = null, uid = null, meRef = null, offset = 0, unsubs = [];
// One slot per tab, so two tabs in the same browser are two separate worms.
const sid = (crypto.randomUUID?.() || String(Math.random())).replace(/[^a-z0-9]/gi, '').slice(0, 20);

async function connect() {
  if (db) return uid;
  const app = getApps().find(a => a.name === 'ag-arcade-presence') ?? initializeApp(firebaseConfig, 'ag-arcade-presence');
  const auth = getAuth(app);
  const signIn = async () => { await auth.authStateReady(); if (!auth.currentUser) await signInAnonymously(auth); };
  if (navigator.locks) await navigator.locks.request('ag-arcade-presence-auth', signIn); else await signIn();
  uid = auth.currentUser.uid;
  db = getDatabase(app);
  unsubs.push(onValue(ref(db, '.info/serverTimeOffset'), s => { offset = s.val() || 0; }));
  meRef = ref(db, `noodleArena/players/${uid}/${sid}`);
  return uid;
}

window.NoodleNet = {
  // Joins the arena. onPlayers(playersById, serverNowMs) runs whenever anyone moves.
  async join(onPlayers) {
    await connect();
    await onDisconnect(meRef).remove();
    unsubs.push(onValue(ref(db, 'noodleArena/players'), s => {
      const flat = {};
      for (const [u, tabs] of Object.entries(s.val() || {})) for (const [t, p] of Object.entries(tabs || {})) flat[`${u}/${t}`] = p;
      onPlayers(flat, Date.now() + offset);
    }));
    return `${uid}/${sid}`;
  },
  send(state) {
    if (!meRef) return;
    set(meRef, { ...state, t: serverTimestamp() }).catch(() => {});
  },
  leave() {
    for (const u of unsubs.splice(0)) try { u(); } catch {}
    if (meRef) remove(meRef).catch(() => {});
    db = null; meRef = null;
  },
  get id() { return uid && `${uid}/${sid}`; },
};
window.dispatchEvent(new Event('noodlenet-ready'));
