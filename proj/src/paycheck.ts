// @ts-nocheck
// Payment check: OPERA in-house report (Rate Amount, Balance) against the user's own formula, and the Check In activity log.
// All numbers below are settings, change them here.
import { hotelFee } from './hotelfee';
export const PAY = {
  MULTIPLIER: 1.225,      // Rate Amount x this (his rule, e.g. taxes and service)
  get PER_NIGHT_FEE() { return hotelFee(); }, // added per night, set by hotel (Novotel 15, Mercure/Ibis 10)
  TOLERANCE: 1,           // paid within this much of expected still counts as enough (rounding)
  NIGHTS_BASIS: 'remaining', // 'remaining' = nights from the report date to departure, 'full' = arrival to departure as printed
  COMPANY_PREFIX: /^C-/i, // Company column prefix that marks company-billed rooms
};

const DT = '(\\d\\d)-(\\d\\d)-(\\d\\d)';
const toDate = (s) => { const m = String(s).match(new RegExp(DT)); return m ? new Date(Date.UTC(2000 + +m[3], +m[2] - 1, +m[1])) : null; };
const dayDiff = (a, b) => Math.round((toDate(b) - toDate(a)) / 86400000);
const num = (s) => parseFloat(String(s).replace(/,/g, ''));
const rk = (s) => String(s).replace(/^0+(?=\d)/, '');

export function reportDate(text) { const m = text.slice(0, 1500).match(new RegExp(DT)); return m ? m[0] : ''; }

// In-house rows with money: room, name, company, arrival, departure, pay method, rate, balance (negative = credit), authorization.
export function parsePayRows(text) {
  const rows = []; const lines = text.split('\n');
  const re = new RegExp(`^\\s*(\\d{3,4})\\s+(.*?)\\s*(${DT})\\s*(${DT})\\s*[A-Z]+\\s+(\\d+)\\s+(\\d+)\\s+([A-Z]{2,4})\\s+(\\S+)\\s+([\\d,.]+)\\s+(-\\s*)?([\\d,.]+)\\s+([\\d,.]+)\\s*$`);
  lines.forEach((l, i) => {
    const m = l.match(re); if (!m) return;
    const mid = m[2]; const co = mid.match(/\s{2,}([A-Z]-\s?.*)$/);
    rows.push({ room: rk(m[1]), name: (co ? mid.slice(0, co.index) : mid).trim(), company: co ? co[1].trim() : '', arr: m[3], dep: m[7], pay: m[13], rate: num(m[15]), bal: (m[16] ? -1 : 1) * num(m[17]), auth: num(m[18]) });
  });
  return rows;
}

export function evalPay(row, repDate, cfg = PAY) {
  const full = dayDiff(row.arr, row.dep); const past = Math.max(0, repDate ? dayDiff(row.arr, repDate) : 0);
  const rem = Math.max(0, full - past);
  const nights = cfg.NIGHTS_BASIS === 'full' ? full : rem;
  const perNight = row.rate * cfg.MULTIPLIER + cfg.PER_NIGHT_FEE;
  const expected = perNight * nights; const paid = Math.max(0, -row.bal);
  let status;
  if (paid >= expected - cfg.TOLERANCE && row.bal <= 0) status = 'Paid enough';
  else if (row.bal < 0) status = 'Paid, not enough';
  else status = 'Not paid';
  return { ...row, full, rem, nights, perNight, expected, paid, diff: paid - expected, status, companyBilled: cfg.COMPANY_PREFIX.test(row.company) };
}

// Check In log: "<Name> has checked in <state> room NNNN on dd-mm-yy" then "Confirmation No. N".
export const isActLog = (t) => /User Activity Log/i.test(t.slice(0, 1500)) && /CHECK IN/.test(t);
export function parseActLog(text) {
  const lines = text.split('\n'); const rows = [];
  lines.forEach((l, i) => {
    const m = l.match(new RegExp(`(\\d\\d:\\d\\d)\\s+${DT}\\s+CHECK IN\\s+(.*?)\\s+has checked in\\s+\\w+\\s+room\\s+(\\d{3,4})\\s+on\\s+${DT}`));
    if (!m) return;
    let conf = ''; for (let k = i + 1; k < Math.min(i + 4, lines.length) && !conf; k++) { const c = lines[k].match(/Confirmation No\.?\s*(\d+)/); if (c) conf = c[1]; if (/CHECK IN/.test(lines[k])) break; }
    rows.push({ time: m[1], date: `${m[2]}-${m[3]}-${m[4]}`, name: m[5], room: rk(m[6]), conf });
  });
  const tot = (text.match(/Page \d+ of (\d+)/) || [])[1];
  return { rows };
}

const nameKey = (n) => String(n).toLowerCase().replace(/\b(mr|mrs|ms|miss|dr)\b\.?/g, ' ').split(/[^a-z\u0600-\u06ff]+/).filter(Boolean).sort().join(' ');
export function payRowsFor(inh, log, cfg = PAY) {
  const rd = inh.repDate; const all = inh.rows.map((r) => evalPay(r, rd, cfg));
  const byRoom = new Map(all.map((r) => [r.room, r]));
  const logRows = log ? log.rows.map((g) => { const r = byRoom.get(g.room); if (r) return { ...r, log: g, dateDiffers: g.date !== r.arr };
    const k = nameKey(g.name); const alt = all.filter((x) => nameKey(x.name) === k);
    if (alt.length === 1) return { ...alt[0], log: g, movedFrom: g.room, dateDiffers: g.date !== alt[0].arr };
    return { log: g, missing: true, room: g.room, name: g.name }; }) : [];
  const logRooms = new Set(logRows.filter((x) => !x.missing).map((x) => x.room)); const logDates = new Set(log ? log.rows.map((g) => g.date) : []);
  const notInLog = log ? all.filter((r) => logDates.has(r.arr) && !logRooms.has(r.room)) : [];
  return { all, logRows, notInLog };
}

// Match Check In log entries to Arrivals records: confirmation number first, then room with the same arrival date, then guest name.
export function matchLog(recs, log) {
  const by = new Map(); const left = [...log.rows];
  const iso = (d) => `20${d.slice(6, 8)}-${d.slice(3, 5)}-${d.slice(0, 2)}`;
  const nk = (r) => nameKey(String(r.nameRaw || r.name || '').replace(/,/g, ' '));
  const pass = (how, find) => { for (let n = left.length - 1; n >= 0; n--) { const g = left[n]; const i = find(g); if (i >= 0 && !by.has(i)) { by.set(i, { g, how }); left.splice(n, 1); } } };
  pass('confirmation number', (g) => (g.conf ? recs.findIndex((r) => r.conf === g.conf) : -1));
  pass('room and date', (g) => recs.findIndex((r) => r.room && rk(r.room) === g.room && r.arr === iso(g.date)));
  pass('name', (g) => { const k = nameKey(g.name.replace(/,/g, ' ')); const c = recs.map((r, j) => [r, j]).filter(([r]) => nk(r) === k && r.arr === iso(g.date)); return c.length === 1 ? c[0][1] : -1; });
  return { by, unmatched: left };
}
