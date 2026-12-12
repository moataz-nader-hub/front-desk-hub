// @ts-nocheck
// Team workspace (Hub 3.0.0, Team Stage 1): a LIVE team space inside the same
// Hub app, fully separate from the personal side. Personal data, personal sync,
// the Phase 7 rules and the on-device Guest Memory never touch this module, and
// nothing from the team workspace flows back into them.
//
// Backends behind one store:
//  - Demo mode: a fake "Demo Team" kept in localStorage, so the whole team
//    workspace can be previewed with no Firebase and no account.
//  - Real mode: Firestore under hotels/<hotelId>/... on the Firebase project
//    the app already ships (fb.ts), with Firebase Auth email+password as the
//    team identity. Access is enforced by firestore.rules (see TEAM_RULES).
import React, { useEffect, useState } from 'react';
import { getApp } from 'firebase/app';
import { getFirestore, collection, doc, setDoc, getDoc, getDocs, addDoc, updateDoc, deleteDoc, onSnapshot, query, orderBy, limit } from 'firebase/firestore';
import { auth, onUser, nice } from './fb';
import { isDemo } from './demo';
import { dubaiDay } from './opera';

export const TEAM_ROLES = ['Owner', 'Manager', 'Supervisor', 'Agent', 'Read-only'];
export const canWrite = (role: string) => role !== 'Read-only';
export const canManageAny = (role: string) => role === 'Owner' || role === 'Manager';
// What `actor` may do to a member whose current role is `target`:
// Owner: anyone except the Owner record itself. Manager: Agent/Read-only only.
export const canManageMember = (actor: string, target: string) => actor === 'Owner' ? target !== 'Owner' : actor === 'Manager' ? (target === 'Agent' || target === 'Read-only') : false;
export const manageableRoles = (actor: string) => actor === 'Owner' ? ['Manager', 'Supervisor', 'Agent', 'Read-only'] : actor === 'Manager' ? ['Agent', 'Read-only'] : [];


// ---- Phase 7 privacy for shared boards (Hub 3.1.7) ----
// Guest names and raw confirmation numbers must never leave the device.
// Shared departure rows carry room/time/status plus a hashed row key; the
// name stays in a local-only map on the device that loaded the report.
// teamHash is the same small hash the personal store uses (store.ts hashKey),
// so keys are stable across devices for the same room+confirmation.
export function teamHash(s: string): string { if (!s) return ''; let h1 = 0x811c9dc5, h2 = 0x1b873593; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619) >>> 0; h2 = Math.imul(h2 + c, 2246822519) >>> 0; } return h1.toString(36) + h2.toString(36); }
export function depRowKey(r: any): string { const room = String((r && r.room) || '').replace(/\D/g, '').replace(/^0+(?=\d)/, ''); const conf = String((r && r.conf) || '').replace(/\D/g, ''); return room + '|' + (conf ? 'h' + teamHash(conf) : 'r' + room); }
export function sanitizeDepRow(r: any): any { return { room: String((r && r.room) || ''), key: depRowKey(r), depTime: String((r && r.depTime) || ''), status: String((r && r.status) || '') }; }
export function sanitizeDeps(rows: any[]): any[] { return (rows || []).filter((r) => r && r.room).map(sanitizeDepRow); }
// Reading an old day doc that still holds name/conf: strip both, keep only
// the hashed key (computed from the old conf, never stored raw again).
export function cleanDepRow(r: any): any { const o = sanitizeDepRow(r || {}); if (r && r.key && !r.conf) o.key = String(r.key); return o; }
export function extTickKey(key: string): string { const parts = String(key || '').split('|'); const room = (parts[0] || '').replace(/^0+(?=\d)/, ''); const conf = (parts[1] || '').replace(/\D/g, ''); return room + '|' + (conf ? 'h' + teamHash(conf) : 'r' + room); }
export function normalizeTickKey(kind: string, key: string): string { const parts = String(key || '').split('|'); if (parts.length >= 2 && /^\d+$/.test(parts[1])) return kind === 'ext' ? extTickKey(key) : parts[0].replace(/^0+(?=\d)/, '') + '|h' + teamHash(parts[1]); return key; }
export function cleanTickId(id: string): string { const m = String(id || '').match(/^(dep|ext)\|(.*)$/); return m ? m[1] + '|' + normalizeTickKey(m[1], m[2]) : id; }
export function cleanActivityText(text: string): string { return String(text || '').replace(/\((\d+) \u00b7 \d+\)/g, '(room $1)'); }

const MODEK = 'hub.team.mode', WSK = 'hub.team.ws', ACTK = 'hub.team.act', LOCKK = 'hub.team.locked';
const listeners = new Set<() => void>();
const emit = () => { listeners.forEach((f) => f()); window.dispatchEvent(new Event('hub-team')); };
export const teamMode = (): 'personal' | 'team' => { try { return localStorage.getItem(MODEK) === 'team' ? 'team' : 'personal'; } catch (e) { return 'personal'; } };
export function setTeamMode(m: 'personal' | 'team') { try { localStorage.setItem(MODEK, m); } catch (e) {} if (m === 'team') teamTouch(); emit(); }
export function useTeamMode() { const [m, setM] = useState(teamMode); useEffect(() => { const f = () => setM(teamMode()); window.addEventListener('hub-team', f); listeners.add(f); return () => { window.removeEventListener('hub-team', f); listeners.delete(f); }; }, []); return m; }
export const wsId = (): string => { try { return localStorage.getItem(WSK) || ''; } catch (e) { return ''; } };
const setWsId = (id: string) => { try { id ? localStorage.setItem(WSK, id) : localStorage.removeItem(WSK); } catch (e) {} };

// ---- PIN lock (per workspace, on this device only; PBKDF2 hash, never the PIN) ----
const PINK = 'hub.team.pin.';
const b64 = (u: Uint8Array) => { let s = ''; u.forEach((x) => (s += String.fromCharCode(x))); return btoa(s); };
const unb64 = (t: string) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
async function pbkdf2(pin: string, salt: Uint8Array): Promise<string> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 120000 }, base, 256));
  return b64(bits);
}
export const pinIsSet = (id: string) => { try { return !!localStorage.getItem(PINK + (id || 'demo')); } catch (e) { return false; } };
export async function pinSet(id: string, pin: string) { const salt = crypto.getRandomValues(new Uint8Array(16)); const h = await pbkdf2(pin, salt); try { localStorage.setItem(PINK + (id || 'demo'), JSON.stringify({ s: b64(salt), h })); } catch (e) {} }
export async function pinCheck(id: string, pin: string): Promise<boolean> { try { const o = JSON.parse(localStorage.getItem(PINK + (id || 'demo')) || 'null'); if (!o) return false; return (await pbkdf2(pin, unb64(o.s))) === o.h; } catch (e) { return false; } }
export const teamLocked = () => { try { return sessionStorage.getItem(LOCKK) === '1'; } catch (e) { return false; } };
export function teamSetLocked(b: boolean) { try { b ? sessionStorage.setItem(LOCKK, '1') : sessionStorage.removeItem(LOCKK); } catch (e) {} emit(); }
export function teamTouch() { try { localStorage.setItem(ACTK, String(Date.now())); } catch (e) {} }
export const teamIdleMs = () => { try { return Date.now() - Number(localStorage.getItem(ACTK) || Date.now()); } catch (e) { return 0; } };
export const LOCK_AFTER_MS = 10 * 60000;

export function deviceLabel(): string {
  const ua = navigator.userAgent || '';
  const os = /Windows/i.test(ua) ? 'Windows' : /iPhone/i.test(ua) ? 'iPhone' : /iPad/i.test(ua) ? 'iPad' : /Android/i.test(ua) ? 'Android' : /Mac OS/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : 'Device';
  const br = /Edg\//i.test(ua) ? 'Edge' : /Chrome/i.test(ua) ? 'Chrome' : /Firefox/i.test(ua) ? 'Firefox' : /Safari/i.test(ua) ? 'Safari' : 'Browser';
  return br + ' · ' + os;
}
export const hmOf = (t: number) => (t ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(t)) : '');
export const agoOf = (t: number) => { if (!t) return 'never'; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
const rid = (n = 14) => { const c = 'abcdefghjkmnpqrstuvwxyz23456789'; let s = ''; const a = crypto.getRandomValues(new Uint8Array(n)); a.forEach((x) => (s += c[x % c.length])); return s; };
const joinCodeGen = () => { const c = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; let s = ''; const a = crypto.getRandomValues(new Uint8Array(6)); a.forEach((x) => (s += c[x % c.length])); return s; };

// ---------------------------------------------------------------- state ----
export type TState = {
  status: 'idle' | 'loading' | 'ready' | 'error' | 'signedout' | 'noworkspace';
  error: string;
  hotel: null | { id: string; name: string; joinCode: string; ownerUid: string };
  me: null | { uid: string; name: string; email: string; role: string };
  members: any[]; presence: any[]; wakeup: any[]; deps: any[]; depsMeta: null | { by: string; at: number };
  ticks: Record<string, any>; notes: any[]; activity: any[]; opens: any[]; day: string;
};
const blank = (): TState => ({ status: 'idle', error: '', hotel: null, me: null, members: [], presence: [], wakeup: [], deps: [], depsMeta: null, ticks: {}, notes: [], activity: [], opens: [], day: dubaiDay(Date.now()) });
let S: TState = blank();
const subs = new Set<() => void>();
const setS = (p: Partial<TState>) => { S = { ...S, ...p }; subs.forEach((f) => f()); };
export function useTeam(): TState {
  const [, bump] = useState(0);
  useEffect(() => { const f = () => bump((n) => n + 1); subs.add(f); ensureBackend(); return () => { subs.delete(f); }; }, []);
  return S;
}
export const teamState = () => S;

// ------------------------------------------------------- demo backend ------
const DEMOK = 'hub.team.demo.v1';
const DEMO_V = '3.1.7';
function demoSeed(): any {
  const now = Date.now(), day = dubaiDay(now);
  const hm = (min: number) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(now + min * 60000));
  return { v: DEMO_V, day,
    hotel: { id: 'demo', name: 'Demo Team', joinCode: 'DEMO42', ownerUid: 'me' },
    me: { uid: 'me', name: 'You', email: 'you@demo', role: 'Owner' },
    members: [
      { uid: 'me', name: 'You', email: 'you@demo', role: 'Owner', joinedAt: now - 30 * 86400000 },
      { uid: 'c1', name: 'Sara Khalil', email: 'sara@demo', role: 'Supervisor', joinedAt: now - 21 * 86400000 },
      { uid: 'c2', name: 'Omar Farouk', email: 'omar@demo', role: 'Agent', joinedAt: now - 12 * 86400000 },
      { uid: 'c3', name: 'Lina Haddad', email: 'lina@demo', role: 'Read-only', joinedAt: now - 5 * 86400000 }],
    presence: [
      { uid: 'me', name: 'You', role: 'Owner', device: deviceLabel(), at: now },
      { uid: 'c1', name: 'Sara Khalil', role: 'Supervisor', device: 'Chrome · Android', at: now - 2 * 60000 },
      { uid: 'c2', name: 'Omar Farouk', role: 'Agent', device: 'Safari · iPhone', at: now - 6 * 60000 },
      { uid: 'c3', name: 'Lina Haddad', role: 'Read-only', device: 'Edge · Windows', at: now - 3 * 3600000 }],
    wakeup: [
      { id: 'dw1', room: '0214', time: hm(-180), note: '', called: true, calledBy: 'Omar Farouk', byName: 'Sara Khalil', byRole: 'Supervisor', at: now - 200 * 60000 },
      { id: 'dw2', room: '0512', time: hm(40), note: 'Taxi booked for the airport run', called: false, byName: 'Sara Khalil', byRole: 'Supervisor', at: now - 25 * 60000 },
      { id: 'dw3', room: '0301', time: hm(125), note: '', called: false, byName: 'You', byRole: 'Owner', at: now - 10 * 60000 }],
    deps: sanitizeDeps([
      { room: '0210', conf: '9101', depTime: '11:00', status: 'Checked Out' },
      { room: '0214', conf: '9102', depTime: '12:00', status: 'Checked Out' },
      { room: '0512', conf: '9103', depTime: '', status: 'Due Out' },
      { room: '0518', conf: '9105', depTime: '14:30', status: 'Due Out' }]),
    depsMeta: { by: 'Sara Khalil', at: now - 35 * 60000 },
    ticks: {
      ['dep|' + depRowKey({ room: '0210', conf: '9101' })]: { kind: 'dep', state: 'out', byName: 'Sara Khalil', byRole: 'Supervisor', at: now - 95 * 60000 },
      ['dep|' + depRowKey({ room: '0214', conf: '9102' })]: { kind: 'dep', state: 'out', byName: 'Omar Farouk', byRole: 'Agent', at: now - 60 * 60000 },
      ['ext|' + extTickKey('512|9003')]: { kind: 'ext', state: 'checked', byName: 'Sara Khalil', byRole: 'Supervisor', at: now - 15 * 60000 } },
    notes: [
      { id: 'dn2', text: 'Lobby printer is low on paper — spare pack is in the back office.', byName: 'Omar Farouk', byRole: 'Agent', at: now - 48 * 60000 },
      { id: 'dn1', text: 'Room 0512 extended at the desk; the new booking is confirmed and the rate was kept.', byName: 'Sara Khalil', byRole: 'Supervisor', at: now - 80 * 60000 }],
    activity: [
      { id: 'da5', kind: 'tick', text: 'Sara Khalil checked the extension for room 0512', byName: 'Sara Khalil', byRole: 'Supervisor', at: now - 15 * 60000 },
      { id: 'da4', kind: 'wakeup', text: 'Sara Khalil added a wake-up call for room 0512', byName: 'Sara Khalil', byRole: 'Supervisor', at: now - 25 * 60000 },
      { id: 'da3', kind: 'deps', text: 'Sara Khalil loaded today\u2019s departures list (4 rooms)', byName: 'Sara Khalil', byRole: 'Supervisor', at: now - 35 * 60000 },
      { id: 'da2', kind: 'note', text: 'Omar Farouk added a handover note', byName: 'Omar Farouk', byRole: 'Agent', at: now - 48 * 60000 },
      { id: 'da1', kind: 'join', text: 'Lina Haddad joined the workspace as Read-only', byName: 'Lina Haddad', byRole: 'Read-only', at: now - 5 * 86400000 }],
    opens: [
      { id: 'do2', uid: 'c1', name: 'Sara Khalil', device: 'Chrome · Android', at: now - 22 * 60000, seen: false },
      { id: 'do1', uid: 'me', name: 'You', device: deviceLabel(), at: now - 55 * 60000, seen: true }] };
}
function demoLoad(): any { try { const o = JSON.parse(localStorage.getItem(DEMOK) || 'null'); if (o && o.v === DEMO_V && o.day === dubaiDay(Date.now())) return o; } catch (e) {} const s = demoSeed(); demoSave(s); return s; }
function demoSave(o: any) { try { localStorage.setItem(DEMOK, JSON.stringify(o)); } catch (e) {} }
function demoPublish() { const o = demoLoad(); setS({ status: 'ready', error: '', hotel: o.hotel, me: o.me, members: o.members, presence: o.presence, wakeup: o.wakeup.slice().sort((a: any, b: any) => a.time.localeCompare(b.time)), deps: (o.deps || []).map(cleanDepRow), depsMeta: o.depsMeta, ticks: Object.fromEntries(Object.entries(o.ticks || {}).map(([k, v]) => [cleanTickId(k), v])), notes: o.notes, activity: (o.activity || []).map((a: any) => ({ ...a, text: cleanActivityText(a.text) })), opens: o.opens, day: o.day }); }
function demoAct(kind: string, text: string) { const o = demoLoad(); o.activity.unshift({ id: 'da' + Date.now().toString(36), kind, text, byName: o.me.name, byRole: o.me.role, at: Date.now() }); o.activity = o.activity.slice(0, 80); demoSave(o); }
function demoHeartbeat() { const o = demoLoad(); const now = Date.now(); const mine = o.presence.find((p: any) => p.uid === 'me'); if (mine) { mine.at = now; mine.device = deviceLabel(); } o.presence.forEach((p: any) => { if (p.uid === 'c1') p.at = now - 2 * 60000; if (p.uid === 'c2') p.at = now - 6 * 60000; }); demoSave(o); }

// ------------------------------------------------------- real backend ------
let db: any = null; let unsubs: (() => void)[] = []; let startedFor = '';
function fs() { if (!db) db = getFirestore(getApp()); return db; }
function stopReal() { unsubs.forEach((u) => { try { u(); } catch (e) {} }); unsubs = []; startedFor = ''; }
function friendlyErr(e: any): string { const c = String((e && e.code) || ''); if (c.includes('permission-denied')) return 'Firebase refused this — the team rules are probably not in the Firebase console yet. The Owner can copy them from Settings → Team (one-time paste).'; if (c.includes('unavailable') || c.includes('network')) return 'No connection to Firebase. Check the internet and try again.'; return nice(e) || 'Something went wrong with the team workspace.'; }
function startReal(uid: string, hid: string) {
  stopReal(); startedFor = uid + '|' + hid; setS({ status: 'loading', error: '' });
  const D = fs(); const day = dubaiDay(Date.now()); const meRef = doc(D, 'hotels', hid, 'members', uid);
  const onErr = (e: any) => setS({ status: 'error', error: friendlyErr(e) });
  unsubs.push(onSnapshot(doc(D, 'hotels', hid), (s) => { if (s.exists()) setS({ hotel: { id: hid, ...(s.data() as any) } }); }, onErr));
  unsubs.push(onSnapshot(collection(D, 'hotels', hid, 'members'), (s) => { const ms = s.docs.map((d) => ({ uid: d.id, ...(d.data() as any) })); const me = ms.find((m: any) => m.uid === uid); setS({ members: ms, me: me ? { uid, name: me.name || '', email: me.email || '', role: me.role || 'Agent' } : null, status: me ? 'ready' : 'noworkspace' }); }, onErr));
  unsubs.push(onSnapshot(collection(D, 'hotels', hid, 'presence'), (s) => setS({ presence: s.docs.map((d) => ({ uid: d.id, ...(d.data() as any) })) }), onErr));
  const dayRef = doc(D, 'hotels', hid, 'days', day);
  unsubs.push(onSnapshot(dayRef, (s) => { const d: any = s.exists() ? s.data() : {}; setS({ deps: Array.isArray(d.deps) ? d.deps.map(cleanDepRow) : [], depsMeta: d.depsBy ? { by: d.depsBy, at: d.depsAt || 0 } : null, day }); }, onErr));
  unsubs.push(onSnapshot(collection(D, 'hotels', hid, 'days', day, 'wakeup'), (s) => setS({ wakeup: s.docs.map((d) => ({ id: d.id, ...(d.data() as any) })).sort((a: any, b: any) => String(a.time).localeCompare(String(b.time))) }), onErr));
  unsubs.push(onSnapshot(collection(D, 'hotels', hid, 'days', day, 'ticks'), (s) => { const t: Record<string, any> = {}; s.docs.forEach((d) => (t[cleanTickId(d.id)] = d.data())); setS({ ticks: t }); }, onErr));
  unsubs.push(onSnapshot(query(collection(D, 'hotels', hid, 'days', day, 'notes'), orderBy('at', 'desc'), limit(60)), (s) => setS({ notes: s.docs.map((d) => ({ id: d.id, ...(d.data() as any) })) }), onErr));
  unsubs.push(onSnapshot(query(collection(D, 'hotels', hid, 'activity'), orderBy('at', 'desc'), limit(60)), (s) => setS({ activity: s.docs.map((d) => { const a: any = d.data(); return { id: d.id, ...a, text: cleanActivityText(a.text) }; }) }), onErr));
  unsubs.push(onSnapshot(query(collection(D, 'hotels', hid, 'opens'), orderBy('at', 'desc'), limit(40)), (s) => setS({ opens: s.docs.map((d) => ({ id: d.id, ...(d.data() as any) })) }), onErr));
}

let backendWired = false;
export function ensureBackend() {
  if (isDemo()) { demoPublish(); return; }
  if (backendWired) return; backendWired = true;
  onUser((u) => {
    const hid = wsId();
    if (!u) { stopReal(); setS({ ...blank(), status: 'signedout' }); return; }
    if (!hid) { stopReal(); setS({ ...blank(), status: 'noworkspace' }); return; }
    if (startedFor !== u.uid + '|' + hid) startReal(u.uid, hid);
  });
}
function refreshReal() { const u = auth.currentUser; const hid = wsId(); if (u && hid) startReal(u.uid, hid); else if (!u) setS({ ...blank(), status: 'signedout' }); else setS({ ...blank(), status: 'noworkspace' }); }

// ------------------------------------------------------------- actions -----
const author = () => { const m = S.me; return { byName: m ? m.name || m.email : '', byRole: m ? m.role : '', byUid: m ? m.uid : '' }; };
async function actLog(kind: string, text: string) {
  if (isDemo()) { demoAct(kind, text); demoPublish(); return; }
  const hid = wsId(); if (!hid) return; const a = author();
  try { await addDoc(collection(fs(), 'hotels', hid, 'activity'), { kind, text, ...a, at: Date.now() }); } catch (e) {}
}
export async function teamCreate(name: string, displayName: string): Promise<string> {
  if (isDemo()) return 'Demo mode uses the Demo Team — exit demo to create a real workspace.';
  const u = auth.currentUser; if (!u) return 'Sign in first.';
  const nm = (name || '').trim() || 'Novotel Dubai Gold District'; const dn = (displayName || '').trim() || (u.email || '').split('@')[0];
  const hid = rid(16), code = joinCodeGen();
  try {
    await setDoc(doc(fs(), 'hotels', hid), { name: nm, joinCode: code, ownerUid: u.uid, createdAt: Date.now() });
    await setDoc(doc(fs(), 'joincodes', code), { hotelId: hid, hotelName: nm, ownerUid: u.uid });
    await setDoc(doc(fs(), 'hotels', hid, 'members', u.uid), { name: dn, email: (u.email || '').toLowerCase(), role: 'Owner', joinedAt: Date.now() });
    setWsId(hid); refreshReal();
    await actLog('create', dn + ' created the workspace “' + nm + '”');
    return '';
  } catch (e) { return friendlyErr(e); }
}
export async function teamJoin(codeRaw: string, displayName: string): Promise<string> {
  if (isDemo()) return 'Demo mode uses the Demo Team — exit demo to join a real workspace.';
  const u = auth.currentUser; if (!u) return 'Sign in first.';
  const code = (codeRaw || '').trim().toUpperCase(); if (!code) return 'Enter the join code.';
  const dn = (displayName || '').trim() || (u.email || '').split('@')[0];
  try {
    const j = await getDoc(doc(fs(), 'joincodes', code));
    if (!j.exists()) return 'That join code was not found. Check it with whoever invited you.';
    const hid = String((j.data() as any).hotelId || '');
    await setDoc(doc(fs(), 'hotels', hid, 'members', u.uid), { name: dn, email: (u.email || '').toLowerCase(), role: 'Agent', joinCode: code, joinedAt: Date.now() });
    setWsId(hid); refreshReal();
    await actLog('join', dn + ' joined the workspace as Agent');
    return '';
  } catch (e) { return friendlyErr(e); }
}
export async function teamLeave(): Promise<string> {
  if (isDemo()) { setTeamMode('personal'); return ''; }
  const u = auth.currentUser; const hid = wsId(); if (!u || !hid) { setWsId(''); setTeamMode('personal'); return ''; }
  if (S.me && S.me.role === 'Owner' && S.members.length > 1) return 'You are the Owner and other members are still in. Remove them or delete the workspace first.';
  try { await deleteDoc(doc(fs(), 'hotels', hid, 'members', u.uid)); } catch (e) { return friendlyErr(e); }
  setWsId(''); stopReal(); setS({ ...blank(), status: 'noworkspace' }); setTeamMode('personal');
  return '';
}
export async function teamDeleteWorkspace(): Promise<string> {
  if (isDemo()) return 'The Demo Team cannot be deleted.';
  const u = auth.currentUser; const hid = wsId(); if (!u || !hid || !S.hotel) return 'No workspace.';
  try {
    const ms = await getDocs(collection(fs(), 'hotels', hid, 'members'));
    for (const d of ms.docs) await deleteDoc(d.ref);
    if (S.hotel.joinCode) await deleteDoc(doc(fs(), 'joincodes', S.hotel.joinCode));
    await deleteDoc(doc(fs(), 'hotels', hid));
  } catch (e) { return friendlyErr(e); }
  setWsId(''); stopReal(); setS({ ...blank(), status: 'noworkspace' }); setTeamMode('personal');
  return '';
}
export async function teamSetRole(uid: string, role: string): Promise<string> {
  if (isDemo()) { const o = demoLoad(); const m = o.members.find((x: any) => x.uid === uid); if (m) { const old = m.role; m.role = role; const p = o.presence.find((x: any) => x.uid === uid); if (p) p.role = role; demoSave(o); demoAct('role', (S.me ? S.me.name : 'Owner') + ' changed ' + m.name + ' from ' + old + ' to ' + role); demoPublish(); } return ''; }
  const hid = wsId(); if (!hid) return 'No workspace.';
  try { await updateDoc(doc(fs(), 'hotels', hid, 'members', uid), { role }); const m = S.members.find((x) => x.uid === uid); await actLog('role', (S.me ? S.me.name : '') + ' changed ' + (m ? m.name : 'a member') + ' to ' + role); return ''; } catch (e) { return friendlyErr(e); }
}
export async function teamRemoveMember(uid: string): Promise<string> {
  if (isDemo()) { const o = demoLoad(); const m = o.members.find((x: any) => x.uid === uid); o.members = o.members.filter((x: any) => x.uid !== uid); o.presence = o.presence.filter((x: any) => x.uid !== uid); demoSave(o); demoAct('remove', (S.me ? S.me.name : 'Owner') + ' removed ' + (m ? m.name : 'a member')); demoPublish(); return ''; }
  const hid = wsId(); if (!hid) return 'No workspace.';
  const m = S.members.find((x) => x.uid === uid);
  try { await deleteDoc(doc(fs(), 'hotels', hid, 'members', uid)); await actLog('remove', (S.me ? S.me.name : '') + ' removed ' + (m ? m.name : 'a member')); return ''; } catch (e) { return friendlyErr(e); }
}
export async function teamHeartbeat() {
  if (isDemo()) { demoHeartbeat(); demoPublish(); return; }
  const u = auth.currentUser; const hid = wsId(); if (!u || !hid || !S.me) return;
  try { await setDoc(doc(fs(), 'hotels', hid, 'presence', u.uid), { name: S.me.name, role: S.me.role, device: deviceLabel(), at: Date.now() }, { merge: true }); } catch (e) {}
}
export async function teamLogOpen() {
  teamTouch();
  if (isDemo()) { const o = demoLoad(); o.opens.unshift({ id: 'do' + Date.now().toString(36), uid: 'me', name: 'You', device: deviceLabel(), at: Date.now(), seen: true }); o.opens = o.opens.slice(0, 40); demoSave(o); demoPublish(); return; }
  const u = auth.currentUser; const hid = wsId(); if (!u || !hid || !S.me) return;
  try { await addDoc(collection(fs(), 'hotels', hid, 'opens'), { uid: u.uid, name: S.me.name, device: deviceLabel(), at: Date.now(), seen: false }); } catch (e) {}
  teamHeartbeat();
}
export async function teamMarkOpenSeen(id: string): Promise<void> {
  if (isDemo()) { const o = demoLoad(); const e = o.opens.find((x: any) => x.id === id); if (e) { e.seen = true; demoSave(o); demoPublish(); } return; }
  const hid = wsId(); if (!hid) return;
  try { await updateDoc(doc(fs(), 'hotels', hid, 'opens', id), { seen: true }); } catch (e) {}
}
// ---- boards ----
export async function teamAddWakeup(room: string, time: string, note: string): Promise<string> {
  const a = author(); const row = { room, time, note, called: false, ...a, at: Date.now() };
  if (isDemo()) { const o = demoLoad(); o.wakeup.push({ id: 'dw' + Date.now().toString(36), ...row }); demoSave(o); demoAct('wakeup', a.byName + ' added a wake-up call for room ' + room + ' at ' + time); demoPublish(); return ''; }
  const hid = wsId(); if (!hid) return 'No workspace.';
  try { await addDoc(collection(fs(), 'hotels', hid, 'days', S.day, 'wakeup'), row); await actLog('wakeup', a.byName + ' added a wake-up call for room ' + room + ' at ' + time); return ''; } catch (e) { return friendlyErr(e); }
}
export async function teamCallWakeup(id: string): Promise<string> {
  if (isDemo()) { const o = demoLoad(); const c = o.wakeup.find((x: any) => x.id === id); if (c) { c.called = true; c.calledBy = 'You'; demoSave(o); demoAct('wakeup', 'You marked the wake-up call for room ' + c.room + ' as called'); demoPublish(); } return ''; }
  const hid = wsId(); if (!hid) return 'No workspace.';
  const c = S.wakeup.find((x) => x.id === id);
  try { await updateDoc(doc(fs(), 'hotels', hid, 'days', S.day, 'wakeup', id), { called: true, calledBy: S.me ? S.me.name : '' }); if (c) await actLog('wakeup', (S.me ? S.me.name : '') + ' marked the wake-up call for room ' + c.room + ' as called'); return ''; } catch (e) { return friendlyErr(e); }
}
export async function teamRemoveWakeup(id: string): Promise<string> {
  if (isDemo()) { const o = demoLoad(); o.wakeup = o.wakeup.filter((x: any) => x.id !== id); demoSave(o); demoPublish(); return ''; }
  const hid = wsId(); if (!hid) return 'No workspace.';
  try { await deleteDoc(doc(fs(), 'hotels', hid, 'days', S.day, 'wakeup', id)); return ''; } catch (e) { return friendlyErr(e); }
}
export async function teamSetDeps(rowsIn: any[]): Promise<string> {
  const rows = sanitizeDeps(rowsIn);
  const a = author();
  if (isDemo()) { const o = demoLoad(); o.deps = rows; o.depsMeta = { by: 'You', at: Date.now() }; demoSave(o); demoAct('deps', 'You loaded today\u2019s departures list (' + rows.length + ' rooms)'); demoPublish(); return ''; }
  const hid = wsId(); if (!hid) return 'No workspace.';
  try { await setDoc(doc(fs(), 'hotels', hid, 'days', S.day), { deps: rows, depsBy: a.byName, depsAt: Date.now() }, { merge: true }); await actLog('deps', a.byName + ' loaded today\u2019s departures list (' + rows.length + ' rooms)'); return ''; } catch (e) { return friendlyErr(e); }
}
export async function teamTick(kind: 'ext' | 'dep', keyIn: string, state: string): Promise<string> {
  const key = normalizeTickKey(kind, keyIn); const roomLbl = key.split('|')[0];
  const a = author(); const docId = kind + '|' + key;
  if (isDemo()) { const o = demoLoad(); if (state) o.ticks[docId] = { kind, state, byName: 'You', byRole: 'Owner', at: Date.now() }; else delete o.ticks[docId]; demoSave(o); if (kind === 'ext' && state) demoAct('tick', 'You checked the extension for room ' + roomLbl); demoPublish(); return ''; }
  const hid = wsId(); if (!hid) return 'No workspace.';
  try {
    const ref = doc(fs(), 'hotels', hid, 'days', S.day, 'ticks', docId);
    if (state) await setDoc(ref, { kind, state, ...a, at: Date.now() }); else await deleteDoc(ref);
    if (kind === 'ext' && state) await actLog('tick', a.byName + ' checked an extension (room ' + roomLbl + ')');
    if (kind === 'dep') await actLog('tick', a.byName + (state ? ' ticked a departure (room ' + roomLbl + ') as ' + state : ' cleared a departure tick (room ' + roomLbl + ')'));
    return '';
  } catch (e) { return friendlyErr(e); }
}
export async function teamAddNote(text: string): Promise<string> {
  const a = author(); const t = text.trim(); if (!t) return 'Write the note first.';
  if (isDemo()) { const o = demoLoad(); o.notes.unshift({ id: 'dn' + Date.now().toString(36), text: t, byName: 'You', byRole: 'Owner', at: Date.now() }); demoSave(o); demoAct('note', 'You added a handover note'); demoPublish(); return ''; }
  const hid = wsId(); if (!hid) return 'No workspace.';
  try { await addDoc(collection(fs(), 'hotels', hid, 'days', S.day, 'notes'), { text: t, ...a, at: Date.now() }); await actLog('note', a.byName + ' added a handover note'); return ''; } catch (e) { return friendlyErr(e); }
}

// ------------------------------------------------------------- rules text --
export const TEAM_RULES = `    // ---- Team workspaces (Hub 3.0.0) -------------------------------------
    // One workspace per hotel. Members are listed under hotels/<id>/members;
    // the Owner is the account that created the workspace and can never be
    // demoted or removed. Day boards (wake-up calls, ticks, notes) are
    // member-writable except for Read-only members. The activity log is
    // append-only. Device-open entries are visible to their owner and to
    // Owner/Manager.
    function isMember(hotelId) {
      return request.auth != null
        && exists(/databases/$(database)/documents/hotels/$(hotelId)/members/$(request.auth.uid));
    }
    function roleOf(hotelId) {
      return get(/databases/$(database)/documents/hotels/$(hotelId)/members/$(request.auth.uid)).data.get('role', '');
    }
    function isOwner(hotelId) {
      return request.auth != null
        && get(/databases/$(database)/documents/hotels/$(hotelId)).data.get('ownerUid', '') == request.auth.uid;
    }
    match /joincodes/{code} {
      // Get only: a code opens for someone who already knows it.
      // Listing is blocked, so signed-in users cannot enumerate join codes.
      allow get: if request.auth != null;
      allow list: if false;
      allow create: if request.auth != null && request.resource.data.ownerUid == request.auth.uid;
      allow update: if false;
      allow delete: if request.auth != null && resource.data.ownerUid == request.auth.uid;
    }
    match /hotels/{hotelId} {
      allow read: if isMember(hotelId);
      allow create: if request.auth != null && request.resource.data.ownerUid == request.auth.uid
        && request.resource.data.keys().hasOnly(['name', 'joinCode', 'ownerUid', 'createdAt']);
      allow update: if isOwner(hotelId);
      allow delete: if isOwner(hotelId);
      match /members/{uid} {
        allow read: if isMember(hotelId);
        // Join: your own doc, role Agent, and the join code must match the hotel's.
        // Bootstrap: the hotel's owner creates their own doc with role Owner.
        allow create: if request.auth != null && request.auth.uid == uid
          && ((request.resource.data.get('role', '') == 'Agent'
              && request.resource.data.get('joinCode', '') == get(/databases/$(database)/documents/hotels/$(hotelId)).data.get('joinCode', ''))
            || (request.resource.data.get('role', '') == 'Owner' && isOwner(hotelId)));
        // Role changes: the Owner manages everyone but their own record;
        // a Manager manages Agent / Read-only members only. Anyone may update
        // their own name.
        allow update: if (request.auth != null && request.auth.uid == uid
            && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['name']))
          || (isOwner(hotelId) && uid != get(/databases/$(database)/documents/hotels/$(hotelId)).data.get('ownerUid', ''))
          || (roleOf(hotelId) == 'Manager'
            && resource.data.get('role', '') in ['Agent', 'Read-only']
            && request.resource.data.get('role', '') in ['Agent', 'Read-only']);
        allow delete: if (request.auth != null && request.auth.uid == uid
            && uid != get(/databases/$(database)/documents/hotels/$(hotelId)).data.get('ownerUid', ''))
          || (isOwner(hotelId) && uid != get(/databases/$(database)/documents/hotels/$(hotelId)).data.get('ownerUid', ''))
          || (roleOf(hotelId) == 'Manager' && resource.data.get('role', '') in ['Agent', 'Read-only']);
      }
      match /presence/{uid} {
        allow read: if isMember(hotelId);
        allow write: if request.auth != null && request.auth.uid == uid && isMember(hotelId);
      }
      match /days/{day} {
        allow read: if isMember(hotelId);
        allow write: if isMember(hotelId) && roleOf(hotelId) != 'Read-only';
        match /wakeup/{id} {
          allow read: if isMember(hotelId);
          allow write: if isMember(hotelId) && roleOf(hotelId) != 'Read-only';
        }
        match /ticks/{id} {
          allow read: if isMember(hotelId);
          allow write: if isMember(hotelId) && roleOf(hotelId) != 'Read-only';
        }
        match /notes/{id} {
          allow read: if isMember(hotelId);
          allow create: if isMember(hotelId) && roleOf(hotelId) != 'Read-only';
          allow update, delete: if false;
        }
      }
      match /activity/{id} {
        allow read: if isMember(hotelId);
        allow create: if isMember(hotelId) && roleOf(hotelId) != 'Read-only';
        allow update, delete: if false;
      }
      match /opens/{id} {
        allow read: if isMember(hotelId)
          && (resource.data.get('uid', '') == request.auth.uid || roleOf(hotelId) in ['Owner', 'Manager']);
        allow create: if isMember(hotelId) && request.resource.data.get('uid', '') == request.auth.uid;
        allow update: if isMember(hotelId) && resource.data.get('uid', '') == request.auth.uid;
        allow delete: if false;
      }
    }`;
