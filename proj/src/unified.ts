// @ts-nocheck
// ITEM 1 — one source of truth for the home screen's Arrivals / Departures.
//
// Two stores can hold arrivals/departures rows:
//   (a) The OPERA lists dataset in opera.tsx (`lists`) — extension reads, relay
//       reads, demo seeds, and uploaded-report rows merged into it by
//       mergeFile() (a list that exists only because of an uploaded report is
//       marked fileOnly). This is the same dataset the sidebar, the OPERA
//       panel, the list views and canonCounts() already use.
//   (b) The uploaded-report store in store.ts (st.A / st.D) — sanitised report
//       records kept per report day. It also feeds the Details / Sheet /
//       Handover tabs and BookingLookup, which are report-day views and keep
//       reading it; nothing about its storage changes here.
//
// The home screen must never show both truths at once. homeRows() is the ONE
// read path for home Arrivals/Departures:
//   - If an OPERA list for the kind exists for the current Dubai business day,
//     it wins everywhere on the home screen. Its rows are normalised into the
//     report-record shape so the home sections render them exactly like report
//     rows, and the headline counts come from rowBreakdown()/canonCounts().
//   - Only when no such list exists does the home screen fall back to the
//     report store's rows for today, labelled as report data.
// The returned sourceLabel is always shown next to the numbers, so whichever
// dataset is on screen says where it came from: "from OPERA", or
// "from the Arrivals report" / "from the Departures report".
import { lists, isPM, dubaiDay } from './opera';
import { normDate } from './reslist';

export const SRC_OPERA = 'from OPERA';
export const srcReport = (kind) => (kind === 'arrivals' ? 'from the Arrivals report' : 'from the Departures report');

const digits = (v) => String(v || '').replace(/\D/g, '');

// Normalise one OPERA list row into the report-record shape the home sections
// render (the fields parse.ts / reslist.ts produce). Status flags are carried
// as text + booleans so "checked in" / "cancelled" / "checked out" mean the
// same thing here as in the OPERA list view and in rowBreakdown().
export function listRowToRec(r, kind) {
  const isA = kind === 'arrivals';
  const checkedIn = !!(r.ciBy || r.checkedIn);
  const status = isA
    ? (checkedIn ? 'Checked in' : r.cancelled ? 'Cancelled' : r.noShow ? 'No-show' : (r.statusHint || r.status || 'Arriving'))
    : (r.departed ? 'Checked out' : r.extended ? 'Extended stay' : r.earlyDep ? 'Early departure' : (r.statusHint || r.status || 'Due out'));
  return {
    type: isA ? 'A' : 'D',
    room: String(r.room || ''), lastRoom: '',
    name: r.name || 'Guest', nameRaw: r.name || '', title: '',
    conf: digits(r.conf), company: r.company || '',
    arr: normDate(r.arrival) || '', dep: normDate(r.departure) || '',
    roomType: r.roomType || '', roomStatus: r.roomStatus || '',
    adl: Number(r.adults) || 0, chl: Number(r.children) || 0,
    nts: r.nights === undefined || r.nights === '' ? null : (Number(r.nights) || 0),
    rate: r.rate || '', pay: r.payment || '', src: r.source || '', mkt: r.market || '', block: '',
    arrTime: r.eta || r.arrTime || '', depTime: r.etd || r.depTime || '',
    vip: r.vip || '', status,
    checkedIn, departed: !!r.departed, cancelled: !!r.cancelled, noShow: !!r.noShow, extended: !!r.extended,
    flags: [], notes: [], key: '',
    fromList: true,
  };
}

// The home dataset for one kind ('arrivals' | 'departures').
// st is the report store ({ A, D }); today is an ISO day (yyyy-mm-dd).
export function homeRows(kind, st, today) {
  const L = lists[kind];
  if (L && Array.isArray(L.rows) && L.rows.length && dubaiDay(L.at || 0) === dubaiDay(Date.now())) {
    const raw = (kind === 'arrivals' ? (L.baseRows || L.rows) : L.rows) || [];
    let rows = raw.filter((r) => r && !isPM(r.room)).map((r) => listRowToRec(r, kind));
    // Cancelled / no-show arrivals are not arrivals any more: the OPERA list
    // view still shows them flagged, but the home total is the rowBreakdown
    // total (arrived + still to come), so they are left out here to match it.
    if (kind === 'arrivals') rows = rows.filter((r) => !r.cancelled && !r.noShow);
    return { rows, source: L.fileOnly ? 'report' : 'opera', sourceLabel: L.fileOnly ? srcReport(kind) : SRC_OPERA, fromList: true, fileOnly: !!L.fileOnly, at: L.at || 0 };
  }
  const rows = (st[kind === 'arrivals' ? 'A' : 'D'] || []).filter((r) => r[kind === 'arrivals' ? 'arr' : 'dep'] === today);
  return { rows, source: 'report', sourceLabel: srcReport(kind), fromList: false, fileOnly: false, at: 0 };
}
