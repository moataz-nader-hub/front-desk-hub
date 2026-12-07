// @ts-nocheck
// No-Show Tracker: the OPERA NA40 No Shows report (PDF, read as text by the
// hub's pdf.js) turned into a clean table. Best-effort by design: the NA40
// layout varies, so every line that looks like a no-show row but cannot be
// read is counted and reported, never silently dropped. Rows live in page
// state on this device only (the immigration-rows discipline): they are
// never synced, relayed or stored in any shared store.

export const isNoShowText = (t) => { const head = t.slice(0, 2500); return /\bNA40\b/i.test(head) || /No[ -]?Shows\b/i.test(head); };
const DATE_RE = /\b(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})\b/g;
const SKIP_RE = /^(page\s+\d|filter|report\s|total|grand|sum\b|conf\.?\s+no|guest name|arrival|room\s+type|printed|run\s+date|user\s*:|hotel|property|na40|no[ -]?shows?\s*$)/i;

function cleanName(raw, used) {
  let s = ' ' + String(raw || '') + ' ';
  used.forEach((u) => { if (u) s = s.split(u).join(' '); });
  s = s.replace(/\b(NO\s*SHOW|NOSHOW|NTS?|NIGHTS?|RATE|AMOUNT|TOTAL|STATUS|RES\.?\s*TYPE|ROOM\s*TYPE)\b/gi, ' ')
    .replace(/\b[A-Z]{2,4}\d{2,}\b/g, ' ') // rate/room-type codes like FLEX1, KNGN
    .replace(/[|•·_=#*]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  // The guest name is the longest run of letter-words left on the line.
  const runs = s.match(/[A-Za-z][A-Za-z'’.-]*(?:\s+[A-Za-z][A-Za-z'’.-]*)+/g) || [];
  runs.sort((a, b) => b.length - a.length);
  return (runs[0] || '').replace(/^(MR|MRS|MS|MISS|DR)\s+/i, (m) => m.toUpperCase()).trim();
}

export function parseNoShow(text) {
  const lines = String(text || '').replace(/\u00a0/g, ' ').split(/\r?\n/);
  const rows = []; let unread = 0; let inBody = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (/\bNA40\b|No[ -]?Shows\b/i.test(line)) { inBody = true; continue; }
    if (SKIP_RE.test(line) && !/\d{6,}/.test(line)) continue;
    const dates = [...line.matchAll(DATE_RE)];
    if (!dates.length) continue;
    const confM = line.match(/\b(\d{6,12})\b/);
    if (!inBody && !confM) continue;
    // Strip dates, then the rate, then the confirmation number before
    // hunting for the room: the whole part of "520.00" is not a room.
    const noDates = line.replace(DATE_RE, ' ');
    const rateM = noDates.match(/(\d{1,3}(?:,\d{3})*\.\d{2})/);
    const noRate = rateM ? noDates.split(rateM[1]).join(' ') : noDates;
    const roomM = noRate.replace(/\b\d{6,12}\b/g, ' ').match(/\b(\d{3,4})\b/);
    if (!confM && !roomM) { if (rateM || /\d{3,}/.test(noDates)) unread++; continue; }
    const ntsM = line.match(/\b(\d{1,2})\s*(?:nts|nights)\b/i);
    const d = dates[0];
    const arr = `${d[1].padStart(2, '0')}/${d[2].padStart(2, '0')}/${d[3].length === 2 ? '20' + d[3] : d[3]}`;
    const name = cleanName(line, [confM && confM[1], roomM && roomM[1], rateM && rateM[1], ...dates.map((x) => x[0])]);
    rows.push({ room: roomM ? roomM[1].replace(/^0+(?=\d)/, '') : '', conf: confM ? confM[1] : '', name, arr, nights: ntsM ? ntsM[1] : '', rate: rateM ? rateM[1] : '' });
  }
  return { rows, unread, total: rows.length };
}

export function sampleNoShow() {
  return { rows: [
    { room: '0410', conf: '88112233', name: 'Sample Guest H', arr: '05/12/2026', nights: '2', rate: '450.00' },
    { room: '0522', conf: '88445566', name: 'Sample Guest I', arr: '06/12/2026', nights: '1', rate: '380.00' },
  ], unread: 0, total: 2 };
}
