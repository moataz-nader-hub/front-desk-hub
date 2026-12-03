// @ts-nocheck
// OPERA "Reservation Traces": one row per trace with room, dates and the trace text (can wrap to a second line).
export const isTracesText = (t) => /Reservation Traces/i.test(t.slice(0, 1500));
const rk = (s) => String(s).replace(/^0+(?=\d)/, '');
export function parseTraces(text) {
  const lines = text.split('\n'); const rows = []; let cur = null; let traceDate = '';
  const re = /^\s*(\S.*?)\s{2,}(\d{3,4})\s+(\S+)\s+(\d\d-\d\d-\d\d)\s+(\d\d-\d\d-\d\d)\s+(\d+)\s+([A-Z]{2,5})\s+(\S+)\s+(.*)$/;
  for (const l of lines) {
    const td = l.match(/Trace Date\s+(\d\d-\d\d-\d\d)/); if (td) traceDate = td[1];
    if (/Filter\s|Room Class|Include Reserved|Sort Order|Page \d+ of/i.test(l)) { cur = null; continue; }
    const m = l.match(re);
    if (m) {
      let body = m[9].trim(); let status = '';
      const sm = body.match(/\s*(Unresolved|Resolved)$/i); if (sm) { status = sm[1]; body = body.slice(0, sm.index).trim(); }
      cur = { room: rk(m[2]), arr: m[4], dep: m[5], res: m[7], dept: m[8], text: body, status }; rows.push(cur); continue;
    }
    if (cur && /^\s{20,}\S/.test(l) && !/^\s*(Name|VIP|Comments|Trace Date)\b/.test(l)) {
      let t = l.trim(); const sm = t.match(/\s*(Unresolved|Resolved)$/i); if (sm) { cur.status = sm[1]; t = t.slice(0, sm.index).trim(); }
      cur.text = `${cur.text} ${t}`.trim();
    } else if (!l.trim()) cur = null;
  }
  return { rows, traceDate };
}
