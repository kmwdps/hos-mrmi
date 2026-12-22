import { firebaseConfig } from './firebase-config.js';

export const isDemo = !firebaseConfig.apiKey || firebaseConfig.apiKey.startsWith('YOUR');

// onData(patients[]), onStatus('online'|'offline'|'pending'|'demo'|'error'), onSettings({or, icu, ...}), onLog(entries[])
export function openEvent(pin, onData, onStatus, onSettings, onLog) {
  return isDemo ? openDemo(pin, onData, onStatus, onSettings, onLog) : openFirebase(pin, onData, onStatus, onSettings, onLog);
}

/* ---------- DEMO: localStorage + BroadcastChannel (realtime ข้าม tab ในเครื่องเดียว) ---------- */
async function openDemo(pin, onData, onStatus, onSettings, onLog) {
  const key = 'mrmi-demo-' + pin;
  const bc = new BroadcastChannel(key);
  const read = () => JSON.parse(localStorage.getItem(key) || '{}');
  const emit = (m) => onData(Object.values(m));
  const write = (m) => { localStorage.setItem(key, JSON.stringify(m)); bc.postMessage(1); emit(m); };
  const skey = key + '-settings';
  const readS = () => JSON.parse(localStorage.getItem(skey) || '{}');
  const lkey = key + '-log';
  const readL = () => JSON.parse(localStorage.getItem(lkey) || '{}');
  const writeL = (m) => { localStorage.setItem(lkey, JSON.stringify(m)); bc.postMessage(1); onLog(Object.values(m)); };
  bc.onmessage = () => { emit(read()); onSettings(readS()); onLog(Object.values(readL())); };
  onStatus('demo');
  emit(read());
  onSettings(readS());
  onLog(Object.values(readL()));
  return {
    saveSettings: async (patch) => { const v = { ...readS(), ...patch }; localStorage.setItem(skey, JSON.stringify(v)); bc.postMessage(1); onSettings(v); },
    create: async (p) => { const m = read(); m[p.no] = p; write(m); },
    update: async (no, patch) => { const m = read(); Object.assign(m[no], patch, { updatedAt: Date.now() }); write(m); },
    move: async (no, mv, patch) => { const m = read(); m[no].moves.push(mv); Object.assign(m[no], patch, { updatedAt: Date.now() }); write(m); },
    remove: async (no) => { const m = read(); delete m[no]; write(m); },
    clearPatients: async () => write({}),
    clearAll: async () => { write({}); writeL({}); localStorage.removeItem(skey); bc.postMessage(1); onSettings({}); },
    addLog: async (e) => { const m = readL(); m[e.id] = e; writeL(m); },
    updateLog: async (id, patch) => { const m = readL(); Object.assign(m[id], patch); writeL(m); },
    removeLog: async (id) => { const m = readL(); delete m[id]; writeL(m); },
  };
}

/* ---------- Firebase Firestore (realtime + offline cache) ---------- */
const V = '11.0.2';
const base = `https://www.gstatic.com/firebasejs/${V}/`;

// init ครั้งเดียว: ใช้ร่วมกันได้หลาย PIN (หน้า RMC เปิดหลาย PIN พร้อมกัน)
let fbInit;
function initFirebase() {
  fbInit ??= (async () => {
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
    return { fs, db };
  })();
  return fbInit;
}

async function openFirebase(pin, onData, onStatus, onSettings, onLog) {
  const { fs, db } = await initFirebase();
  const col = fs.collection(db, 'events', pin, 'patients');
  fs.onSnapshot(col, { includeMetadataChanges: true }, (snap) => {
    onData(snap.docs.map((d) => d.data()));
    onStatus(snap.metadata.hasPendingWrites ? 'pending' : snap.metadata.fromCache ? 'offline' : 'online');
  }, (err) => { console.error(err); onStatus('error'); });

  const sref = fs.doc(db, 'events', pin, 'settings', 'capacity');
  fs.onSnapshot(sref, (d) => onSettings(d.data() || {}), (err) => console.error(err));

  const lcol = fs.collection(db, 'events', pin, 'log');
  fs.onSnapshot(lcol, (snap) => onLog(snap.docs.map((d) => d.data())), (err) => console.error(err));
  const lref = (id) => fs.doc(lcol, id);

  const ref = (no) => fs.doc(col, String(no));
  // ไม่ await ผลจาก server: ตอนออฟไลน์ write จะเข้าคิวแล้ว sync เอง
  return {
    saveSettings: (patch) => fs.setDoc(sref, patch, { merge: true }),
    create: (p) => fs.setDoc(ref(p.no), p),
    update: (no, patch) => fs.updateDoc(ref(no), { ...patch, updatedAt: Date.now() }),
    move: (no, mv, patch) => fs.updateDoc(ref(no), { ...patch, moves: fs.arrayUnion(mv), updatedAt: Date.now() }),
    remove: (no) => fs.deleteDoc(ref(no)),
    // ลบผู้ป่วยทั้งหมดของ PIN นี้ (batch ละ ≤ 450)
    clearPatients: async () => {
      const snap = await fs.getDocs(col);
      for (let i = 0; i < snap.docs.length; i += 450) {
        const b = fs.writeBatch(db);
        snap.docs.slice(i, i + 450).forEach((d) => b.delete(d.ref));
        await b.commit();
      }
      return snap.size;
    },
    // ลบทุกอย่างของ PIN นี้: ผู้ป่วย, log, settings
    clearAll: async () => {
      const refs = [];
      for (const c of [col, lcol, fs.collection(db, 'events', pin, 'settings')]) (await fs.getDocs(c)).forEach((d) => refs.push(d.ref));
      for (let i = 0; i < refs.length; i += 450) {
        const b = fs.writeBatch(db);
        refs.slice(i, i + 450).forEach((r) => b.delete(r));
        await b.commit();
      }
    },
    addLog: (e) => fs.setDoc(lref(e.id), e),
    updateLog: (id, patch) => fs.updateDoc(lref(id), patch),
    removeLog: (id) => fs.deleteDoc(lref(id)),
  };
}
