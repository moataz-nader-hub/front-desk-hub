// @ts-nocheck
// Cleans a COPY of the check-in log rows. Never touches the original file. Every change is logged, anything unsure is left as is and listed.
const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
function lev(a, b) {
  const m = a.length, n = b.length; if (Math.abs(m - n) > 2) return 3;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
  return prev[n];
}
export const similar = (a, b) => { const [s, l] = a.length <= b.length ? [a, b] : [b, a]; if (s.length >= 3 && l.startsWith(s)) return true; return s.length >= 5 && lev(a, b) <= 2; };
// Known spellings. Add a line to teach the cleaner another one: [pattern, clean name, fields it applies to].
export const ALIASES = [
  [/^booking(\.?\s?com)?(\s+vcc)?$/, 'Booking.com', ['source', 'heard']],
  [/^ag[io]*da(\.?\s?com)?$/, 'Agoda', ['source', 'heard']],
  [/^expedia(\.?\s?com)?$/, 'Expedia', ['source', 'heard']],
  [/^ctrip/, 'Ctrip', ['source', 'heard']],
  [/^make\s?my\s?trip(\.?\s?com)?$/, 'MakeMyTrip', ['source', 'heard']],
  [/^walk[\s-]?in$/, 'Walk-in', ['source']],
  [/^(ext|extension|exnsion|entension)$/, 'Extension', ['source']],
  [/^(web|website|webside|wabsite|waebsite)$/, 'Website', ['heard']],
];
const tidy = (s) => { const t = s.replace(/\s+/g, ' ').trim(); return t === t.toUpperCase() || t === t.toLowerCase() ? t.replace(/\b\w/g, (c) => c.toUpperCase()) : t; };
const FIELD_NAMES = { purpose: 'Purpose of Stay', nat: 'Nationality', source: 'Booking Source', heard: 'How you hear about us' };
export function cleanLog(rows, lists) {
  const log = []; const untouched = [];
  const out = rows.map((r) => ({ ...r }));
  const note = (r, f, from, to, rule) => log.push({ sheet: r.sheet, row: r.rowNo, field: FIELD_NAMES[f], from, to, rule });
  const skip = (r, f, why) => untouched.push({ sheet: r.sheet, row: r.rowNo, field: FIELD_NAMES[f], value: r[f], why });
  const listMap = (arr) => new Map((arr || []).map((x) => [norm(x), x]));
  const C = listMap(lists && lists.countries); const P = listMap(lists && lists.purposes);
  const snap = (v, map) => {
    const k = norm(v); if (map.has(k)) return [map.get(k), 'matches the Lists sheet'];
    if (k.length >= 5) { const c = [...map.entries()].filter(([mk]) => lev(k, mk) <= 1); if (c.length === 1) return [c[0][1], 'one letter from a Lists entry']; }
    return null;
  };
  out.forEach((r) => {
    for (const f of ['purpose', 'nat']) {
      const v = r[f]; if (!v) continue;
      if (/@/.test(v) || /^\d+$/.test(v)) { skip(r, f, 'looks like data from another column'); continue; }
      const map = f === 'nat' ? C : P; if (!map.size) { skip(r, f, 'no Lists sheet to check against'); continue; }
      const s = snap(v, map);
      if (!s) { skip(r, f, 'not in the Lists sheet'); continue; }
      if (s[0] !== v) { note(r, f, v, s[0], s[1]); r[f] = s[0]; }
    }
  });
  for (const f of ['source', 'heard']) {
    // 1 known spellings
    out.forEach((r) => { const v = r[f]; if (!v) return; const k = norm(v); const a = ALIASES.find(([re, , fs]) => fs.includes(f) && re.test(k)); if (a && a[1] !== v) { note(r, f, v, a[1], 'known spelling'); r[f] = a[1]; } });
    // 2 spellings that look the same: use the most common one
    const m = new Map(); out.forEach((r) => { const v = r[f]; if (!v || /@/.test(v)) return; const k = norm(v); const e = m.get(k) || { k, n: 0, raw: new Map() }; e.n++; e.raw.set(v, (e.raw.get(v) || 0) + 1); m.set(k, e); });
    const list = [...m.values()].sort((a, b) => b.n - a.n); const seen = new Set(); const canon = new Map();
    list.forEach((a) => { if (seen.has(a.k)) return; const grp = [a]; list.forEach((b) => { if (b !== a && !seen.has(b.k) && grp.some((g) => similar(g.k, b.k))) { grp.push(b); seen.add(b.k); } }); seen.add(a.k); const best = tidy([...a.raw.entries()].sort((x, y) => y[1] - x[1])[0][0]); grp.forEach((g) => canon.set(g.k, best)); });
    out.forEach((r) => { const v = r[f]; if (!v) return; if (/@/.test(v)) { if (f === 'heard') skip(r, f, 'looks like an email in the wrong column'); return; } const to = canon.get(norm(v)); if (to && to !== v) { note(r, f, v, to, 'same answer spelled differently, most common spelling used'); r[f] = to; } });
  }
  out.forEach((r) => { r.walkin = /walk/i.test(r.source); });
  // flagged rows are listed so nothing hides
  out.forEach((r) => (r.flags || []).forEach((x) => untouched.push({ sheet: r.sheet, row: r.rowNo, field: 'Row', value: '', why: x })));
  return { rows: out, log, untouched, changedRows: new Set(log.map((l) => l.sheet + '#' + l.row)).size };
}
const TITLES = new Set(['mr', 'mrs', 'ms', 'miss', 'mstr', 'dr', 'prof']);
export const guestKey = (n) => norm(n).replace(/[.,]/g, ' ').split(' ').filter((w) => w && !TITLES.has(w)).sort().join(' ');
export function repeatGuests(logs) {
  const m = new Map();
  logs.forEach((l) => l.rows.forEach((r) => { const k = guestKey(r.name); if (!k || k.split(' ').length < 2) return; const e = m.get(k) || { name: r.name, stays: [], rooms: [], pairs: [], nat: r.nat, email: r.email }; e.stays.push(r.sheet); e.pairs.push(r.sheet.slice(0,5) + (r.room ? ' (room ' + r.room + ')' : '')); if (r.room && !e.rooms.includes(r.room)) e.rooms.push(r.room); if (!e.email && r.email) e.email = r.email; if (!e.nat && r.nat) e.nat = r.nat; m.set(k, e); }));
  return [...m.values()].filter((e) => e.stays.length > 1).sort((a, b) => b.stays.length - a.stays.length || a.name.localeCompare(b.name));
}
