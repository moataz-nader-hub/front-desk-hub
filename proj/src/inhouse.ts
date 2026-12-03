// @ts-nocheck
// Reads the two in-house PDFs used for the guest count check. Text comes from extract.ts (pdf.js, in the browser).
const roomKey = (s) => String(s).replace(/^0+(?=\d)/, '');

export const isVicasText = (t) => /In-House Guest Count Report/i.test(t.slice(0, 4000));
export const isOperaInHouseText = (t) => /Guests\s+INH\s*-\s*By Room/i.test(t.slice(0, 4000));

// VICAS: every row of the Guests section is one person. Rows after the "Visitors" heading are ignored.
export function parseVicas(text) {
  const lines = text.split('\n'); let section = ''; const rooms = []; let visitors = 0; const odd = [];
  const hdr = text.slice(0, 4000).match(/Guest Count\s+Visitor Count\s+Total Count\s+(\d+)\s+(\d+)\s+(\d+)/);
  for (const l of lines) {
    const t = l.trim();
    if (/^Guests$/i.test(t)) { section = 'g'; continue; }
    if (/^Visitors$/i.test(t)) { section = 'v'; continue; }
    const m = l.match(/^\s*(\d{1,4})\s+(\d{3,4})\s+\S/);
    if (!m) continue;
    if (section === 'g') rooms.push(roomKey(m[2])); else if (section === 'v') visitors++; else odd.push(t.slice(0, 60));
  }
  return { rooms, visitors, printedGuests: hdr ? +hdr[1] : null, printedVisitors: hdr ? +hdr[2] : null, odd };
}

// OPERA "Guests INH - By Room": the row starts with the room, and ends with Adl. Chl. Pay Mth. Rate code.
export function parseOperaInHouse(text) {
  const rows = []; const odd = []; const recs = [];
  for (const l of text.split('\n')) {
    const m = l.match(/^\s*(\d{3,4})\s+\S.*?\s(\d{1,2})\s+(\d{1,2})\s+[A-Z]{2,4}\s+\S+(?:\s+[-\d.,\s]+)?\s*$/);
    if (m) {
      rows.push({ room: roomKey(m[1]), adults: +m[2], children: +m[3] });
      const d = l.match(/^\s*(\d{3,4})\s+(.+?)\s+(\d\d)-(\d\d)-(\d\d)\s+(\d\d)-(\d\d)-(\d\d)\s+([A-Z0-9]{2,4})\s+(\d{1,2})\s+(\d{1,2})\s+([A-Z]{2,4})\s+(\S+)\s+([\d,]+\.\d\d)(?:\s+(-\s*)?([\d,]+\.\d\d))?/);
      if (d) {
        const parts = d[2].trim().split(/\s{2,}/); const nm = parts[0]; const co = (parts.slice(1).join(' ') || '').replace(/^[A-Z]-\s*/, '');
        const bal = d[16] ? (d[15] ? -1 : 1) * parseFloat(d[16].replace(/,/g, '')) : NaN;
        const dt = (a, b, c) => `${a}-${b}-${c}`; const nts = Math.max(1, Math.round((Date.UTC(2000 + +d[8], +d[7] - 1, +d[6]) - Date.UTC(2000 + +d[5], +d[4] - 1, +d[3])) / 86400000));
        recs.push({ room: roomKey(d[1]), nameRaw: nm, company: co, arr: `20${d[5]}-${d[4]}-${d[3]}`, dep: `20${d[8]}-${d[7]}-${d[6]}`, roomType: d[9], adl: +d[10], chl: +d[11], pay: d[12], rate: String(d[14]).replace(/,/g, ''), nts, balance: isNaN(bal) ? '' : bal.toFixed(2), balanceNum: isNaN(bal) ? undefined : bal });
      }
    }
    else if (/^\s*\d{4}\s+\S/.test(l)) odd.push(l.trim().slice(0, 60));
  }
  const tot = text.match(/Total Rooms\s+(\d+)\s+Total\s+(\d+)\s+(\d+)/);
  return { rows, recs, odd, printed: tot ? { rooms: +tot[1], adults: +tot[2], children: +tot[3] } : null };
}
