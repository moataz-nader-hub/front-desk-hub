// @ts-nocheck
// Turns Arrivals records into rows in the column order of the monthly Purpose of Stay sheet.
// Only what the Arrivals report shows is filled. Nothing is guessed or repaired.
export const SHEET_COLS = ['Day', 'Date', 'Room', 'Confirmation No.', 'Name', 'Purpose of Stay', 'Night of Stay', 'Nationality', 'Origin of Travel', 'Email', 'Booking Source', 'How you hear about us'];
// Origin of Travel is NEVER copied from Nationality (Momo's verified rule,
// 2026-12-07): the two are separate OPERA chips (document = nationality,
// home = residence) and can differ for the same guest. Origin stays blank
// unless a source actually provides a residence. Kept as a named constant so
// the old behaviour is visibly switched off, not silently deleted.
export const ORIGIN_SAME_AS_NATIONALITY = false;
const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const day = (iso) => (iso ? WEEK[new Date(iso + 'T00:00:00Z').getUTCDay()] : '');
const date = (iso) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(2, 4)}` : '');
const nights = (a, d) => (a && d ? String(Math.round((Date.parse(d + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000)) : '');
// Online booking sources: [text to look for in the company, short name shown in the sheet]. Add a pair to count more.
export const ONLINE = [['booking.com', 'Booking.com'], ['expedia', 'Expedia'], ['agoda', 'Agoda'], ['hotelbeds', 'Hotelbeds'], ['ctrip', 'Ctrip'], ['trip.com', 'Trip.com'], ['hotels.com', 'Hotels.com'], ['airbnb', 'Airbnb'], ['tripadvisor', 'Tripadvisor'], ['trivago', 'Trivago'], ['webbeds', 'WebBeds'], ['despegar', 'Despegar'], ['makemytrip', 'MakeMyTrip'], ['traveloka', 'Traveloka'], ['hrs', 'HRS']];
export const ONLINE_WORDS = ONLINE.map((o) => o[1]);
const hit = (c) => { const t = String(c || '').toLowerCase(); return ONLINE.find(([w]) => (w === 'hrs' ? /\bhrs\b/.test(t) : t.includes(w))); };
export const isOnline = (c) => !!hit(c);
export const shortSource = (c) => { const h = hit(c); return h ? h[1] : String(c || ''); };
export function sheetRows(recs) {
  return recs.map((r) => {
    const cells = [day(r.arr), date(r.arr), r.room || '', r.conf || '', `${r.title ? r.title + ' ' : ''}${r.name || ''}`.trim(), '', nights(r.arr, r.dep), '', '', '', shortSource(r.company), isOnline(r.company) ? 'Online' : ''];
    const notes = [];
    if (!r.room) notes.push('No room yet');
    if (!r.conf) notes.push('No confirmation no.');
    if (!r.company) notes.push('No booking source');
    else if (r.kind === 'Travel agent' && !isOnline(r.company)) notes.push('Travel agent not in the online list, How you hear left empty');
    if (r.nts !== undefined && String(r.nts) !== cells[6] && cells[6]) notes.push(`Report says ${r.nts} nights, dates give ${cells[6]}`);
    return { cells, notes };
  });
}
export const sheetTsv = (rows, header) => [...(header ? [SHEET_COLS.join('\t')] : []), ...rows.map((r) => r.cells.map((c) => String(c).replace(/[\t\r\n]+/g, ' ')).join('\t'))].join('\n');
