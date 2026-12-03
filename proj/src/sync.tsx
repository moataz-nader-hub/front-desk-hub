// @ts-nocheck
// Sync relay client. Pushes and pulls SANITIZED report days through a 24h
// mailbox (Cloudflare Worker). Guest names, emails and notes never leave the
// device: scrub() whitelists room facts only. Read deletes on the server.
import React, { useState, useEffect, useRef } from 'react';
import { Caption, FileButton } from '@instinct/files';
import { mergeDay, dayOf } from './store';

export const DEFAULT_SYNC_URL = 'https://shoghli-relay.shoghli-relay.workers.dev';
export const DEFAULT_SYNC_KEY = ''; // set in Settings, never commit
const KEY = 'shaghly.sync.v1';

// Fields allowed to leave the device. No name/nameRaw/title/key/notes/flags.
const SAFE = ['room', 'lastRoom', 'arr', 'dep', 'nts', 'roomType', 'rate', 'pay', 'adl', 'chl', 'status', 'mkt', 'src', 'company', 'block', 'conf', 'arrTime', 'depTime', 'type'];
const scrub = (r) => { const o = {}; SAFE.forEach((k) => { if (r[k] !== undefined && r[k] !== '' && r[k] !== null) o[k] = r[k]; }); return o; };

export const loadSync = () => { try { return { url: DEFAULT_SYNC_URL, key: DEFAULT_SYNC_KEY, ...(JSON.parse(localStorage.getItem(KEY)) || {}) }; } catch (e) { return { url: DEFAULT_SYNC_URL, key: DEFAULT_SYNC_KEY }; } };
export const saveSync = (s) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {} };

const req = async (cfg, path, method, body) => {
  const r = await fetch(cfg.url.replace(/\/$/, '') + path, { method, headers: { 'content-type': 'application/json', 'x-sync-key': cfg.key }, body });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('sync ' + r.status);
  return r.json();
};

// Jobs mailbox: applications between the assistant/jobs agent and the app+web.
// Only company, role, date, status and a city/link note ever leave the device.
// The relay enforces the same whitelist server-side before storing anything.
const JOBS_SAFE = ['company', 'role', 'date', 'status', 'note'];
export const scrubJob = (o) => { const r = {}; JOBS_SAFE.forEach((k) => { if (typeof o[k] === 'string' && o[k].trim()) r[k] = o[k].slice(0, 300); }); return r; };

export async function pushJobs(cfg, origin, jobs) {
  const list = (jobs || []).map(scrubJob).filter((j) => j.company);
  if (!list.length) return 0;
  await req(cfg, '/jobs/' + origin + '/' + Date.now(), 'PUT', JSON.stringify({ from: origin, jobs: list }));
  return list.length;
}

export async function pullJobs(cfg, origin) {
  const other = origin === 'app' ? 'web' : 'app';
  const l = await req(cfg, '/jobs', 'GET');
  const keys = (l && l.keys || []).filter((k) => k.startsWith('jobs/' + other + '/'));
  const out = [];
  for (const k of keys) {
    const p = await req(cfg, '/jobs/' + k.slice(5), 'GET');
    if (p && Array.isArray(p.jobs)) out.push(...p.jobs);
  }
  return out;
}

// Upsell mailbox: same delete-on-read pattern as jobs. Only uid, date, room,
// type and amount ever travel; the relay enforces the same whitelist server-side.
export const scrubUp = (u) => {
  const r = {};
  if (typeof u.uid === 'string' && u.uid.trim()) r.uid = u.uid.slice(0, 60);
  if (typeof u.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(u.date)) r.date = u.date;
  if (typeof u.room === 'string' && u.room.trim()) r.room = u.room.slice(0, 20);
  if (Number.isInteger(u.type) && u.type >= 0 && u.type <= 4) r.type = u.type;
  if (typeof u.amt === 'number' && isFinite(u.amt) && u.amt >= 0) r.amt = Math.round(u.amt * 100) / 100;
  return r.date && r.type !== undefined && r.amt !== undefined ? r : null;
};

export async function pushUps(cfg, origin, ups) {
  const list = (ups || []).map(scrubUp).filter(Boolean);
  if (!list.length) return 0;
  await req(cfg, '/upsell/' + origin + '/' + Date.now(), 'PUT', JSON.stringify({ from: origin, ups: list }));
  return list.length;
}

export async function pullUps(cfg, origin) {
  const other = origin === 'app' ? 'web' : 'app';
  const l = await req(cfg, '/upsell', 'GET');
  const keys = (l && l.keys || []).filter((k) => k.startsWith('upsell/' + other + '/'));
  const out = [];
  for (const k of keys) {
    const p = await req(cfg, '/upsell/' + k.slice(7), 'GET');
    if (p && Array.isArray(p.ups)) out.push(...p.ups);
  }
  return out;
}

// Notes mailbox: shift-notebook entries both ways. Only uid, date, room and
// the note text travel; the relay enforces the same whitelist server-side.
export const scrubNote = (n) => {
  const r = {};
  if (typeof n.uid === 'string' && n.uid.trim()) r.uid = n.uid.slice(0, 60);
  if (typeof n.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(n.date)) r.date = n.date;
  if (typeof n.room === 'string' && n.room.trim()) r.room = n.room.slice(0, 20);
  if (typeof n.text === 'string' && n.text.trim()) r.text = n.text.slice(0, 1200);
  return r.text && r.date ? r : null;
};

export async function pushNotes(cfg, origin, book) {
  const list = (book || []).map(scrubNote).filter(Boolean);
  if (!list.length) return 0;
  await req(cfg, '/notes/' + origin + '/' + Date.now(), 'PUT', JSON.stringify({ from: origin, notes: list }));
  return list.length;
}

export async function pullNotes(cfg, origin) {
  const other = origin === 'app' ? 'web' : 'app';
  const l = await req(cfg, '/notes', 'GET');
  const keys = (l && l.keys || []).filter((k) => k.startsWith('notes/' + other + '/'));
  const out = [];
  for (const k of keys) {
    const p = await req(cfg, '/notes/' + k.slice(6), 'GET');
    if (p && Array.isArray(p.notes)) out.push(...p.notes);
  }
  return out;
}

export async function pushAll(cfg, origin, st) {
  let n = 0;
  for (const t of ['A', 'D']) {
    const days = {};
    st[t].forEach((r) => { const d = dayOf(t, r); if (d) (days[d] = days[d] || []).push(scrub(r)); });
    for (const d of Object.keys(days)) {
      await req(cfg, '/day/' + origin + '/' + t + '/' + d, 'PUT', JSON.stringify({ type: t, day: d, from: origin, pushedAt: new Date().toISOString(), recs: days[d] }));
      n++;
    }
  }
  return n;
}

export async function pullAll(cfg, origin, st, applyStore) {
  const other = origin === 'app' ? 'web' : 'app';
  const l = await req(cfg, '/days', 'GET');
  const keys = (l && l.keys || []).filter((k) => k.startsWith(other + '/'));
  let got = 0; let cur = st; const days = [];
  for (const k of keys) {
    const p = await req(cfg, '/day/' + k, 'GET');
    if (!p || !Array.isArray(p.recs)) continue;
    const res = mergeDay(cur, p.type, p.recs);
    cur = res.store; got += p.recs.length; days.push(p.day);
  }
  if (got) applyStore(cur);
  return { got, days };
}

export function SyncPanel({ origin, st, applyStore, cfg, setCfg }) {
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const ready = cfg.url && cfg.key && !cfg.url.includes('PLACEHOLDER');
  const stRef = useRef(st); useEffect(() => { stRef.current = st; });
  const suppress = useRef(0); const lastPull = useRef(0);

  // Automatic sync: pull on open/resume (quiet, min 15s apart); push shortly
  // after every local save. Pull merges are suppressed so they never echo back
  // as a push. Buttons below stay as a manual fallback.
  useEffect(() => {
    if (!ready) return;
    const silentPull = async () => {
      const now = Date.now(); if (now - lastPull.current < 15000) return; lastPull.current = now;
      try {
        const r = await pullAll(cfg, origin, stRef.current, applyStore);
        if (r.got) { suppress.current = Date.now() + 4000; setMsg(`Pulled ${r.got} booking(s) automatically (${[...new Set(r.days)].join(', ')}). Deleted from the server.`); }
      } catch (e) {}
    };
    silentPull();
    const onVis = () => { if (document.visibilityState === 'visible') silentPull(); };
    const onFocus = () => silentPull();
    const iv = setInterval(() => { if (document.visibilityState === 'visible') silentPull(); }, 60000);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onFocus);
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('focus', onFocus); };
  }, [ready]);

  useEffect(() => {
    if (!ready) return;
    let t = null;
    const onSave = () => {
      clearTimeout(t);
      t = setTimeout(async () => {
        if (Date.now() < suppress.current) return;
        try { const n = await pushAll(cfg, origin, stRef.current); if (n) setMsg(`Sent ${n} day(s) automatically.`); } catch (e) {}
      }, 2500);
    };
    window.addEventListener('shaghly-saved', onSave);
    return () => { window.removeEventListener('shaghly-saved', onSave); clearTimeout(t); };
  }, [ready]);

  const run = async (fn, okText) => {
    setBusy(true); setMsg('');
    try { const r = await fn(); setMsg(typeof okText === 'function' ? okText(r) : okText); }
    catch (e) { setMsg(/Failed to fetch|NetworkError|Load failed/i.test(String(e)) ? 'No internet right now. Try again.' : 'Something went wrong: ' + (e && e.message ? e.message : e)); }
    setBusy(false);
  };
  return <div className="hub-card">
    <div className="hub-card-top"><span className="hub-card-name">Sync</span></div>
    <Caption>Sync runs by itself: anything you save here is sent to the other side, and opening the app or page pulls what is new, then checks again every minute while it is open. The buttons are only a backup. It works like a mailbox: what is uploaded reaches the other side and is deleted from the server right away (or after 24 hours on its own). No names, no emails, no notes: rooms, dates, prices, payment and confirmation numbers only. The upsell log syncs the same way from the notebook tab: room, type, amount and date only.</Caption>
    {!ready && <>
      <input aria-label="Sync server" placeholder="Sync server address" value={cfg.url} onChange={(e) => setCfg({ ...cfg, url: e.target.value.trim() })} style={{ minHeight: 44, width: '100%' }} dir="ltr" />
      <input aria-label="Sync key" placeholder="Sync key" value={cfg.key} onChange={(e) => setCfg({ ...cfg, key: e.target.value.trim() })} style={{ minHeight: 44, width: '100%' }} dir="ltr" />
    </>}
    <div className="hub-actions">
      <FileButton variant="primary" compact disabled={busy || !ready} onClick={() => run(() => pushAll(cfg, origin, st), (n) => n ? `Sent ${n} day(s). They are deleted from the server once read.` : 'No saved reports to send.')}>Push saved</FileButton>
      <FileButton variant="secondary" compact disabled={busy || !ready} onClick={() => run(() => pullAll(cfg, origin, st, applyStore), (r) => r.got ? `Pulled ${r.got} booking(s) (${[...new Set(r.days)].join(', ')}). Deleted from the server.` : 'Nothing new on the server.')}>Pull new</FileButton>
    </div>
    {msg && <Caption>{msg}</Caption>}
  </div>;
}
