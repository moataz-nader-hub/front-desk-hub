// @ts-nocheck
// Maps OPERA reservation-list rows (from the OPERA button) into the same records the pasted PDF reports produce.
// Rows hold real guest names. They stay in memory only. The existing store removes names before anything is saved.
import { splitName, nameKey, kindOf, clean } from './parse';

const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const p2 = (n) => String(n).padStart(2, '0');
export function normDate(s) {
  if (!s) return '';
  s = String(s).trim();
  let m;
  if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return m[1] + '-' + m[2] + '-' + m[3];
  if ((m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})/))) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return y + '-' + p2(m[2]) + '-' + p2(m[1]); }
  if ((m = s.match(/^(\d{1,2})[-\s ]([A-Za-z]{3})[a-z]*[-\s ,]+(\d{2,4})/)) && MON[m[2].toLowerCase()]) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return y + '-' + p2(MON[m[2].toLowerCase()]) + '-' + p2(m[1]); }
  return '';
}
const str = (v, n = 80) => (typeof v === 'string' ? v.slice(0, n) : typeof v === 'number' ? String(v) : '');
const num = (v) => { const n = Number(v); return isFinite(n) ? n : 0; };

export function rowToRec(r, type, todayGuess) {
  const today = normDate(todayGuess);
  let arr = normDate(r.arrival), dep = normDate(r.departure);
  if (type === 'A' && !arr) arr = today;
  if (type === 'D' && !dep) dep = today;
  const nameRaw = str(r.name, 80);
  const n = splitName(nameRaw);
  const co = str(r.company, 80);
  const rec = {
    type, room: str(r.room, 8), lastRoom: '', nameRaw, company: clean(co), arr, dep,
    roomType: '', adl: num(r.adults), chl: num(r.children), rms: 1,
    nts: r.nights !== undefined && r.nights !== '' ? num(r.nights) : null, mkt: '', src: str(r.source, 20),
    status: str(r.resType || r.roomStatus, 20), rate: str(r.rateCode || r.rate, 20), block: '',
    depTime: /^\d\d:\d\d$/.test(str(r.etd, 8)) ? str(r.etd, 8) : '', pay: '', conf: str(r.conf, 20).replace(/\D/g, ''), arrTime: '',
  };
  rec.name = n.display; rec.title = n.title; rec.key = nameKey(nameRaw); rec.kind = kindOf(co);
  rec.flags = [];
  if (!rec.arr || !rec.dep) rec.flags.push('Dates missing');
  if (!/,/.test(nameRaw)) rec.flags.push('Name format');
  if (type === 'A' && !rec.conf) rec.flags.push('No confirmation no.');
  return rec;
}
export const rowsToRecs = (rows, type, todayGuess) => rows.slice(0, 600).map((r) => rowToRec(r, type, todayGuess)).filter((r) => r.nameRaw || r.room);
