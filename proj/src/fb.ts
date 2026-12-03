// Firebase wrapper: auth + per-user key/value cloud sync (Firestore users/{uid}/kv/*).
import { initializeApp } from 'firebase/app';
import { getAuth, onAuthStateChanged, signInWithPopup, signInWithRedirect, getRedirectResult, GoogleAuthProvider, createUserWithEmailAndPassword, signInWithEmailAndPassword, sendPasswordResetEmail, signOut as fbSignOut, setPersistence, browserLocalPersistence, browserSessionPersistence } from 'firebase/auth';
import { getFirestore, collection, getDocs, doc, setDoc } from 'firebase/firestore';
import { firebaseConfig } from './firebase-config';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
const db = getFirestore(app);
const P = 'hub.state.';
const TS = 'hub.ts.';

export const onUser = (cb: (u: any) => void) => onAuthStateChanged(auth, cb);
export const nice = (e: any) => {
  const c = String(e?.code || '');
  const m: any = { 'auth/invalid-credential': 'Wrong email or password.', 'auth/wrong-password': 'Wrong email or password.', 'auth/user-not-found': 'No account with that email.', 'auth/email-already-in-use': 'That email already has an account. Try signing in.', 'auth/weak-password': 'Use at least 6 characters.', 'auth/invalid-email': 'That email does not look right.', 'auth/popup-closed-by-user': 'Sign-in window was closed.', 'auth/network-request-failed': 'No connection. Try again online.', 'auth/too-many-requests': 'Too many tries. Wait a bit and retry.', 'auth/unauthorized-domain': 'This site is not authorised in Firebase yet.' };
  return m[c] || 'Something went wrong. Try again.';
};
export async function google() {
  const p = new GoogleAuthProvider();
  try { await signInWithPopup(auth, p); } catch (e: any) {
    if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment'].includes(e?.code)) { await signInWithRedirect(auth, p); return; }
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
export async function pushAll() {
  const u = auth.currentUser; if (!u) return;
  syncState.status = 'syncing'; emit();
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)!; if (!k.startsWith(P)) continue;
      const key = k.slice(P.length); const t = stamp(key); const v = localStorage.getItem(k) || '';
      if (v.length > 900000) continue;
      if (t && localStorage.getItem('hub.pushed.' + key) === String(t)) continue;
      await setDoc(doc(db, 'users', u.uid, 'kv', enc(key)), { key, v, t: t || Date.now() });
      localStorage.setItem('hub.pushed.' + key, String(t || Date.now()));
    }
    syncState.status = 'ok'; syncState.at = Date.now();
  } catch (e) { syncState.status = 'error'; }
  emit();
}
// Pull remote values newer than local ones. Returns true when something changed.
export async function pullAll(): Promise<boolean> {
  const u = auth.currentUser; if (!u) return false;
  let changed = false;
  syncState.status = 'syncing'; emit();
  try {
    const snap = await getDocs(collection(db, 'users', u.uid, 'kv'));
    snap.forEach((d) => { const x: any = d.data(); if (!x?.key || typeof x.v !== 'string') return; if ((x.t || 0) > stamp(x.key)) { localStorage.setItem(P + x.key, x.v); localStorage.setItem(TS + x.key, String(x.t)); localStorage.setItem('hub.pushed.' + x.key, String(x.t)); changed = true; } });
    await pushAll();
  } catch (e) { syncState.status = 'error'; emit(); }
  return changed;
}
