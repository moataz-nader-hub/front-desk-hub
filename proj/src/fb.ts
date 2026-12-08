// Firebase wrapper: auth + per-user key/value cloud sync (Firestore users/{uid}/kv/*).
import { initializeApp } from 'firebase/app';
import { getAuth, onAuthStateChanged, signInWithPopup, signInWithRedirect, getRedirectResult, GoogleAuthProvider, createUserWithEmailAndPassword, signInWithEmailAndPassword, sendPasswordResetEmail, signOut as fbSignOut, setPersistence, browserLocalPersistence, browserSessionPersistence } from 'firebase/auth';
import { getFirestore, collection, getDocs, doc, setDoc, getDoc, updateDoc, deleteDoc, addDoc, query, orderBy, limit } from 'firebase/firestore';
import { firebaseConfig } from './firebase-config';
import { sanitizeForSync } from './sanitize';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
const db = getFirestore(app);
const P = 'hub.state.';
const TS = 'hub.ts.';

export const onUser = (cb: (u: any) => void) => onAuthStateChanged(auth, cb);
export const nice = (e: any) => {
  const c = String(e?.code || '');
  const m: any = { 'auth/invalid-credential': 'Wrong username, email or password.', 'auth/wrong-password': 'Wrong username, email or password.', 'auth/user-not-found': 'No account with that username or email.', 'auth/email-already-in-use': 'That username or email already has an account. Try signing in.', 'auth/weak-password': 'Use at least 8 characters.', 'auth/invalid-email': 'That email does not look right.', 'auth/popup-closed-by-user': 'Sign-in window was closed.', 'auth/popup-blocked': 'Your browser blocked the Google window. Allow pop-ups for this site and try again, or use email and password.', 'auth/cancelled-popup-request': 'Sign-in was cancelled. Try again.', 'auth/network-request-failed': 'No connection. Try again online.', 'auth/too-many-requests': 'Too many tries. Wait a bit and retry.', 'auth/unauthorized-domain': 'This site is not authorised in Firebase yet.' };
  return m[c] || 'Something went wrong. Try again.';
};
export async function google() {
  const p = new GoogleAuthProvider();
  try { await signInWithPopup(auth, p); } catch (e: any) {
    throw e;
  }
}
export const finishRedirect = () => getRedirectResult(auth).catch(() => null);
export async function emailIn(email: string, pw: string, stay: boolean) {
  await setPersistence(auth, stay ? browserLocalPersistence : browserSessionPersistence);
  await signInWithEmailAndPassword(auth, email, pw);
}
export async function emailUp(email: string, pw: string) { await setPersistence(auth, browserLocalPersistence); await createUserWithEmailAndPassword(auth, email, pw); }
export const reset = (email: string) => sendPasswordResetEmail(auth, email);
export const signOut = () => fbSignOut(auth);

// ---- sync ----
const stamp = (k: string) => Number(localStorage.getItem(TS + k) || 0);
export function noteWrite(k: string) { try { localStorage.setItem(TS + k, String(Date.now())); } catch (e) {} schedule(); }
let timer: any = null; let dirty = true;
export const syncState = { status: 'idle' as 'idle' | 'syncing' | 'ok' | 'error', at: 0 };
const listeners = new Set<() => void>();
export const onSync = (f: () => void) => { listeners.add(f); return () => listeners.delete(f); };
const emit = () => listeners.forEach((f) => f());
function schedule() { dirty = true; clearTimeout(timer); timer = setTimeout(() => { pushAll().catch(() => {}); }, 2500); }
const enc = (k: string) => encodeURIComponent(k).replace(/%/g, '_');
// Phase 7 safeguard 2: cloud sync is encrypted with the SAME scheme and the
// SAME passphrase as device sync (sync2): PBKDF2 -> AES-GCM, sealed on this
// device before anything is sent. There is no plaintext fallback: with no
// passphrase set, cloud sync refuses to send and says so in the app.
export const CLOUD_SYNC_REFUSAL = 'Cloud sync is paused: nothing is sent until a sync passphrase is set (Settings, "Sync with my other device"). Sync never sends unencrypted data.';
export const cloudBlock: { msg: string } = { msg: '' };
const syncPass = (): string => { try { const o = JSON.parse(localStorage.getItem('hub.sync2.v1') || 'null'); return o && typeof o.pass === 'string' && o.pass.length >= 8 ? o.pass : ''; } catch (e) { return ''; } };
const b64e = (u: Uint8Array) => { let s = ''; u.forEach((x) => (s += String.fromCharCode(x))); return btoa(s); };
const b64d = (t: string) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
let keyCache: { pass: string; aes: any } | null = null;
async function cloudKey(pass: string) {
  if (keyCache && keyCache.pass === pass) return keyCache.aes;
  const te = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', te.encode(pass), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: te.encode('front-desk-hub-sync-v1'), iterations: 120000 }, base, 512));
  const aes = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
  keyCache = { pass, aes }; return aes;
}
const ENC_PRE = 'enc1:';
async function sealVal(aes: any, v: string): Promise<string> { const iv = crypto.getRandomValues(new Uint8Array(12)); const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, new TextEncoder().encode(v))); const all = new Uint8Array(12 + ct.length); all.set(iv); all.set(ct, 12); return ENC_PRE + b64e(all); }
async function openVal(aes: any, v: string): Promise<string | null> { try { const all = b64d(v.slice(ENC_PRE.length)); const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, aes, all.slice(12)); return new TextDecoder().decode(pt); } catch (e) { return null; } }
// Structured state values also pass the shared guest-data sanitizer (keys
// only, no text masking) before they are sealed, as a second boundary.
const scrubState = (v: string): string => { try { return JSON.stringify(sanitizeForSync(JSON.parse(v), { maskText: false })); } catch (e) { return v; } };
export async function pushAll() {
  if (localStorage.getItem('hub.demo') === '1') return;
  const u = auth.currentUser; if (!u) return;
  const pass = syncPass();
  if (!pass) { syncState.status = 'error'; cloudBlock.msg = CLOUD_SYNC_REFUSAL; emit(); return; }
  cloudBlock.msg = '';
  syncState.status = 'syncing'; emit();
  try {
    const aes = await cloudKey(pass);
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)!; if (!k.startsWith(P)) continue;
      const key = k.slice(P.length); if (key.startsWith('shg.hub.')) continue; /* reservation data stays on the device */ const t = stamp(key); const v = localStorage.getItem(k) || '';
      if (v.length > 900000) continue;
      if (t && localStorage.getItem('hub.pushed.' + key) === String(t)) continue;
      await setDoc(doc(db, 'users', u.uid, 'kv', enc(key)), { key, v: await sealVal(aes, scrubState(v)), t: t || Date.now() });
      localStorage.setItem('hub.pushed.' + key, String(t || Date.now()));
    }
    syncState.status = 'ok'; syncState.at = Date.now();
  } catch (e) { syncState.status = 'error'; }
  emit();
}
// Pull remote values newer than local ones. Returns true when something changed.
export async function pullAll(): Promise<boolean> {
  if (localStorage.getItem('hub.demo') === '1') return false;
  const u = auth.currentUser; if (!u) return false;
  let changed = false;
  syncState.status = 'syncing'; emit();
  try {
    const pass = syncPass(); const aes = pass ? await cloudKey(pass) : null;
    const snap = await getDocs(collection(db, 'users', u.uid, 'kv'));
    const docs: any[] = []; snap.forEach((d) => docs.push(d.data()));
    for (const x of docs) {
      if (!x?.key || typeof x.v !== 'string') continue;
      let v: string = x.v; let legacy = false;
      if (v.startsWith(ENC_PRE)) {
        if (!aes) { cloudBlock.msg = CLOUD_SYNC_REFUSAL; syncState.status = 'error'; continue; }
        const opened = await openVal(aes, v); if (opened == null) continue; v = opened;
      } else legacy = true; /* values stored before Phase 7: read once, re-sealed on the push below */
      if ((x.t || 0) > stamp(x.key)) { localStorage.setItem(P + x.key, v); localStorage.setItem(TS + x.key, String(x.t)); if (legacy) { try { localStorage.removeItem('hub.pushed.' + x.key); } catch (e) {} } else localStorage.setItem('hub.pushed.' + x.key, String(x.t)); changed = true; }
    }
    await pushAll();
  } catch (e) { syncState.status = 'error'; emit(); }
  return changed;
}

// ---- profiles, roles, admin ----
export const ROLES = ['staff', 'manager', 'viewer'];
export async function ensureProfile(u: any): Promise<any> {
  const r = doc(db, 'profiles', u.uid);
  const snap = await getDoc(r);
  const now = Date.now();
  if (!snap.exists()) { const em = (u.email || '').toLowerCase(); const p = { email: em, name: u.displayName || '', createdAt: now, lastSeen: now, role: 'staff', disabled: false, approved: em === 'momo.na78901@gmail.com' && u.emailVerified === true }; await setDoc(r, p); return p; }
  await updateDoc(r, { email: (u.email || '').toLowerCase(), name: u.displayName || '', lastSeen: now });
  return { ...snap.data(), lastSeen: now };
}
export async function logAct(action: string) {
  const u = auth.currentUser; if (!u) return;
  try { await addDoc(collection(db, 'logs'), { uid: u.uid, email: (u.email || '').toLowerCase(), action, ts: Date.now() }); } catch (e) {}
}
export async function probeAdmin(): Promise<boolean> {
  if ((window as any).__admDemo) return true; // screenshot demo only; the server rules decide real access
  try { await getDocs(query(collection(db, 'logs'), limit(1))); return true; } catch (e) { return false; }
}
export async function adminProfiles(): Promise<any[]> { if ((window as any).__admDemo) return (window as any).__admDemo;
  const s = await getDocs(collection(db, 'profiles')); return s.docs.map((d) => ({ uid: d.id, ...(d.data() as any) })); }
export async function adminLogs(): Promise<any[]> { if ((window as any).__admDemo) return [];
  const s = await getDocs(query(collection(db, 'logs'), orderBy('ts', 'desc'), limit(60))); return s.docs.map((d) => ({ id: d.id, ...(d.data() as any) })); }
export async function myProfile(uid: string): Promise<any> { const s = await getDoc(doc(db, 'profiles', uid)); return s.exists() ? s.data() : null; }
export const adminRemove = (uid: string) => deleteDoc(doc(db, 'profiles', uid));
export const adminSet = (uid: string, patch: any) => updateDoc(doc(db, 'profiles', uid), patch);

// ---- cloud scan relay (counts, one-time codes and temporary Authenticator match numbers; never names) ----
const scanRef = (name: string) => doc(db, 'users', auth.currentUser!.uid, 'cloudscan', name);
export async function scanGet(name: 'status' | 'result'): Promise<any> { if (!auth.currentUser) return null; try { const d = await getDoc(scanRef(name)); return d.exists() ? JSON.parse(String(d.data().j || 'null')) : null; } catch (e) { return null; } }
export async function scanSendCode(code: string): Promise<boolean> { if (!auth.currentUser || !/^\d{6}$/.test(code)) return false; try { await setDoc(scanRef('code'), { j: JSON.stringify({ code, at: Date.now() }) }); return true; } catch (e) { return false; } }
