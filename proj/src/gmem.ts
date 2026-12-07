// @ts-nocheck
// Guest Memory (Momo, 2026-12-07 — HotelOps gap programme, Batch 1).
//
// What it is: when Momo corrects a guest's nationality, origin of travel,
// email or purpose of stay in the Guest sheet, or when a reservation he
// opened carries those fields, the Hub remembers them under the guest's
// name ON THIS DEVICE and pre-fills the empty fields next time that guest
// appears (marked "memory" in the sheet). His own edits always win and
// refresh the memory.
//
// PRIVACY — Phase 7, non-negotiable: this store is ON-DEVICE ONLY.
// The key 'hub.gmem.v1' is deliberately NOT under the 'hub.state.' prefix
// (the cloud sync in fb.ts only ever enumerates 'hub.state.*' keys), and
// no sync, relay or AI payload builder reads it. Names in here never
// leave the device. Do not import this module from fb.ts, sync.tsx,
// sync2.tsx, sanitize.ts or any relay/AI code path.
export const GMEM_KEY = 'hub.gmem.v1';

export type GMemEntry = { name: string; nat: string; origin: string; email: string; purpose: string; seen: number; last: number };

const cap = (v: any, n = 120) => String(v == null ? '' : v).slice(0, n).trim();
// Same normalisation rule as the Guest sheet's name matching: titles
// ignored, punctuation ignored, words compared as a set.
export const gmemNorm = (name: any) => String(name || '').toLowerCase().replace(/[^a-z\u00c0-\u024f\u0600-\u06ff0-9]+/g, ' ').split(' ').filter((w) => w.length > 1 && !/^(mr|mrs|ms|miss|dr)$/.test(w)).join(' ');
const toks = (name: any) => new Set(gmemNorm(name).split(' ').filter(Boolean));
const toksMatch = (a: string, b: string) => { const x = toks(a), y = toks(b); if (!x.size || !y.size) return false; const sub = (p: Set<string>, q: Set<string>) => [...p].every((w) => q.has(w)); return sub(x, y) || sub(y, x); };

export function gmemLoad(): { [k: string]: GMemEntry } {
  try { const o = JSON.parse(localStorage.getItem(GMEM_KEY) || 'null'); if (o && typeof o === 'object') return o; } catch (e) {}
  return {};
}
function gmemSave(map: { [k: string]: GMemEntry }) {
  try {
    const ks = Object.keys(map);
    if (ks.length > 400) { ks.sort((a, b) => (map[a].last || 0) - (map[b].last || 0)); ks.slice(0, ks.length - 400).forEach((k) => delete map[k]); }
    localStorage.setItem(GMEM_KEY, JSON.stringify(map));
  } catch (e) {}
}
// Remember fields for a guest. Only non-empty values are stored, and a
// non-empty new value replaces the old one (his latest correction wins).
export function gmemRemember(name: any, fields: { nat?: string; origin?: string; email?: string; purpose?: string }) {
  const nm = cap(name, 120); if (!nm || !fields) return;
  const key = gmemNorm(nm); if (!key) return;
  const map = gmemLoad();
  // The same guest appears in two word orders — the lists print
  // "Surname, First", the reservation page prints "First Surname".
  // Update the existing entry when the name tokens match (the rule
  // gmemFor reads with), instead of starting a shadow entry under the
  // other order: a correction typed on one spelling must replace the
  // value the other spelling reads back. (Hub 3.1.2.)
  let exKey = key;
  let ex = map[key];
  if (!ex) { for (const k of Object.keys(map)) { if (toksMatch(map[k].name, nm)) { ex = map[k]; exKey = k; break; } } }
  ex = ex || { name: nm, nat: '', origin: '', email: '', purpose: '', seen: 0, last: 0 };
  ex.name = nm;
  (['nat', 'origin', 'email', 'purpose'] as const).forEach((k) => { const v = cap(fields[k]); if (v) ex[k] = v; });
  ex.seen = (ex.seen || 0) + 1; ex.last = Date.now();
  map[exKey] = ex; gmemSave(map);
}
// The remembered profile for a name: exact normalised match first, then
// the token-subset rule the sheet already uses for profile captures.
export function gmemFor(name: any): GMemEntry | null {
  if (!name) return null;
  const map = gmemLoad(); const key = gmemNorm(name);
  if (key && map[key]) return map[key];
  for (const k of Object.keys(map)) { if (toksMatch(map[k].name, String(name))) return map[k]; }
  return null;
}
export function gmemAll(): GMemEntry[] { const map = gmemLoad(); return Object.keys(map).map((k) => map[k]).sort((a, b) => (b.last || 0) - (a.last || 0)); }
export function gmemRemove(name: any) { const map = gmemLoad(); const key = gmemNorm(name); if (key && map[key]) { delete map[key]; gmemSave(map); return; } for (const k of Object.keys(map)) { if (toksMatch(map[k].name, String(name))) { delete map[k]; gmemSave(map); return; } } }
export function gmemClear() { try { localStorage.removeItem(GMEM_KEY); } catch (e) {} }
