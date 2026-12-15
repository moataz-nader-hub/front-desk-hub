// @ts-nocheck
import { sheetRows, sheetTsv, SHEET_COLS, ONLINE_WORDS, ORIGIN_SAME_AS_NATIONALITY, originFromNat } from './sheetrows';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Callout, Closing, CopyButton, FileButton, FileCard, Group, Header, Paragraph, Bullets, Caption, useLocalState } from '@instinct/files';
import { parseReport, sharedNames, show } from './parse';
import { rowsToRecs } from './reslist';
import { AiChat } from './chatai';
import { ReportsChecklist, recordReport, recordUnknown } from './reports';
import { CheckedInToday, evStore } from './cievents';
import { WarningsCard, computeWarnings } from './warnings';
import { GuestReply } from './guestreply';
import { takePendingList, saveList, lists, mergeFile, inhouseKeys, overviewStats, openView, openAsk, chatData, isPM, dubaiDay, NeedsCard, AlertsCard, VipToday, ExtensionsCard, wakeupCount, wakeupDue, canonCounts, cardStatus, StatusPill, guestSheetCount } from './opera';
import { nav } from './desk';
import { mergeDay, recKey, dayOf, hashed, daysOf, todayIso, useHubStore } from './store';
import { homeRows } from './unified';
import { isDemo } from './demo';
import { SyncPanel, DEFAULT_SYNC_URL, DEFAULT_SYNC_KEY } from './sync';
import { Shell } from './shell';
import { sampleArrivals, sampleDepartures } from './sample';
import { loadAny, loadPasted } from './load';
import { parseCheckins, summarize } from './checkin';
import { annotateMoves } from './journal';
import { buildTd, tdCopyText, RULES, nameRows, namesCopyText, ZERO_MODES, applyZero, feeSums, zeroKept, zeroHidden, zeroProblem } from './diff';
import { buildXlsx, downloadBlob, toTsv } from './xlsxwrite';
import { MySheet } from './mysheet';
import { Needs } from './needsview';
import { Replies } from './replies';
import { Stats } from './stats';
import { MonthSheet } from './monthsheet';
import { MatterNow, FindRoom, Returning, EndShift, buildPast } from './extras';
import { tdProblems } from './tdreport';
import { Upgrades } from './upgrades';
import { findTonight } from './tonight';
import { Tonight, tonightText } from './tonightview';
import { findNeeds } from './needs';
import { TdReport } from './tdreport';
import { AccorOffers, AccorMembership } from './accor';
import { PAY, payRowsFor, matchLog } from './paycheck';
import { nationalityFor } from './immigration';
import { cleanLog, guestKey } from './clean';
import { RoomNotesCard, saveRoomNotes } from './roomnotes';
import { CreditView } from './creditview';
import { saveCredit, store as creditStore } from './credit';
import { RateCheck } from './ratecheckview';
import { parseRoomText, roomCopyText, computeRooms } from './roomcheck';
import { TdAuditPage, DtcmReconPage, NoShowPage, stashChecks } from './batch2view';
import { NationalityPage, RoomsBedsPage, PackageAuditPage, RosterPage, TrendsPage, stashBatch3 } from './batch3view';
import { TranslatePanel } from './translate';

const TAB_INFO = {
  'Guest reply': ['Guest reply', 'Prepare a short guest reply in a chosen tone and language.'],
  'Ask AI': ['Ask AI', 'Ask about the loaded reports or get a short guest reply. Runs on this device only. For OPERA commands use Ask assistant.'],
  'Sheet': ['Check-in sheet rows', 'Arrivals as rows in the column order of the monthly check-in sheet, ready to copy and paste.'],
  'Overview': ['Overview', 'Today at a glance: what was read, what needs attention.'],
  'Problems': ['Full problems', 'The detailed version: fees, guest counts and names, with the long-stay filters.'],
  'Load': ['Paste reports', 'Paste Arrivals and Departures text here if you do not have the files.'],
  'Details': ['Arrivals & departures', 'Every arriving and departing guest, with search.'],
  'Shared names': ['Same-name guests', 'Guests whose name is in both Arrivals and Departures.'],
  'Handover': ['Shift handover', 'Quick counts of arrivals and departures for the next shift.'],
  'TD problems': ['TD problems', 'Only the rooms with a problem, and what the problem is.'],
  'Names': ['Name check', 'Portal name against OPERA name for each room.'],
  'Fees': ['Fee check', 'Portal fee against OPERA fee for each room.'],
  'Room check': ['Compare: OPERA vs VICAS', 'Drop the OPERA in-house PDF and the VICAS guest count file. Mismatches room by room.'],
  'Credit': ['Credit limit', 'OPERA Credit Limit report: rooms over their limit, No Post, split bills and payment pointers. Read on this device; no card digits kept.'],
  'Rate check': ['Rate check', 'In-house rates against the rate code: variance, virtual cards, do-not-charge, requests and missing emails. Can show only your own check-ins.'],
  'Payments': ['Payment check', 'In-house balance against what each room should have paid, for the guests in your check-in log.'],
  'TD audit': ['TD 30-day audit', 'Rooms still charged Tourism Dirham after the 30-night cap, from the OPERA tax journal (finjrnlbytax). Read on this device only.'],
  'DTCM recon': ['DTCM reconciliation', 'The DTCM Hotel Transaction Report against the OPERA journal: what to add, reverse or verify. Read on this device only.'],
  'No-shows': ['No-show tracker', 'The NA40 No Shows PDF as a table you can copy to Excel. Names stay on this device.'],
  'Nationality': ['Nationality report', 'In-house guests by nationality and residence, from the OPERA list in the Hub, plus the monthly country statistics file.'],
  'Rooms & beds': ['Rented rooms & beds', 'Rooms rented and beds filled tonight by room type, plus the monthly room-type statistics file.'],
  'Package audit': ['Package audit vs IN-Gauge', 'IN-Gauge upsell charges reconciled against OPERA. Proposals only — nothing is changed automatically.'],
  'Roster': ['Roster', 'Team shifts and today\'s timeline, imported or generated on this device.'],
  'Trends': ['Trends', 'Month panels from daily snapshots recorded on this device: arrivals, revenue, upsells, guest mix.'],
  'Check-in log': ['Check-in log', 'The monthly check-in sheet, with odd rows flagged.'],
  'My sheet': ['My sheet', 'Your personal monthly analysis and cleaning. Separate from the hotel sheet.'],
  'Accor offers': ['Accor offers', 'Current ALL Accor offers with booking and stay dates and source links.'],
  'Membership': ['ALL membership', 'ALL Accor tiers, benefits and check-in rules, for example for Gold members.'],
  'Upgrades': ['Today\'s upgrades', 'Arrivals marked upgrade eligible, best member tier first.'],
  'Replies': ['Ready replies', 'Short English replies for common guest situations. Copy, then fill the brackets.'],
  'Now': ['What matters now', 'The top 5 things for this shift.'],
  'Find room': ['Find a room', 'Type a room number to see its guest, notes, traces and TD problems in one place.'],
  'Monthly sheet': ['Monthly sheet', 'Add each day\'s rows, see the month\'s numbers, copy all to Excel.'],
  'Stats': ['Statistics', 'Nights stayed, nationalities, repeat guests and more, from your check-in logs.'],
  'Returning': ['Returning guests', 'Arrivals who stayed before, matched against your check-in logs and guest memory.'],
  'End of shift': ['End of shift', 'A checklist that fills itself from open problems and requests.'],
  'Tonight': ['Tonight', 'Who arrives late or after midnight, and who has an occasion.'],
  'Translate': ['Translate & reword', 'Arabic, English and Russian, translated on your phone in the شغلي app. Free, works offline after a one-time download, nothing is sent anywhere.'],
  'Needs': ['Needs', 'One line per guest with a member tier, request or preference.'],
};
const GROUPS = [['Home', ['Now', 'Find room', 'Ask AI']], ['Accor', ['Membership', 'Accor offers']], ['Guests', ['Needs', 'Upgrades', 'Returning', 'Stats', 'Tonight', 'Details', 'Shared names', 'Replies', 'Guest reply']], ['Shift', ['End of shift', 'Handover', 'Roster', 'Trends']], ['Checks', ['TD problems', 'Problems', 'Room check', 'Payments', 'Rate check', 'Credit', 'TD audit', 'DTCM recon', 'No-shows', 'Nationality', 'Rooms & beds', 'Package audit']], ['Sheets', ['Monthly sheet', 'Sheet', 'Check-in log', 'My sheet']], ['Tools', ['Translate']]];
const TABS = GROUPS.flatMap((g) => g[1]);
const groupOf = (t) => (GROUPS.find((g) => g[1].includes(t)) || GROUPS[0])[0];
const count = (list, f) => { const m = new Map(); list.forEach((r) => { const k = f(r) || 'Not listed'; m.set(k, (m.get(k) || 0) + 1); }); return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])); };
const sum = (l, k) => l.reduce((a, r) => a + r[k], 0);
const who = (r) => `${r.name}${r.title ? ' ' + r.title : ''}`;

function Status({ label, res, text }) {
  if (!text.trim()) return <Caption>{label}: nothing pasted yet.</Caption>;
  const bad = res.check.filter((c) => c.found !== c.printed);
  return <div>
    <div className={res.recs.length && !bad.length && res.hasTotals ? 'hub-ok' : 'hub-bad'}>{label}: {res.recs.length} reservations read{res.hasTotals ? (bad.length ? '. Totals do not match the report.' : ', totals match the report.') : '. No totals line found, so I could not cross-check.'}</div>
    {bad.length > 0 && <Bullets items={bad.map((c) => `${c.label}: read ${c.found}, report says ${c.printed}`)} />}
    {res.skipped.length > 0 && <details className="hub-more"><summary>{res.skipped.length} lines not read</summary><div className="hub-pre">{res.skipped.join('\n')}</div></details>}
  </div>;
}

function Drop({ onFiles, busy, loaded }) {
  const [over, setOver] = useState(false);
  const take = (list) => { if (busy) return; const fs = [...(list || [])]; if (fs.length) onFiles(fs); };
  const pick = <label className="file-button hub-pick" data-variant="primary" data-compact="true" aria-disabled={busy}>{busy ? 'Reading…' : loaded ? 'Choose files' : 'Upload'}
    <input type="file" multiple accept=".pdf,.xlsx,.xlsm,.csv,.txt" aria-label="Choose report files" disabled={busy} onChange={(e) => { const l = e.target.files; take(l); e.target.value = ''; }} />
  </label>;
  const drag = { onDragOver: (e) => { e.preventDefault(); if (!busy) setOver(true); }, onDragLeave: () => setOver(false), onDrop: (e) => { e.preventDefault(); setOver(false); if (!busy) take(e.dataTransfer && e.dataTransfer.files); } };
  if (!loaded) return <div className={'hub-drop' + (over && !busy ? ' is-over' : '')} aria-busy={busy} {...drag}>
    <div className="hub-drop-ico"><svg viewBox="0 0 24 24"><path d="M12 15V4m0 0L8 8m4-4l4 4"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></svg></div>
    <div className="hub-drop-tx"><div className="hub-drop-title">{busy ? 'Reading…' : 'Import PDF / Excel report'}</div>
    <div className="hub-meta">Upload guest list or bookings to update today. Everything is read in this page, nothing is uploaded.</div></div>
    {pick}
  </div>;
  return <div className={'hub-drop is-compact' + (over && !busy ? ' is-over' : '')} aria-busy={busy} {...drag}>
    <div className="hub-drop-title">{busy ? 'Reading…' : 'Drop more reports'}</div>
    {pick}
  </div>;
}

// Mockup-style dashboard: greeting stats + Arrivals / Departures / Bookings
// list cards, all computed from the reports saved on this device. No sample
// data: empty sections say so in words. Names never leave the device.
const dInitials = (nm) => { const w = String(nm || '').trim().split(/\s+/).filter(Boolean); return ((w[0] || '?')[0] + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase(); };
// Luxuria-style ops overview: a dark panel of stat cards with big counts,
// mini bar / donut / line charts, a room-availability bar, quick-access
// tiles and service requests. Every number is real data read on this device
// (plain counts, no percentages, no names). A card or chart without real
// data is left out, never faked.
const OV_COL = { ok: '#3ddc97', warn: '#f2994a', bad: '#ef6a62', info: '#8b7cf6', teal: '#2dd4bf', mut: '#5b6785' };
const hourBucket = (list, get) => { const m = new Map(); list.forEach((r) => { const d = new Date(get(r)); if (isNaN(+d)) return; const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', hour12: false }).format(d)) % 24; m.set(h, (m.get(h) || 0) + 1); }); return [...m.keys()].sort((a, b) => a - b).map((h) => ({ h, n: m.get(h) })); };
// OPERA times come as '01:30' or '0305'; bucket them by hour.
const timeHour = (v) => { const m = String(v || '').trim().match(/^(\d{1,2}):?(\d{2})\b/); return m ? +m[1] % 24 : null; };
const hourBucketT = (list, get) => { const m = new Map(); list.forEach((r) => { const h = timeHour(get(r)); if (h === null) return; m.set(h, (m.get(h) || 0) + 1); }); return [...m.keys()].sort((a, b) => a - b).map((h) => ({ h, n: m.get(h) })); };
function OvMiniBars({ points, color }) {
  const max = Math.max(1, ...points.map((p) => p.n));
  return <div className="ov-mini-bars">{points.map((p, i) => <span key={i} style={{ height: Math.max(Math.round((p.n / max) * 100), 8) + '%', background: color }} title={p.h + ':00: ' + p.n} />)}</div>;
}
function OvMiniLine({ points, color }) {
  const max = Math.max(1, ...points.map((p) => p.n)); const W = 120, H = 40, pad = 4;
  const xs = (i) => pad + (i * (W - 2 * pad)) / Math.max(1, points.length - 1);
  const ys = (n) => H - pad - (n / max) * (H - 2 * pad);
  const line = points.map((p, i) => xs(i).toFixed(1) + ',' + ys(p.n).toFixed(1)).join(' ');
  return <svg viewBox={'0 0 ' + W + ' ' + H} className="ov-mini-line" aria-hidden="true"><polyline points={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" /></svg>;
}
function OvMiniDonut({ segs, size }) {
  const total = segs.reduce((a, x) => a + x.n, 0); const R = 20, C = 2 * Math.PI * R; let acc = 0;
  return <svg viewBox="0 0 56 56" className="ov-mini-donut" style={{ width: size || 56 }} role="img" aria-label={segs.map((x) => x.label + ' ' + x.n).join(', ')}>
    <circle cx="28" cy="28" r={R} fill="none" stroke="#262f52" strokeWidth="9" />
    {total > 0 && segs.filter((x) => x.n > 0).map((x, i) => { const frac = x.n / total; const dash = Math.max(frac * C - 1, 0.5); const off = -acc * C; acc += frac;
      return <circle key={i} cx="28" cy="28" r={R} fill="none" stroke={x.color} strokeWidth="9" strokeDasharray={dash + ' ' + (C - dash)} strokeDashoffset={off} transform="rotate(-90 28 28)" />; })}
  </svg>;
}
function OvBoard({ st, go, arrT, depT, up, checkedIn, ik, inH, uniA, uniD }) {
  const [ptab, setPtab] = useState('Purpose');
  const s = overviewStats(); const today = todayIso();
  // 2.7.0 honest empty states: hasData is true only when something was actually
  // read or loaded today (an OPERA dashboard read, an OPERA list, or report
  // rows). With no data at all the KPI tiles show an em dash, never a fake 0;
  // a measured zero with data loaded still shows 0. Demo always has data.
  const demo = isDemo();
  const hasData = demo || !!s.has || (s.dashAt || 0) > 0 || (s.shAt || 0) > 0 || arrT.length > 0 || depT.length > 0;
  const evs = Object.values(evStore.rows).filter((r) => { const t = Date.parse(String(r.at || '')); return !isNaN(t) && dubaiDay(t) === dubaiDay(Date.now()); }).sort((a, b) => (String(a.at) < String(b.at) ? -1 : 1));
  const conf = evs.filter((e) => e.confirmed).length;
  const known = (v) => v !== undefined && v !== null && v !== '';
  // Shared chart data for the desktop dashboard; the mobile dashboard
  // renders its own compact summary from the same source values.
  const arrH = hourBucketT(arrT, (r) => r.arrTime);
  const depH = hourBucketT(depT, (r) => r.depTime);
  // Room availability bar: only the parts the Hub really knows.
  const res = arrT.filter((r) => r.room && !inH(r)).length;
  // Arrivals by day, from the reports saved on this device.
  const dayCounts = daysOf(st, 'A').map((d) => ({ d, n: st.A.filter((r) => r.arr === d).length }));
  // Quick access tiles.
  const tiles = [
    ['To do', s.todoTot ? s.todoTot - s.todoDone : 0, 'M5 12l4 4 10-10', () => openView('todo')],
    ['Room readiness', ((lists.arrivals ? lists.arrivals.rows : [])).filter((r) => !isPM(r.room) && (!r.room || String(r.roomStatus || '').toUpperCase() !== 'INSPECTED')).length, 'M5 12l4 4 10-10M19 5v14', () => openView('ready')],
    ['Work chat', ((chatData.cur && Array.isArray(chatData.cur.requests) ? chatData.cur.requests : [])).filter((r) => !isPM(r.room) && r.type !== 'checkout').length, 'M4 6h16v10H9l-5 4z', () => openView('chat')],
    ['Ask assistant', 0, 'M8 10h.01M12 10h.01M16 10h.01M21 12a8 8 0 1 1-3.5-6.6L21 4l-.6 3.5A8 8 0 0 1 21 12z', () => openAsk()],
  ];
  // Service requests from the work chats the extension read.
  const reqs = ((chatData.cur && Array.isArray(chatData.cur.requests) ? chatData.cur.requests : [])).filter((r) => !isPM(r.room));
  // Guest purpose donut from your check-in events today.
  const pm = new Map(); evs.forEach((e) => { const p = String(e.purpose || '').trim(); if (!p) return; const k = p[0].toUpperCase() + p.slice(1); pm.set(k, (pm.get(k) || 0) + 1); });
  const om = new Map(); ['inhouse', 'arrivals'].forEach((k) => { const L = lists[k]; if (!L || (k === 'arrivals' && lists.inhouse)) return; (L.rows || []).forEach((r) => { const n = String(r.nat || r.country || '').trim(); if (n) om.set(n, (om.get(n) || 0) + 1); }); });
  const originRows = [...om.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const purposes = [...pm.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const P_COL = [OV_COL.teal, OV_COL.info, OV_COL.warn, OV_COL.bad];
  // Desktop (Luxuria mock): every panel keeps its position; a panel without
  // data shows an honest empty state instead of disappearing.
  const num = (v) => (typeof v === 'number' && isFinite(v) ? v : null);
  const occCard = num(s.occRooms) !== null ? num(s.occRooms) : (ik.n || num(s.inhRooms));
  const occCardD = hasData ? occCard : null;
  const availReady = s.vacTot != null ? (s.vacIns || 0) + (s.vacCln || 0) : null;
  const notReady = s.vacTot != null ? (s.vacDty || 0) + (s.vacPick || 0) : (s.haveSt ? s.dty : null);
  const arrTotD = num(s.arrTot) != null ? num(s.arrTot) : (s.arrArrived != null || s.arrExp != null ? (s.arrArrived || 0) + (s.arrExp || 0) : null);
  const arrCardN = arrT.length || arrTotD;
  const depCardN = depT.length || (s.depExp != null || s.depOut != null ? (s.depExp || 0) + (s.depOut || 0) : null);
  // Headline departures definition everywhere: checked out + pending. Extended
  // stays are rows in the list (shown, labelled) but never in the headline count,
  // so the phone hero counts the same total as the cards when a list is the source.
  const depHeroN = uniD && uniD.fromList ? depT.filter((r) => !r.extended).length : depT.length;
  // Chips pair counts from the same source only. When the done-count can legitimately pass the card total
  // (e.g. today's check-ins include non-today arrivals), it is labelled as a today-wide counter instead.
  const ofN = (done, tot, label) => done == null ? null : (tot != null && done <= tot ? done + ' of ' + tot + ' ' + label : done + ' ' + label + ' today');
  const arrSrcLab = arrT.length ? 'from the Arrivals report' : (arrTotD != null ? 'OPERA dashboard' + (s.dashAt ? ' ' + new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(s.dashAt)) : '') : null);
  const depSrcLab = depT.length ? 'from the Departures report' : ((s.depExp != null || s.depOut != null) ? 'OPERA dashboard' + (s.dashAt ? ' ' + new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(s.dashAt)) : '') : null);
  // ITEM 1 — one source of truth on the home screen. When an OPERA list exists for
  // today (uniA/uniD.fromList), the cards show the canonCounts numbers derived from
  // that list's rows — the same dataset as the OPERA panel — labelled with the
  // list's source. The report-store card is only a fallback for when no list
  // exists, and the dashboard aggregates only when neither exists. A card never
  // mixes a total from one dataset with a done-count from another.
  const cc = canonCounts(); const blkA = cc.arrFrom !== 'arrivals list' && cc.arrFrom !== 'the Arrivals report'; const blkD = cc.depFrom !== 'departures list' && cc.depFrom !== 'the Departures report' && cc.depTot != null;
  const repArrived = arrT.filter((r) => /arriv|check/i.test(r.status || '') || inH(r)).length;
  const aCard = uniA && uniA.fromList ? { t: 'Arrivals still to come', n: cc.arr, src: uniA.sourceLabel + (cc.arrLab ? ' ' + cc.arrLab : ''), b: cc.arrArrived != null ? cc.arrArrived + ' arrived · ' + (cc.arrTotal != null ? cc.arrTotal + ' total' : '') : cc.arrNoRoom != null ? cc.ar + ' with room · ' + cc.arrNoRoom + ' without' : null }
    : blkA ? { t: 'Arrivals still to come', n: cc.arr, src: cc.arrFrom + ' ' + cc.arrLab, b: cc.arrArrived != null ? cc.arrArrived + ' arrived · ' + (cc.arrTotal != null ? cc.arrTotal + ' total' : '') : cc.arrNoRoom != null ? cc.ar + ' with room · ' + cc.arrNoRoom + ' without' : null }
    : arrT.length ? { t: 'Arrivals today', n: arrT.length, src: 'from the Arrivals report', b: repArrived ? repArrived + ' of ' + arrT.length + ' checked in' : null }
    : { t: 'Arrivals today', n: arrTotD, src: arrSrcLab, b: s.arrArrived != null && arrTotD != null && s.arrArrived <= arrTotD ? s.arrArrived + ' of ' + arrTotD + ' checked in' : null };
  const dCard = uniD && uniD.fromList ? { t: 'Departures today', n: cc.depTot, src: uniD.sourceLabel + (cc.depLab ? ' ' + cc.depLab : ''), b: (cc.depOut != null ? cc.depOut + ' checked out · ' : '') + cc.dep + ' pending' }
    : blkD ? { t: 'Departures today', n: cc.depTot, src: cc.depFrom + ' ' + cc.depLab, b: (cc.depOut != null ? cc.depOut + ' checked out · ' : '') + cc.dep + ' pending' }
    : depT.length ? { t: 'Departures today', n: depT.length, src: 'from the Departures report', b: null }
    : { t: 'Departures today', n: depCardN, src: depSrcLab, b: s.depOut != null && depCardN != null && s.depOut <= depCardN ? s.depOut + ' of ' + depCardN + ' checked out' : null };
  const topCards = [
    { ...aCard, k: 'arrivals', st: cardStatus('arrivals'), chart: arrH.length > 1 ? <OvMiniBars points={arrH} color={OV_COL.warn} /> : null },
    { k: 'vacant', t: 'Available rooms', n: s.vacTot != null ? s.vacTot : num(s.minAvail), b: s.vacIns != null ? s.vacIns + ' inspected' + (s.vacCln ? ' · ' + s.vacCln + ' clean' : '') : null, chart: s.vacTot != null ? <OvMiniDonut segs={[{ label: 'Available', n: availReady || 0, color: OV_COL.ok }, { label: 'Occupied', n: occCardD || 0, color: OV_COL.warn }, { label: 'Not ready', n: notReady || 0, color: OV_COL.bad }]} /> : null },
    { k: 'revenue', t: 'Room revenue', n: num(s.rev), money: true, b: s.persons ? s.persons + ' persons in house' : (s.totalRev ? 'total AED ' + s.totalRev.toLocaleString('en-US') : null), chart: null },
    { ...dCard, k: 'departures', st: cardStatus('departures'), chart: depH.length > 1 ? <OvMiniLine points={depH} color={OV_COL.teal} /> : null },
  ];
  // 2.7.0: one source line under the KPI tiles — the freshest OPERA read the
  // board already tracks (dashboard, assistant read or list), Dubai time.
  const freshAt = Math.max(s.dashAt || 0, s.shAt || 0, cc.latest || 0);
  const srcLine = demo ? 'Demo data' : freshAt ? 'Source: OPERA feed · updated ' + new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(freshAt)) : hasData ? 'Source: reports loaded on this device' : 'No OPERA data yet';
  // Reservation chart: arrivals vs departures per stored day (stacked).
  const dA = dayCounts.map((x) => ({ k: x.d, n: x.n }));
  const dD = daysOf(st, 'D').map((d) => ({ k: d, n: st.D.filter((r) => r.dep === d).length }));
  // Daily counts kept on this device (numbers only, no guest data), up to 8 days.
  const HK = 'hub.daycounts.v1'; let hist: any = {}; try { hist = JSON.parse(localStorage.getItem(HK) || '{}') || {}; } catch (e) {}
  const tDay = dubaiDay(Date.now());
  const stA = (k) => (dA.find((x) => x.k === k) || { n: 0 }).n, stD = (k) => (dD.find((x) => x.k === k) || { n: 0 }).n;
  const todayA = arrT.length || num(s.arrTot) || 0, todayD = depHeroN || ((s.depExp != null || s.depOut != null) ? (s.depExp || 0) + (s.depOut || 0) : 0);
  const cur: any = { ...hist }; [...new Set([...dA.map((x) => x.k), ...dD.map((x) => x.k)])].forEach((k: any) => { if (stA(k) || stD(k)) cur[k] = { a: Math.max(stA(k), (cur[k] || {}).a || 0), d: Math.max(stD(k), (cur[k] || {}).d || 0) }; });
  if (todayA || todayD) cur[tDay] = { a: Math.max(todayA, (cur[tDay] || {}).a || 0), d: Math.max(todayD, (cur[tDay] || {}).d || 0) };
  const dKeys = Array.from({ length: 8 }, (_, i) => { const t = Date.parse(tDay + 'T12:00:00Z') - (7 - i) * 864e5; return new Date(t).toISOString().slice(0, 10); });
  const dSerAll = dKeys.map((k) => ({ k, a: (cur[k] || {}).a || 0, d: (cur[k] || {}).d || 0, has: !!cur[k] }));
  // Phase 6: the chart only shows days that actually have saved counts — an 8-day axis
  // with one day of data implied a week of history that does not exist.
  const dSer = dSerAll.filter((x) => x.has);
  useEffect(() => { try { const keep: any = {}; Object.keys(cur).sort().slice(-8).forEach((k) => { keep[k] = cur[k]; }); localStorage.setItem(HK, JSON.stringify(keep)); } catch (e) {} });
  const dMax = Math.max(1, ...dSer.map((x) => x.a + x.d));
  const resN = arrT.length ? res : (lists.arrivals && lists.arrivals.rows ? lists.arrivals.rows.filter((r) => r.room && !r.ciBy).length : null);
  const availQ = [
    { label: 'Occupied', n: occCardD, color: OV_COL.warn },
    { label: 'Reserved', n: resN, color: '#e8c07d' },
    { label: 'Available', n: availReady, color: OV_COL.ok },
    { label: 'Not ready', n: notReady, color: OV_COL.bad },
  ];
  const availQTot = availQ.reduce((a, x) => a + (x.n || 0), 0);
  // Phone home (mock design): navy hero with today's counts, gold quick
  // actions, shift overview card. Same real numbers as the desktop panel.
  const hr = +new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', hour12: false }).format(new Date());
  const greet = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
  const shiftName = hr >= 6 && hr < 14 ? 'Morning shift' : hr >= 14 && hr < 22 ? 'Evening shift' : 'Night shift';
  const pend = s.todoTot ? s.todoTot - s.todoDone : null;
  const occN = hasData ? (ik.n || (known(s.inhRooms) ? +s.inhRooms : null)) : null;
  const hasA = arrT.length > 0 || st.A.length > 0 || !!lists.arrivals;
  const hasD = depT.length > 0 || st.D.length > 0 || !!lists.departures;
  const mTiles = [
    ['Arrivals', 'M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3', () => openView('arrivals')],
    ['Daily Report', 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M16 13H8M16 17H8M10 9H8', () => openView('reports')],
    ['In-House', 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8', () => openView('inhouse')],
    ['Departures', 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9', () => openView('departures')],
    ['Ask assistant', 'M4 6h16v10H9l-5 4z', () => openAsk()],
    ['Guest Notes', 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM9 8h6M9 12h6', () => nav(2)],
    ['Handover', 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z', () => nav(1)],
  ];
  const mobile = <div className="ov-only-ph"><div className="ovm">
    <div className="ovm-hero">
      <div className="ovm-hi"><span className="ovm-ava"><svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21v-1a8 8 0 0 1 16 0v1"/></svg></span><div><b>{greet}</b><span>Welcome to your dashboard</span></div></div>
      <div className="ovm-ov"><h4>TODAY'S OVERVIEW</h4>
        <div className="ovm-grid">
          <div><b>{hasD ? depHeroN : '—'}</b><span>{uniD && uniD.fromList && uniD.source === 'opera' ? 'Departures from OPERA' : 'Departures on report'}</span></div>
          <div><b>{hasA ? arrT.length : '—'}</b><span>{uniA && uniA.fromList && uniA.source === 'opera' ? 'Arrivals from OPERA' : 'Arrivals on report'}</span></div>
          <div><b>{pend !== null ? pend : '—'}</b><span>Pending tasks</span></div>
          <div><b>{occN !== null ? occN : '—'}</b><span>Occupancy, rooms</span></div>
        </div>
      </div>
    </div>
    <div className="ovm-qa-h"><h3>Quick Actions</h3></div>
    <div className="ovm-tiles">{mTiles.map(([label, d, fn], i) => <button type="button" className="ovm-tile" key={i} onClick={fn}><svg viewBox="0 0 24 24"><path d={d} /></svg><span>{label}</span></button>)}</div>
    <button type="button" className="ov-sheet-cta" onClick={() => openView('sheet')}><span className="ov-sheet-t"><b>Guest sheet</b><small>{guestSheetCount() ? guestSheetCount() + ' guest' + (guestSheetCount() === 1 ? '' : 's') + ' · the rooms you checked in, same columns as your sheet' : 'The rooms you checked in — open a reservation in OPERA and it lands here'}</small></span><span className="ov-sheet-go">Open sheet ›</span></button>
    <div className="ovm-shift">
      <div className="ovm-shift-h"><span className="ovm-active">Active</span><h3>Shift Overview</h3></div>
      <p className="ovm-shift-s">{shiftName} · Front Office</p>
      <p className="ovm-shift-n">{[s.ci ? s.ci + ' check-ins today' : '', s.enr ? s.enr + ' enrollment' + (s.enr > 1 ? 's' : '') : '', s.upN ? s.upN + ' upsell' + (s.upN > 1 ? 's' : '') : '', pend ? pend + ' task' + (pend > 1 ? 's' : '') + ' open' : ''].filter(Boolean).join(' · ') || 'No shift activity yet today'}</p>
      <button type="button" className="ovm-shift-go" onClick={() => openView('todo')}>Shift handover and pending tasks<svg viewBox="0 0 24 24"><path d="M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z"/></svg></button>
    </div>
  </div></div>;
  return <>{mobile}<div className="ov-only-pc"><div className="ov-lux">
    <div className="ov-lux-cards">{topCards.map((c, i) => <div className="ov-lux-card ov-tap" key={i} role="button" tabIndex={0} aria-label={c.t} onClick={() => openView("d:" + c.k)} onKeyDown={(e) => { if (e.key === "Enter") openView("d:" + c.k); }}>
      <div className="ov-lux-cl"><small>{c.t}</small><b>{!hasData || c.n == null ? '—' : c.money ? 'AED ' + c.n.toLocaleString('en-US') : c.n}</b>{hasData && c.b && c.n != null ? <span className="ov-lux-badge t-ok">{c.b}</span> : null}{hasData && c.src && c.n != null ? <span className="ov-lux-src">{c.src}</span> : null}{hasData && c.n != null ? <StatusPill st={c.st} /> : null}{!hasData ? <span className="ov-lux-sub">No OPERA data yet</span> : c.n == null ? <span className="ov-lux-sub">no data yet</span> : null}</div>
      {hasData && c.n != null && c.chart ? <div className="ov-lux-cr">{c.chart}</div> : null}
    </div>)}</div>
    <p className="ov-lux-srcline">{srcLine}</p>
    <button type="button" className="ov-sheet-cta" onClick={() => openView('sheet')}><span className="ov-sheet-t"><b>Guest sheet</b><small>{guestSheetCount() ? guestSheetCount() + ' guest' + (guestSheetCount() === 1 ? '' : 's') + ' · the rooms you checked in, same columns as your sheet' : 'The rooms you checked in — open a reservation in OPERA and it lands here'}</small></span><span className="ov-sheet-go">Open sheet ›</span></button>
    <div className="ov-lux-mid">
      <div className="ov-lux-panel"><h3>Room availability</h3>
        {(s.dashAt || s.shAt) ? <p className="ov-lux-sub">OPERA read {new Date(Math.max(s.dashAt || 0, s.shAt || 0)).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' })}</p> : null}
        <div className="ov-avail">{availQTot ? availQ.map((x, i) => x.n ? <span key={i} style={{ width: Math.max((x.n / availQTot) * 100, 4) + '%', background: x.color }} /> : null) : <span style={{ width: '100%', background: '#262f52' }} />}</div>
        <div className="ov-avail-grid">{availQ.map((x, i) => <div key={i}><b>{x.n == null ? '—' : x.n}</b><small><i style={{ background: x.color }} />{x.label}</small></div>)}</div>
      </div>
      <div className="ov-lux-panel ov-lux-wide"><h3>Reservation</h3>
        <p className="ov-lux-sub"><i className="ov-lg" style={{ background: OV_COL.info }} />Arrivals<i className="ov-lg" style={{ background: '#e8c07d' }} />Departures, per day{dSer.length ? ' · ' + dSer.length + (dSer.length === 1 ? ' day of data so far' : ' days of data') : ''}</p>
        {dSer.length ? <div className="ov-daybars">{dSer.map((x, i) => <div className="ov-daybar" key={i}><b>{x.a + x.d}</b><div className="ov-daybar-c ov-stack"><span style={{ height: Math.max(Math.round((x.a / dMax) * 100), x.a ? 4 : 0) + '%', background: OV_COL.info }} /><span style={{ height: Math.max(Math.round((x.d / dMax) * 100), x.d ? 4 : 0) + '%', background: '#e8c07d' }} /></div><small>{x.k.slice(5).split('-').reverse().join('/')}</small></div>)}</div> : <p className="ov-lux-sub">no data yet</p>}
      </div>
    </div>
    <div className="ov-lux-row">
      <div className="ov-lux-panel"><h3>Quick access</h3>
        <div className="ov-tiles">{tiles.map(([label, n, d, fn], i) => <button type="button" className="ov-tile" key={i} onClick={fn}>
          <span className="ov-tile-ic"><svg viewBox="0 0 24 24"><path d={d} /></svg>{n ? <em>{n}</em> : null}</span><span className="ov-tile-tx">{label}</span>
        </button>)}</div>
      </div>
      <div className="ov-lux-panel"><h3>Service requests</h3>
        <div className="ov-svc3"><div><b>{s.todoTot ? s.todoTot - s.todoDone : 0}</b><small>Pending</small></div><div><b>{reqs.length}</b><small>In progress</small></div><div><b>{s.late || 0}</b><small>High priority</small></div></div>
        {reqs.length ? reqs.slice(-3).reverse().map((r, i) => <div className="ov-req" key={i}><b>{r.room ? 'Room ' + String(r.room).replace(/^0+(?=\d)/, '') : 'No room'}</b><span>{[r.type, r.time].filter(Boolean).join(' · ')}</span></div>) : <p className="ov-lux-sub">no open requests read from the work chats yet</p>}
        <button type="button" className="ov-link" onClick={() => openView('todo')}>Open to do</button>
      </div>
      <div className="ov-lux-panel"><h3>Guest {ptab.toLowerCase()}</h3>
        <div className="ov-tabs">{['Purpose', 'Origin', 'Age'].map((t) => <button key={t} type="button" className={ptab === t ? 'on' : ''} onClick={() => setPtab(t)}>{t}</button>)}</div>
        {(() => { const src = ptab === 'Purpose' ? purposes : ptab === 'Origin' ? originRows : []; const tot = src.reduce((a, x) => a + x[1], 0);
          return src.length ? <div className="ov-purpose"><div className="ov-donut-wrap"><OvMiniDonut segs={src.map((x, i) => ({ label: x[0], n: x[1], color: P_COL[i % P_COL.length] }))} size={84} /><div className="ov-donut-c"><b>{tot}</b><small>guests</small></div></div>
            <ul className="ov-legend">{src.map((x, i) => <li key={i}><i style={{ background: P_COL[i % P_COL.length] }} />{x[0]}<b>{x[1]}</b></li>)}</ul></div> : <p className="ov-lux-sub">no data yet{ptab === 'Age' ? ' (OPERA lists do not give age)' : ''}</p>; })()}
      </div>
    </div>
  </div></div></>;
}
function Dashboard({ st, go }) {
  const [sel, setSel] = useState(null);
  useEffect(() => { if (!sel) return; const f = (e) => { if (e.key === 'Escape') setSel(null); }; window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f); }, [sel]);
  const [, hb] = useState(0); useEffect(() => { const f = () => hb((n) => n + 1); window.addEventListener('hub-page', f); return () => window.removeEventListener('hub-page', f); }, []);
  const ik = inhouseKeys(); const nr = (v) => String(v || '').replace(/^0+(?=\d)/, '');
  const inH = (r) => { const c = String(r.conf || '').replace(/\D/g, ''); return (c && ik.conf.has(c)) || (!c && r.room && ik.room.has(nr(r.room))); };
  const today = todayIso();
  // ITEM 1: home Arrivals/Departures come from the ONE resolver (unified.ts) —
  // the OPERA lists dataset when a list exists for today, else the report store.
  const uniA = homeRows('arrivals', st, today);
  const uniD = homeRows('departures', st, today);
  const arrT = uniA.rows;
  const depT = uniD.rows;
  const up = st.A.filter((r) => r.arr > today).sort((a, b) => (a.arr < b.arr ? -1 : 1));
  const checkedIn = Math.max(arrT.filter((r) => /arriv|check/i.test(r.status || '') || inH(r)).length, ik.opCi);
  const empty = !arrT.length && !depT.length && !up.length && !st.A.length && !st.D.length;
  const row = (r, i, kind) => {
    const time = kind === 'dep' ? r.depTime : r.arrTime;
    const g = (+r.adl || 0) + (+r.chl || 0);
    const meta = [r.room ? 'Room ' + String(r.room).replace(/^0+(?=\d)/, '') : (r.lastRoom ? 'Was room ' + r.lastRoom : 'No room yet'), time, g ? g + ' guest' + (g > 1 ? 's' : '') : '', kind === 'book' ? show(r.arr) : ''].filter(Boolean).join(' · ');
    return <button type="button" className="hub-lcard" key={i} aria-label={'Open room ' + (r.room || 'details')} onClick={() => setSel({ r, kind })}>
      <div className={'hub-ava a' + (i % 3)}>{dInitials(r.name || r.nameRaw)}</div>
      <div className="hub-ltx"><b>{who(r)}</b><span>{meta}</span></div>
      <span className={'hub-st-pill k-' + kind}>{kind === 'arr' && inH(r) ? 'Checked in' : r.status || (kind === 'arr' ? 'Arriving' : kind === 'dep' ? 'Departed' : 'Confirmed')}</span>
    </button>;
  };
  const sec = (title, list, kind, emptyMsg, srcLabel) => <div className="hub-dsec" key={kind}>
    <div className="hub-dsec-h"><h3>{title} · {list.length} {kind === 'book' ? 'upcoming' : 'today'}{srcLabel ? <span className="hub-src-lab">{srcLabel}</span> : null}</h3>{list.length > 0 && <button type="button" className="hub-seeall" onClick={() => go('Details')}>See all</button>}</div>
    {list.length === 0 ? <div className="hub-dempty">{emptyMsg}</div> : list.slice(0, 3).map((r, i) => row(r, i, kind))}
  </div>;
  const drawer = sel ? (() => { const r = sel.r; const g = (+r.adl || 0) + (+r.chl || 0);
    const kv = (k, v) => (v === undefined || v === null || v === '' ? null : <div className="hub-drawer-kv" key={k}><span>{k}</span><b>{String(v)}</b></div>);
    return <><div className="hub-drawer-back" onClick={() => setSel(null)} />
    <aside className="hub-drawer" role="dialog" aria-label={'Room ' + (r.room || '') + ' details'}>
      <div className="hub-drawer-head"><div><div className="hub-drawer-room">{r.room ? String(r.room).replace(/^0+(?=\d)/, '') : '—'}</div>
        <small>{sel.kind === 'arr' ? 'Arrival' : sel.kind === 'dep' ? 'Departure' : 'Booking'}{r.status ? ' · ' + r.status : ''}</small></div>
        <button type="button" className="hub-drawer-close" aria-label="Close room details" onClick={() => setSel(null)}>×</button></div>
      <div className="hub-drawer-sec"><h4>Stay</h4>
        {kv('Guest', who(r))}{kv('Arrival', [r.arr && show(r.arr), r.arrTime].filter(Boolean).join(' · '))}
        {kv('Departure', [r.dep && show(r.dep), r.depTime].filter(Boolean).join(' · '))}
        {kv('Nights', r.nts)}{kv('Guests', g || '')}{kv('Room type', r.roomType)}{kv('Rate', r.rate)}{kv('Pay', r.pay)}
        {kv('Company', r.company)}{kv('Block', r.block)}{kv('Confirmation', r.conf)}</div>
      {(r.notes || []).length ? <div className="hub-drawer-sec"><h4>Notes</h4><p className="st-m">{r.notes.join('. ')}</p></div> : null}
      <div className="hub-drawer-acts">
        <button type="button" className="pri" onClick={() => { setSel(null); go('Details'); }}>Open in Details</button>
        <button type="button" onClick={() => { setSel(null); openView(sel.kind === 'dep' ? 'departures' : 'arrivals'); }}>Open OPERA list</button>
        <button type="button" onClick={() => setSel(null)}>Close</button>
      </div>
    </aside></>; })() : null;
  return <Group label="Today at a glance">
    <OvBoard st={st} go={go} arrT={arrT} depT={depT} up={up} checkedIn={checkedIn} ik={ik} inH={inH} uniA={uniA} uniD={uniD} />
    <NeedsCard />
    <AlertsCard />
    <div className="hub-home-grid">
      <div className="hub-home-main">
        {empty ? <div className="hub-dempty">Nothing saved yet. Drop today's Arrivals and Departures reports in the box above and your day shows up here.</div>
          : <>{sec('Arrivals', arrT, 'arr', 'No arrivals saved for today.', uniA.sourceLabel)}{sec('Departures', depT, 'dep', 'No departures saved for today.', uniD.sourceLabel)}{sec('Bookings', up, 'book', 'No upcoming bookings saved.', 'from the Arrivals report')}</>}
      </div>
      <div className="hub-home-rail">
        <VipToday />
        <div className="d-card al-card"><h3>Wake-up calls <span className="al-n">{wakeupCount()}</span></h3>
          <p className="st-m">{wakeupDue().length ? wakeupDue().length + ' due now. ' : ''}Today's calls, kept on this device only.</p>
          <div className="st-btns"><button type="button" className="pri" onClick={() => openView('wakeup')}>Open wake-up calls</button></div></div>
        <ExtensionsCard />
      </div>
    </div>
    <ReportsChecklist />
    <RoomNotesCard />
    <CheckedInToday />
    <WarningsCard />
    <p className="hub-ver">Front Desk Hub v{String(window.__HUB_VERSION__ || '-')}</p>
    {drawer}
  </Group>;
}

function Banner() {
  const [errs, setErrs] = useState([]);
  const [env, setEnv] = useState('');
  React.useEffect(() => {
    const add = (m) => setErrs((o) => (o.includes(m) ? o : [...o, m].slice(-3)));
    const a = (e) => add(`Page error: ${e.message || e}`); const b = (e) => add(`Page error: ${e.reason && e.reason.message ? e.reason.message : e.reason}`);
    window.addEventListener('error', a); window.addEventListener('unhandledrejection', b);
    const miss = ['structuredClone', 'DecompressionStream', 'Promise'].filter((k) => typeof window[k] === 'undefined');
    setEnv(miss.length ? `This browser lacks: ${miss.join(', ')}. Use a current Chrome or Edge.` : '');
    return () => { window.removeEventListener('error', a); window.removeEventListener('unhandledrejection', b); };
  }, []);
  return <div>
    {env && <div className="hub-bad">{env}</div>}
    {errs.map((m, i) => <div key={i} className="hub-bad">{m} (the page may need a reload, Ctrl+F5)</div>)}
  </div>;
}

function Loaded({ items }) {
  if (!items.length) return null;
  return <div className="hub-loaded">{items.map((it, i) => <div key={i} className={'hub-chip' + (it.error ? ' is-bad' : '')}><b>{it.error ? '!' : '✓'}</b><span><i>{it.name}</i>{it.error ? it.error : it.label}</span></div>)}</div>;
}

function PasteMany({ onRead }) {
  const [t, setT] = useState('');
  return <div>
    <Paragraph>Paste one report or several at once. The hub finds where each one starts and works out which is which.</Paragraph>
    <label className="hub-label" htmlFor="hub-many">All reports</label>
    <textarea id="hub-many" className="hub-box" spellCheck={false} value={t} onChange={(e) => setT(e.target.value)} placeholder="Paste Arrivals, Departures, Traces, In-house, Journal, Activity Log, Immigration, one after the other" />
    <div className="hub-actions">
      <FileButton variant="primary" compact onClick={() => { onRead(t); setT(''); }}>Read pasted reports</FileButton>
      <FileButton variant="ghost" compact onClick={() => setT('')}>Clear box</FileButton>
    </div>
    <Caption>Excel files (transaction report, check-in log) cannot be pasted as text. Use the file drop for those.</Caption>
  </div>;
}

function Paste({ at, setAt, dt, setDt, ar, dr, setItems }) {
  return <div>
    <Paragraph>Paste the report text in the boxes. Reading updates as you paste.</Paragraph>
    <div className="hub-grid two">
      <div><label className="hub-label" htmlFor="hub-a">Arrivals: Detailed</label>
        <textarea id="hub-a" className="hub-box" spellCheck={false} value={at} onChange={(e) => setAt(e.target.value)} placeholder="Paste the Arrivals: Detailed report here" />
        <Status label="Arrivals" res={ar} text={at} /></div>
      <div><label className="hub-label" htmlFor="hub-d">Departures</label>
        <textarea id="hub-d" className="hub-box" spellCheck={false} value={dt} onChange={(e) => setDt(e.target.value)} placeholder="Paste the Departures report here" />
        <Status label="Departures" res={dr} text={dt} /></div>
    </div>
    <div className="hub-actions">
      <FileButton variant="secondary" compact onClick={() => { setAt(sampleArrivals()); setDt(sampleDepartures()); }}>Load fake demo data</FileButton>
      <FileButton variant="ghost" compact onClick={() => { setAt(''); setDt(''); setItems([]); }}>Clear both</FileButton>
    </div>
    <Caption>Reload or close this tab and everything loaded is gone. Names and companies are separated by spacing in the text, so check the totals line after each load. Excel versions of these reports are read cell by cell and may need a check.</Caption>
  </div>;
}

const Seg = ({ value, set, options }) => <div className="hub-seg">{options.map((o) => <button key={o} type="button" aria-pressed={value === o} onClick={() => set(o)}>{o}</button>)}</div>;
const Stat = ({ n, l }) => <div><b>{n}</b><span>{l}</span></div>;
const Empty = ({ title, children }) => <Callout title={title} tone="note">{children}</Callout>;

function ZeroToggle({ on, setOn, mode, setMode, hidden, dropped, kept }) {
  return <div className="hub-zero">
    <label className="hub-check"><input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} /> Hide long stay rooms (rooms with 0 fee)</label>
    {on && <Seg value={mode} set={setMode} options={ZERO_MODES} />}
    {dropped.length > 0 && <Caption>{dropped.length} extra 0-fee rows removed beside a paid row in the same room ({dropped.map((x) => `${x.room} ${x.side}`).join(', ')}).</Caption>}
    <Caption>{on ? `${hidden.length} rooms hidden: ${mode === ZERO_MODES[0] ? 'the fee is 0 in both the portal block and the OPERA block' : 'the fee is 0 in the portal block or in the OPERA block (this also hides rooms where OPERA shows 0 and the portal shows a fee)'}.${hidden.length ? ' Rooms: ' + hidden.map((e) => e.room).join(', ') + '.' : ''}` : 'Nothing is hidden. Long stay rooms are shown in their own section on the Problems tab.'}</Caption>
  </div>;
}

const FEE_RULES = RULES.filter((r) => r.id !== 'name');
function Fees({ td, zero }) {
  const [f, setF] = useState('All');
  if (!td) return <Group label="Fee check"><Empty title="No transaction report loaded">Drop the Hotel Transaction Report (Excel) above. It has the portal block on the left and the OPERA block on the right.</Empty><FeeRules /></Group>;
  const ids = FEE_RULES.map((r) => r.id);
  const issues = (e) => e.issues.filter((i) => ids.includes(i.id));
  const count = (id) => td.rooms.filter((e) => e.issues.some((i) => i.id === id)).length;
  const shown = td.rooms.filter((e) => issues(e).length && (f === 'All' || issues(e).some((i) => i.label === f)));
  const totalsOk = td.printed.portal === undefined ? null : td.printed.portal === td.portalSum && td.printed.opera === td.operaSum;
  const text = tdCopyText({ ...td, rooms: td.rooms.map((e) => ({ ...e, issues: issues(e) })) });
  return <Group label="Fee check">
    {zero}
    <Paragraph>{td.period ? `Report date ${td.period}. ` : ''}Portal rows {td.portalRows}, OPERA rows {td.operaRows}. Fees add up to {td.portalSum} in the portal block and {td.operaSum} in the OPERA block.{totalsOk === null ? '' : totalsOk ? ' Both match the printed total.' : ` The printed totals are ${td.printed.portal} and ${td.printed.opera}, which do not match.`} Names are on the TD problems tab.</Paragraph>
    <div className="hub-stat"><Stat n={td.rooms.filter((e) => issues(e).length).length} l="Rooms with a fee difference" /><Stat n={count('fee')} l="Fee mismatches" /><Stat n={count('onlyPortal')} l="Only in portal" /><Stat n={count('onlyOpera')} l="Only in OPERA" /></div>
    <div className="hub-bar"><Seg value={f} set={setF} options={['All', ...FEE_RULES.map((r) => r.label)]} /></div>
    <div className="hub-list">{shown.map((e) => <div className="hub-card" key={e.room}>
      <div className="hub-card-top"><div className="hub-card-name">Room {e.room}{e.accountLike ? ' (looks like an account code)' : ''}</div></div>
      {issues(e).map((i) => <div className="hub-meta" key={i.id}><span className="hub-tag">{i.label}</span> {i.text}</div>)}
    </div>)}</div>
    {!shown.length && <Caption>No rooms in this view.</Caption>}
    <div className="hub-actions"><CopyButton text={text} label="Copy list of fee differences" variant="secondary" compact /></div>
    <FeeRules />
  </Group>;
}
function FeeRules() {
  return <details className="hub-more"><summary>What counts as a fee difference</summary>
    <Paragraph>These are my assumptions, one per rule. Tell Instinct to change, remove or add a rule.</Paragraph>
    <Bullets items={FEE_RULES.map((r) => `${r.label}: ${r.how}`)} />
    <Caption>Rooms are matched by room number. A row that only has an OPERA code such as 9004 (the code pattern is set in diff.ts) and no portal row is listed under Only in OPERA and marked as looking like an account code.</Caption>
  </details>;
}

function Names({ td }) {
  const [f, setF] = useState('To check');
  const all = useMemo(() => (td ? td.rooms.flatMap(nameRows) : []), [td]);
  if (!td) return <Group label="Name check"><Empty title="No transaction report loaded">Drop the Hotel Transaction Report (Excel) above. Each room's portal name is compared with its OPERA name.</Empty><NameRules /></Group>;
  const n = (s) => all.filter((r) => r.status === s).length;
  const accounts = n('Account row');
  const rows = all.filter((r) => (f === 'All rooms' ? true : f === 'To check' ? r.status !== 'Match' && r.status !== 'Account row' : f === 'Close match' ? r.status === 'Close match' : f === 'Partial' ? r.status === 'Partial' : f === 'No match' ? r.status === 'No match' : false));
  const cls = (s) => (s === 'Match' ? 'hub-ok' : s === 'Partial' || s === 'Close match' ? 'hub-warn' : s === 'Account row' ? 'hub-meta' : 'hub-bad');
  return <Group label="Name check">
    <Paragraph>Portal guest name against OPERA guest name for each room{td.period ? `, report date ${td.period}` : ''}. {all.length - accounts} names compared.</Paragraph>
    <div className="hub-stat"><Stat n={n('Match')} l="Match" /><Stat n={n('Close match')} l="Close match" /><Stat n={n('Partial')} l="Partial: shares a word" /><Stat n={n('No match')} l="No match" /><Stat n={n('No portal name')} l="OPERA name, no portal name" /></div>
    <div className="hub-bar"><Seg value={f} set={setF} options={['To check', 'Close match', 'Partial', 'No match', 'All rooms']} /></div>
    <Caption>{rows.length} rows shown.{accounts ? ` ${accounts} account or group rows (9xxx codes) are left out, they have no guest name in the portal.` : ''}</Caption>
    <div className="hub-list">{rows.map((r, i) => <div className="hub-card" key={i}>
      <div className="hub-card-top"><div className="hub-card-name">Room {r.room}</div><div className={cls(r.status)}>{r.status}</div></div>
      <div className="hub-meta">Portal: {r.portal || 'none'}</div>
      <div className="hub-meta">OPERA: {r.opera || 'none'}</div>
    </div>)}</div>
    <div className="hub-actions"><CopyButton text={namesCopyText(td)} label="Copy list of names to check" variant="secondary" compact /></div>
    <NameRules />
  </Group>;
}
function NameRules() {
  return <details className="hub-more" open><summary>How names are matched</summary>
    <Bullets items={[
      'Match: every word of the shorter name is found in the other name. Order does not matter, so "Saleh,Muqbel,Mr." matches "Muqbel Musleh Naji Musleh Saleh". Capital letters, commas, hyphens, accents and titles (Mr, Mrs, Ms, Dr) are ignored.',
      'Close match: not exact, but every word of the shorter name has a near twin in the other name. A near twin is one letter different (Karifala / Karifalla), the start of the other word (Sale / Saleh, Matt / Matthew), or two words written as one (Abdul Rehman / Abdulrehman). Shown separately so you can still see it.',
      'Partial: not exact or close, but at least one word is shared. Usually a spelling difference, a short or cut-off name, or a different guest in the same room. Worth a look.',
      'No match: no word in common.',
      'Exact Match stays strict. Close match is the looser tier and never hidden: it has its own count and filter, and is included in the copied list.',
    ]} />
    <Caption>Tell Instinct if the Close match tier is too loose or too strict and it will be changed.</Caption>
  </details>;
}

function exportSheets({ td, tdAll, hidden, mode, money, moneyText, pax, paxText, names, nameText, rooms, longStay, longText }) {
  const P = [['Front desk problems'], [td && td.period ? `Transaction report date ${td.period}` : '']];
  const bold = new Set([0]);
  const head = (t) => { P.push([]); bold.add(P.length); P.push([t]); bold.add(P.length - 1); };
  head(td ? `Money: fee differences (${money.length} rooms)` : 'Money: transaction report not loaded');
  if (td) { P.push(['Room', 'Reason']); bold.add(P.length - 1); money.forEach((e) => P.push([e.room, moneyText(e)])); if (hidden.length) P.push(['', `${hidden.length} rooms with 0 fee are hidden (${mode}). See the Hidden rooms sheet.`]); }
  if (td) { head(`Long stay: 0 fee on both sides (${longStay.length} rooms)`); P.push(['Room', 'Reason']); bold.add(P.length - 1); longStay.forEach((e) => P.push([e.room, longText(e)])); }
  head(rooms ? `Guest count: OPERA against VICAS (${pax.length} rooms)` : 'Guest count: not loaded');
  if (rooms) { P.push(['Room', 'Reason', 'OPERA', 'VICAS', 'Status']); bold.add(P.length - 1); pax.forEach((r) => P.push([r.room, paxText(r), r.opera, r.vicas, r.status])); }
  head(td ? `Names to check (${names.length})` : 'Names to check: not loaded');
  if (td) { P.push(['Room', 'Portal name', 'OPERA name', 'Result']); bold.add(P.length - 1); names.forEach((r) => P.push([r.room, r.portal, r.opera, r.status])); }
  const sheets = [{ name: 'Problems', rows: P, widths: [10, 70, 24, 10, 18], boldRows: bold }];
  if (td) {
    const T = [['Transaction ID', 'Room No', 'Guest Name', 'TD Fees', '', 'ROOM', 'GUEST_FULL_NAME', 'TD Fees', 'Code']]; let ps = 0; let os = 0;
    td.rooms.forEach((e) => { const n = Math.max(e.p.length, e.o.length); for (let i = 0; i < n; i++) { const p = e.p[i]; const o = e.o[i]; if (p) ps += p.fee || 0; if (o) os += o.fee || 0; T.push([p ? p.tid : '', p ? p.room : '', p ? p.name : '', p ? p.fee : null, '', o ? o.room : '', o ? o.name : '', o ? o.fee : null, o ? o.code : '']); } });
    T.push([]); T.push(['Total', '', '', ps, '', '', '', os, '']);
    sheets.push({ name: 'Transaction report', rows: T, widths: [22, 10, 34, 9, 3, 9, 34, 9, 8], boldRows: new Set([0, T.length - 1]) });
    const H = [['Room', 'Portal fee', 'OPERA fee', 'Reason hidden']]; hidden.forEach((e) => { const f = feeSums(e); H.push([e.room, f.p, f.o, mode]); });
    (tdAll.dropped || []).forEach((x) => H.push([x.room, '', '', `0-fee row removed beside a paid row (${x.side}: ${x.name})`]));
    sheets.push({ name: 'Hidden rooms', rows: hidden.length || (tdAll.dropped || []).length ? H : [['No rooms hidden']], widths: [10, 12, 12, 24], boldRows: new Set([0]) });
  }
  return sheets;
}

function Problems({ td, tdAll, rooms, half, zero, hidden, mode, longStay }) {
  const feeIds = ['fee', 'onlyPortal', 'onlyOpera'];
  const money = td ? td.rooms.filter((e) => !zeroHidden(e, ZERO_MODES[0]) && (e.issues.some((i) => feeIds.includes(i.id)) || zeroProblem(e))) : [];
  const moneyText = (e) => (zeroProblem(e) && !e.issues.some((i) => feeIds.includes(i.id)) ? 'Fee is 0 on both sides but the names differ (see Names)' : '') || e.issues.filter((i) => feeIds.includes(i.id)).map((i) => (i.id === 'fee' ? i.text : i.id === 'onlyOpera' ? (e.accountLike ? 'In OPERA only, looks like an account or group code' : 'In OPERA only, not in the portal report') : 'In the portal report only, not in OPERA') + (e.moved ? (i.id === 'onlyOpera' ? ` (the OPERA Journal says the guest moved from room ${e.moved}, the portal has it under room ${e.moved})` : ` (the OPERA Journal says the guest moved, OPERA posted it under room ${e.moved})`) : '')).join('; ');
  const longText = (e) => { const f = feeSums(e); return `Long stay: fee 0 (portal ${f.p}, OPERA ${f.o})${!e.p.length ? ', not in the portal report' : !e.o.length ? ', not in OPERA' : ', names match'}`; };
  const pax = rooms ? rooms.rows.filter((r) => r.status !== 'OK') : [];
  const paxText = (r) => (r.diff < 0 ? `VICAS has more guests than OPERA (OPERA ${r.opera}, VICAS ${r.vicas})` : `OPERA has more guests than VICAS (OPERA ${r.opera}, VICAS ${r.vicas})`);
  const names = tdAll ? tdAll.rooms.flatMap(nameRows).filter((r) => r.status !== 'Match' && r.status !== 'Account row') : [];
  const nameText = (r) => `Portal "${r.portal || '-'}", OPERA "${r.opera || '-'}" (${r.status.toLowerCase()})`;
  const copy = [
    td ? `MONEY: fee differences (${money.length} rooms${hidden.length ? `, ${hidden.length} rooms with 0 fee hidden (${mode})` : ''})` : 'MONEY: transaction report not loaded',
    ...money.map((e) => `${e.room}: ${moneyText(e)}`),
    '',
    td ? `LONG STAY: 0 fee on both sides (${longStay.length} rooms)` : '',
    ...longStay.map((e) => `${e.room}: ${longText(e)}`),
    '',
    rooms ? `GUEST COUNT: OPERA vs VICAS (${pax.length} rooms)` : 'GUEST COUNT: room count not loaded',
    ...pax.map((r) => `${r.room}: ${paxText(r)}`),
    '',
    td ? `NAMES TO CHECK (${names.length})` : '',
    ...names.map((r) => `${r.room}: ${nameText(r)}`),
  ].join('\n').trim();
  const Sec = ({ k, title, why, count, note, children }) => <details className="hub-sec hub-fold" data-k={k} open={count === null || count > 0 ? true : undefined}><summary className="hub-h3"><span className="hub-sum-t">{title}</span>{count === null || k !== 'long' ? '' : <span className={'hub-count' + (count > 0 ? ' has' : '')}>{count}</span>}</summary><div className="hub-fold-body">{why && <p className="hub-why">{why}</p>}{note && <Caption>{note}</Caption>}{children}</div></details>;
  const Row = ({ room, text, tag }) => <div className="hub-row"><span className="hub-room">{room}</span><span className="hub-reason">{text}</span>{tag && <span className="hub-pill">{tag}</span>}</div>;
  if (!td && !rooms) return <Group label="Problems"><Empty title="Nothing loaded yet">{half ? half : 'Drop the transaction report and the room count file above, or both in-house PDFs. Rooms with a problem will be listed here, with the reason for each.'}</Empty></Group>;
  return <Group label="Problems">
    <div className="hub-stat hub-stat3"><Stat n={td ? money.length : '–'} l="Fee problems" /><Stat n={rooms ? pax.length : '–'} l="Guest count" /><Stat n={td ? names.length : '–'} l="Names to check" /></div>
    {td && <details className="hub-more"><summary>Options: hide long stay rooms</summary>{zero}</details>}
    <div className="hub-actions"><CopyButton text={copy} label="Copy the whole list" variant="primary" compact />
</div>
    <Sec k="money" title="Fees that do not match" why="Rooms where the portal fee and the OPERA fee are different." count={td ? money.length : null} note={td ? '' : 'Drop the transaction report to see this.'}>
      <div className="hub-list">{money.map((e) => <Row key={e.room} room={e.room} text={moneyText(e)} />)}</div>
      {td && !money.length && <Caption>No fee differences.</Caption>}
    </Sec>
    {td && <Sec k="long" title="Long stay rooms" why="Rooms with 0 fee on both sides. Listed so none is lost." count={longStay.length} note="Shown here so none is lost. Rooms that total 0 on both sides: on one side only, or on both sides with matching names. Total 0 on both sides with names that differ is a problem and is listed under Money.">
      <div className="hub-list">{longStay.map((e) => <Row key={e.room} room={e.room} text={longText(e)} tag="Long stay" />)}</div>
      {!longStay.length && <Caption>No long stay rooms.</Caption>}
    </Sec>}
    <Sec k="guest" title="Guest count differences" why="Rooms where OPERA and VICAS show a different number of guests." count={rooms ? pax.length : null} note={rooms ? (rooms.outside.length ? `${rooms.outside.length} rooms are in the data but not in the ROOM_LIST sheet, so they are not checked here (${rooms.outside.map((o) => o.room).join(', ')}).` : '') : (half || 'Drop the room count file, or both in-house PDFs (VICAS and OPERA), to see this.')}>
      <div className="hub-list">{pax.map((r) => <Row key={r.room} room={r.room} text={paxText(r)} />)}</div>
      {rooms && !pax.length && <Caption>All guest counts match.</Caption>}
    </Sec>
    <Sec k="names" title="Guest names to check" why="Rooms where the portal name and the OPERA name are not the same." count={td ? names.length : null} note={td ? 'Only a hint. The name on the portal and in OPERA are not the same. Full detail is on the TD problems tab.' : 'Drop the transaction report to see this.'}>
      <div className="hub-list">{names.map((r, i) => <Row key={i} room={r.room} text={nameText(r)} />)}</div>
    </Sec>
  </Group>;
}

function RoomCheck({ fileRes, ro, setRo, rv, setRv, onFiles, busy, operaN, vicasN }) {
  const [f, setF] = useState('Mismatches');
  const res = useMemo(() => fileRes || ((ro.trim() || rv.trim()) ? parseRoomText(ro, rv) : null), [fileRes, ro, rv]);
  const bad = res ? res.rows.filter((r) => r.status !== 'OK') : [];
  const dupRooms = useMemo(() => { const c = {}; ro.split(/\r?\n/).forEach((l) => { const k = l.trim().split(/[\s,;\t]+/)[0]; if (/^\d/.test(k || '')) c[k] = (c[k] || 0) + 1; }); return Object.keys(c).filter((k) => c[k] > 1); }, [ro]);
  const shown = res ? (f === 'Mismatches' ? bad : res.rows) : [];
  const n = (s) => (res ? res.rows.filter((r) => r.status === s).length : 0);
  return <Group label="Guest count check">
    <Paragraph>Compare the two in-house files room by room: OPERA "Guests INH - By Room" (PDF) against the VICAS "In-House Guest Count" (Excel) — OPERA adults plus children for each room, against the number of VICAS rows for that room. Both files are read in this page only; nothing is uploaded or stored.</Paragraph>
    <Drop onFiles={onFiles} busy={busy} loaded />
    <Caption>{operaN ? `OPERA in-house loaded: ${operaN} rooms. ` : 'OPERA in-house: not loaded yet. '}{vicasN ? `VICAS loaded: ${vicasN} guests.` : 'VICAS: not loaded yet.'}</Caption>
    <div className="hub-grid two">
      <div><button type="button" className="hub-btn" onClick={() => { const r = (lists.inhouse && lists.inhouse.rows) || []; if (r.length) setRo(r.map((x) => [x.room, x.adults, x.children].join(' ')).join('\n')); }} disabled={!(lists.inhouse && lists.inhouse.rows.length)}>Fill from the OPERA in-house list{lists.inhouse ? ' (' + lists.inhouse.rows.length + ')' : ''}</button><label className="hub-label" htmlFor="hub-ro">OPERA: room, adults, children (one room per line)</label><textarea id="hub-ro" className="hub-box hub-note" spellCheck={false} value={ro} onChange={(e) => setRo(e.target.value)} placeholder={'301 3 0\n302 1 0'} /></div>
      <div><label className="hub-label" htmlFor="hub-rv">VICAS: one room per person (one per line)</label><textarea id="hub-rv" className="hub-box hub-note" spellCheck={false} value={rv} onChange={(e) => setRv(e.target.value)} placeholder={'301\n301\n301\n302'} /></div>
    </div>
    {dupRooms.length > 0 && <Callout title={`${dupRooms.length} rooms appear twice in OPERA`} tone="warning">{dupRooms.join(', ')}. Check for a split stay or a duplicate row.</Callout>}
    {res && <>
      <div className="hub-stat"><Stat n={res.rows.length} l="Rooms checked" /><Stat n={n('OK')} l="OK" /><Stat n={n('Missing in VICAS')} l="Missing in VICAS" /><Stat n={n('Extra in VICAS')} l="Extra in VICAS" /><Stat n={res.operaTotal} l="OPERA guests" /><Stat n={res.vicasTotal} l="VICAS guests" /></div>
      {res.outside.length > 0 && <Callout title={`${res.outside.length} rooms are not in ROOM_LIST`} tone="warning">{res.outside.map((o) => `${o.room} (OPERA ${o.opera}, VICAS ${o.vicas})`).join(', ')}. They are not checked above, and the totals include them.</Callout>}
      <div className="hub-bar"><Seg value={f} set={setF} options={['Mismatches', 'All rooms']} /></div>
      <div className="hub-list">{shown.map((r) => <div className="hub-card" key={r.room}><div className="hub-card-top"><div className="hub-card-name">Room {r.room}</div><div className={r.status === 'OK' ? 'hub-ok' : 'hub-bad'}>{r.status}</div></div><div className="hub-meta">OPERA {r.opera} · VICAS {r.vicas} · Difference {r.diff}</div></div>)}</div>
      {!shown.length && <Caption>No rooms in this view.</Caption>}
      <div className="hub-actions"><CopyButton text={roomCopyText(res)} label="Copy list of mismatches" variant="secondary" compact /></div>
    </>}
    {!res && <Empty title="Nothing loaded">Results appear here as soon as a file or the lists are loaded.</Empty>}
    <Caption>Difference is OPERA minus VICAS. Status wording is the one your FINAL_CHECK sheet uses: OK, Missing in VICAS, Extra in VICAS.</Caption>
  </Group>;
}


const R4 = (r) => String(r).padStart(4, '0');
const money = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function Payments({ inh, log }) {
  const [basis, setBasis] = useState(PAY.NIGHTS_BASIS === 'full' ? 'Full stay' : 'Remaining nights');
  const [scope, setScope] = useState('');
  const [noCo, setNoCo] = useState(false); const [only, setOnly] = useState('Needs attention');
  const cfg = useMemo(() => ({ ...PAY, NIGHTS_BASIS: basis === 'Full stay' ? 'full' : 'remaining' }), [basis]);
  const res = useMemo(() => (inh ? payRowsFor(inh, log, cfg) : null), [inh, log, cfg]);
  if (!inh) return <Group label="Payment check"><Empty title="Drop the in-house report">Drop the OPERA "Guests INH - By Room" PDF (and the User Activity Log with Check In lines) in the box at the top.</Empty></Group>;
  const sc = scope || (log ? 'Check-in log rooms' : 'All in-house');
  const base = sc === 'All in-house' || !log ? res.all : res.logRows;
  const rows = base.filter((r) => r.missing || !(noCo && r.companyBilled)).filter((r) => only === 'All' || r.missing || r.dateDiffers || r.status !== 'Paid enough');
  const cnt = (st) => base.filter((r) => !r.missing && r.status === st && !(noCo && r.companyBilled)).length;
  const tone = (r) => (r.missing || r.status === 'Not paid' ? 'hub-bad' : r.status === 'Paid, not enough' ? 'hub-warn' : 'hub-ok');
  const text = rows.map((r) => r.missing ? `${R4(r.room)} checked in per log, not in the in-house list` : `${R4(r.room)} ${r.status}: balance ${money(r.bal)}, expected ${money(r.expected)} (${r.nights} nights)`).join('\n');
  return <Group label="Payment check">
    <Paragraph>{`Expected = (Rate Amount x ${PAY.MULTIPLIER} + ${PAY.PER_NIGHT_FEE}) x nights. A negative Balance is money the guest has paid. Paid enough means the negative balance covers the expected amount (within ${PAY.TOLERANCE}).`}</Paragraph>
    <div className="hub-bar"><Seg value={basis} set={setBasis} options={['Remaining nights', 'Full stay']} /></div>
    <Caption>{basis === 'Remaining nights' ? `Nights from the report date (${inh.repDate}) to departure, because the Balance already includes the nights stayed so far.` : 'Nights from Arrival to Departure as printed.'}</Caption>
    {log && <div className="hub-bar"><Seg value={sc} set={setScope} options={['Check-in log rooms', 'All in-house']} /></div>}
    <div className="hub-stat"><Stat n={base.filter((r) => !r.missing).length} l="Rooms" /><Stat n={cnt('Paid enough')} l="Paid enough" /><Stat n={cnt('Paid, not enough')} l="Paid, not enough" /><Stat n={cnt('Not paid')} l="Not paid" />{log && sc !== 'All in-house' && <Stat n={res.logRows.filter((r) => r.missing).length} l="Not in in-house" />}</div>
    <div className="hub-bar"><Seg value={only} set={setOnly} options={['Needs attention', 'All']} /><label className="hub-check"><input type="checkbox" checked={noCo} onChange={(e) => setNoCo(e.target.checked)} /> Leave out company-billed rooms (C-)</label></div>
    {log && sc !== 'All in-house' && res.notInLog.length > 0 && <Callout title={`${res.notInLog.length} in-house rooms arrived on the log date but are not in your log`} tone="note">{res.notInLog.map((r) => R4(r.room)).join(', ')}. Checked in by someone else, or not by this user.</Callout>}
    <div className="hub-list">{rows.map((r, i) => <div className="hub-card" key={i + r.room}>
      {r.missing ? <><div className="hub-card-top"><div className="hub-card-name">Room {R4(r.room)}</div><div className="hub-bad">Not in the in-house list</div></div><div className="hub-meta">Checked in {r.log.date} {r.log.time}, conf {r.log.conf || '?'}. No room with this number or name in the in-house report (moved, left, or a temporary room).</div></>
      : <><div className="hub-card-top"><div className="hub-card-name">Room {R4(r.room)}</div><div className={tone(r)}>{r.status}</div></div>
        <div className="hub-meta">{r.name} · {r.pay} · {r.company || 'no company'} · {r.arr} to {r.dep}{r.companyBilled ? ' · company-billed' : ''}</div>
        <div className="hub-meta">{`Rate ${money(r.rate)} → ${money(r.perNight)} a night × ${r.nights} night${r.nights === 1 ? '' : 's'} = ${money(r.expected)} expected · Balance ${money(r.bal)} · ${r.status === 'Not paid' ? (r.bal > 0 ? `owes ${money(r.bal)}` : 'no payment') : `${r.diff >= 0 ? 'over by' : 'short by'} ${money(Math.abs(r.diff))}`}`}</div>
        {r.log && <div className="hub-meta">{`Check-in log: ${r.log.date} ${r.log.time}, conf ${r.log.conf || '?'}${r.movedFrom ? `. Logged in room ${R4(r.movedFrom)}, matched by name to this room.` : ''}${r.dateDiffers ? '. Arrival date differs from the log.' : ''}`}</div>}</>}
    </div>)}</div>
    {!rows.length && <Caption>Nothing to show in this view.</Caption>}
    <div className="hub-actions"><CopyButton text={text} label="Copy this list" variant="secondary" compact /></div>
  </Group>;
}

function CheckinLog({ res }) {
  const [view, setView] = useState('Summary'); const [q, setQ] = useState(''); const [clean, setClean] = useState(false);
  const sum = useMemo(() => (res ? summarize(res.rows, clean) : null), [res, clean]);
  if (!res) return <Group label="Check-in log"><Empty title="No monthly log loaded">Drop the monthly check-in workbook (one sheet per day) above.</Empty></Group>;
  const flagged = res.rows.filter((r) => r.flags.length);
  const kinds = {}; flagged.forEach((r) => r.flags.forEach((x) => { const k = x.replace(/:.*$/, '').replace(/\d+/g, 'N'); kinds[k] = (kinds[k] || 0) + 1; }));
  const rows = (view === 'Flagged' ? flagged : res.rows).filter((r) => !q || [r.name, r.room, r.conf, r.nat, r.origin, r.email, r.source, r.heard, r.sheet].join(' ').toLowerCase().includes(q.toLowerCase()));
  return <Group label="Check-in log">
    <Paragraph>{res.rows.length} check-in rows from {res.perSheet.length} day sheets. {flagged.length} rows are flagged. Values are shown exactly as typed, nothing is moved or corrected.</Paragraph>
    <div className="hub-bar"><Seg value={view} set={setView} options={['Summary', 'All rows', 'Flagged']} />
      {view === 'Summary' ? <FileButton variant={clean ? 'primary' : 'secondary'} compact onClick={() => setClean(!clean)}>{clean ? 'Counting rows without flags only' : 'Counting all rows'}</FileButton> : <input aria-label="Search" placeholder="Search name, room, confirmation, country" value={q} onChange={(e) => setQ(e.target.value)} />}</div>
    {view === 'Summary' && <>
      <div className="hub-stat"><Stat n={sum.total} l="Check-ins" /><Stat n={sum.walk} l="Walk-ins" /><Stat n={sum.total ? Math.round((sum.walk / sum.total) * 1000) / 10 + '%' : '0%'} l="Walk-in share" /><Stat n={sum.distinctNats} l="Nationalities" /><Stat n={sum.heardCount} l="How-heard answers" /></div>
      <Caption>Walk-in means the Booking Source says walk in, walk-in or walkin, in any case. Nationalities and how-heard answers are grouped by exact text ignoring case and spaces, so "Website" and "Web" stay separate.</Caption>
      <div className="hub-grid two">
        <div><label className="hub-label">Per day</label>{sum.days.map((d) => <div className="hub-meta" key={d.sheet}>{d.sheet}: {d.n} check-ins, {d.w} walk-ins</div>)}</div>
        <div><label className="hub-label">Nationalities</label>{sum.nats.map((x) => <div className="hub-meta" key={x.label}>{x.label}: {x.n}</div>)}</div>
        <div><label className="hub-label">How guests heard about us</label>{sum.heard.map((x) => <div className="hub-meta" key={x.label}>{x.label}: {x.n}</div>)}</div>
        <div><label className="hub-label">What is flagged</label>{Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => <div className="hub-meta" key={k}>{k}: {n}</div>)}</div>
      </div>
    </>}
    {view !== 'Summary' && <>
      <Caption>{rows.length} rows shown.</Caption>
      <div className="hub-cards">{rows.map((r, i) => <div className="hub-card" key={i}>
        <div className="hub-card-top"><div className="hub-card-name">{r.name || 'No name'}</div><div className="hub-card-name">{r.room}</div></div>
        <div className="hub-meta">{[r.sheet, r.conf && `Conf ${r.conf}`, r.purpose, r.nights && `${r.nights} nts`, r.nat, r.origin && `from ${r.origin}`, r.email, r.source, r.heard].filter(Boolean).join(' · ')}</div>
        {r.flags.map((x, k) => <div className="hub-meta hub-bad" key={k}>{x}</div>)}
      </div>)}</div>
      <div className="hub-wide"><table className="hub-table"><thead><tr>{['Sheet', 'Row', 'Room', 'Conf', 'Name', 'Purpose', 'Nights', 'Nationality', 'Origin', 'Email', 'Source', 'Heard', 'Flags'].map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}><td>{r.sheet}</td><td>{r.rowNo}</td><td>{r.room}</td><td>{r.conf}</td><td>{r.name}</td><td>{r.purpose}</td><td>{r.nights}</td><td>{r.nat}</td><td>{r.origin}</td><td>{r.email}</td><td>{r.source}</td><td>{r.heard}</td><td className="hub-bad">{r.flags.join('; ')}</td></tr>)}</tbody></table></div>
    </>}
    <Caption>Flags: room is not a number, confirmation number not 9 digits or repeated, name missing or an email, Purpose of Stay and countries not in your Lists sheet, Night of Stay not a whole number, Email column without an email or N/A, empty Booking Source or how-heard, Date or Day not matching the sheet. Repeated header rows are skipped ({res.headerRows}) and empty template rows are ignored.</Caption>
  </Group>;
}

function SheetTab({ ar, hist, mem, imm, log }) {
  const [head, setHead] = useState(false); const [fill, setFill] = useState(true);
  // Returning guests: the latest values from check-in logs loaded in this visit, matched by name. Never stored.
  const known = useMemo(() => {
    const m = new Map(); const ok = (v) => v && !/@/.test(v) && !/^\d+$/.test(v);
    const put = (name, purpose, nat, last) => { const k = guestKey(name); if (!k || k.split(' ').length < 2) return; const e = m.get(k) || { name: String(name).replace(/^(mr|mrs|ms|miss|mstr|dr|prof)\.?\s+/i, '') }; if (ok(purpose)) e.purpose = purpose; if (ok(nat)) e.nat = nat; if (last) e.last = last; m.set(k, e); };
    mem.forEach((r) => put(r.name, r.purpose, r.nat, r.last));
    if (imm) imm.guests.forEach((g) => put(g.own, '', g.nat, g.arr));
    [...hist].sort((a, b) => a.month.localeCompare(b.month)).forEach((h) => cleanLog(h.res.rows, h.res.lists).rows.forEach((r) => put(r.name, r.purpose, r.nat, r.sheetIso)));
    return m;
  }, [hist, mem, imm]);
  const rows = useMemo(() => sheetRows(ar.recs).map((r, ri) => {
    const rec = ar.recs[ri]; const cells = [...r.cells]; const notes = [...r.notes]; let sug = false; let immNat = null; let noNat = false;
    if (imm) { const x = nationalityFor(rec, imm.guests); if (x && x.nat) { cells[7] = x.nat; immNat = x.how; notes.push(`Nationality from the Immigration report (matched by ${x.how}).`); sug = true; } else if (x && x.amb) notes.push('Immigration report: several guests in this room, nationality not guessed.'); else if (x && x.nat === '') noNat = true; }
    if (fill && known.size) {
      const e = known.get(guestKey(r.cells[4]));
      if (e) { const got = []; [[5, 'purpose', 'Purpose'], [7, 'nat', 'Nationality']].forEach(([i, f, l]) => { if (!cells[i] && e[f]) { cells[i] = e[f]; got.push(l); } }); if (got.length) { notes.push(`Returning guest (last seen ${e.last}): ${got.join(', ')} suggested from your guest memory. Check before using.`); sug = true; } }
    }
    if (ORIGIN_SAME_AS_NATIONALITY && cells[7] && !cells[8]) cells[8] = originFromNat(cells[7]);
    return { cells, notes, sug, noNat: noNat && !cells[7] };
  }), [ar, known, fill, imm]);
  const noNatRooms = rows.filter((r) => r.noNat).map((r) => r.cells[2] || r.cells[4]);
  const immHit = imm ? rows.filter((r) => r.notes.some((n) => n.startsWith('Nationality from the Immigration'))).length : 0;
  const nSug = rows.filter((r) => r.sug).length;
  if (!ar.recs.length) return <Group label="Check-in sheet rows"><Empty title="No Arrivals report loaded">Drop the Arrivals: Detailed report (PDF) in the box at the top.</Empty></Group>;
  const lm = useMemo(() => (log ? matchLog(ar.recs, log) : null), [ar, log]);
  // Only guests who actually checked in (from check-in events), never all arrivals.
  const mine = true;
  const shown = lm ? rows.filter((r, i) => lm.by.has(i)) : [];
  const logDates = log ? [...new Set(log.rows.map((g) => g.date))].join(', ') : '';
  const text = sheetTsv(shown, head);
  const flagged = shown.filter((r) => r.notes.length).length;
  return <Group label="Check-in sheet rows">
    {!lm && <Caption>No check-ins read yet today. The sheet fills with your check-ins as they are read from OPERA. Only guests who actually checked in appear here.</Caption>}
    {lm && <Caption>{`Check-in log: ${log.rows.length} check-ins dated ${logDates}. ${lm.by.size} matched to the Arrivals report (${['confirmation number', 'room and date', 'name'].map((h) => [...lm.by.values()].filter((x) => x.how === h).length + ' by ' + h).join(', ')}).${mine ? ' Showing only your check-ins.' : ''}`}</Caption>}
    {lm && lm.unmatched.length > 0 && <Callout title={`${lm.unmatched.length} of your check-ins are not in the Arrivals report`} tone="warning">{lm.unmatched.map((g) => `room ${String(g.room).padStart(4, '0')} (conf ${g.conf || '?'}, checked in ${g.date})`).join('; ')}. {lm.by.size === 0 ? 'None matched: the Arrivals report is probably for a different day than the log. ' : ''}They are left out of the rows below. Temporary rooms or guests who arrived on another day will show here.</Callout>}
    <Paragraph>{shown.length} {mine ? 'of your check-ins' : 'arrivals'} from the Arrivals report, in the column order of the monthly sheet. Purpose of Stay, Nationality and Email are not in the report, so they are left empty unless the Immigration report or your guest memory has them. Origin of Travel shows the Nationality's country name (an American guest's Origin is United States, an Egyptian's is Egypt) whenever Nationality is known — that is Momo's sheet rule; a real Origin from the Immigration report or your guest memory still wins where one exists. Booking Source is the company or agent on the report, shown by its short name for the online ones (Booking.com, Expedia, Hotelbeds, Ctrip...). How you hear about us is filled with Online when that company is one of these online companies ({ONLINE_WORDS.join(', ')}), otherwise left empty.</Paragraph>
    <div className="hub-actions"><CopyButton text={text} label="Copy rows for Excel" variant="primary" compact />
      <label className="hub-check"><input type="checkbox" checked={head} onChange={(e) => setHead(e.target.checked)} />Include the header row</label>
      <label className="hub-check"><input type="checkbox" checked={fill} onChange={(e) => setFill(e.target.checked)} />Fill returning guests from earlier check-in logs</label></div>
    <Caption>{known.size ? `${known.size} guests in memory (${mem.length} from a guest memory file, ${hist.length} check-in log${hist.length === 1 ? '' : 's'}): ${nSug} returning guests filled, marked as suggestions in the notes. Matched by name only.` : 'Nothing is remembered yet. Drop your guest memory file, or monthly check-in workbooks, in the box at the top. The hub stores nothing, so do this each visit.'}</Caption>
    {noNatRooms.length > 0 && <Callout title="Nationality missing" tone="note">{`Nationality is not printed in the Immigration report for room${noNatRooms.length === 1 ? '' : 's'} ${noNatRooms.join(', ')}. Type it yourself.`}</Callout>}
    {imm && <Caption>{`Immigration report: ${imm.guests.length} guests read. Nationality filled for ${immHit} of ${rows.length} arrivals. It only matches guests with the same arrival date, so arrivals who have not checked in yet are not in it.`}</Caption>}
    {known.size > 0 && <div className="hub-actions"><CopyButton variant="secondary" compact label="Copy guest memory (paste into Excel)" text={toTsv([['Name', 'Purpose of Stay', 'Nationality', 'Last seen'], ...[...known.values()].sort((a, b) => a.name.localeCompare(b.name)).map((e) => [e.name, e.purpose || '', e.nat || '', e.last || ''])])} /></div>}
    {known.size > 0 && <Caption>Keep this file on your own device. It holds guest names, so treat it like guest data. Drop it again next time.</Caption>}
    <Caption>Click a cell in the sheet where the Day column starts, then paste. {flagged} rows have a note below.</Caption>
    <div className="hub-cards">{shown.map((r, i) => <div className="hub-card" key={i}>
      <div className="hub-card-top"><div className="hub-card-name">{r.cells[4] || 'No name'}</div><div className="hub-card-name">{r.cells[2] || 'No room'}</div></div>
      <div className="hub-meta">{r.cells[0]} {r.cells[1]}, conf {r.cells[3] || '-'}, {r.cells[6]} nights{r.cells[10] ? `, ${r.cells[10]}` : ''}{r.cells[11] ? ` (${r.cells[11]})` : ''}</div>
      {r.notes.length > 0 && <div className="hub-warn">{r.notes.join('. ')}</div>}</div>)}</div>
    <div className="hub-wide"><table className="hub-table"><thead><tr>{SHEET_COLS.map((h) => <th key={h}>{h}</th>)}<th>Note</th></tr></thead>
      <tbody>{shown.map((r, i) => <tr key={i}>{r.cells.map((c, j) => <td key={j}>{c}</td>)}<td className="hub-warn">{r.notes.join('. ')}</td></tr>)}</tbody></table></div>
  </Group>;
}
function SavedPanel({ st, persist, stRef, diffs, setDiffs, clearAll, storeMsg, truncated }) {
  const [sure, setSure] = useState(false);
  const today = todayIso();
  const pick = (t, d) => { const ns = { ...st, ['active' + t]: d }; persist(ns); };
  const total = st.A.length + st.D.length;
  const line = (t, name) => { const days = daysOf(st, t); const act = st['active' + t]; if (!days.length) return <div className="hub-meta">{name}: nothing saved yet.</div>; return <div className="hub-card"><div className="hub-card-top"><span className="hub-card-name">{name}</span><span className="hub-tag">{st[t].filter((r) => dayOf(t, r) === act).length} shown</span></div>
    <div className="hub-meta">Showing {act}{act && act < today ? ' (older than today)' : ''}. Saved days: {days.length}.</div>
    <div className="hub-seg" style={{ marginTop: 6 }}>{days.map((d) => <button key={d} type="button" aria-pressed={d === act} onClick={() => pick(t, d)}>{d.slice(5)}</button>)}</div></div>; };
  return <Group label="Saved on this device">
    <details className="hub-more hub-how"><summary>How saving works</summary><p className="hub-meta">Arrivals and Departures stay here after you close the page, in this browser only. A newer report for the same day is merged in: new bookings added, missing ones removed, changed ones updated. Other days stay as they are. Days older than 3 days are dropped. Guest names, notes and emails are never saved. Other report types are still read fresh each time. The web page keeps the newest day or two that fits; the app keeps more.</p></details>
    {truncated && <Callout title="Storage full" tone="warning">This day is too big to save fully on the web page. What you see now is complete, but after reloading, part of it will be gone. The phone app keeps it all.</Callout>}
    {storeMsg ? <Caption>{storeMsg}</Caption> : null}
    {line('A', 'Arrivals')}{line('D', 'Departures')}
    {diffs.length > 0 && <div className="hub-sec"><h3 className="hub-h3">Last uploads</h3>{diffs.map((d, i) => <div key={i} className="hub-card"><div className="hub-card-top"><span className="hub-card-name">{d.type === 'A' ? 'Arrivals' : 'Departures'} {d.day}</span><span className="hub-tag">{d.total} in report</span></div>
      <div className="hub-meta">{d.same ? 'Same report again. Nothing new to merge. ' : d.first ? 'First time for this day. ' : ''}{d.added.length} added, {d.removed.length} removed, {d.changed.length} changed{d.pruned ? ', ' + d.pruned + ' old cleared' : ''}.</div>
      {d.added.length > 0 && <div className="hub-meta"><b>Added:</b> {d.added.slice(0, 12).join(', ')}{d.added.length > 12 ? ' ...' : ''}</div>}
      {d.removed.length > 0 && <div className="hub-meta"><b>Removed:</b> {d.removed.slice(0, 12).join(', ')}{d.removed.length > 12 ? ' ...' : ''}</div>}
      {d.changed.slice(0, 10).map((c, j) => <div key={j} className="hub-meta"><b>Changed {c.label}:</b> {c.fields.join(', ')}</div>)}</div>)}</div>}
    <div className="hub-actions"><FileButton variant={sure ? 'primary' : 'secondary'} compact disabled={!total} onClick={() => { if (!sure) { setSure(true); setTimeout(() => setSure(false), 4000); return; } clearAll(); setDiffs([]); setSure(false); }}>{sure ? 'Tap again to delete all saved reports' : 'Clear all saved reports'}</FileButton></div>
  </Group>;
}

function BookingLookup({ all, checkin, actLog, hist, payIn, traces }) {
  const [q, setQ] = useState('');
  const digits = q.replace(/\D/g, '');
  const toIso = (x) => { const t = String(x || '').trim(); let m = t.match(/^(\d{4})-(\d\d)-(\d\d)/); if (m) return t.slice(0, 10); m = t.match(/^(\d\d)[-/.](\d\d)[-/.](\d{2,4})$/); if (m) return (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + m[2] + '-' + m[1]; return ''; };
  const payRows = Array.isArray(payIn) ? payIn : (payIn && payIn.rows) || [];
  const m = (c) => { const d = String(c || '').replace(/\D/g, ''); return d && (d === digits || (digits.length >= 6 && d.includes(digits))); };
  const cards = [];
  if (digits.length >= 4) {
    all.filter((r) => r.type === 'A' && m(r.conf)).forEach((r) => {
      const rows = [['Source', 'Arrivals report'], ['Room', r.room || 'not assigned yet'], ['Arrival', r.arr + (r.arrTime ? ' at ' + r.arrTime : '')], ['Departure', r.dep], ['Nights', r.nts], ['Room type', r.roomType], ['Guests', r.adl + ' adults' + (r.chl ? ', ' + r.chl + ' children' : '')], ['Rate code', r.rate], ['Market / source', [r.mkt, r.src].filter(Boolean).join(' / ')], ['Status', r.status], ['Company / agent', r.company], ['Block', r.block], ['Payment', r.pay]];
      const room = r.room && r.room.replace(/^0+(?=\d)/, '');
      if (room) {
        const d = all.find((x) => x.type === 'D' && String(x.room).replace(/^0+(?=\d)/, '') === room && x.dep === r.dep);
        if (d) { rows.push(['Departures report', 'listed']); if (d.depTime) rows.push(['Departure time', d.depTime]); if (d.rate) rows.push(['Rate code (dep.)', d.rate]); if (d.pay) rows.push(['Payment (dep.)', d.pay]); }
        const p = payRows.find((x) => String(x.room).replace(/^0+(?=\d)/, '') === room && (!toIso(x.dep) || toIso(x.dep) === r.dep));
        if (p) rows.push(['In-house report', 'Payment ' + (p.pay || '-') + ', rate ' + p.rate + ', balance ' + p.bal + ', authorised ' + p.auth]);
        const tr = (traces ? traces.rows : []).filter((x) => String(x.room).replace(/^0+(?=\d)/, '') === room && (!toIso(x.dep) || toIso(x.dep) === r.dep));
        tr.forEach((x) => rows.push(['Trace (' + (x.dept || '') + (x.status ? ', ' + x.status : '') + ')', x.text]));
      }
      (r.notes || []).forEach((n) => rows.push(['Notes', n.replace(/^\s*(?:\w+\s+)?Notes?:\s*/i, '')]));
      (r.flags || []).forEach((f) => rows.push(['Flag', f]));
      cards.push({ conf: r.conf, rows });
    });
    const seen = new Set();
    [...(checkin ? checkin.rows : []), ...hist.flatMap((h) => h.res.rows)].filter((r) => m(r.conf)).forEach((r) => { const k = r.conf + r.sheetIso + r.room; if (seen.has(k)) return; seen.add(k); const rows = [['Source', 'Check-in sheet'], ['Checked in on', r.sheetIso], ['Room', r.room], ['Nights', r.nights], ['Purpose of stay', r.purpose], ['Booking source', r.source], ['Heard about us', r.heard]]; (r.flags || []).forEach((f) => rows.push(['Flag', f])); cards.push({ conf: r.conf, rows }); });
    if (actLog) actLog.rows.filter((r) => m(r.conf)).forEach((r) => cards.push({ conf: r.conf, rows: [['Source', 'Check-in log'], ['Checked in', r.date + (r.time ? ' ' + r.time : '')], ['Room', r.room]] }));
  }
  const loaded = [all.some((r) => r.type === 'A') ? 'Arrivals' : '', all.some((r) => r.type === 'D') ? 'Departures' : '', checkin || hist.length ? 'Check-in sheet' : '', actLog ? 'Check-in log' : ''].filter(Boolean);
  return <Group label="Find a booking">
    <input aria-label="Confirmation number" inputMode="numeric" placeholder="Confirmation number (at least 4 digits)" value={q} onChange={(e) => setQ(e.target.value)} />
    {digits.length > 0 && digits.length < 4 && <p className="hub-meta">Type at least 4 digits.</p>}
    {digits.length >= 4 && cards.length === 0 && <Callout title="Not in the loaded reports" tone="warning">{loaded.length ? 'Looked in: ' + loaded.join(', ') + '. Only the Arrivals report, the check-in sheet and the check-in log carry confirmation numbers. Departures and in-house reports do not.' : 'No reports are loaded yet. Drop the Arrivals report or the check-in sheet first.'}</Callout>}
    {cards.map((c, i) => <div key={i} className="hub-card"><div className="hub-card-top"><span className="hub-card-name">{c.conf}</span></div>{c.rows.filter((x) => x[1] !== '' && x[1] != null).map((x, j) => <div key={j} className="hub-meta"><b>{x[0]}:</b> {String(x[1])}</div>)}</div>)}
    <p className="hub-meta">Guest names and emails are left out on purpose. Nothing is saved.</p>
  </Group>;
}

function Details({ all }) {
  const [kind, setKind] = useState('All'); const [q, setQ] = useState('');
  const rows = all.filter((r) => (kind === 'All' || (kind === 'Arrivals') === (r.type === 'A')) && (!q || [r.name, r.nameRaw, r.room, r.lastRoom, r.company, r.conf, r.rate, r.mkt, r.src].join(' ').toLowerCase().includes(q.toLowerCase())));
  if (!all.length) return <Group label="Arrivals & departures"><Callout title="No reservations yet" tone="note">Drop the Arrivals and Departures reports in the box at the top.</Callout></Group>;
  return <Group label="Arrivals & departures">
    <div className="hub-bar">
      <div className="hub-seg">{['All', 'Arrivals', 'Departures'].map((k) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>{k}</button>)}</div>
      <input aria-label="Search" placeholder="Search name, room, company, confirmation" value={q} onChange={(e) => setQ(e.target.value)} />
    </div>
    <Caption>{rows.length} of {all.length} reservations.</Caption>
    <div className="hub-cards">{rows.map((r, i) => <div className="hub-card" key={i}>
      <div className="hub-card-top"><div className="hub-card-name">{who(r)}</div><div className="hub-card-name">{r.room || (r.lastRoom ? `Was ${r.lastRoom}` : 'No room')}</div></div>
      <div className="hub-meta"><span className={'hub-tag' + (r.type === 'D' ? ' dep' : '')}>{r.type === 'A' ? 'Arrival' : 'Departure'}</span>{show(r.arr)} to {show(r.dep)}, {r.nts} nts, {r.adl} adl{r.chl ? ` + ${r.chl} chl` : ''}, {r.roomType}</div>
      <div className="hub-meta">{[r.kind && `${r.kind}: ${r.company}`, r.rate && `Rate ${r.rate}`, r.mkt && `Mkt ${r.mkt}`, r.src && `Src ${r.src}`, r.status && `Status ${r.status}`, r.conf && `Conf ${r.conf}`, r.depTime && `Dep ${r.depTime}`, r.arrTime && `Arr ${r.arrTime}`, r.pay && `Pay ${r.pay}`, r.lastRoom && r.room && `Last room ${r.lastRoom}`].filter(Boolean).join(' · ')}</div>
    </div>)}</div>
    <div className="hub-wide"><table className="hub-table"><thead><tr>{['List', 'Room', 'Last room', 'Name', 'Company / agent', 'Arr', 'Dep', 'Nts', 'Adl', 'Chl', 'Type', 'Rate', 'Block', 'Mkt', 'Src', 'Status', 'Conf', 'Time', 'Pay'].map((h) => <th key={h}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i}><td>{r.type === 'A' ? 'Arr' : 'Dep'}</td><td>{r.room}</td><td>{r.lastRoom}</td><td>{who(r)}</td><td>{r.company}</td><td>{show(r.arr)}</td><td>{show(r.dep)}</td><td>{r.nts}</td><td>{r.adl}</td><td>{r.chl}</td><td>{r.roomType}</td><td>{r.rate}</td><td>{r.block}</td><td>{r.mkt}</td><td>{r.src}</td><td>{r.status}</td><td>{r.conf}</td><td>{r.depTime || r.arrTime}</td><td>{r.pay}</td></tr>)}</tbody></table></div>
    <Caption>Blank means the report did not show it. Company names are cut where the report cuts them.</Caption>
  </Group>;
}

function Shared({ ar, dr }) {
  const sh = useMemo(() => sharedNames(ar.recs, dr.recs), [ar, dr]);
  const line = (r) => `${r.room || 'no room yet'}${r.lastRoom ? `, last room ${r.lastRoom}` : ''} · ${show(r.arr)} to ${show(r.dep)}${r.company ? ` · ${r.company}` : ''}`;
  // Same guest leaving and arriving on the same day: a new reservation after a departure, so likely an extension.
  const verdict = (s) => { const hit = s.dep.map((d) => [d, s.arr.find((a) => a.arr === d.dep)]).find((x) => x[1]); if (!hit) return 'Same name, but the dates do not line up (no arrival on the departure day).'; const [d, a] = hit; if (a.conf && d.conf && a.conf === d.conf) return 'Same confirmation number in both lists.'; return `Likely extension: leaves ${show(d.dep)} from room ${d.room || '?'}, new reservation${a.conf ? ' ' + a.conf : ''} arrives the same day${a.room ? ` in room ${a.room}` : ', no room yet'}.`; };
  return <Group label="Same-name guests">
    <Paragraph>Names that appear in both Arrivals and Departures. Word order, case and titles are ignored. A name in only one list is not shown.</Paragraph>
    <Caption>{`Read: ${ar.recs.length} arrivals, ${dr.recs.length} departures.${[['Arrivals', ar], ['Departures', dr]].map(([n, r]) => { const bad = r.check.filter((c) => c.found !== c.printed); return r.recs.length && bad.length ? ` ${n}: totals do not match the report, some lines may not have been read.` : ''; }).join('')}`}</Caption>
    {!ar.recs.length || !dr.recs.length ? <Callout title={ar.recs.length || dr.recs.length ? `No ${ar.recs.length ? 'departures' : 'arrivals'} read yet` : 'Drop both reports'} tone="note">This check needs both Arrivals and Departures. If you dropped both and one shows 0, its layout may have changed: send me that PDF.</Callout>
      : !sh.length ? <Callout title="No shared names" tone="note">Both reports were read and no name appears in both lists, so nobody departing today has a new arrival.</Callout>
      : <div className="hub-list">{sh.map((s) => <div className="hub-card" key={s.key}>
        <div className="hub-card-name">{who(s.arr[0])}</div>
        <div className="hub-warn">{verdict(s)}</div>
        {s.arr.map((r, i) => <div className="hub-meta" key={'a' + i}><span className="hub-tag">Arrival</span>{who(r)} · {line(r)}</div>)}
        {s.dep.map((r, i) => <div className="hub-meta" key={'d' + i}><span className="hub-tag dep">Departure</span>{who(r)} · {line(r)}</div>)}
      </div>)}</div>}
    {sh.length > 0 && <Caption>{sh.length} shared {sh.length === 1 ? 'name' : 'names'}.</Caption>}
  </Group>;
}

// Pasted handover lines: "0105 late checkout 2pm" or "0105, 0221 need extra towels". Leading room numbers (3 or 4 digits) become the room, the rest is the note.
const HANDOVER_ROOM_RE = /^\s*(?:rooms?\s*)?(\d{3,4}(?:\s*(?:,|&|\+|\/|and|\s)\s*\d{3,4})*)\s*[-:.,\u2013]?\s*(.*)$/i;
const parseLines = (txt) => String(txt || '').split(/\r?\n/).map((l) => l.replace(/^\s*[-*\u2022]\s*/, '').trim()).filter(Boolean).map((l) => { const m = HANDOVER_ROOM_RE.exec(l); if (!m || !m[2]) return m ? { rooms: m[1].match(/\d{3,4}/g).map((x) => x.padStart(4, '0')), text: '' } : { rooms: [], text: l }; return { rooms: m[1].match(/\d{3,4}/g).map((x) => x.padStart(4, '0')), text: m[2] }; });
const lineText = (x) => `${x.rooms.length ? 'Room ' + x.rooms.join(', ') + (x.text ? ' · ' : '') : ''}${x.text}`;

function Handover({ ar, dr, traces, log, pasted, setPasted }) {
  const [note, setNote] = useState('');
  const pl = parseLines(pasted);
  // Confirmation number is not printed in the Traces report: take it from Arrivals (room and arrival date), then the Check In log, then Departures.
  const confFor = (t) => { const iso = (d) => `20${d.slice(6, 8)}-${d.slice(3, 5)}-${d.slice(0, 2)}`; const k = (x) => String(x).replace(/^0+(?=\d)/, '');
    const a1 = ar.recs.find((r) => r.room && k(r.room) === t.room && r.arr === iso(t.arr) && r.conf); if (a1) return a1.conf;
    const l1 = log && log.rows.find((g) => g.room === t.room && g.conf); if (l1) return l1.conf;
    const d1 = dr.recs.find((r) => r.room && k(r.room) === t.room && r.arr === iso(t.arr) && r.conf); return d1 ? d1.conf : ''; };
  const open = traces ? traces.rows.filter((t) => !/^resolved/i.test(t.status)).map((t) => ({ ...t, conf: confFor(t) })) : [];
  const traceLine = (t) => `Room ${String(t.room).padStart(4, '0')} · ${t.text}`;
  const a = ar.recs; const d = dr.recs;
  const unassigned = a.filter((r) => !r.room).length;
  const date = ar.reportDate || dr.reportDate;
  const needsL = findNeeds(ar.recs); const tn = findTonight(ar.recs);
  const text = [`Handover${date ? ' ' + show(date) : ''}`, `Arrivals: ${a.length} reservations, ${sum(a, 'adl')} adults${sum(a, 'chl') ? `, ${sum(a, 'chl')} children` : ''}; ${unassigned} without a room yet`, `Departures: ${d.length} reservations, ${sum(d, 'adl')} adults${sum(d, 'chl') ? `, ${sum(d, 'chl')} children` : ''}`, needsL.length > 0 && `\nSpecial requests (${needsL.length}):\n${needsL.map((n) => `Room ${n.room || 'no room yet'} · ${n.text}`).join('\n')}`, (tn.late.length + tn.occ.length) > 0 && `\n${tonightText(ar)}`, traces && `\nOpen traces (${open.length}):\n${open.map(traceLine).join('\n') || 'None'}`, pl.length && `\nNotes from the team (${pl.length}):\n${pl.map(lineText).join('\n')}`, note.trim() && `\nNotes:\n${note.trim()}`].filter(Boolean).join('\n');
  const stat = (n, l) => <div key={l}><b>{n}</b><span>{l}</span></div>;
  return <Group label="Shift handover">
    {!a.length && !d.length && !traces && <Callout title="No reports loaded" tone="note">Drop the Arrivals and Departures reports in the box at the top.</Callout>}
    <div className="hub-actions"><CopyButton text={text} label="Copy handover sheet" variant="primary" compact /></div>
    <Caption>One sheet: arrivals, departures, special requests, tonight, open traces and your notes. It shows rooms only, no guest names.</Caption>
    <div className="hub-stat">{stat(a.length, 'Arrivals')}{stat(sum(a, 'adl') + sum(a, 'chl'), 'Arriving guests')}{stat(unassigned, 'Arrivals with no room')}{stat(d.length, 'Departures')}{stat(sum(d, 'adl') + sum(d, 'chl'), 'Departing guests')}</div>
    <div className="hub-grid two">
      <div><label className="hub-label">Arrivals by room type</label>{count(a, (r) => r.roomType).map(([k, n]) => <div className="hub-meta" key={k}>{k}: {n}</div>)}</div>
      <div><label className="hub-label">Arrivals by source</label>{count(a, (r) => r.src).map(([k, n]) => <div className="hub-meta" key={k}>{k}: {n}</div>)}</div>
      <div><label className="hub-label">Departures by room type</label>{count(d, (r) => r.roomType).map(([k, n]) => <div className="hub-meta" key={k}>{k}: {n}</div>)}</div>
      <div><label className="hub-label">Departures by company or agent</label>{count(d, (r) => r.company).slice(0, 8).map(([k, n]) => <div className="hub-meta" key={k}>{k}: {n}</div>)}</div>
    </div>
    {traces && <div><label className="hub-label">{`Open traces (${open.length})`}</label>{open.map((t, i) => <div className="hub-card" key={i}><div className="hub-card-top"><div className="hub-card-name">Room {String(t.room).padStart(4, '0')}</div><div className="hub-meta">{t.conf ? `Conf ${t.conf}` : 'Conf not found'}</div></div><div className="hub-meta">{t.text}</div></div>)}{!open.length && <Caption>No open traces.</Caption>}{open.some((t) => !t.conf) && <Caption>The Traces report does not print the confirmation number. It is taken from the Arrivals report or the Check In log when the room matches; drop those too.</Caption>}</div>}
    <label className="hub-label" htmlFor="hub-p">Paste notes with room numbers (one per line)</label>
    <textarea id="hub-p" className="hub-box hub-note" value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder={'0105 late checkout 2pm\n0221, 0222 extra towels\nKeys box is empty'} />
    {pl.length > 0 && <div><label className="hub-label">{`Handover rows (${pl.length})`}</label>{pl.map((x, i) => <div className="hub-card" key={i}><div className="hub-card-top"><div className="hub-card-name">{x.rooms.length ? 'Room ' + x.rooms.join(', ') : 'General'}</div></div><div className="hub-meta">{x.text}</div></div>)}</div>}
    <label className="hub-label" htmlFor="hub-n">Shift notes (typed by you)</label>
    <textarea id="hub-n" className="hub-box hub-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add anything the next shift should know" />
    <label className="hub-label">Handover text</label>
    <div className="hub-pre">{text}</div>
    <div className="hub-actions"><CopyButton text={text} label="Copy handover text" variant="secondary" compact /></div>
  </Group>;
}

const Placeholder = ({ title, what }) => <Group label={title} heading>
  <Callout title="Not set up yet" tone="note">{what} Tell Instinct in the chat what to include and it will be added here. Nothing is guessed in the meantime.</Callout>
</Group>;

const confOf = (t, ar, dr, log) => { const iso = (d) => `20${d.slice(6, 8)}-${d.slice(3, 5)}-${d.slice(0, 2)}`; const k = (x) => String(x).replace(/^0+(?=\d)/, '');
  const a1 = ar.recs.find((r) => r.room && k(r.room) === t.room && r.arr === iso(t.arr) && r.conf); if (a1) return a1.conf;
  const l1 = log && log.rows.find((g) => g.room === t.room && g.conf); if (l1) return l1.conf;
  const d1 = dr.recs.find((r) => r.room && k(r.room) === t.room && r.arr === iso(t.arr) && r.conf); return d1 ? d1.conf : ''; };

// Handover bar, fixed at the bottom: ONE static line (2.7.0, no scrolling) —
// open traces (room, conf, what is required) and the counts, truncated with an
// ellipsis when long. No guest names. Tap opens the Shift handover page.
function Ticker({ ar, dr, traces, log, go, pasted }) {
  const open = traces ? traces.rows.filter((t) => !/^resolved/i.test(t.status)) : [];
  const items = [...open.map((t) => `Room ${String(t.room).padStart(4, '0')} · ${t.text}`)];
  parseLines(pasted).forEach((x) => items.push(lineText(x)));
  const cc = canonCounts();
  if (cc.latest) items.push(`OPERA ${cc.latestLab}: ${cc.arr} still to arrive · ${cc.dep} departures pending${cc.depTot != null ? ' of ' + cc.depTot : ''} · ${cc.inh} in house`);
  if (ar.recs.length || dr.recs.length) items.push(`Arrivals report ${ar.recs.length} · Departures report ${dr.recs.length} · ${ar.recs.filter((r) => !r.room).length} arrivals without a room (from the dropped reports)`);
  if (!items.length) items.push('Handover: drop the Traces, Arrivals and Departures reports to see the open items here.');
  return <div className="hub-ticker" role="button" tabIndex={0} aria-label="Handover bar, open the Shift handover page" onClick={() => go('Handover')} onKeyDown={(e) => { if (e.key === 'Enter') go('Handover'); }}><b>HANDOVER</b><div className="hub-ticker-track"><span className="hub-ticker-line">{items.join('  ·  ')}</span></div></div>;
}

function Overview({ ar, dr, traces, log, payIn, go, items, rateIn }) {
  const open = traces ? traces.rows.filter((t) => !/^resolved/i.test(t.status)).length : 0;
  const noRoom = ar.recs.filter((r) => !r.room).length;
  const shared = useMemo(() => sharedNames(ar.recs, dr.recs).length, [ar, dr]);
  const pay = useMemo(() => (payIn ? payRowsFor(payIn, log, PAY).all : null), [payIn, log]);
  const pc = (st) => (pay ? pay.filter((r) => r.status === st).length : 0);
  const tile = (n, l, tone) => <div className="hub-tile" key={l}><b className={tone}>{n}</b><span>{l}</span></div>;
  const rowBtn = (label, val, tab, tone) => <button type="button" className="hub-lrow" onClick={() => go(tab)} key={label}><span>{label}</span><span className={tone}>{val}</span></button>;
  const nothing = !ar.recs.length && !dr.recs.length && !traces && !payIn;
  return <Group label="Overview">
    {nothing && <Empty title="Nothing loaded yet">Drop your reports in the box at the top. The hub works out which is which.</Empty>}
    <div className="hub-tiles">{tile(ar.recs.length, 'Arrivals')}{tile(dr.recs.length, 'Departures')}{tile(noRoom, 'Arrivals with no room', noRoom ? 'hub-bad' : '')}{tile(open, 'Open traces', open ? 'hub-warn' : '')}{pay && tile(pc('Paid enough'), 'Paid enough', 'hub-ok')}</div>
    <div className="hub-grid two">
      <div><label className="hub-label">Needs attention</label>
        {noRoom > 0 && rowBtn('Arrivals with no room yet', noRoom, 'Details', 'hub-bad')}
        {shared > 0 && rowBtn('Same-name guests (likely extensions)', shared, 'Shared names', 'hub-warn')}
        {open > 0 && rowBtn('Open traces', open, 'Handover', 'hub-warn')}
        {pay && pc('Paid, not enough') > 0 && rowBtn('Paid, not enough', pc('Paid, not enough'), 'Payments', 'hub-warn')}
        {pay && pc('Not paid') > 0 && rowBtn('Not paid', pc('Not paid'), 'Payments', 'hub-bad')}
        {!nothing && !noRoom && !shared && !open && !(pay && (pc('Paid, not enough') || pc('Not paid'))) && <Caption>Nothing flagged from the reports loaded.</Caption>}
      </div>
      <div><label className="hub-label">Checks</label>
        {rowBtn('Problems (fees, guest counts, names)', 'open', 'Problems', '')}
        {rowBtn('Payment check', pay ? `${pc('Paid enough')} ok, ${pc('Paid, not enough')} short, ${pc('Not paid')} not paid` : 'drop the in-house report', 'Payments', '')}
        {rowBtn('Credit limit', creditStore.rows.length ? `${creditStore.rows.filter((r) => r.exceeded).length} over limit, ${creditStore.rows.filter((r) => r.noPost).length} No Post` : 'drop the Credit Limit report', 'Credit', '')}
        {rowBtn('Rate check', rateIn ? `${rateIn.rows.filter((r) => r.varianceOn).length} with variance` : 'drop the Rate Check report', 'Rate check', '')}
        {rowBtn('Check-in sheet rows', ar.recs.length ? `${ar.recs.length} arrivals` : 'drop the Arrivals report', 'Sheet', '')}
      </div>
    </div>
  </Group>;
}

export function HubApp() {
  const [tab, setTab] = useState('Now');
  useEffect(() => { const f = (e: any) => { if (e && e.detail) { setTab(e.detail); setTimeout(() => document.querySelector('.hub-purpose')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150); } }; window.addEventListener('hub-tab', f); return () => window.removeEventListener('hub-tab', f); }, []);
  // 3.2.2: the pages row scrolls sideways (Checks has 12 pages); keep the
  // active page button inside its row so it is always visible/clickable.
  useEffect(() => { document.querySelector('.hub-pages button[aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [tab]);
  const [at, setAt] = useState(''); const [dt, setDt] = useState('');
  const [checkin, setCheckin] = useState(null); const [tdFull, setTd] = useState(null); const [portalIn, setPortalIn] = useState(null); const [journalIn, setJournalIn] = useState(null); const [roomFile, setRoomFile] = useState(null);
  const [ro, setRo] = useState(''); const [rv, setRv] = useState('');
  const [zeroOn, setZeroOn] = useState(false); const [zeroMode, setZeroMode] = useState(ZERO_MODES[0]);
  const [vicasIn, setVicasIn] = useState(null); const [operaIn, setOperaIn] = useState(null);
  const [rateIn, setRateIn] = useState(null); const [creditIn, setCreditIn] = useState(null); const [traces, setTraces] = useState(null); const [payIn, setPayIn] = useState(null); const [actLog, setActLog] = useState(null);
  const [hist, setHist] = useState([]); const [mem, setMem] = useState([]); const [imm, setImm] = useState(null);
  const [pasted, setPasted] = useState('');
  const [items, setItems] = useState([]); const [busy, setBusy] = useState(false); const [prog, setProg] = useState('');
  const importLock = useRef(false);
  const [extra, setExtra] = useState({ A: null, D: null }); const [incoming, setIncoming] = useState(null);
  useEffect(() => { if (at) setExtra((e) => (e.A ? { ...e, A: null } : e)); }, [at]); useEffect(() => { if (dt) setExtra((e) => (e.D ? { ...e, D: null } : e)); }, [dt]);
  const arP = useMemo(() => { const p = parseReport(at, 'A'); return extra.A ? { ...p, recs: extra.A } : p; }, [at, extra.A]); const drP = useMemo(() => { const p = parseReport(dt, 'D'); return extra.D ? { ...p, recs: extra.D } : p; }, [dt, extra.D]);
  const { st, setSt, stRef, persist, clearAll, storeMsg, truncated } = useHubStore(); const [diffs, setDiffs] = useState([]);
  const [syncRaw, setSyncRaw] = useLocalState('shg.sync.v1', '');
  const syncCfg = useMemo(() => { try { return { url: DEFAULT_SYNC_URL, key: DEFAULT_SYNC_KEY, ...(JSON.parse(syncRaw || '{}')) }; } catch (e) { return { url: DEFAULT_SYNC_URL, key: DEFAULT_SYNC_KEY }; } }, [syncRaw]);
  const setSyncCfg = (c) => setSyncRaw(JSON.stringify(c));
  const lastAbs = useRef({ A: '', D: '' });
  const absorb = (t, P, text, quiet) => {
    if (!P.recs.length) return;
    if (text && lastAbs.current[t] === text) {
      const dc = {}; P.recs.forEach((r) => { const d = dayOf(t, r); if (d) dc[d] = (dc[d] || 0) + 1; });
      const day = Object.keys(dc).sort((a, b) => dc[b] - dc[a])[0] || '';
      const have = day && stRef.current[t].some((r) => dayOf(t, r) === day);
      if (have) {
        if (!quiet) setDiffs((old) => [{ type: t, day, first: false, same: true, added: [], removed: [], changed: [], total: P.recs.length }, ...old].slice(0, 8));
        return;
      }
    }
    if (text) lastAbs.current[t] = text;
    const res = mergeDay(stRef.current, t, P.recs); persist(res.store); setDiffs((old) => [...res.diffs.map((d) => ({ ...d, pruned: res.pruned })), ...old].slice(0, 8));
  };
  useEffect(() => { absorb('A', arP, at, true); }, [arP]); useEffect(() => { absorb('D', drP, dt, true); }, [drP]);
  const view = (t, P, active) => { const fresh = new Map(P.recs.map((r) => [recKey(t, r), r])); return st[t].filter((r) => dayOf(t, r) === active).map((r) => hashed(fresh.get(recKey(t, r)) || r)); };
  const ar = useMemo(() => ({ ...arP, recs: view('A', arP, st.activeA) }), [arP, st]); const dr = useMemo(() => ({ ...drP, recs: view('D', drP, st.activeD) }), [drP, st]);
  const all = useMemo(() => [...ar.recs, ...dr.recs], [ar, dr]);
  const td = useMemo(() => tdFull || (portalIn && journalIn ? annotateMoves(buildTd(portalIn.portal, journalIn.rows.map((r) => ({ room: r.room, name: r.name, fee: r.fee, code: r.code })), { sheet: 'Portal + OPERA Journal', period: portalIn.period || journalIn.period, printed: { portal: portalIn.printedPortal, opera: journalIn.grand ? journalIn.grand.debit - journalIn.grand.credit : undefined } }), journalIn.moves) : null), [tdFull, portalIn, journalIn]);
  const past = useMemo(() => buildPast(hist, mem), [hist, mem]);
  const { view: tdView, hidden: zeroList } = useMemo(() => applyZero(td, zeroOn, zeroMode), [td, zeroOn, zeroMode]);
  const zero = <ZeroToggle on={zeroOn} setOn={setZeroOn} mode={zeroMode} setMode={setZeroMode} hidden={zeroList} dropped={td ? td.dropped : []} kept={td ? td.rooms.filter(zeroKept).length : 0} />;
  const pdfRooms = useMemo(() => (vicasIn && operaIn ? computeRooms([], operaIn.rows, vicasIn.rooms) : null), [vicasIn, operaIn]);
  const roomsRes = useMemo(() => roomFile || pdfRooms || ((ro.trim() || rv.trim()) ? parseRoomText(ro, rv) : null), [roomFile, pdfRooms, ro, rv]);
  const apply = (r) => {
    if (r.type === 'arrivals') { setAt(r.text); try { mergeFile('arrivals', parseReport(r.text, 'A').recs.map((q) => ({ ...q, rate: q.rateAmt || '' })), 'arrivals file'); } catch (e) {} absorb('A', parseReport(r.text, 'A'), r.text); return 'Details'; }
        else if (r.type === 'departures') { setDt(r.text); try { mergeFile('departures', parseReport(r.text, 'D').recs, 'departures file'); } catch (e) {} absorb('D', parseReport(r.text, 'D'), r.text); return 'Details'; }
        else if (r.type === 'checkin') { setCheckin(r.res); const mo = r.res.rows.length ? r.res.rows[0].sheetIso.slice(0, 7) : ''; if (mo) setHist((old) => [...old.filter((h) => h.month !== mo), { month: mo, res: r.res }]); return 'Check-in log'; }
        else if (r.type === 'immigration') { setImm(r.res); return 'Sheet'; }
        else if (r.type === 'memory') { setMem(r.res.rows); return 'Sheet'; }
        else if (r.type === 'td') { setTd(r.res); return 'Problems'; }
        else if (r.type === 'portal') { setPortalIn(r.res); setTd(null); return 'Problems'; }
        else if (r.type === 'journal') { setJournalIn(r.res); stashChecks('journal', r.res); return 'Problems'; }
        else if (r.type === 'vicas') { setVicasIn(r.res); setRoomFile(null); return 'Room check'; }
        else if (r.type === 'traces') { setTraces(r.res); return 'Handover'; }
        else if (r.type === 'actlog') { setActLog(r.res); return '#log'; }
        else if (r.type === 'operaih') { setOperaIn(r.res); setPayIn(r.res.pay); setRoomFile(null); try { mergeFile('inhouse', r.res.recs || [], 'In House PDF'); } catch (e) {} return 'Room check'; }
        else if (r.type === 'roomchat') { saveRoomNotes(r.res); return ''; }
        else if (r.type === 'credit') { setCreditIn(r.res); saveCredit(r.res); return 'Credit'; }
        else if (r.type === 'dtcm') { stashChecks('dtcm', r.res); return 'DTCM recon'; }
        else if (r.type === 'taxjournal') { stashChecks('tax', r.res); return 'TD audit'; }
        else if (r.type === 'noshow') { stashChecks('noshow', r.res); return 'No-shows'; }
        else if (r.type === 'natstat') { stashBatch3('natstat', r.res); return 'Nationality'; }
        else if (r.type === 'roomstat') { stashBatch3('roomstat', r.res); return 'Rooms & beds'; }
        else if (r.type === 'ingauge') { stashBatch3('ingauge', r.res); return 'Package audit'; }
        else if (r.type === 'ratecheck') { setRateIn(r.res); try { mergeFile('inhouse', r.res.rows.map((x) => ({ room: x.room, nameRaw: x.name, roomType: x.roomType, arr: x.arr, dep: x.dep, adl: x.pax, rate: '' })), 'rate check file'); } catch (e) {} return 'Rate check'; }
        else if (r.type === 'rooms') { setRoomFile(r.res); setVicasIn(null); setOperaIn(null); return 'Problems'; }
    return '';
  };
  const applyList = (p, lt) => {
    const n = p.rows.length; saveList(lt, p.rows, p.totalResults, p.rates, p.refresh, p.read, p.todayGuess);
    if (lt === 'inhouse') { const ad = p.rows.reduce((a, r) => a + (r.adults || 0), 0); const ch = p.rows.reduce((a, r) => a + (r.children || 0), 0); setItems((old) => [{ name: 'OPERA in-house list', label: n + ' reservations, ' + ad + ' adults, ' + ch + ' children (names stored on this device only)' }, ...old].slice(0, 12)); return; }
    const type = lt === 'arrivals' ? 'A' : 'D'; const recs = rowsToRecs(p.rows, type, p.todayGuess);
    if (type === 'A') { setAt(''); setExtra((e) => ({ ...e, A: recs })); } else { setDt(''); setExtra((e) => ({ ...e, D: recs })); }
    if (p.refresh) return; setItems((old) => [{ name: 'OPERA ' + (type === 'A' ? 'arrivals' : 'departures') + ' list', label: recs.length + ' rows' + (p.totalResults && p.totalResults > p.rowsRead ? ' of ' + p.totalResults + ' (scroll OPERA to load the rest)' : '') + ', names stored on this device only' }, ...old].slice(0, 12)); setTab('Details');
  };
  const gotList = () => { let p; let guard = 0; while ((p = takePendingList()) && guard++ < 20) { if (p.listType === 'unknown') setIncoming(p); else applyList(p, p.listType); } };
  useEffect(() => { gotList(); window.addEventListener('hub-reslist', gotList); window.addEventListener('hub-reslist-refresh', gotList); return () => { window.removeEventListener('hub-reslist', gotList); window.removeEventListener('hub-reslist-refresh', gotList); }; }, []);
  const onPasteMany = (text) => {
    const res = loadPasted(text); const out = []; let go = ''; let hasLog = false;
    for (const x of res) { if (x.error) { if (/Could not tell what report/.test(x.error)) recordUnknown(x.name); out.push({ name: x.name, error: x.error }); continue; } const g = apply(x.r); recordReport(x.r); if (g === '#log') hasLog = true; else if (g) go = g; out.push({ name: x.name, label: x.r.label }); }
    if (hasLog && go !== 'Rate check') go = out.some((o) => /^Arrivals report/.test(o.label || '')) && !out.some((o) => /^OPERA in-house/.test(o.label || '')) ? 'Sheet' : 'Payments';
    if (!out.length) out.push({ name: 'Nothing pasted', error: 'The box is empty.' });
    setItems((old) => [...out, ...old].slice(0, 12)); if (go) { setTab(go); setTimeout(() => document.querySelector('.hub-purpose')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150); }
  };
  const onFiles = async (files) => {
    if (importLock.current || !files || !files.length) return;
    importLock.current = true; setBusy(true); globalThis.__hubProg = setProg; const out = []; let go = ''; let hasLog = false;
    out.push({ name: `${files.length} file${files.length === 1 ? '' : 's'} received`, label: files.map((f) => `${f.name} (${Math.round(f.size / 1024)} KB)`).join(', ') });
    for (const f of files) {
      try {
        const r = await loadAny(f); if (globalThis.__pdfDiag && /\.pdf$/i.test(f.name)) { const d = globalThis.__pdfDiag; globalThis.__pdfDiag = null; if (d.ocrPages) r.label = (r.label || '') + ` (read by OCR: ${d.ocrPages} of ${d.pages} pages had no text layer)`; }
        const g = apply(r); if (g === '#log') hasLog = true; else if (g) go = g; recordReport(r);
        out.push({ name: f.name, label: r.label });
      } catch (e) { if (/Could not tell what report/.test(e && e.message || '')) recordUnknown(f.name); out.push({ name: f.name, error: e && e.message ? e.message : 'could not be read' }); }
    }
    if (hasLog) go = out.some((o) => /^Arrivals report/.test(o.label || '')) && !out.some((o) => /^OPERA in-house/.test(o.label || '')) ? 'Sheet' : 'Payments';
    if (!out.length) out.push({ name: 'No files', error: 'The browser gave no files. Try "Choose files" instead of dragging.' });
    setItems((old) => [...out, ...old].slice(0, 12)); if (go) { setTab(go); setTimeout(() => document.querySelector('.hub-purpose')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150); }
    importLock.current = false; setBusy(false);
  };
  const fact = [all.length && `${ar.recs.length} arrivals, ${dr.recs.length} departures`, td && 'transaction report', roomsRes && 'room count', checkin && 'check-in log'].filter(Boolean).join(' · ') || 'Nothing loaded yet';
    const ICON = {
    Home: 'M3 10.5 12 3l9 7.5M5 9.5V21h5v-6h4v6h5V9.5',
    Accor: 'M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-2.9-5.4 2.9 1.1-6L3.2 9.4l6.1-.8z',
    Guests: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20v-1a6 6 0 0 1 12 0v1M16 4.6a3.5 3.5 0 0 1 0 6.3M17.6 13.7A6 6 0 0 1 21 19v1',
    Shift: 'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 7v5l3.5 2',
    Checks: 'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM8.5 12.5l2.5 2.5 5-5.5',
    Sheets: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM4 9.5h16M9.5 9.5V20',
    Tools: 'M7 4 3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7' };
  const toTop = () => setTimeout(() => document.querySelector('.hub-purpose')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
  return <FileCard><div className="hubx">
    <Banner />
    <Drop onFiles={onFiles} busy={busy} loaded={items.length > 0} />{prog ? <p className="st-m" role="status" aria-live="polite">{prog}</p> : null}
    <details className="hub-more hub-pastebox"><summary>Or paste report text</summary><PasteMany onRead={onPasteMany} /><Paste at={at} setAt={setAt} dt={dt} setDt={setDt} ar={ar} dr={dr} setItems={setItems} /></details>
    {incoming ? <div className="op-card"><div className="op-h"><b>OPERA list received</b></div><p className="st-m">{incoming.rows.length} reservations. The page type was not recognised. What is this list?</p><div className="st-btns">{[['arrivals', 'Arrivals'], ['departures', 'Departures'], ['inhouse', 'In-house']].map(([k, l]) => <button key={k} className="pri" onClick={() => { const p = incoming; setIncoming(null); applyList(p, k); }}>{l}</button>)}<button onClick={() => setIncoming(null)}>Discard</button></div></div> : null}
    <Loaded items={items} />
    <Dashboard st={st} go={setTab} />
    <SavedPanel st={st} persist={persist} stRef={stRef} diffs={diffs} setDiffs={setDiffs} clearAll={clearAll} storeMsg={storeMsg} truncated={truncated} />
    <BookingLookup all={[...st.A, ...st.D]} checkin={checkin} actLog={actLog} hist={hist} payIn={payIn} traces={traces} />
    <div className="hub-nav">
      <nav className="hub-groups-row" aria-label="Main sections">{GROUPS.map(([g, ts]) => <button key={g} type="button" className={'hub-g' + (g === 'Accor' ? ' hub-g-accor' : '')} aria-current={groupOf(tab) === g ? 'page' : undefined} onClick={() => { setTab(groupOf(tab) === g ? tab : ts[0]); toTop(); }}><b><svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICON[g]} /></svg></b><span>{g}</span></button>)}</nav>
      <nav className="hub-pages" aria-label="Section pages">{(GROUPS.find((g) => g[0] === groupOf(tab)) || GROUPS[0])[1].map((t) => <button key={t} type="button" aria-current={tab === t ? 'page' : undefined} onClick={() => { setTab(t); toTop(); }}>{TAB_INFO[t][0]}</button>)}</nav>
    </div>
    <p className="hub-purpose">{TAB_INFO[tab][1]}</p>
    {tab === 'Problems' && <Problems longStay={td ? td.rooms.filter((e) => zeroHidden(e, ZERO_MODES[0])) : []} td={tdView} tdAll={td} zero={zero} hidden={zeroList} mode={zeroMode} rooms={roomsRes} half={vicasIn && !operaIn ? 'VICAS in-house report loaded. Now drop the OPERA in-house report (Guests INH - By Room).' : operaIn && !vicasIn ? 'OPERA in-house report loaded. Now drop the VICAS in-house report.' : ''} />}
    {tab === 'Details' && <Details all={all} />}
    {tab === 'Sheet' && <SheetTab ar={ar} hist={hist} mem={mem} imm={imm} log={actLog} />}
    {tab === 'Shared names' && <Shared ar={ar} dr={dr} />}
    {tab === 'Handover' && <Handover ar={ar} dr={dr} traces={traces} log={actLog} pasted={pasted} setPasted={setPasted} />}
    {tab === 'TD problems' && <TdReport td={tdView} />}
    {tab === 'Names' && <Names td={td} />}
    {tab === 'Fees' && <Fees td={tdView} zero={zero} />}
    {tab === 'Room check' && <RoomCheck fileRes={roomsRes} ro={ro} setRo={setRo} rv={rv} setRv={setRv} onFiles={onFiles} busy={busy} operaN={operaIn ? operaIn.rows.length : 0} vicasN={vicasIn ? vicasIn.rooms.length : 0} />}
    {tab === 'Credit' && <CreditView cr={creditIn} />}
    {tab === 'TD audit' && <TdAuditPage />}
    {tab === 'DTCM recon' && <DtcmReconPage />}
    {tab === 'No-shows' && <NoShowPage />}
    {tab === 'Nationality' && <NationalityPage />}
    {tab === 'Rooms & beds' && <RoomsBedsPage />}
    {tab === 'Package audit' && <PackageAuditPage />}
    {tab === 'Roster' && <RosterPage />}
    {tab === 'Trends' && <TrendsPage />}
    {tab === 'Rate check' && <RateCheck rc={rateIn} log={actLog} checkin={checkin} />}
    {tab === 'Payments' && <Payments inh={payIn} log={actLog} />}
    {tab === 'Check-in log' && <CheckinLog res={checkin} />}
    {tab === 'My sheet' && <MySheet />}
    {tab === 'Accor offers' && <AccorOffers />}
    {tab === 'Membership' && <AccorMembership />}
    {tab === 'Needs' && <Needs ar={ar} />}
    {tab === 'Upgrades' && <Group label="Today's upgrades"><Upgrades ar={ar} /></Group>}
    {tab === 'Guest reply' && <Group label="Guest reply"><GuestReply /></Group>}
    {tab === 'Replies' && <Group label="Ready replies"><Replies /></Group>}
    {tab === 'Now' && <Group label="What matters now"><MatterNow ar={ar} traces={traces} tdList={tdProblems(tdView)} /></Group>}
    {tab === 'Find room' && <Group label="Find a room"><FindRoom ar={ar} dr={dr} traces={traces} tdList={tdProblems(tdView)} past={past} /></Group>}
    {tab === 'Monthly sheet' && <Group label="Monthly sheet"><MonthSheet /></Group>}
    {tab === 'Stats' && <Group label="Statistics"><Stats hist={hist} checkin={checkin} ar={ar} dr={dr} /></Group>}
    {tab === 'Returning' && <Group label="Returning guests"><Returning ar={ar} past={past} /></Group>}
    {tab === 'End of shift' && <Group label="End of shift"><EndShift ar={ar} traces={traces} tdList={tdProblems(tdView)} /></Group>}
    {tab === 'Tonight' && <Group label="Tonight"><Tonight ar={ar} /></Group>}
    {tab === 'Ask AI' && <Group label="Ask AI"><AiChat /></Group>}
    {tab === 'Translate' && <TranslatePanel />}
    <div className="hub-foot">Runs in your browser. No guest data is uploaded or saved. <span>{`Hub version ${String((window as any).__HUB_VERSION__ || '-')}`}</span></div>
    <Ticker ar={ar} dr={dr} traces={traces} log={actLog} go={setTab} pasted={pasted} />
  </div></FileCard>;
}

export function App() { return <Shell />; }
