// @ts-nocheck
// OPERA "Journal by Cashier and Transaction Code": one line per posting (room, name, code, amount).
// The name column is cut at a fixed width, so a long name is marked with an ellipsis and compared without its last word.
export const isJournalText = (t) => /Journal by Cashier and Transaction Code/i.test(t.slice(0, 2000));
const money = (s) => Number(String(s).replace(/,/g, ''));
export function parseJournal(text) {
  const rows = []; let from = ''; let grand;
  const re = /^\s*(\d\d-\d\d-\d\d)\s+(\d\d:\d\d)\s+(\S+)\s+(.+?)\s+(\d{3,6})\s+(.+?)\s{2,}(?:(\S+)\s+)?([A-Z]{3})\s+(-?[\d,]+\.\d\d)\s+(-?[\d,]+\.\d\d)/;
  const codeCount = {}; const moves = [];
  for (const l of text.split('\n')) {
    const mv = l.match(/#0*(\d{3,4})\s*=>[^#]*#0*(\d{3,4})/); if (mv) moves.push({ from: mv[1], to: mv[2] });
    const f = l.match(/Filter From Date\s+(\d\d-\d\d-\d\d)\s+To Date\s+(\d\d-\d\d-\d\d)/); if (f) from = f[1] === f[2] ? f[1] : `${f[1]} to ${f[2]}`;
    const g = l.match(/Grand Total\s+(-?[\d,]+\.\d\d)\s+(-?[\d,]+\.\d\d)/); if (g) grand = { debit: money(g[1]), credit: money(g[2]) };
    const m = l.match(re); if (!m) continue;
    let name = m[4].trim(); if (name.length >= 32) name += '\u2026';
    const fee = money(m[9]) - money(m[10]);
    codeCount[m[5]] = (codeCount[m[5]] || 0) + 1;
    rows.push({ date: m[1], time: m[2], room: m[3].replace(/^0+(?=\d)/, ''), name, code: m[5], desc: m[6].trim(), fee });
  }
  const main = Object.keys(codeCount).sort((a, b) => codeCount[b] - codeCount[a])[0] || '';
  return { rows, period: from, grand, code: main, moves };
}

// The Journal supplement can say a guest moved room ("#0104=>#9023"). OPERA then posts the fee under the new room while the portal keeps the old one.
// The difference is still listed; its text just says where the other side is.
export function annotateMoves(td, moves) {
  if (!td || !moves || !moves.length) return td;
  const rooms = td.rooms.map((e) => { const mv = moves.find((m) => m.from === e.room || m.to === e.room); if (!mv) return e;
    const other = mv.from === e.room ? mv.to : mv.from;
    return { ...e, moved: other, issues: e.issues.map((i) => (i.id === 'onlyPortal' || i.id === 'onlyOpera') ? { ...i, text: `${i.text}. The OPERA Journal note says the guest moved room ${mv.from} to ${mv.to}, so the other side is probably in room ${other}` } : i) }; });
  return { ...td, rooms };
}
