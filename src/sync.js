// Gym Rhythm sync: shares workouts between Jan's and Ken's phones through Firebase (Firestore).
// Offline-first: the app keeps saving to localStorage; Firestore keeps its own offline queue
// (IndexedDB) and sends changes when the phone is online again.
// Built into ../firebase-sync.js with: npm run build   (see README)
import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { initializeFirestore, persistentLocalCache, persistentSingleTabManager,
  connectFirestoreEmulator, collection, doc, setDoc, deleteDoc, onSnapshot } from 'firebase/firestore';

const cfg = window.FIREBASE_CONFIG || {};
const App = window.GymApp;
const SENT_KEY = 'gymRhythm.sent';
let sent = {}; try { sent = JSON.parse(localStorage.getItem(SENT_KEY) || '{}') } catch (e) {}
const keepSent = () => { try { localStorage.setItem(SENT_KEY, JSON.stringify(sent)) } catch (e) {} };

let db = null, auth = null, user = null, ready = false, pending = false, online = navigator.onLine, unsub = [], timer = null, lastErr = '';

// Stable fingerprint of a workout, ignoring the 'upd' timestamp
const fp = w => { const { upd, ...rest } = w; return JSON.stringify(rest, Object.keys(flatKeys(rest)).sort()) };
function flatKeys(o, acc = {}) { if (o && typeof o === 'object') for (const k of Object.keys(o)) { acc[k] = 1; flatKeys(o[k], acc) } return acc }
const clean = o => JSON.parse(JSON.stringify(o));

function status() {
  const el = document.getElementById('syncbar'); if (!el) return;
  let t, c;
  if (!cfg.apiKey) { t = 'Sharing not set up yet: data stays on this phone'; c = 'off' }
  else if (!user) { t = 'Not signed in: tap here to share with each other'; c = 'off' }
  else if (/permission/.test(lastErr)) { t = 'This account is not allowed to share (only Jan and Ken)'; c = 'err' }
  else if (lastErr) { t = 'Sync problem: ' + lastErr; c = 'err' }
  else if (!online) { t = 'Offline: saved on this phone, will share when online'; c = 'wait' }
  else if (pending || !ready) { t = 'Sharing…'; c = 'wait' }
  else { t = 'Shared with Jan and Ken ✓'; c = 'ok' }
  el.textContent = t; el.className = 'syncbar ' + c;
}

// Push local changes (called after every local save, debounced)
function changed() { if (!db || !user) return; clearTimeout(timer); timer = setTimeout(pushNow, 800) }
function pushNow() {
  if (!db || !user || !ready) return;
  const S = App.S, ids = new Set(); let touched = false;
  for (const w of S.workouts) {
    ids.add(w.id);
    const h = fp(w);
    if (sent[w.id] !== h) {
      w.upd = Date.now(); sent[w.id] = h; touched = true;
      setDoc(doc(db, 'workouts', w.id), clean(w)).catch(fail);
    }
  }
  for (const id of Object.keys(sent)) if (!ids.has(id)) { delete sent[id]; touched = true; deleteDoc(doc(db, 'workouts', id)).catch(fail) }
  const ch = JSON.stringify(S.custom || {});
  if (sent.__custom !== ch) { sent.__custom = ch; touched = true; setDoc(doc(db, 'meta', 'custom'), clean(S.custom || {})).catch(fail) }
  if (touched) { keepSent(); App.persist() }
}

function fail(e) { lastErr = (e && (e.code || e.message)) || 'unknown'; console.warn('sync', e); status() }

function listen() {
  unsub.forEach(f => f()); unsub = [];
  unsub.push(onSnapshot(collection(db, 'workouts'), { includeMetadataChanges: true }, snap => {
    lastErr = ''; pending = snap.metadata.hasPendingWrites; online = navigator.onLine;
    const S = App.S; let dirty = false;
    for (const c of snap.docChanges()) {
      const id = c.doc.id, i = S.workouts.findIndex(w => w.id === id);
      if (c.type === 'removed') {
        if (i >= 0 && sent[id] !== undefined) { S.workouts.splice(i, 1); dirty = true }
        delete sent[id]; continue;
      }
      const r = c.doc.data(), h = fp(r), local = S.workouts[i];
      if (!local) { S.workouts.push(r); dirty = true }
      else if (fp(local) !== h) {
        const localDirty = sent[id] !== fp(local);
        if (!localDirty || (r.upd || 0) > (local.upd || 0)) { S.workouts[i] = r; dirty = true }
        else continue; // our newer local edit wins; it is pushed below
      }
      sent[id] = h;
    }
    keepSent();
    if (dirty) { App.persist(); App.refresh() }
    if (!ready) { ready = true; pushNow() } // first sync: upload anything made while offline / before sign-in
    status();
  }, fail));
  unsub.push(onSnapshot(doc(db, 'meta', 'custom'), snap => {
    if (!snap.exists()) return;
    const r = snap.data() || {}, S = App.S; S.custom = S.custom || {}; let dirty = false;
    for (const g of Object.keys(r)) for (const n of r[g] || []) { S.custom[g] = S.custom[g] || []; if (!S.custom[g].includes(n)) { S.custom[g].push(n); dirty = true } }
    if (dirty) { App.persist(); App.refresh(); changed() } else sent.__custom = JSON.stringify(S.custom);
  }, fail));
}

function openPanel() {
  if (!cfg.apiKey) { App.modal(`<h2 style="margin-top:0">Sharing not set up yet</h2><p>The Firebase settings are not filled in yet, so workouts are saved on this phone only.</p><button style="width:100%" data-close-btn>OK</button>`); return }
  if (user) {
    App.modal(`<h2 style="margin-top:0">Sharing</h2><p>Signed in as <b>${App.esc(user.email || '')}</b>. Workouts are shared between Jan and Ken.</p><div class="row"><button class="grow" data-close-btn>Close</button><button class="grow" id="sync-out">Sign out</button></div>`);
    document.getElementById('sync-out').onclick = () => { signOut(auth); App.modal('') };
    return;
  }
  App.modal(`<h2 style="margin-top:0">Sign in to share</h2><p class="mute">Use the email and password made for you in the app's Firebase project. You only do this once per phone.</p>
    <form id="sync-form"><input id="sync-email" class="field" type="email" autocomplete="username" placeholder="Email" required>
    <input id="sync-pw" class="field" type="password" autocomplete="current-password" placeholder="Password" required>
    <p id="sync-msg" class="mute" style="color:var(--red)"></p>
    <div class="row"><button type="button" class="grow" data-close-btn>Cancel</button><button class="primary grow" type="submit">Sign in</button></div></form>`);
  document.getElementById('sync-form').onsubmit = ev => {
    ev.preventDefault();
    const m = document.getElementById('sync-msg'); m.textContent = 'Signing in…';
    signInWithEmailAndPassword(auth, document.getElementById('sync-email').value.trim(), document.getElementById('sync-pw').value)
      .then(() => App.modal(''))
      .catch(e => { m.textContent = /network/.test(e.code || '') ? 'No internet. Try again when online.' : 'Sign-in failed. Check email and password.' });
  };
}

document.addEventListener('click', ev => { if (ev.target.closest('#syncbar')) openPanel() });
addEventListener('online', () => { online = true; status() });
addEventListener('offline', () => { online = false; status() });

if (cfg.apiKey) {
  try {
    const app = initializeApp(cfg);
    auth = getAuth(app);
    db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentSingleTabManager() }) });
    if (cfg.emulatorHost) { // local testing only
      connectAuthEmulator(auth, 'http://' + cfg.emulatorHost + ':9099', { disableWarnings: true });
      connectFirestoreEmulator(db, cfg.emulatorHost, 8080);
    }
    onAuthStateChanged(auth, u => {
      user = u; ready = false; lastErr = '';
      if (u) listen(); else { unsub.forEach(f => f()); unsub = [] }
      status();
    });
  } catch (e) { fail(e) }
}
window.GymSync = { changed };
status();
