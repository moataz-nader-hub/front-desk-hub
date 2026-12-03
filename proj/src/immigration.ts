// @ts-nocheck
// Reads the OPERA "Immigration Report" (one row per guest, with nationality) and matches it to Arrivals rows.
// Found by its shape: a Sex column, a Nationality column, mm/dd/yyyy arrival and departure dates, a room at the end.
const TITLES = new Set(['mr', 'mrs', 'ms', 'miss', 'mstr', 'dr', 'prof']);
export const isImmigrationText = (t) => /Immigration Report/i.test(t) && /Nationality/i.test(t) && /First Name/i.test(t);
const isoUs = (d) => `${d.slice(6, 10)}-${d.slice(0, 2)}-${d.slice(3, 5)}`;
export const tokens = (s) => String(s || '').toLowerCase().split(/[^a-z\u00c0-\u024f\u0600-\u06ff]+/).filter((w) => w.length > 1 && !TITLES.has(w));
const DATE_US = /\b(\d\d\/\d\d\/\d{4})\b/g;
export function parseImmigration(text) {
  const lines = String(text || '').replace(/\u00a0/g, ' ').split(/\r?\n/);
  const guests = []; let inBody = false; let pending = []; let last = null; let lastNo = 0; const skipped = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    if (/Page \d+ of \d+|Filter:/i.test(line)) { inBody = false; pending = []; last = null; continue; }
    if (/\bBirth\b/.test(line)) { inBody = true; continue; }
    if (!inBody) continue;
    const cells = line.trim().split(/\s{2,}/);
    let sexAt = cells.findIndex((c, i) => i > 0 && /^[MFU]$/.test(c));
    const dates = [...line.matchAll(DATE_US)].map((m) => m[1]);
    // Some rows have no sex printed: the nationality is then the cell just before the passport, relation or first date.
    let natAt = sexAt >= 1 ? sexAt + 1 : -1;
    if (sexAt < 0) { const an = cells.findIndex((c, i) => i > 2 && /^(X+\w*|Guest|\d\d\/\d\d\/\d{4}|[A-Z]{1,2}\d{4,})$/.test(c)); if (an > 2) { natAt = an - 1; sexAt = an - 1; } }
    if (/^\d{1,4}$/.test(cells[0]) && sexAt >= 1 && dates.length >= 2 && natAt > 1 && cells[natAt]) {
      // A blank nationality leaves the passport mask (XXXX..) in this cell: keep the guest, but with no nationality.
      const nat = /^(X{3,}\w*|[A-Z]{1,2}\d{4,})$/.test(cells[natAt]) ? '' : cells[natAt]; const arr = isoUs(dates[dates.length - 2]); const dep = isoUs(dates[dates.length - 1]);
      const roomM = line.trim().match(/\s(\d{3,4})$/);
      const g = { no: +cells[0], own: cells.slice(1, natAt === sexAt ? natAt : sexAt).join(' '), extra: pending.join(' '), nat, arr, dep, room: roomM ? roomM[1] : '' };
      pending = []; guests.push(g); last = g; lastNo = g.no; continue;
    }
    if (!/\d/.test(line) && cells.length <= 2) { const t = line.trim(); if (last) last.extra = `${last.extra} ${t}`.trim(); pending.push(t); continue; }
    skipped.push(line.trim());
  }
  guests.forEach((g) => { g.tok = new Set(tokens(`${g.own} ${g.extra}`)); g.ownTok = new Set(tokens(g.own)); });
  return { guests, skipped, lastNo, ok: guests.length === lastNo };
}
// Match Arrivals records to report guests: same room and arrival date first, then name words.
export function nationalityFor(rec, guests) {
  const at = tokens(rec.nameRaw || rec.name);
  const score = (g) => at.reduce((a, w) => a + (g.ownTok.has(w) ? 2 : g.tok.has(w) ? 1 : 0), 0);
  const need = Math.min(2, at.length) * 2 - (at.length > 1 ? 1 : 0);
  const pool = guests.filter((g) => g.arr === rec.arr);
  if (rec.room) {
    const room = pool.filter((g) => g.room === rec.room);
    if (room.length) {
      const sc = room.map((g) => [g, score(g)]).sort((a, b) => b[1] - a[1]);
      if (sc[0][1] > 0 && (!sc[1] || sc[1][1] < sc[0][1])) return { nat: sc[0][0].nat, how: 'room and name' };
      const nats = new Set(room.map((g) => g.nat)); if (nats.size === 1) return { nat: room[0].nat, how: 'room only' };
      return { amb: true };
    }
  }
  const sc = pool.map((g) => [g, score(g)]).filter((x) => x[1] >= need && need > 0).sort((a, b) => b[1] - a[1]);
  if (sc.length && (!sc[1] || sc[1][1] < sc[0][1] || sc[1][0].nat === sc[0][0].nat)) return { nat: sc[0][0].nat, how: 'name' };
  return null;
}
