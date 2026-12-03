// @ts-nocheck
// On-device store for the Arrivals and Departures reports, web edition.
// Guest names, notes and emails are never saved. Persistence goes through
// useLocalState (device-local, per signed-in viewer and File): 3 chunk keys
// plus one meta key, each value well under 16 KiB. The newest Arrivals day is
// packed first, then the newest Departures day, then older days; whatever does
// not fit is dropped from storage (never from the on-screen data) and the
// meta flags it as truncated, so the panel can say so.
import React, { useEffect, useRef, useState } from 'react';
import { useLocalState } from '@instinct/files';

export const hashKey = (s) => { if (!s) return ''; let h1 = 0x811c9dc5, h2 = 0x1b873593; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619) >>> 0; h2 = Math.imul(h2 + c, 2246822519) >>> 0; } return h1.toString(36) + h2.toString(36); };
export const todayIso = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const rk = (s) => String(s || '').replace(/^0+(?=\d)/, '');
export const dayOf = (t, r) => (t === 'A' ? r.arr : r.dep) || '';
export const recKey = (t, r) => (t === 'A' && r.conf) ? 'c' + r.conf : t + '|' + rk(r.room || r.lastRoom) + '|' + r.arr + '|' + r.dep + (t === 'A' && !(r.room || r.lastRoom) ? '|' + hashKey(r.key || r.nameRaw) : '');
export const sanitize = (r) => { const o = { ...r }; delete o.nameDone; delete o.inNotes; o.notes = []; o.key = hashKey(r.key || r.nameRaw || ''); o.name = 'Guest'; o.nameRaw = 'Guest'; o.title = ''; o.flags = (r.flags || []).filter((f) => f !== 'Name format'); return o; };
export const hashed = (r) => ({ ...r, key: hashKey(r.key || r.nameRaw || '') });
const FIELDS = ['room', 'arr', 'dep', 'roomType', 'rate', 'pay', 'adl', 'chl', 'status', 'depTime', 'arrTime', 'nts', 'mkt', 'src', 'company', 'block'];
const lab = (r) => (rk(r.room || r.lastRoom) || 'no room') + (r.conf ? ' (' + r.conf.slice(-4) + ')' : '');
export function emptyStore() { return { A: [], D: [], activeA: '', activeD: '', saved: {} }; }
export function mergeDay(store, t, fresh) {
  const diffs = []; let list = store[t].slice(); const days = {};
  fresh.forEach((r) => { const d = dayOf(t, r); if (d) (days[d] = days[d] || []).push(r); });
  let active = ''; let best = 0; const keep = new Set();
  Object.keys(days).sort().forEach((d) => {
    keep.add(d); const nf = days[d]; if (nf.length >= best) { best = nf.length; active = d; }
    const old = list.filter((r) => dayOf(t, r) === d); const oldBy = new Map(old.map((r) => [recKey(t, r), r])); const newBy = new Map(nf.map((r) => [recKey(t, r), r]));
    const added = [], removed = [], changed = [];
    newBy.forEach((r, k) => { const o = oldBy.get(k); if (!o) added.push(lab(r)); else { const f = FIELDS.filter((x) => String(o[x] ?? '') !== String(r[x] ?? '')); if (f.length) changed.push({ label: lab(r), fields: f }); } });
    oldBy.forEach((r, k) => { if (!newBy.has(k)) removed.push(lab(r)); });
    list = list.filter((r) => dayOf(t, r) !== d).concat(nf.map(sanitize));
    diffs.push({ type: t, day: d, first: old.length === 0, added, removed, changed, total: nf.length });
  });
  const cut = new Date(); cut.setDate(cut.getDate() - 3); const cutIso = cut.getFullYear() + '-' + String(cut.getMonth() + 1).padStart(2, '0') + '-' + String(cut.getDate()).padStart(2, '0');
  const before = list.length; list = list.filter((r) => keep.has(dayOf(t, r)) || dayOf(t, r) >= cutIso);
  const ns = { ...store, [t]: list, ['active' + t]: active || store['active' + t], saved: { ...store.saved, [t]: new Date().toISOString() } };
  return { store: ns, diffs, pruned: before - list.length };
}
export const daysOf = (store, t) => Array.from(new Set(store[t].map((r) => dayOf(t, r)).filter(Boolean))).sort();

const CH = 14500; // bytes per chunk value, under the 16 KiB limit
const byteLen = (s) => new TextEncoder().encode(s).length;
const sortRecs = (ns, t) => { const order = daysOf(ns, t).sort().reverse(); const rank = new Map(order.map((d, i) => [d, i])); return ns[t].slice().sort((x, y) => (rank.get(dayOf(t, x)) ?? 99) - (rank.get(dayOf(t, y)) ?? 99)); };
const slim = (r) => { const o = { ...r }; if (Array.isArray(o.notes)) o.notes = o.notes.slice(0, 3).map((x) => String(x).slice(0, 90)); delete o.extra; delete o.inNotes; return o; };
const pack = (ns, small) => {
  const seq = [...sortRecs(ns, 'A'), ...sortRecs(ns, 'D')].map((r) => (small ? slim(r) : r));
  const chunks = [[], [], []]; const sz = [2, 2, 2]; let ci = 0; let kept = 0;
  for (const r of seq) { const j = JSON.stringify(r); const b = byteLen(j) + 1; while (ci < 3 && sz[ci] + b > CH) ci++; if (ci >= 3) break; chunks[ci].push(j); sz[ci] += b; kept++; }
  const meta = JSON.stringify({ activeA: ns.activeA, activeD: ns.activeD, saved: ns.saved, aCount: Math.min(ns.A.length, kept), truncated: kept < seq.length });
  const out = { meta, chunks: chunks.map((c) => '[' + c.join(',') + ']') };
  return kept < seq.length && !small ? pack(ns, true) : out;
};

export function useHubStore() {
  const [meta, setMeta, mS] = useLocalState('shg.hub.meta', '');
  const [c0, setC0, s0] = useLocalState('shg.hub.c0', '');
  const [c1, setC1, s1] = useLocalState('shg.hub.c1', '');
  const [c2, setC2, s2] = useLocalState('shg.hub.c2', '');
  const [st, setSt] = useState(emptyStore);
  const [truncated, setTruncated] = useState(false);
  const stRef = useRef(st);
  const hyd = useRef(false); const dirty = useRef(false);
  const ready = mS.ready && s0.ready && s1.ready && s2.ready;
  useEffect(() => {
    if (!ready || hyd.current) return; hyd.current = true;
    if (dirty.current) { writeAll(stRef.current); return; }
    try {
      const m = meta ? JSON.parse(meta) : {};
      const flat = []; [c0, c1, c2].forEach((v) => { if (v) JSON.parse(v).forEach((r) => flat.push(r)); });
      const n = m.aCount || 0;
      const ns = { ...emptyStore(), A: flat.slice(0, n), D: flat.slice(n), activeA: m.activeA || '', activeD: m.activeD || '', saved: m.saved || {} };
      setTruncated(!!m.truncated); stRef.current = ns; setSt(ns);
    } catch (e) {}
  }, [ready]);
  const writeAll = (ns) => {
    try { const p = pack(ns); setMeta(p.meta); setC0(p.chunks[0]); setC1(p.chunks[1]); setC2(p.chunks[2]); setTruncated(p.meta ? JSON.parse(p.meta).truncated : false); } catch (e) {}
  };
  const persist = (ns) => { stRef.current = ns; setSt(ns); dirty.current = true; if (ready) writeAll(ns); try { window.dispatchEvent(new Event('shaghly-saved')); } catch (e) {} };
  const clearAll = () => { const e = emptyStore(); stRef.current = e; setSt(e); setDiffsSafe(); setTruncated(false); dirty.current = true; if (ready) { try { setMeta(''); setC0(''); setC1(''); setC2(''); } catch (err) {} } return e; };
  const setDiffsSafe = () => {};
  const storeMsg = [...new Set([mS, s0, s1, s2].map((s) => s.message).filter(Boolean))].join(' ');
  return { st, setSt, stRef, persist, clearAll, storeMsg, storeReady: ready, truncated };
}
