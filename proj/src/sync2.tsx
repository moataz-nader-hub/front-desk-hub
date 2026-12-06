// @ts-nocheck
// Device sync (phone <-> desktop). Room facts only, encrypted in the browser with the shared
// passphrase before it leaves the device. The mailbox server only holds opaque text under a
// hashed id: deleted when read, gone after 24 hours. Guest names, emails, phones and card
// digits are never put in the snapshot.
import React, { useEffect, useState } from 'react';
import { lists, guestMem, chatData, listsForSync, chatForSync, dashForSync, mergeListFacts, enrollForSync } from './opera';
import { ciForSync, mergeCi } from './cievents';
import { billForSync, mergeBill } from './billing';
import { noteStore, mergeNotes } from './roomnotes';
import { creditForSync, mergeCredit } from './credit';
import { reportsForSync, mergeReports } from './reports';
import { teach, mergeRules } from './teach';
import { sanitizeForSync } from './sanitize';

const CK = 'hub.sync2.v1';
const DEFAULT_URL = 'https://hub-room-sync.shoghli-relay.workers.dev';
export const remoteCo: any = { rooms: [], at: 0 };
const load = () => { try { const o = JSON.parse(localStorage.getItem(CK) || 'null'); if (o && typeof o.pass === 'string' && o.pass.length >= 8) return { url: o.url || DEFAULT_URL, pass: o.pass, dev: o.dev || '' }; } catch (e) {} return null; };
const save = (c: any) => { try { if (c) localStorage.setItem(CK, JSON.stringify(c)); else localStorage.removeItem(CK); } catch (e) {} };
const status: any = { on: false, msg: '', lastPush: 0, lastPull: 0, got: 0, err: '', sent: '', other: '' };
let fastUntil = 0;
const subs = new Set<() => void>(); const tick = () => subs.forEach((f) => f());

const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = (u: Uint8Array) => { let s = ''; u.forEach((x) => (s += String.fromCharCode(x))); return btoa(s); };
const unb64 = (t: string) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
let keys: any = null;
async function derive(pass: string) {
  const base = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('front-desk-hub-sync-v1'), iterations: 120000 }, base, 512));
  const aes = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', bits.slice(32)));
  const id = Array.from(h).map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 40);
  return { aes, id };
}
async function seal(obj: any) { const iv = crypto.getRandomValues(new Uint8Array(12)); const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, keys.aes, enc.encode(JSON.stringify(obj)))); const all = new Uint8Array(12 + ct.length); all.set(iv); all.set(ct, 12); return b64(all); }
async function open(t: string) { const all = unb64(t); const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, keys.aes, all.slice(12)); return JSON.parse(dec.decode(pt)); }

// Masking for free text (room notes, taught rules): names of guests on this device, emails, long numbers.
function nameTokens() {
  const set = new Set<string>(); const add = (v: any) => { String(v || '').split(/[\s,.\-/]+/).forEach((w) => { if (w.length >= 3) set.add(w.toLowerCase()); }); };
  try { Object.keys(lists).forEach((k) => { const L = lists[k]; (L && (L.baseRows || L.rows || []).concat(L.ciRows || [])).forEach((r: any) => { add(r.name); add(r.nameRaw); add(r.guestName); }); }); } catch (e) {}
  try { guestMem.forEach((g: any) => { add(g && g.name); add(g && g.nameRaw); }); } catch (e) {}
  return set;
}
const esc = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function maskText(t: any, toks?: Set<string>) {
  let s = String(t == null ? '' : t).replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]').replace(/\+?\d[\d\s().-]{6,}\d/g, '[number]');
  const set = toks || nameTokens(); if (set.size) { const re = new RegExp('(^|[^\\p{L}])(' + Array.from(set).sort((a, b) => b.length - a.length).slice(0, 400).map(esc).join('|') + ')(?=$|[^\\p{L}])', 'giu'); s = s.replace(re, '$1[name]'); }
  return s;
}

export function buildSnapshot() {
  const toks = nameTokens();
  const notes: any = {}; Object.keys(noteStore.rooms || {}).forEach((k) => { notes[k] = (noteStore.rooms[k] || []).map((x: any) => ({ t: x.t, text: maskText(x.text, toks).slice(0, 160), tags: x.tags || [] })); });
  const co = Array.from(new Set([...(chatData.cur && Array.isArray(chatData.cur.checkoutRooms) ? chatData.cur.checkoutRooms : []), ...remoteCo.rooms])).slice(0, 200);
  // Phase 7 safeguard 1: the whole snapshot passes the shared sanitizer as a
  // final boundary pass, so no guest name or direct guest identifier can
  // leave the device even if one of the builders above changes shape.
  return sanitizeForSync({ v: 1, ci: ciForSync(), bill: billForSync(), credit: creditForSync(), notes, co, lv: listsForSync(), rq: chatForSync(), dash: dashForSync(), en: enrollForSync(), rules: (teach.rules || []).map((r: any) => ({ id: r.id, text: maskText(r.text, toks).slice(0, 220), at: r.at })), reports: reportsForSync() });
}
const isEmpty = (s: any) => !s.ci.length && !s.bill.length && !(s.credit.rows || []).length && !Object.keys(s.notes).length && !s.co.length && !s.rules.length && !Object.keys(s.reports).length && !Object.keys(s.lv).length && !s.rq && !s.dash && !s.en.length;
const hash = (o: any) => { const t = JSON.stringify(o); let h = 5381; for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0; return h + ':' + t.length; };

let cfg: any = null, lastHash = '', suppress = 0, pushT: any = null, lastPullAt = 0, started = false, busy = false;
const fetchT = async (url: string, init?: any) => { const c = new AbortController(); const t = setTimeout(() => c.abort(), 15000); try { return await fetch(url, { ...init, signal: c.signal }); } finally { clearTimeout(t); } };
const base = () => cfg.url.replace(/\/$/, '') + '/s/' + keys.id;

export async function pushNow(force?: boolean) {
  if (localStorage.getItem('hub.demo') === '1') return 0;
  if (!cfg || !keys) return 0;
  const snap = buildSnapshot(); if (isEmpty(snap)) { status.sent = 'Nothing to send: this device has no check-in events, billing screens, credit report, room notes or taught rules yet. Nothing from OPERA has been read on this device yet.'; tick(); return 0; }
  const h = hash(snap); if (!force && h === lastHash) return 0;
  const r = await fetchT(base() + '/' + cfg.dev, { method: 'PUT', body: await seal(snap) });
  if (!r.ok) throw new Error('server ' + r.status);
  lastHash = h; status.lastPush = Date.now(); status.err = ''; status.sent = 'Sent: ' + snap.ci.length + ' check-ins, ' + snap.bill.length + ' billing, ' + (snap.credit.rows || []).length + ' credit rows, ' + Object.keys(snap.notes).length + ' rooms with notes, ' + snap.co.length + ' checkout rooms, ' + snap.rules.length + ' rules, ' + Object.values(snap.lv).map((x: any) => x.rows.length).reduce((a: number, b: number) => a + b, 0) + ' list rows (rooms and numbers only, no names), ' + ((snap.rq && snap.rq.requests.length) || 0) + ' chat requests, ' + snap.en.length + ' enrollments.'; tick(); return 1;
}
export async function pullNow() {
  if (localStorage.getItem('hub.demo') === '1') return 0;
  if (!cfg || !keys) return 0; lastPullAt = Date.now();
  const r = await fetchT(base()); if (!r.ok) throw new Error('server ' + r.status);
  const devs = ((await r.json()).devs || []).filter((d: string) => d !== cfg.dev); let n = 0;
  for (const d of devs) {
    const g = await fetchT(base() + '/' + d); if (g.status === 404) continue; if (!g.ok) throw new Error('server ' + g.status);
    let s: any; try { s = await open(await g.text()); } catch (e) { status.err = 'Could not read data from the other device. Check that the passphrase is the same on both.'; tick(); continue; }
    if (!s || s.v !== 1) continue;
    n += mergeListFacts(s.lv, s.rq, s.dash, s.en) + mergeCi(s.ci) + mergeBill(s.bill) + mergeCredit(s.credit) + mergeNotes(s.notes) + mergeRules(s.rules) + mergeReports(s.reports);
    if (Array.isArray(s.co) && s.co.length) { const before = remoteCo.rooms.join(','); remoteCo.rooms = s.co.slice(0, 200).map((x: any) => String(x).slice(0, 8)); remoteCo.at = Date.now(); if (before !== remoteCo.rooms.join(',')) { n++; window.dispatchEvent(new Event('hub-page')); } }
  }
  status.lastPull = Date.now(); status.other = devs.length ? 'Other device found.' : 'Other device not found yet (it appears within about a minute after it connects and has something to send).'; if (devs.length) { status.got = n; status.msg = n ? 'Received ' + n + ' update' + (n === 1 ? '' : 's') + ' from the other device.' : 'Nothing new from the other device.'; } else if (!status.msg.startsWith('Received')) status.msg = '';
  status.err = ''; if (n) suppress = Date.now() + 20000; tick(); return n;
}
const run = async (fn: any) => { if (busy) return; busy = true; try { await fn(); } catch (e) { status.err = /abort|Failed to fetch|NetworkError|Load failed/i.test(String(e)) ? 'No internet right now.' : 'Sync problem: ' + (e && e.message ? e.message : e); tick(); } busy = false; };
const schedulePush = () => { if (!cfg) return; clearTimeout(pushT); pushT = setTimeout(() => { if (Date.now() < suppress) return; run(() => pushNow()); }, 15000); };

async function start() {
  cfg = load(); status.on = !!cfg; if (!cfg) { tick(); return; }
  if (!cfg.dev) { cfg.dev = Array.from(crypto.getRandomValues(new Uint8Array(8))).map((x) => (x % 36).toString(36)).join(''); save(cfg); }
  keys = await derive(cfg.pass);
  if (!started) {
    started = true;
    const pull = () => { if (!cfg || document.visibilityState === 'hidden' || Date.now() - lastPullAt < 9000) return; run(pullNow); };
    const tickPull = () => { if (!cfg) return; if (Date.now() < fastUntil || Date.now() - lastPullAt >= 60000) pull(); };
    window.addEventListener('hub-page', schedulePush); window.addEventListener('hub-teach', schedulePush);
    document.addEventListener('visibilitychange', pull); window.addEventListener('focus', pull); setInterval(tickPull, 10000);
  }
  fastUntil = Date.now() + 120000; run(async () => { await pullNow(); await pushNow(); }); tick();
}
export async function connect(pass: string) { pass = String(pass || '').trim(); if (pass.length < 8) throw new Error('Use at least 8 characters.'); save({ url: DEFAULT_URL, pass, dev: '' }); lastHash = ''; await start(); }
export function disconnect() { save(null); cfg = null; keys = null; status.on = false; status.msg = ''; clearTimeout(pushT); tick(); }
export const syncNow = () => { fastUntil = Date.now() + 120000; return run(async () => { await pullNow(); await pushNow(true); }); };
if (typeof window !== 'undefined' && typeof crypto !== 'undefined' && crypto.subtle) { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => start()); else setTimeout(() => start(), 0); }

const ago = (t: number) => (t ? Math.max(0, Math.round((Date.now() - t) / 1000)) + 's ago' : 'not yet');
export function DeviceSync() {
  const [, b] = useState(0); const [pass, setPass] = useState(''); const [msg, setMsg] = useState('');
  useEffect(() => { const f = () => b((n) => n + 1); subs.add(f); const iv = setInterval(f, 5000); return () => { subs.delete(f); clearInterval(iv); }; }, []);
  return <section className="st-card"><h3>Sync with my other device</h3>
    <p className="st-m">Phone and desktop share room facts through a private mailbox: arrivals, departures and in-house rooms (room, balance, flags, room status, no names), chat requests (room and type only), enrollment times, check-in events, payment totals, credit limit flags, room notes from the chat, checkout rooms, taught rules and report status. Everything is encrypted on this device with your passphrase before it is sent, and the server keeps it for 24 hours at most, deleted when the other device reads it. Guest names, emails, phone numbers and card digits are never sent.</p>
    {!status.on ? <>
      <label htmlFor="sync2-pass">Passphrase (same on both devices, at least 8 characters)</label>
      <input id="sync2-pass" dir="ltr" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} />
      <div className="st-btns"><button onClick={() => { setMsg(''); connect(pass).catch((e) => setMsg(e.message)); }}>Connect</button></div>
      {msg && <p className="st-m">{msg}</p>}
    </> : <>
      <p className="st-m">Connected. The other device must use the same passphrase. Last checked: {ago(status.lastPull)}.</p>
      <p className="st-m">{status.sent || 'Nothing sent yet.'}</p><p className="st-m">{status.other} {status.msg}</p>
      {status.err && <p className="st-m">{status.err}</p>}
      <div className="st-btns"><button onClick={() => syncNow()}>Sync now</button><button onClick={() => disconnect()}>Disconnect</button></div>
      <p className="st-m">Data only arrives after the other device has sent it, so keep the Hub open on the desktop with the extension feeding it. Received data follows the same 3-day expiry and the Clear saved names button.</p>
    </>}
  </section>;
}
