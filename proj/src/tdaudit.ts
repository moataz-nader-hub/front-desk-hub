// @ts-nocheck
// TD 30-Day Audit: OPERA "Financial Transactions by Tax Type" (finjrnlbytax,
// delimited .txt) read on this device. Tourism Dirham is charged by OPERA
// every night, but DTCM only counts the first 30 CONSECUTIVE nights of a
// stay. Postings dated on/after night 31 are excess. Everything is computed
// here, in the browser; nothing is stored or sent anywhere.

export const TD_CAP = 30;
const CREDIT_RE = /EXCEEDS 30|REVERS|CREDIT/i;

// dd-mm-yy / dd-mm-yyyy / dd/mm/yyyy / yyyy-mm-dd -> ISO yyyy-mm-dd (or '').
export function flexDate(s) {
  const t = String(s || '').trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = t.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
  if (m) { let y = m[3]; if (y.length === 2) y = (Number(y) < 70 ? '20' : '19') + y; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
  return '';
}
export const isoAdd = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const isoDiff = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
export const normRoom = (r) => String(r == null ? '' : r).trim().replace(/^0+(?=\d)/, '');
const moneyNum = (v) => { const n = Number(String(v == null ? '' : v).replace(/,/g, '').trim()); return isNaN(n) ? 0 : n; };

export const isTaxJournalText = (t) => /TAX_TRX_CODE/i.test(t.slice(0, 4000)) && /CHAR_TRX_DATE/i.test(t.slice(0, 4000));

// Header-driven parse of the delimited finjrnlbytax export. Columns are found
// by name (TAX_TRX_CODE, ROOM, DISPLAY_NAME, CHAR_TRX_DATE, TAX_AMOUNT), so
// column order and extra columns do not matter. Manual credits/reversals
// sometimes arrive with TAX_AMOUNT blank: SUMTAX_AMOUNTPERTRX_CODE is the
// fallback, exactly as the report prints them.
export function parseTaxJournal(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim().length);
  const hi = lines.findIndex((l) => /TAX_TRX_CODE/i.test(l));
  if (hi < 0) return { rows: [], codes: {}, error: 'No TAX_TRX_CODE header found. Export "Financial Transactions by Tax Type" (finjrnlbytax) as Delimited Data with a tab separator.' };
  const head = lines[hi];
  const delim = head.includes('\t') ? '\t' : head.includes(';') ? ';' : ',';
  const headers = head.split(delim).map((h) => h.trim().toUpperCase());
  const ix = (names) => { for (const n of names) { const i = headers.indexOf(n); if (i >= 0) return i; } return -1; };
  const cCode = ix(['TAX_TRX_CODE', 'TRX_CODE', 'TRANSACTION CODE', 'CODE']);
  const cRoom = ix(['ROOM', 'ROOM_NO', 'ROOM NUMBER']);
  const cName = ix(['DISPLAY_NAME', 'NAME', 'GUEST_NAME', 'GUEST NAME']);
  const cDate = ix(['CHAR_TRX_DATE', 'TRX_DATE', 'DATE', 'BUSINESS_DATE']);
  const cAmt = ix(['TAX_AMOUNT', 'AMOUNT', 'TOTAL']);
  const cSum = ix(['SUMTAX_AMOUNTPERTRX_CODE', 'SUM_TAX_AMOUNT']);
  const cRef = ix(['REFERENCE', 'REF']);
  const cDesc = ix(['DESCRIPTION', 'DESC', 'TRX_DESCRIPTION']);
  if (cCode < 0 || cRoom < 0 || cDate < 0 || (cAmt < 0 && cSum < 0)) return { rows: [], codes: {}, error: 'The header row was found but the code, room, date or amount column is missing. Re-export finjrnlbytax as Delimited Data (tab separator).' };
  const rows = []; const codes = {};
  for (let i = hi + 1; i < lines.length; i++) {
    const cols = lines[i].split(delim);
    const code = String(cols[cCode] || '').trim(); if (!code) continue;
    const date = flexDate(cols[cDate]); const room = normRoom(cols[cRoom]);
    if (!date || !room) continue;
    let amount = cAmt >= 0 ? moneyNum(cols[cAmt]) : 0; let manual = false;
    if (cAmt >= 0 && String(cols[cAmt] == null ? '' : cols[cAmt]).trim() === '' && cSum >= 0 && String(cols[cSum] == null ? '' : cols[cSum]).trim() !== '') { amount = moneyNum(cols[cSum]); manual = true; }
    codes[code] = (codes[code] || 0) + 1;
    rows.push({ date, room, name: cName >= 0 ? String(cols[cName] || '').trim() : '', code, amount, ref: cRef >= 0 ? String(cols[cRef] || '').trim() : '', desc: cDesc >= 0 ? String(cols[cDesc] || '').trim() : '', manual });
  }
  return { rows, codes };
}

// Group one room's TD postings into stays by consecutive posting dates and
// judge each stay against the cap. A posting dated on/after night 31 is past
// the cap. Credits and reversal rows net against the excess they belong to.
export function auditTaxJournal(rows, codesStr, dtcmStays) {
  const codes = new Set(String(codesStr || '7510').split(/[,\s]+/).map((x) => x.trim()).filter(Boolean));
  const td = (rows || []).filter((r) => codes.has(String(r.code)));
  const byRoom = new Map();
  td.forEach((r) => { if (!byRoom.has(r.room)) byRoom.set(r.room, []); byRoom.get(r.room).push(r); });
  const dtcmByRoom = new Map();
  (dtcmStays || []).forEach((s) => { const ex = dtcmByRoom.get(s.room); if (!ex) dtcmByRoom.set(s.room, { nights: s.nights || 0, fees: s.tdFees || 0 }); else { ex.nights = Math.max(ex.nights, s.nights || 0); ex.fees += s.tdFees || 0; } });
  const stays = [];
  byRoom.forEach((list, room) => {
    const sorted = [...list].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    let cur = null;
    const flush = () => { if (cur) stays.push(cur); };
    sorted.forEach((r) => {
      if (!cur || isoDiff(cur.last, r.date) > 1) { flush(); cur = { room, start: r.date, last: r.date, rows: [] }; }
      cur.last = r.date; cur.rows.push(r);
    });
    flush();
  });
  const out = [];
  stays.forEach((st) => {
    const nights = isoDiff(st.start, st.last) + 1;
    if (nights <= TD_CAP) return;
    const capDate = isoAdd(st.start, TD_CAP); // date of night 31: first night that must not be charged
    let pos = 0, adj = 0, zeroN = 0, pastN = 0;
    st.rows.forEach((r) => {
      if (r.date < capDate) return;
      pastN++;
      const isAdj = r.amount < 0 || r.manual || CREDIT_RE.test(`${r.desc} ${r.ref}`);
      if (isAdj) adj += r.amount;
      else if (r.amount > 0) pos += r.amount;
      else zeroN++;
    });
    const excess = Math.max(0, Math.round((pos + adj) * 100) / 100);
    let verdict = '';
    if (excess > 0.004) verdict = 'over';
    else if (zeroN > 0) verdict = 'zero';
    else if (pos > 0 && adj < 0) verdict = 'credited';
    if (!verdict) return;
    const name = [...st.rows].reverse().find((r) => r.name) || {};
    const d = dtcmByRoom.get(st.room);
    out.push({ room: st.room, name: name.name || '', start: st.start, last: st.last, nights, capDate, excess, zeroN, pastN, pos, adj, verdict, dtcmNights: d ? d.nights : null, dtcmFees: d ? d.fees : null, dtcmShort: !!(d && d.nights && d.nights <= TD_CAP && verdict === 'over') });
  });
  out.sort((a, b) => b.excess - a.excess || b.nights - a.nights || (a.room < b.room ? -1 : 1));
  const flagged = out.filter((r) => r.verdict === 'over');
  return { rows: out, roomsFlagged: flagged.length, totalExcess: Math.round(flagged.reduce((s, r) => s + r.excess, 0) * 100) / 100, zeroRooms: out.filter((r) => r.verdict === 'zero').length, creditedRooms: out.filter((r) => r.verdict === 'credited').length, postings: td.length };
}

export const auditCopyText = (res) => res.rows.filter((r) => r.verdict !== 'credited').map((r) => `Room ${r.room} · ${r.nights} nights · cap ${r.capDate} · ${r.verdict === 'over' ? `excess AED ${r.excess.toFixed(2)} · Over-Charged` : 'Zero-Value Posting'}`).join('\n');

// Every stay longer than the cap, whatever its verdict — used for the
// long-stay note on the DTCM reconciliation page.
export function longStays(rows, codesStr) {
  const codes = new Set(String(codesStr || '7510').split(/[,\s]+/).map((x) => x.trim()).filter(Boolean));
  const byRoom = new Map();
  (rows || []).filter((r) => codes.has(String(r.code))).forEach((r) => { if (!byRoom.has(r.room)) byRoom.set(r.room, []); byRoom.get(r.room).push(r); });
  const out = [];
  byRoom.forEach((list, room) => {
    const dates = [...new Set(list.map((r) => r.date))].sort();
    let start = null, prev = null;
    const flush = () => { if (start && prev) { const n = isoDiff(start, prev) + 1; if (n > TD_CAP) out.push({ room, nights: n, start, last: prev }); } };
    dates.forEach((d) => { if (!start) { start = d; prev = d; return; } if (isoDiff(prev, d) > 1) { flush(); start = d; } prev = d; });
    flush();
  });
  return out.sort((a, b) => b.nights - a.nights);
}

// Built-in sample: one over-charged room (0201: 35 nights x AED 15, excess
// 5 x 15 = AED 75), one zero-value room (0202: postings continue past the cap
// at AED 0), one clean room (0203: 10 nights). Dates end a few days ago so
// the stays look current whenever it is run.
export function sampleTaxRows() {
  const today = new Date(); const iso = (d) => d.toISOString().slice(0, 10);
  const start = new Date(today.getTime() - 40 * 86400000);
  const rows = [];
  const push = (room, name, first, n, amt) => { for (let i = 0; i < n; i++) rows.push({ date: iso(new Date(first.getTime() + i * 86400000)), room, name, code: '7510', amount: amt, ref: '', desc: 'Tourism Dirham', manual: false }); };
  push('0201', 'Sample Guest A', start, 35, 15);
  push('0202', 'Sample Guest B', start, 30, 15); push('0202', 'Sample Guest B', new Date(start.getTime() + 30 * 86400000), 3, 0);
  push('0203', 'Sample Guest C', new Date(today.getTime() - 12 * 86400000), 10, 15);
  return rows;
}
