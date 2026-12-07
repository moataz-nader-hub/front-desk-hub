// @ts-nocheck
// DTCM Reconciliation: the DTCM Hotel Transaction Report (XML) against the
// OPERA journal (finjrnlbytrans). Tourism Dirham totals per room, compared on
// this device only: Add = in DTCM, missing in OPERA (post it in Opera);
// Reverse = in OPERA, not in DTCM (remove it in Opera); Verify = both sides
// present, amounts differ (check the reservation first).
import { flexDate, normRoom } from './tdaudit';

export const isDtcmXml = (t) => /<Details[\s>]/i.test(t) && (/HotelTransaction/i.test(t.slice(0, 4000)) || /TDFees/i.test(t));

// The report is a flat list of <Details .../> elements, one per stay, with
// the values in attributes: RoomNumber, MainGuestName,
// Check_In_EffectiveDateTime (d/m/yyyy), Check_Out_EffectiveDateTime,
// Nights, TDFees. Attribute spellings vary a little between exports, so each
// value is read through a small list of known names.
export function parseDtcmXml(text) {
  const blocks = String(text || '').match(/<Details\b[^>]*>/gi) || [];
  const attr = (b, names) => { for (const n of names) { const m = b.match(new RegExp(n + '="([^"]*)"', 'i')); if (m) return m[1]; } return ''; };
  const stays = [];
  blocks.forEach((b) => {
    const room = normRoom(attr(b, ['RoomNumber', 'Room_Number', 'RoomNo', 'Room']));
    if (!room) return;
    const fees = Number(attr(b, ['TDFees', 'TdFees', 'TD_Fees', 'TDFee'])) || 0;
    stays.push({ room, name: attr(b, ['MainGuestName', 'GuestName', 'Name']), checkIn: flexDate(attr(b, ['Check_In_EffectiveDateTime', 'CheckInDate', 'Check_In'])), checkOut: flexDate(attr(b, ['Check_Out_EffectiveDateTime', 'CheckOutDate', 'Check_Out'])), nights: parseInt(attr(b, ['Nights', 'NoOfNights']), 10) || 0, tdFees: fees });
  });
  const rooms = {};
  stays.forEach((s) => { const r = rooms[s.room] || (rooms[s.room] = { room: s.room, fees: 0, nights: 0, stays: 0 }); r.fees = Math.round((r.fees + s.tdFees) * 100) / 100; r.nights = Math.max(r.nights, s.nights); r.stays++; });
  return { stays, rooms, count: stays.length };
}

// journalRows come from parseJournal (journal.ts): {date dd-mm-yy, room,
// code, fee} where fee is debit minus credit. Only the TD code rows count.
export function reconCompute(dtcm, journalRows, codesStr) {
  const codes = new Set(String(codesStr || '7510').split(/[,\s]+/).map((x) => x.trim()).filter(Boolean));
  const opera = {};
  (journalRows || []).forEach((r) => { if (!codes.has(String(r.code))) return; const room = normRoom(r.room); if (!room) return; opera[room] = Math.round(((opera[room] || 0) + (Number(r.fee) || 0)) * 100) / 100; });
  const dRooms = (dtcm && dtcm.rooms) || {};
  const all = new Set([...Object.keys(dRooms), ...Object.keys(opera)]);
  const actions = []; let matches = 0;
  all.forEach((room) => {
    const d = dRooms[room] ? dRooms[room].fees : null;
    const o = opera[room] != null ? opera[room] : null;
    const dd = d == null ? 0 : d; const oo = o == null ? 0 : o;
    if (dd > 0.004 && oo <= 0.004) actions.push({ kind: 'add', room, dtcm: dd, opera: oo, diff: dd });
    else if (oo > 0.004 && dd <= 0.004) actions.push({ kind: 'reverse', room, dtcm: dd, opera: oo, diff: oo });
    else if (dd > 0.004 && oo > 0.004 && Math.abs(dd - oo) > 0.01) actions.push({ kind: 'verify', room, dtcm: dd, opera: oo, diff: Math.round((dd - oo) * 100) / 100 });
    else if (dd > 0.004 || oo > 0.004) matches++;
  });
  const order = { add: 0, reverse: 1, verify: 2 };
  actions.sort((a, b) => order[a.kind] - order[b.kind] || Math.abs(b.diff) - Math.abs(a.diff) || (a.room < b.room ? -1 : 1));
  const verdict = actions.some((a) => a.kind === 'add' || a.kind === 'reverse') ? 'red' : actions.length ? 'amber' : 'green';
  return { actions, matches, verdict, operaRooms: Object.keys(opera).length, dtcmRooms: Object.keys(dRooms).length };
}

// Built-in sample pair: room 0301 is Add (DTCM 300, nothing in OPERA), 0305
// is Reverse (OPERA 120, nothing in DTCM), 0303 is Verify (DTCM 200 vs OPERA
// 180), 0302 matches exactly (150 both sides).
export function sampleDtcm() {
  return parseDtcmXml('<HotelTransactionReport>'
    + '<Details RoomNumber="0301" MainGuestName="Sample Guest D" Check_In_EffectiveDateTime="01/11/2026" Check_Out_EffectiveDateTime="21/11/2026" Nights="20" TDFees="300"/>'
    + '<Details RoomNumber="0302" MainGuestName="Sample Guest E" Check_In_EffectiveDateTime="05/11/2026" Check_Out_EffectiveDateTime="15/11/2026" Nights="10" TDFees="150"/>'
    + '<Details RoomNumber="0303" MainGuestName="Sample Guest F" Check_In_EffectiveDateTime="02/11/2026" Check_Out_EffectiveDateTime="16/11/2026" Nights="14" TDFees="200"/>'
    + '<Details RoomNumber="0304" MainGuestName="Sample Guest G" Check_In_EffectiveDateTime="10/11/2026" Check_Out_EffectiveDateTime="" Nights="30" TDFees="450"/>'
    + '</HotelTransactionReport>');
}
export function sampleJournalRows() {
  const rows = [];
  const push = (room, fee) => rows.push({ date: '15-11-26', room, name: '', code: '7510', desc: 'Tourism Dirham', fee });
  push('0302', 150); push('0303', 180); push('0304', 450); push('0305', 120);
  return rows;
}
