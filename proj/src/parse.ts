// @ts-nocheck
// Parser for pasted OPERA Arrivals: Detailed and Departures reports. Runs only in the browser.
const DATE = '(\\d\\d-\\d\\d-\\d\\d)';
const CHROME = new RegExp([
  '^\\s*[^\\d\\s][^\\d]*\\s{2,}\\d\\d-\\d\\d-\\d\\d\\s*$', '^\\s*\\d{1,2}:\\d{2}\\s*$', '^\\s*(Arrivals: Detailed|Departures)\\s*$',
  '^\\s*Room\\s+(Name|No)', '^\\s*No\\.\\s', 'Travel Agent\\s*$', '^\\s*Group\\s*$', '^\\s*Source\\s*$',
  'Conf No\\.', '^\\s*Last\\s+(Block|Room)', 'Room #', '^\\s*Filter\\s',
  '^\\s*(Room Class|Market Code|From Arrival|Room Assignment|Sort Order|Departure Time|Profile Type|To Departure)',
  '^\\s*(Arrival|Departure) Date\\s+\\d\\d-', '^\\s*Departure\\s+\\d\\d-\\d\\d', '^\\s*(Arrival Date |Grand )?Total',
  '^\\s*Page \\d+ of', '^\\s*Code Date', '^\\s*Type Code', 'Res\\.\\s+Dep\\.', 'of Arrival',
].join('|'), 'i');
const MARK = /(?:^|\s)([A-Z])-\s?(?=\S)/;

export const iso = (d) => (d ? `20${d.slice(6, 8)}-${d.slice(3, 5)}-${d.slice(0, 2)}` : '');
export const show = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}` : '');
const nightsBetween = (a, b) => (a && b ? Math.round((Date.parse(b) - Date.parse(a)) / 864e5) : null);

function splitChunks(line) {
  const out = []; const re = /\S+(?: \S+)*/g; let m;
  while ((m = re.exec(line))) out.push({ text: m[0], col: m.index });
  return out;
}
function splitPrefix(prefix) {
  const mk = prefix.match(MARK);
  if (mk && mk.index !== undefined) {
    const at = mk.index + (mk[0].startsWith(' ') ? 1 : 0);
    return { name: prefix.slice(0, at).trim(), company: prefix.slice(at).trim(), compCol: at };
  }
  const parts = prefix.trim().split(/\s{2,}/);
  return { name: parts[0] || '', company: parts.slice(1).join(' '), compCol: parts.length > 1 ? prefix.indexOf(parts[1]) : -1 };
}
function joinName(acc, add) {
  if (!acc) return add;
  if (/^(r|s|rs|iss)\.?$/i.test(add) || /,$/.test(acc)) return acc + add;
  return `${acc} ${add}`;
}
export const TITLES = new Set(['mr', 'mrs', 'ms', 'miss', 'mstr', 'dr', 'prof']);
export function splitName(raw) {
  const p = raw.split(',').map((s) => s.trim()).filter(Boolean);
  let title = '';
  if (p.length && TITLES.has(p[p.length - 1].replace(/\./g, '').toLowerCase())) title = p.pop();
  const last = p[0] || ''; const first = p.slice(1).join(' ');
  return { display: `${first} ${last}`.trim() || raw, title };
}
export function nameKey(raw) {
  const toks = raw.toLowerCase().replace(/[.,]/g, ' ').split(/\s+/).filter((t) => t && !TITLES.has(t));
  return toks.sort().join(' ');
}
export const kindOf = (c) => (/^C-/.test(c) ? 'Company' : /^T-/.test(c) ? 'Travel agent' : /^G-/.test(c) ? 'Group' : c ? 'Other' : '');
export const clean = (c) => c.replace(/^[A-Z]-\s?/, '');

export function parseReport(text, type) {
  const lines = (text || '').replace(/\u00a0/g, ' ').replace(/\t/g, '    ').split(/\r?\n/);
  const recs = []; const skipped = []; const printed = {}; let cur = null; let compCol = -1; let reportDate = '';
  for (const l of lines) {
    const mk = l.match(new RegExp(`^\\s*(\\d{3,4})?\\s*.*?\\s{2,}([A-Z]-\\s?\\S).*${DATE}\\s+${DATE}`));
    if (mk) { const c = l.indexOf(mk[2], 4); if (c > 0 && (compCol < 0 || c < compCol)) compCol = c; }
  }
  const finish = () => { if (cur) { recs.push(cur); cur = null; } };
  const addCont = (line) => {
    const indent = line.length - line.trimStart().length;
    const chunks = indent >= 2 && compCol > 0
      ? [{ text: line.slice(0, compCol).trim(), col: indent }, { text: line.slice(compCol).trim(), col: compCol }].filter((c) => c.text)
      : splitChunks(line);
    for (const ch of chunks) {
      let toName;
      if (indent >= 2 && compCol > 0) toName = ch.col < compCol - 2;
      else toName = /,/.test(ch.text) || /^(r|s|rs)\.?$/i.test(ch.text) || (cur && !cur.company && /^[A-Z][a-z]/.test(ch.text) && !cur.nameDone);
      if (toName) cur.nameRaw = joinName(cur.nameRaw, ch.text);
      else cur.company = cur.company ? `${cur.company} ${ch.text}` : ch.text;
    }
  };
  for (const line of lines) {
    if (!line.trim()) continue;
    const d0 = line.match(/^\s*[^\d\s][^\d]*\s{2,}(\d\d-\d\d-\d\d)\s*$/);
    if (d0 && !reportDate) reportDate = iso(d0[1]);
    let t;
    if (type === 'A' && (t = line.match(/Grand Total\s+(\d+)\s+(\d+)\s+(\d+)/))) { printed.adl = +t[1]; printed.chl = +t[2]; printed.rms = +t[3]; continue; }
    if (type === 'D' && (t = line.match(/^\s*Total\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)/))) { printed.adl = +t[1]; printed.chl = +t[2]; printed.rms = +t[3]; printed.nts = +t[4]; continue; }
    if (type === 'D' && /Include Due Out/.test(line)) continue;
    if (CHROME.test(line)) { if (/^\s*(Filter|Page)/.test(line)) finish(); continue; }
    if (type === 'D') {
      const m = line.match(new RegExp(`^\\s*(\\d{3,4})\\s+(.*?)\\s+${DATE}\\s+${DATE}\\s+(\\d+)\\s+(\\d+)\\s+(\\d+)\\s+(\\d+)\\s*([A-Z]+)\\s*(.*)$`));
      if (m) {
        finish();
        const sp = splitPrefix(m[2]);
                let tokens = m[10].trim().split(/\s+/).filter(Boolean);
        let pay = ''; let depTime = '';
        if (tokens.length && /^[A-Z]{2}$/.test(tokens[tokens.length - 1])) pay = tokens.pop();
        const ti = tokens.findIndex((x) => /^\d\d:\d\d$/.test(x)); if (ti >= 0) depTime = tokens.splice(ti, 1)[0];
        const status = tokens.pop() || ''; const rate = tokens.pop() || ''; const block = tokens.pop() || '';
        cur = { type: 'D', room: m[1], lastRoom: '', nameRaw: sp.name, company: sp.company, arr: iso(m[3]), dep: iso(m[4]), adl: +m[5], chl: +m[6], rms: +m[7], nts: +m[8], roomType: m[9], rate, block, status, depTime, pay, mkt: '', src: '', conf: '', arrTime: '' };
        continue;
      }
    } else {
      const m = line.match(new RegExp(`^\\s*(\\d{4})?\\s*(.*?)\\s+${DATE}\\s+${DATE}\\s+([A-Z]+)\\s+(\\d+)\\s+(\\d+)\\s+(\\d+)\\s+(\\S+)\\s+(\\S+)\\s+(\\S+)(?:\\s+(\\S+))?(?:\\s+[A-Z]{3}\\s+([\\d.,]+))?\\s*$`));
      if (m) {
        finish();
        const sp = splitPrefix(m[2]);
                cur = { type: 'A', room: m[1] || '', lastRoom: '', nameRaw: sp.name, company: sp.company, arr: iso(m[3]), dep: iso(m[4]), roomType: m[5], adl: +m[6], chl: +m[7], rms: +m[8], mkt: m[9], src: m[10], status: m[11], nts: nightsBetween(iso(m[3]), iso(m[4])), rate: m[12] || '', rateAmt: m[13] ? m[13].replace(/,/g, '') : '', block: '', depTime: '', pay: '', conf: '', arrTime: '' };
        continue;
      }
      const c = cur && !cur.conf && line.match(/^\s*(\d{6,})\b(.*)$/);
      if (c) {
        cur.conf = c[1]; cur.nameDone = true;
        let rest = c[2];
        const tm = rest.match(/\b(\d\d:\d\d)\b/); if (tm) { cur.arrTime = tm[1]; rest = rest.replace(tm[0], ' '); }
        const lr = rest.match(/\b(\d{3,4})\s*$/); if (lr) { cur.lastRoom = lr[1]; rest = rest.replace(/\b\d{3,4}\s*$/, ''); }
        if (rest.trim()) cur.extra = rest.trim();
        continue;
      }
    }
    // Printed reservation comments (Reservation Notes: ...) run on for several lines. They are not name or company text.
    if (type === 'A' && cur && cur.inNotes) { cur.notes.push(line.trim()); continue; }
    if (type === 'A' && cur && cur.conf && /^\s*(?:\w+\s+)?Notes?:/i.test(line)) { cur.inNotes = true; cur.notes = [line.trim()]; continue; }
    if (cur) addCont(line); else skipped.push(line.trim());
  }
  finish();
  for (const r of recs) {
    const n = splitName(r.nameRaw); r.name = n.display; r.title = n.title; r.key = nameKey(r.nameRaw);
    r.kind = kindOf(r.company); r.company = clean(r.company);
    r.flags = [];
    if (!r.arr || !r.dep) r.flags.push('Dates missing');
    if (!/,/.test(r.nameRaw)) r.flags.push('Name format');
    if (type === 'A' && !r.conf) r.flags.push('No confirmation no.');
  }
  const sum = (k) => recs.reduce((a, r) => a + r[k], 0);
  const check = [];
  if (printed.rms !== undefined) {
    check.push({ label: 'Reservations', found: sum('rms'), printed: printed.rms });
    check.push({ label: 'Adults', found: sum('adl'), printed: printed.adl });
    check.push({ label: 'Children', found: sum('chl'), printed: printed.chl });
    if (printed.nts !== undefined) check.push({ label: 'Nights', found: sum('nts'), printed: printed.nts });
  }
  return { recs, skipped, check, hasTotals: printed.rms !== undefined, reportDate };
}

export function sharedNames(arr, dep) {
  const by = (list) => { const m = new Map(); list.forEach((r) => { if (r.key) m.set(r.key, [...(m.get(r.key) || []), r]); }); return m; };
  const a = by(arr); const d = by(dep); const out = [];
  for (const [key, ar] of a) if (d.has(key)) out.push({ key, arr: ar, dep: d.get(key) });
  return out;
}
