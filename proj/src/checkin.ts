// @ts-nocheck
// Reads the monthly check-in log workbook (one sheet per day). Flags odd rows. Never repairs or moves values.
const LABELS = { day: 'day', date: 'date', room: 'room', conf: 'confirmation no.', name: 'name', purpose: 'purpose of stay', nights: 'night of stay', nat: 'nationality', origin: 'origin of travel', email: 'email', source: 'booking source', heard: 'how you hear about us' };
const FIELDS = Object.keys(LABELS);
const DEFAULT_COLS = Object.fromEntries(FIELDS.map((f, i) => [f, i]));
const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const norm = (s) => String(s ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
const isD = (v) => v && typeof v === 'object' && v.d;
export const txt = (v) => (v == null ? '' : isD(v) ? `${v.d.slice(8, 10)}.${v.d.slice(5, 7)}.${v.d.slice(2, 4)}` : String(v).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim());
const NA = new Set(['n/a', 'na', 'none', '-', 'n.a', 'nil']);

function toIso(v) {
  if (isD(v)) return v.d;
  const m = String(v ?? '').trim().match(/^(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{2}|\d{4})$/);
  if (!m) return '';
  const y = m[3].length === 2 ? '20' + m[3] : m[3];
  return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

export function parseCheckins(sheets) {
  const lists = sheets.find((s) => /^lists$/i.test(s.name));
  const countries = new Map(); const purposes = new Map();
  if (lists) lists.rows.slice(1).forEach((r) => { const a = txt(r[0]); const b = txt(r[1]); if (a) countries.set(norm(a), a); if (b) purposes.set(norm(b), b); });
  const days = sheets.filter((s) => /^\d{2}\.\d{2}\.\d{4}$/.test(s.name.trim()));
  const rows = []; const perSheet = []; let headerRows = 0; let blank = 0;
  for (const sh of days) {
    const [dd, mm, yy] = sh.name.trim().split('.'); const sheetIso = `${yy}-${mm}-${dd}`;
    let cols = null; let hdrIdx = -1;
    sh.rows.forEach((r, i) => { if (hdrIdx < 0 && r.some((c) => norm(c) === 'confirmation no.') && r.some((c) => norm(c) === 'name')) { hdrIdx = i; const m = {}; r.forEach((c, j) => { const k = FIELDS.find((f) => LABELS[f] === norm(c)); if (k && m[k] === undefined) m[k] = j; }); cols = m; } });
    const usedDefault = !cols; if (!cols) cols = DEFAULT_COLS; else { const taken = new Set(Object.values(cols)); FIELDS.forEach((f) => { if (cols[f] === undefined && !taken.has(DEFAULT_COLS[f])) cols[f] = DEFAULT_COLS[f]; }); }
    let count = 0;
    sh.rows.forEach((r, i) => {
      if (i <= hdrIdx) return;
      const get = (f) => (cols[f] === undefined ? null : r[cols[f]]);
      const val = Object.fromEntries(FIELDS.map((f) => [f, txt(get(f))]));
      const hdrHits = FIELDS.filter((f) => val[f] && norm(val[f]) === LABELS[f]).length;
      const body = ['room', 'conf', 'name', 'purpose', 'nights', 'nat', 'origin', 'email', 'source', 'heard'].filter((f) => val[f] && norm(val[f]) !== LABELS[f]);
      if (!body.length) { if (hdrHits >= 2) headerRows++; else blank++; return; }
      const flags = [];
      if (hdrHits >= 1) flags.push('Header text inside a data row');
      const room = val.room; if (!room) flags.push('Room missing'); else if (!/^\d{3,4}$/.test(room)) flags.push(`Room is not a room number: ${room}`);
      if (!val.conf) flags.push('Confirmation no. missing'); else if (!/^\d{9}$/.test(val.conf)) flags.push(`Confirmation no. is not 9 digits: ${val.conf}`);
      if (!val.name) flags.push('Name missing'); else if (/@/.test(val.name)) flags.push('Name column holds an email');
      if (!val.purpose) flags.push('Purpose of Stay missing'); else if (purposes.size && !purposes.has(norm(val.purpose))) flags.push(`Purpose of Stay not in Lists: ${val.purpose}`);
      if (!val.nights) flags.push('Night of Stay missing'); else if (!/^\d+$/.test(val.nights) || +val.nights < 1) flags.push(`Night of Stay is not a whole number: ${val.nights}`);
      for (const [f, lab] of [['nat', 'Nationality'], ['origin', 'Origin of Travel']]) {
        if (!val[f]) flags.push(`${lab} missing`); else if (countries.size && !countries.has(norm(val[f]))) flags.push(`${lab} not in Lists: ${val[f]}`);
      }
      if (!val.email) flags.push('Email empty'); else if (!/@/.test(val.email) && !NA.has(norm(val.email))) flags.push(`Email column does not hold an email or N/A: ${val.email}`);
      if (!val.source) flags.push('Booking Source missing');
      if (!val.heard) flags.push('How you hear about us empty');
      const iso = toIso(get('date'));
      if (!iso) flags.push('Date missing or unreadable'); else if (iso !== sheetIso) flags.push(`Date ${txt(get('date'))} differs from the sheet name`);
      const dayName = val.day;
      if (dayName && iso && WEEK[new Date(iso + 'T00:00:00Z').getUTCDay()].toLowerCase() !== norm(dayName)) flags.push(`Day name ${dayName} does not match the date`);
      rows.push({ sheet: sh.name.trim(), sheetIso, rowNo: i + 1, ...val, dateText: txt(get('date')) || '', flags, walkin: /walk/i.test(val.source) });
      count++;
    });
    perSheet.push({ name: sh.name.trim(), iso: sheetIso, count, usedDefault });
  }
  const confCount = new Map(); rows.forEach((r) => { if (/^\d{9}$/.test(r.conf)) confCount.set(r.conf, (confCount.get(r.conf) || 0) + 1); });
  rows.forEach((r) => { const n = confCount.get(r.conf); if (n > 1) r.flags.push(`Confirmation no. appears ${n} times`); });
  return { rows, perSheet, headerRows, blank, hasLists: !!lists, lists: { countries: [...countries.values()], purposes: [...purposes.values()] }, sheetNames: sheets.map((s) => s.name) };
}

const group = (list, f) => { const m = new Map(); list.forEach((r) => { const raw = f(r); if (!raw) return; const k = norm(raw); const e = m.get(k) || { label: raw, n: 0 }; e.n++; m.set(k, e); }); return [...m.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)); };
export function summarize(rows, onlyClean) {
  const use = onlyClean ? rows.filter((r) => !r.flags.length) : rows;
  const byDay = new Map(); use.forEach((r) => { const e = byDay.get(r.sheet) || { sheet: r.sheet, iso: r.sheetIso, n: 0, w: 0 }; e.n++; if (r.walkin) e.w++; byDay.set(r.sheet, e); });
  const walk = use.filter((r) => r.walkin).length;
  const cap = (s) => s.replace(/\b\w/g, (c) => c.toUpperCase());
  return { total: use.length, walk, days: [...byDay.values()].sort((a, b) => a.iso.localeCompare(b.iso)), nats: group(use, (r) => r.nat && cap(norm(r.nat))), heard: group(use, (r) => r.heard), distinctNats: group(use, (r) => r.nat).length, heardCount: use.filter((r) => r.heard).length };
}
