// Shift control center store. Plain localStorage, this device only, never synced.
// The "who is on this shift" label is free text and never leaves the device.
const K = 'hub.shiftcc.v1';
export type ShiftCC = {
  cur: { start: number; end: number | null } | null;
  label: string;
  checksS: number[];
  checksE: number[];
  log: { start: number; end: number; label: string; notesOpen: number; carried: string[] }[];
};
const empty = (): ShiftCC => ({ cur: null, label: '', checksS: [], checksE: [], log: [] });
export function ccLoad(): ShiftCC { try { const o = JSON.parse(localStorage.getItem(K) || 'null'); if (o && typeof o === 'object') return { ...empty(), ...o }; } catch (e) {} return empty(); }
export function ccSave(s: ShiftCC) { try { localStorage.setItem(K, JSON.stringify({ ...s, log: (s.log || []).slice(-10) })); } catch (e) {} try { window.dispatchEvent(new Event('hub-shiftcc')); } catch (e) {} }
export function ccStart(label?: string) { const s = ccLoad(); if (s.cur && !s.cur.end) return s; s.cur = { start: Date.now(), end: null }; if (label) s.label = String(label).slice(0, 40); s.checksS = []; s.checksE = []; ccSave(s); return s; }
export function ccEnd(notesOpen: number, carried: string[]) { const s = ccLoad(); if (!s.cur || s.cur.end) return s; s.cur.end = Date.now(); s.log = [...s.log, { start: s.cur.start, end: s.cur.end, label: s.label, notesOpen, carried: (carried || []).slice(0, 20) }]; ccSave(s); return s; }
