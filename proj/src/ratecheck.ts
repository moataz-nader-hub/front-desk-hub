// @ts-nocheck
// Rate check: OPERA "Guests In House Rate Check" report. Reads every room line with its comments, flags rate variance,
// card payment notes, special requests and missing emails, and matches rows to the user's own check-in log.
const DT = '(\\d\\d)-(\\d\\d)-(\\d\\d)';
const AMT = '(-\\s*)?([\\d,]+\\.\\d\\d)';
const ROW = new RegExp(`^\\s*(\\d{3,4})\\s+(.+?)\\s+(\\d+)\\s+(\\d+)\\s+(\\d+)\\s+(?:(\\S+)\\s+)??([A-Z0-9][A-Z0-9_-]*)\\s+([\\d,]+\\.\\d\\d)\\s+([\\d,]+\\.\\d\\d)\\s+${AMT}\\s+${DT}\\s+${DT}\\s+(\\S+)\\s+(\\S+)\\s+(\\S+)\\s*$`);
const num = (s) => parseFloat(String(s).replace(/,/g, ''));
const rk = (s) => String(s).replace(/^0+(?=\d)/, '');
const iso = (d) => `20${d.slice(6, 8)}-${d.slice(3, 5)}-${d.slice(0, 2)}`;
const dayDiff = (a, b) => Math.round((Date.UTC(+iso(b).slice(0, 4), +iso(b).slice(5, 7) - 1, +iso(b).slice(8)) - Date.UTC(+iso(a).slice(0, 4), +iso(a).slice(5, 7) - 1, +iso(a).slice(8))) / 86400000);

export const isRateCheckText = (t) => /Guests\s+In\s+House\s+Rate\s+Check/i.test(t.slice(0, 3000));

const BOILER = [
  /Non-ALL member guest with a non-eligible stay:?\s*Invite them to sign up to enjoy benefits from their next booking\.?/gi,
  /Push app download:[^.]*\.?/gi,
  /Premium Wi-Fi access guaranteed as an ALL member\.?/gi,
  /\*\*\s*Genius Booker\s*\*\*/gi, /\*\*\s*DO NOT CHARGE CREDIT CARD\s*\*\*/gi,
  /Collect payment from guests at your property\.?\s*For cancellation and no-show fees, please visit extranet\.?/gi,
  /You have received a virtual credit card for this reservation\.?\s*You may charge it as of [\d-]+\.?/gi,
  /(?:P:[^;]*;\s*)?(?:Additional Guest Name:[^;]*;\s*)?VCC Amount:.*?\(local time\)\.?(?:\s*\(EML:[^)]*\))*/gi,
  /Non-ALL member guest with eligible stay:[^.]*\./gi, /Remittance amount:\s*[\d,.]+\s*AED/gi, /-?\s*-?\s*POS\s*:\s*[\w.\-]+(?:\s+(?:Affiliate\s+)?Network)?/gi, /Reminder:\s*guest can use their digital drink voucher in the app\.?/gi,
  /Net amounts\s*-\s*discount already deducted\.?/gi,
  /Email missing in the booking details\.?\s*Add it to enrich the customer profile\.?/gi,
];
const TAGS = [
  ['Smoking room', /smoking room|smoker|\u0645\u062f\u062e\u0646|\u0646\u064a\u0646\u062e\u062f\u0645/i], ['Occasion', /birthday|anniversar|honeymoon|celebrat|decorat|\u0639\u064a\u062f \u0645\u064a\u0644\u0627\u062f|f[\u00ea\u0065]te|mariage|surprise/i],
  ['High floor', /high\s*floor/i], ['Low floor', /low\s*floor/i], ['Away from lift', /elevator|lift/i], ['Bed type', /large\s*bed|twin|king|double bed|extra bed|crib|cot/i],
  ['Early or late', /early check|late check|early arrival|late arrival|late departure|early departure/i], ['Quiet', /quiet/i], ['Non-smoking', /non\s*-?\s*smok/i], ['Connecting', /connecting|adjoining|next to/i],
];
const clean = (s) => s.normalize('NFKC').replace(/[\u200e\u200f\u202a-\u202e]/g, '').replace(/\s+/g, ' ').replace(/^[\s.\-,;]+|[\s\-,;]+$/g, '').trim();

export function parseRateCheck(text) {
  const rows = []; let cur = null; let kind = '';
  for (const raw of text.split('\n')) {
    const m = raw.match(ROW);
    if (m) {
      cur = { room: rk(m[1]), name: m[2].trim(), pax: +m[3], block: m[6] || '', code: m[7], codeAmt: num(m[8]), rateAmt: num(m[9]), variance: (m[10] ? -1 : 1) * num(m[11]), arr: `${m[12]}-${m[13]}-${m[14]}`, dep: `${m[15]}-${m[16]}-${m[17]}`, roomType: m[18], rtc: m[19], status: m[20], res: '', prof: '' };
      cur.nights = Math.max(1, dayDiff(cur.arr, cur.dep)); rows.push(cur); kind = ''; continue;
    }
    if (/^\s*Filter\s+Date/.test(raw) || /Guests\s+In\s+House\s+Rate\s+Check/i.test(raw)) { cur = null; continue; }
    if (!cur) continue;
    const l = raw.trim(); if (!l) continue;
    if (/^Res\.?\s*Comments/i.test(l)) { kind = 'res'; cur.res += ' ' + l.replace(/^Res\.?\s*Comments\s*/i, ''); continue; }
    if (/^Profile\s*Notes/i.test(l)) { kind = 'prof'; cur.prof += ' ' + l.replace(/^Profile\s*Notes\s*/i, '').replace(/^Standard Note\s*/i, ''); continue; }
    if (/^Fixed\s*Charges/i.test(l) || /^Room\s+Name\s+Prs/i.test(l) || /^No\.\s/.test(l) || /^Type\s+Status/i.test(l) || /Page\s+\d+\s+of\s+\d+/i.test(l)) continue;
    if (kind === 'res') cur.res += ' ' + l; else if (kind === 'prof') cur.prof += ' ' + l;
  }
  const printedPages = (text.match(/Page\s+\d+\s+of\s+(\d+)/) || [])[1];
  const repDate = (text.slice(0, 1500).match(new RegExp(DT)) || [''])[0];
  for (const r of rows) {
    const c = clean(r.res); const p = clean(r.prof);
    r.vcc = /virtual credit card|\bVCC\b/i.test(c); r.dnc = /DO NOT CHARGE/i.test(c); r.noEmail = /Email missing/i.test(c);
    const asOf = c.match(/charge it as of (\d{4}-\d\d-\d\d)/i); const btw = c.match(/charge VCC between\s*(\d{4}-\d\d-\d\d)/i); const va = c.match(/VCC Amount:\s*AED\s*([\d,]+\.\d\d)/i);
    r.vccFrom = asOf ? asOf[1] : btw ? btw[1] : ''; r.vccAmt = va ? va[1] : '';
    let left = c; BOILER.forEach((re) => { left = left.replace(re, ' '); }); left = clean(left.replace(/\(EML:[^)]*\)/g, ''));
    r.request = left; r.note = p;
    const all = `${left} ${p}`; r.tags = TAGS.filter(([, re]) => re.test(all)).map(([t]) => t);
    r.cxl = /^CXL|CANC/i.test(r.status); r.out = /^CKOT|OUT/i.test(r.status);
    r.varianceOn = Math.abs(r.variance) >= 0.005;
  }
  return { rows, repDate, pages: printedPages ? +printedPages : 0 };
}

const nameKey = (n) => String(n).toLowerCase().replace(/\b(mr|mrs|ms|miss|dr)\b\.?/g, ' ').split(/[^a-z\u0600-\u06ff]+/).filter(Boolean).sort().join(' ');
// Match the report rows to the user's own check-ins (Excel check-in log or OPERA User Activity Log).
export function matchMine(rc, actLog, checkin) {
  const mine = []; // {date iso, room, name, nights?, src}
  if (actLog) actLog.rows.forEach((g) => mine.push({ iso: iso(g.date), room: g.room, name: g.name, conf: g.conf, src: 'activity log' }));
  if (checkin) checkin.rows.forEach((g) => { if (!g.sheetIso) return; const isoD = /^\d{4}-\d\d-\d\d$/.test(g.sheetIso) ? g.sheetIso : ''; if (!isoD || !g.room) return; mine.push({ iso: isoD, room: rk(g.room), name: g.name || '', conf: g.conf, nights: /^\d+$/.test(g.nights || '') ? +g.nights : 0, src: 'check-in log' }); });
  if (!mine.length) return null;
  const rep = rc.repDate ? iso(rc.repDate) : '';
  const used = new Set(); const hit = new Map(); const diffs = []; const missing = [];
  for (const g of mine) {
    let idx = rc.rows.findIndex((r, i) => !used.has(i) && r.room === g.room && iso(r.arr) === g.iso);
    let how = 'room';
    if (idx < 0 && g.name) { const k = nameKey(g.name.replace(/,/g, ' ')); const c = rc.rows.map((r, i) => [r, i]).filter(([r, i]) => !used.has(i) && iso(r.arr) === g.iso && nameKey(r.name.replace(/,/g, ' ')) === k); if (c.length === 1) { idx = c[0][1]; how = 'name'; } }
    if (idx >= 0) {
      used.add(idx); const r = rc.rows[idx]; hit.set(idx, g);
      if (how === 'name') diffs.push({ room: r.room, text: `Logged in room ${g.room}, but this guest is in room ${r.room} in the report.` });
      if (g.nights && g.nights !== r.nights) diffs.push({ room: r.room, text: `Check-in log says ${g.nights} night${g.nights === 1 ? '' : 's'}, report shows ${r.nights} (${r.arr} to ${r.dep}).` });
    } else {
      const stillIn = g.nights ? (rep && addDays(g.iso, g.nights) >= rep) : (rep && g.iso === rep);
      if (stillIn) missing.push({ room: g.room, name: g.name, date: g.iso, src: g.src });
    }
  }
  return { hit, diffs, missing, count: mine.length };
}
function addDays(isoD, n) { const d = new Date(isoD + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
