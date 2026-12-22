import { firebaseConfig } from './firebase-config.js';

export const isDemo = !firebaseConfig.apiKey || firebaseConfig.apiKey.startsWith('YOUR');

// onData(patients[]), onStatus('online'|'offline'|'pending'|'demo'|'error'), onSettings({or, icu})
export function openEvent(pin, onData, onStatus, onSettings) {
  return isDemo ? openDemo(pin, onData, onStatus, onSettings) : openFirebase(pin, onData, onStatus, onSettings);
}

/* ---------- DEMO: localStorage + BroadcastChannel (realtime ข้าม tab ในเครื่องเดียว) ---------- */
async function openDemo(pin, onData, onStatus, onSettings) {
  const key = 'mrmi-demo-' + pin;
  const bc = new BroadcastChannel(key);
  const read = () => JSON.parse(localStorage.getItem(key) || '{}');
  const emit = (m) => onData(Object.values(m));
  const write = (m) => { localStorage.setItem(key, JSON.stringify(m)); bc.postMessage(1); emit(m); };
  const skey = key + '-settings';
  const readS = () => JSON.parse(localStorage.getItem(skey) || '{}');
  bc.onmessage = () => { emit(read()); onSettings(readS()); };
  onStatus('demo');
  emit(read());
  onSettings(readS());
  return {
    saveSettings: async (patch) => { const v = { ...readS(), ...patch }; localStorage.setItem(skey, JSON.stringify(v)); bc.postMessage(1); onSettings(v); },
    create: async (p) => { const m = read(); m[p.no] = p; write(m); },
    update: async (no, patch) => { const m = read(); Object.assign(m[no], patch, { updatedAt: Date.now() }); write(m); },
    move: async (no, mv, patch) => { const m = read(); m[no].moves.push(mv); Object.assign(m[no], patch, { updatedAt: Date.now() }); write(m); },
    remove: async (no) => { const m = read(); delete m[no]; write(m); },
  };
}

/* ---------- Firebase Firestore (realtime + offline cache) ---------- */
const V = '11.0.2';
const base = `https://www.gstatic.com/firebasejs/${V}/`;

async function openFirebase(pin, onData, onStatus, onSettings) {
  const [{ initializeApp }, { getAuth, signInAnonymously }, fs] = await Promise.all([
    import(base + 'firebase-app.js'),
    import(base + 'firebase-auth.js'),
    import(base + 'firebase-firestore.js'),
  ]);
  const app = initializeApp(firebaseConfig);
  const auth = getAuth(app);
  await auth.authStateReady();
  if (!auth.currentUser) {
    try { await signInAnonymously(auth); } catch (e) { console.warn('anon sign-in failed', e); }
  }
  const db = fs.initializeFirestore(app, {
    localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }),
  });
  const col = fs.collection(db, 'events', pin, 'patients');
  fs.onSnapshot(col, { includeMetadataChanges: true }, (snap) => {
    onData(snap.docs.map((d) => d.data()));
    onStatus(snap.metadata.hasPendingWrites ? 'pending' : snap.metadata.fromCache ? 'offline' : 'online');
  }, (err) => { console.error(err); onStatus('error'); });

  const sref = fs.doc(db, 'events', pin, 'settings', 'capacity');
  fs.onSnapshot(sref, (d) => onSettings(d.data() || {}), (err) => console.error(err));

  const ref = (no) => fs.doc(col, String(no));
  // ไม่ await ผลจาก server: ตอนออฟไลน์ write จะเข้าคิวแล้ว sync เอง
  return {
    saveSettings: (patch) => fs.setDoc(sref, patch, { merge: true }),
    create: (p) => fs.setDoc(ref(p.no), p),
    update: (no, patch) => fs.updateDoc(ref(no), { ...patch, updatedAt: Date.now() }),
    move: (no, mv, patch) => fs.updateDoc(ref(no), { ...patch, moves: fs.arrayUnion(mv), updatedAt: Date.now() }),
    remove: (no) => fs.deleteDoc(ref(no)),
  };
}
