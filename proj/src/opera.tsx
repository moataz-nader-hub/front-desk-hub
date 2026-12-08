// OPERA dashboard receiver. Numbers only, kept on this device (localStorage), no network calls, nothing goes to Firestore.
import { nav, deskDue } from './desk';
import { ccStart, ccEnd, ccLoad } from './shiftcc';
import { isDemo, seedDemo, enterDemo } from './demo';
import React, { useEffect, useState } from 'react';
import { BOOKMARKLET } from './opera-bookmarklet';
import { maskFreeText } from './sanitize';
import { buildXlsx, downloadBlob } from './xlsxwrite';
import { normDate } from './reslist';
import { gmemRemember, gmemFor, GMEM_KEY } from './gmem';
import { originFromNat } from './sheetrows';

const OPERA_ORIGIN = 'https://accorce2.oraclehospitality.eu-frankfurt-1.ocs.oraclecloud.com';
// WhatsApp Web may only send opera-chat payloads (room + request + time,
// no names) — see the allowlist in startOperaReceiver.
const WA_ORIGIN = 'https://web.whatsapp.com';
const KEY = 'hub.opera.v1';
const EVT = 'hub-opera';

// Keep only numbers, booleans and short labels. Names and long text are dropped.
function clean(v: any, d = 0): any {
  if (typeof v === 'number') return isFinite(v) ? v : undefined;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string') return v.length <= 40 ? v : undefined;
  if (d > 3) return undefined;
  if (Array.isArray(v)) return v.slice(0, 60).map((x) => clean(x, d + 1)).filter((x) => x !== undefined);
  if (v && typeof v === 'object') { const o: any = {}; Object.keys(v).slice(0, 60).forEach((k) => { const c = clean(v[k], d + 1); if (c !== undefined) o[String(k).slice(0, 40)] = c; }); return o; }
  return undefined;
}
// 9xxx rooms are PM (not real) rooms: left out of every list, count and task.
export const isPM = (room: any) => /^9\d{3}$/.test(String(room == null ? '' : room).trim());
export const loadDash = (): any => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } };

function injectText(text: string) {
  // Existing paste path: fill the "Paste reports" box and press Read.
  const ta: any = document.getElementById('hub-many');
  if (!ta) { try { sessionStorage.setItem('hub.pendingText', text); } catch (e) {} return; }
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  set.call(ta, text); ta.dispatchEvent(new Event('input', { bubbles: true }));
  setTimeout(() => { const b = [...document.querySelectorAll('button')].find((x) => /Read pasted reports/.test(x.textContent || '')); b && (b as any).click(); }, 60);
}

const TKEY = 'hub.trend.v1';
const trendAll = (): any => { try { return JSON.parse(localStorage.getItem(TKEY) || '{}') || {}; } catch (e) { return {}; } };
function pushTrend(d: any) {
  try {
    const p = d.projections || {}; const o = p.occupiedTonight || {}; const a = d.arrivals || {}; const h = d.inHouse || {}; const dp = d.departures || {};
    const vals: any = { arrivals: typeof a.expected === 'number' ? a.expected : a.total, departures: dp.expected && dp.expected.rooms, inhouse: h.rooms, rooms: o.rooms, adr: p.adr, revpar: p.revpar };
    const all = trendAll(); const now = Date.now();
    Object.keys(vals).forEach((k) => { const v = vals[k]; if (typeof v !== 'number' || !isFinite(v)) return; const arr = all[k] || []; const last = arr[arr.length - 1]; if (!last || last.v !== v || now - last.t > 1800000) arr.push({ t: now, v }); all[k] = arr.slice(-24); });
    localStorage.setItem(TKEY, JSON.stringify(all));
  } catch (e) {}
}
function accept(data: any): boolean {
  if (!data || typeof data !== 'object' || typeof data.type !== 'string') return false;
  if (data.type === 'opera-dashboard') {
    const p = clean(data);
    if (!p || typeof p.projections !== 'object') return false;
    p.type = 'opera-dashboard';
    if (typeof p.capturedAt !== 'string' && typeof p.capturedAt !== 'number') p.capturedAt = Date.now();
    p.receivedAt = Date.now();
    try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) {}
    daySnapPut(typeof p.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.day) ? p.day : dubaiDay(Date.now()), { dash: p });
    pushTrend(p);
    window.dispatchEvent(new Event(EVT));
    return true;
  } else if (data.type === 'text' && typeof data.text === 'string' && data.text.length < 400000) {
    injectText(data.text); return true;
  }
  return false;
}

// Reservation lists carry real names: held in memory only (never localStorage, never Firestore).
// Pending lists are a QUEUE, not a single slot: several lists can arrive before the
// Hub app has mounted its listener (the demo seed sends all three at receiver start),
// and a single slot silently dropped every list but the last one received.
const pendingLists: any[] = [];
// OPERA Scan review hook (scan.tsx): may hold a read for review instead of queueing it. Memory only.
export const scanHook: { fn: null | ((item: any) => boolean) } = { fn: null };
export function enqueueApproved(item: any) { pendingLists.push({ ...item, __approved: true }); window.dispatchEvent(new Event(item.refresh ? 'hub-reslist-refresh' : 'hub-reslist')); }
export const takePendingList = () => (pendingLists.length ? pendingLists.shift() : null);
const sstr = (v: any, n = 80) => (typeof v === 'string' ? v.slice(0, n) : typeof v === 'number' ? String(v) : '');
function acceptList(p: any): boolean {
  if (!p || p.type !== 'opera-reslist' || !Array.isArray(p.rows)) return false;
  let lt = ['arrivals', 'departures', 'inhouse', 'search'].includes(p.listType) ? p.listType : 'unknown';
  if (lt === 'unknown' && Array.isArray(p.rows) && p.rows.length > 2) {
    // Rescue (2026-12-07): OPERA writes its breadcrumb without a slash
    // ('DashboardArrivals'), so the feed sometimes cannot name the list
    // and the read used to land as an 'Unrecognised page' - his arrivals
    // reads were being lost this way, which is why the VIP card never
    // filled. The rows know the answer: one shared arrival date means
    // Arrivals, one shared departure date means Departures, and a grid
    // with balances/credit limits but no dates at all is In-House.
    const tally = (k: string) => { const m = new Map<string, number>(); p.rows.forEach((r: any) => { const v = String((r && r[k]) || '').trim(); if (v) m.set(v, (m.get(v) || 0) + 1); }); return m; };
    const top = (m: Map<string, number>) => Math.max(0, ...Array.from(m.values()));
    const am = tally('arrival'), dm = tally('departure');
    if (am.size === 1 && top(am) >= p.rows.length / 2) lt = 'arrivals';
    else if (dm.size === 1 && top(dm) >= p.rows.length / 2) lt = 'departures';
    else if (am.size === 0 && dm.size === 0 && p.rows.filter((r: any) => r && (r.balance || r.creditLimit)).length >= p.rows.length / 2) lt = 'inhouse';
  }
  const cols = (Array.isArray(p.columns) ? p.columns : []).slice(0, 40).map((c: any) => {
    const o = typeof c === 'string' ? { key: c } : (c || {}); const raw = lstr(o.key || o.field || o.id || o.name || o.label, 40);
    const key = (HMAP[raw.toLowerCase()] || raw) as string; const label = lstr(o.label || o.title || o.name || raw, 40);
    return { key, label: label || raw, more: !!(o.more || o.secondary || o.hidden || o.extra || o.group === 'more' || o.primary === false) };
  }).filter((c: any) => c.key);
  if (lt !== 'unknown') listCols[lt] = cols;
  const pmOut = p.rows.filter((r: any) => r && typeof r === 'object' && isPM(r.room)).length;
  let rows = p.rows.slice(0, 600).filter((r: any) => r && typeof r === 'object' && !isPM(r.room)).map((r: any) => ({
    conf: sstr(r.conf, 20), key: sstr(r.key, 16), rateIcon: !!r.rateIcon, name: LABELWORD.test(sstr(r.name).trim()) ? '' : sstr(r.name), room: sstr(r.room, 8), roomStatus: sstr(r.roomStatus, 20), departed: r.departed === true, cancelled: r.cancelled === true ? true : undefined, noShow: r.noShow === true ? true : undefined, walkInHint: (r.walkIn === true || (r.flags && r.flags.walkIn === true)) ? true : undefined, extended: r.extended === true ? true : undefined, earlyDep: r.earlyDeparture === true ? true : undefined, checkedIn: (r.checkedIn === true || r.statusSource === 'checkInBy') ? true : undefined, statusHint: sstr(r.statusHint, 40), statusSource: sstr(r.statusSource, 12), locked: r.locked === true ? true : undefined, adults: Math.min(Math.max(Number(r.adults) || 0, 0), 20), children: Math.min(Math.max(Number(r.children) || 0, 0), 20),
    balance: sstr(r.balance, 20), balanceNum: typeof r.balanceNum === 'number' ? r.balanceNum : undefined, creditLimit: sstr(r.creditLimit, 20), creditLimitNum: typeof r.creditLimitNum === 'number' ? r.creditLimitNum : undefined, overLimit: r.overLimit === true ? true : undefined, agent: sstr(r.agent, 60), property: sstr(r.property, 20), rate: sstr(r.rate, 20), etd: sstr(r.etd, 8), nights: r.nights, source: sstr(r.source, 20), eta: sstr(r.eta, 12), status: sstr(r.status, 30), vip: sstr(r.vip, 12), specials: sstr(r.specials, 140), roomType: sstr(r.roomType, 12), queue: sstr(r.queuePriority !== undefined && r.queuePriority !== '' ? r.queuePriority : r.priority !== undefined && r.priority !== '' ? r.priority : r.queue, 12), rateCode: sstr(r.rateCode, 20), resType: sstr(r.resType, 20), company: sstr(r.company), arrival: sstr(r.arrival, 20), departure: sstr(r.departure, 20),
    email: sstr(r.email, 120), purposeOfStay: sstr(r.purposeOfStay, 40), payment: sstr(r.payment, 60), phone: sstr(r.phone, 30), specialRequests: sstr(r.specialRequests, 140), membership: sstr(r.membership, 40), country: sstr(r.country, 40), nat: sstr(r.nat, 40), market: sstr(r.market, 40),
    xf: r.flags && typeof r.flags === 'object' ? { natOk: typeof r.flags.natOk === 'boolean' ? r.flags.natOk : null, settled: typeof r.flags.settled === 'boolean' ? r.flags.settled : null, st: ['Agoda', 'MakeMyTrip', 'HotelBeds', 'Emirates', 'Booking.com', 'other'].includes(r.flags.sourceType) ? r.flags.sourceType : null, fee: typeof r.flags.tourismFeeAED === 'number' && r.flags.tourismFeeAED >= 0 && r.flags.tourismFeeAED < 100000 ? Math.round(r.flags.tourismFeeAED) : null, walkIn: typeof r.flags.walkIn === 'boolean' ? r.flags.walkIn : null } : undefined,
  }));
  // Repair a one-cell column shift seen live on the OPERA departures grid (2026-12-06, room 0503):
  // balance landed in Rate and the rate landed in ETD. ETD is a time or empty, never money.
  const moneyish = (s: any) => /AED|\d+\.\d{2}/.test(String(s || ''));
  rows.forEach((r: any) => { if (moneyish(r.etd) && moneyish(r.rate) && !moneyish(r.balance)) { r.balance = r.rate; const bn = parseFloat(String(r.balance).replace(/[^\d.]/g, '')); r.balanceNum = isNaN(bn) ? undefined : bn; r.rate = r.etd; r.etd = ''; } });
  // Row hygiene (2026-12-07): OPERA grid toolbar echoes ('Show All', 'Display
  // Color', 'Primary Type'...) were read as guest rows with those strings as
  // confirmation numbers. A real row always has a 6-12 digit confirmation or
  // a 3-4 digit room; a row with neither is UI text, not a guest.
  // 2.10.1: a shorter numeric confirmation (4-5 digits) also keeps the row
  // when it carries a guest name — the demo seed's confirmations are 4-digit
  // and its room-less arrivals (9006, 9008) were silently dropped here, which
  // shrank the stored demo list to 6 of 8 rows while its total still said 8.
  // Chrome echoes still fail every branch: their confirmations are label
  // words (no digits) and their names are blanked by the LABELWORD sanitiser.
  rows = rows.filter((r: any) => /^\d{6,12}$/.test(digits(r.conf)) || /^\d{3,4}$/.test(String(r.room || '')) || (/^\d{4,5}$/.test(digits(r.conf)) && !!r.name));
  if (lt !== 'unknown') rows.forEach((r: any) => { const cf = digits(r.conf); if (!cf) return; const nat = r.nat || r.country; if (!(r.email || r.purposeOfStay || nat || r.phone)) return; const g: any = guestMem.get(cf) || { confirmation: cf }; if (!g.email && r.email) g.email = r.email; if (!g.nationality && nat) g.nationality = nat; if (!g.phone && r.phone) g.phone = r.phone; if (!g.purposeOfStay && r.purposeOfStay) g.purposeOfStay = r.purposeOfStay; if (!g.guestName && r.name) g.guestName = r.name; if (!g.room && r.room) g.room = r.room; guestMem.set(cf, g); if (guestMem.size > 600) guestMem.delete(guestMem.keys().next().value as string); });
  const prevL = lists[lt]; const blank = (r: any) => !(r.name || r.room || r.balance || r.rate);
  if (prevL && lt !== 'unknown') { const pm = new Map(prevL.rows.map((r: any) => [r.conf, r])); rows.forEach((r: any, i: number) => { const old: any = pm.get(r.conf); if (old && blank(r) && !blank(old)) rows[i] = old; }); }
  // Paged reads: keep rows from earlier sends that this read did not include (union by confirmation number, room as fallback key), so a partial read or an extension restart never shrinks the list.
  if (prevL && lt !== 'unknown') {
    const ukey = (r: any) => digits(r.conf) ? 'c' + digits(r.conf) : (r.room ? 'r' + String(r.room).replace(/^0+(?=\d)/, '') : '');
    const inNew = new Set(rows.map((r: any) => ukey(r)).filter(Boolean));
    // Counts move both ways (walk-ins, cancels, moves). A COMPLETE read replaces the list; only rows of an earlier read
    // from the same Dubai day are kept, and then only when this read was partial or the guest is already marked arrived/departed.
    const partialRead = ((Number(p.totalResults) || 0) - pmOut > Math.max(0, (Number(p.rowsRead) || rows.length) - pmOut)) || !!(p.merged && typeof p.merged === 'object' && p.merged.complete === false);
    const sameDay = dubaiDay(prevL.at || 0) === dubaiDay(Date.now());
    const carried = !sameDay ? [] : (prevL.baseRows || prevL.rows || []).filter((r: any) => { const k = ukey(r); return k && !inNew.has(k) && (partialRead || r.ciBy || r.departed); });
    if (carried.length) rows = rows.concat(carried).slice(0, 1200);
  }
  const emptyN = rows.filter(blank).length;
  if (lt !== 'unknown') listWarn[lt] = rows.length && emptyN === rows.length ? 'The ' + rows.length + ' rows arrived with no names, rooms or balances. The extension read the confirmation numbers but not the columns. Open the extension options, check "Last list read", and send the page again.' : emptyN ? emptyN + ' of ' + rows.length + ' rows arrived empty (names and rooms missing). Scroll the OPERA list so all rows load, then send again.' : '';
  if (lt !== 'unknown' && p.ext && typeof p.ext === 'object') { const e = p.ext; const t = typeof e.readAt === 'number' ? e.readAt : Date.parse(e.readAt || ''); const n = (v: any) => (typeof v === 'number' && isFinite(v) ? v : undefined); listExt[lt] = { v: sstr(e.version, 20), t: isNaN(t) ? 0 : t, name: n(e.filledName), room: n(e.filledRoom), total: rows.length, fill: (e.fill && typeof e.fill === 'object') ? Object.fromEntries(Object.entries(e.fill).slice(0, 20).filter(([k, v]: any) => typeof v === 'number').map(([k, v]: any) => [sstr(k, 20), v])) : null, pj: (e.partnerJoin && typeof e.partnerJoin === 'object') ? Object.fromEntries(Object.entries(e.partnerJoin).slice(0, 10).map(([k, v]: any) => [sstr(k, 20), typeof v === 'number' ? v : sstr(v, 60)])) : null, hs: sstr(e.hscroll, 20), cs: e.cellShapes && typeof e.cellShapes === 'object' ? JSON.stringify(e.cellShapes).slice(0, 2500) : undefined, bd: e.badgeDiag && typeof e.badgeDiag === 'object' ? JSON.stringify(e.badgeDiag).slice(0, 700) : undefined, sf: (e.statusFill && typeof e.statusFill === 'object') ? Object.fromEntries(Object.entries(e.statusFill).slice(0, 8).map(([k, v]: any) => [sstr(k, 20), typeof v === 'number' ? v : sstr(v, 80)])) : null, mh: typeof e.matchedHeaders === 'number' ? e.matchedHeaders : undefined, hc: typeof e.headerCount === 'number' ? e.headerCount : undefined, ht: Array.isArray(e.headerTexts) ? e.headerTexts.slice(0, 60).map((x: any) => sstr(x, 40)) : undefined, nm: Array.isArray(e.nameMiss) && e.nameMiss.length ? JSON.stringify(e.nameMiss).slice(0, 1500) : undefined, sd: e.scrollDiag && typeof e.scrollDiag === 'object' ? JSON.stringify(e.scrollDiag).slice(0, 700) : undefined, lf: Array.isArray(e.listFooter) && e.listFooter.length ? e.listFooter.slice(0, 8).map((x: any) => sstr(x, 40)).join(' | ') : undefined, cl: e.clickLog && typeof e.clickLog === 'object' ? { on: e.clickLog.on === true, count: Number(e.clickLog.count) || 0, seen: Number(e.clickLog.seen) || 0, labelled: Number(e.clickLog.labelled) || 0, unlabelled: Number(e.clickLog.unlabelled) || 0 } : undefined }; } else if (lt !== 'unknown') delete listExt[lt];
  const lrates = cleanRates(p.rates);
  if (lt === 'unknown') {
    const hs = cols.length ? cols.map((c: any) => c.label) : LH;
    const ks = cols.length ? cols.map((c: any) => c.key) : ['room', 'balance', 'rate', 'etd', 'company', 'name', 'conf', 'adults', 'children', 'agent', 'nights', 'source', 'rateCode', 'resType', 'arrival', 'departure', 'property'];
    return acceptPage({ type: 'opera-page', v: 1, title: 'Unrecognised page' + (p.title || p.pageTitle ? ': ' + lstr(p.title || p.pageTitle, 120) : ''), breadcrumb: lstr(p.breadcrumb, 160), warnings: ['The Hub could not tell if this is Arrivals, Departures or In house.'], tables: [{ headers: hs, leadingExtraCols: 0, rows: rows.map((r: any) => ks.map((k: string) => (r as any)[k] === undefined ? '' : String((r as any)[k]))) }], totalResults: p.totalResults, tiles: [], fields: [] }, true);
  }
  const refresh = !!lists[lt];
  const readN = Math.max(0, (Number(p.rowsRead) || rows.length) - pmOut), readM = Math.max(0, (Number(p.totalResults) || 0) - pmOut);
  const read = { n: readN, m: readM, complete: p.merged && typeof p.merged === 'object' && p.merged.complete !== undefined ? p.merged.complete === true : (readM ? readN >= readM : true) };
  const item = { refresh, rates: lrates, listType: lt, todayGuess: sstr(p.todayGuess, 20), rows, rowsRead: readN, totalResults: readM, read };
  if (scanHook.fn && scanHook.fn(item)) return true;
  pendingLists.push(item);
  window.dispatchEvent(new Event(refresh ? 'hub-reslist-refresh' : 'hub-reslist'));
  return true;
}

// Generic captured page (tables may hold guest names): memory only, cleared on close or reload.
let pagePending: any = null;
const pages: any[] = [];
// Reservation and Rate Info captures are saved on this device (Momo, 2026-12-06: a room he
// opens in OPERA must stay in the Hub when he comes back to it). On-device only — these
// pages are never synced or uploaded, and guest names in them never leave the device.
const PGK = 'hub.pages.v1';
function savePages() { try { const keep = pages.filter((x) => x && (x.kind === 'reservation' || x.kind === 'rateinfo')).slice(0, 40); localStorage.setItem(PGK, JSON.stringify(keep)); } catch (e) {} }
(function loadPages() { try { const a = JSON.parse(localStorage.getItem(PGK) || '[]'); if (Array.isArray(a)) a.forEach((x) => { if (x && x.key && (x.kind === 'reservation' || x.kind === 'rateinfo')) pages.push(x); }); } catch (e) {} })();
const RK = 'hub.rates.v1';
function rateStore(): any { try { return JSON.parse(localStorage.getItem(RK) || '{}'); } catch (e) { return {}; } }
function rateCompare(p: any) {
  const r = p && p.rates; const key = lstr(p && p.confKey, 20); if (!r || !key || !Array.isArray(r.byDate)) return null;
  const st = rateStore(); const old = st[key]; const cur: any = {}; r.byDate.slice(0, 120).forEach((x: any) => { cur[lstr(x.date, 12)] = Number(x.rate) || 0; });
  const res = old ? { was: old.avg, now: r.summary && r.summary.avg, changed: Object.keys(cur).filter((d) => old.byDate && old.byDate[d] !== undefined && old.byDate[d] !== cur[d]).map((d) => ({ date: d, was: old.byDate[d], now: cur[d] })) } : null;
  st[key] = { avg: r.summary && Number(r.summary.avg) || 0, byDate: cur, at: Date.now() };
  const ks = Object.keys(st); if (ks.length > 300) ks.sort((a, b) => st[a].at - st[b].at).slice(0, ks.length - 300).forEach((k) => delete st[k]);
  try { localStorage.setItem(RK, JSON.stringify(st)); } catch (e) {}
  return res;
}
const cleanRates = (r: any) => {
  if (!r || typeof r !== 'object') return null; const n = (v: any) => (typeof v === 'number' && isFinite(v) ? v : Number(v) || 0);
  return {
    byDate: (Array.isArray(r.byDate) ? r.byDate : []).slice(0, 120).map((x: any) => ({ date: lstr(x && x.date, 12), rate: n(x && x.rate), rateCode: lstr(x && x.rateCode, 20) })),
    summary: r.summary && typeof r.summary === 'object' ? { nights: n(r.summary.nights), min: n(r.summary.min), max: n(r.summary.max), avg: n(r.summary.avg), distinct: n(r.summary.distinct) } : null,
    changes: (Array.isArray(r.changes) ? r.changes : []).slice(0, 60).map((c: any) => ({ kind: lstr(c && c.kind, 30), from: lstr(c && c.from, 12), to: lstr(c && c.to, 12), previous: n(c && c.previous), current: n(c && c.current), delta: n(c && c.delta), rate: n(c && c.rate), nightsDifferent: n(c && c.nightsDifferent), dates: (Array.isArray(c && c.dates) ? c.dates : []).slice(0, 30).map((d: any) => lstr(d, 12)) })),
    totalCheck: r.totalCheck && typeof r.totalCheck === 'object' ? { sumOfNights: n(r.totalCheck.sumOfNights), totalCostOfStay: n(r.totalCheck.totalCostOfStay), diff: n(r.totalCheck.diff), note: lstr(r.totalCheck.note, 160) } : null,
    rateCodeSpread: (Array.isArray(r.rateCodeSpread) ? r.rateCodeSpread : []).slice(0, 30).map((s: any) => ({ rateCode: lstr(s && s.rateCode, 20), rates: (Array.isArray(s && s.rates) ? s.rates : []).slice(0, 20).map((x: any) => ({ rate: n(x && x.rate), count: n(x && x.count) })) })),
    varies: n(r.varies), zeroRate: n(r.zeroRate),
  };
};
const dateMap = (pg: any) => { const m: any = {}; (pg.sections || []).forEach((s: any) => s.pairs.forEach((x: any) => { if (x.dateColumn) m[x.label] = x.value; })); return m; };
export const lists: any = {};
const listWarn: any = {}; const listExt: any = {};
const listCols: any = {};
const NKEY = 'hub.names.v1'; const NDAYS = 3;
const clickStore: { items: any[]; on?: boolean; count?: number } = { items: [] };

// Enrollments done today: counted from the extension click log ("enroll-save" entries), times only, deduped by time, one Dubai day at a time.
const ENK = 'hub.enroll.v1';
export const dubaiDay = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date(t));
// Per-day snapshots: each Dubai day's reads kept separate, 3 days retained.
const DAYK = 'hub.opera.days.v1';
function daySnaps(): any { try { const o = JSON.parse(localStorage.getItem(DAYK) || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
function daySnapPut(day: string, patch: any) { if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return; try { const o = daySnaps(); o[day] = Object.assign({}, o[day], patch); const ks = Object.keys(o).sort(); while (ks.length > 3) delete o[ks.shift()!]; localStorage.setItem(DAYK, JSON.stringify(o)); } catch (e) {} }
export function daySnap(day: string): any { const s = daySnaps()[day]; return s && typeof s === 'object' ? s : null; }
export function daySnapDays(): string[] { return Object.keys(daySnaps()).sort().reverse(); }
export function clearDay(day: string) { try { const o = daySnaps(); delete o[day]; localStorage.setItem(DAYK, JSON.stringify(o)); } catch (e) {} if (day === dubaiDay(Date.now())) { try { localStorage.removeItem(KEY); localStorage.removeItem(SOK); localStorage.removeItem(SNK); localStorage.removeItem(ALERTK); } catch (e) {} clearNames(); pages.length = 0; savePages(); Object.keys(fileRecs).forEach((k) => delete fileRecs[k]); } window.dispatchEvent(new Event(EVT)); window.dispatchEvent(new Event('hub-page')); }
const dubaiHM = (t: number) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit' }).format(new Date(t));
export const dubaiMinutes = (t: number) => { const p = dubaiHM(t).split(':'); return (Number(p[0]) % 24) * 60 + Number(p[1]); };
function enrollTimes(): string[] { try { const o = JSON.parse(localStorage.getItem(ENK) || 'null'); if (o && o.day === dubaiDay(Date.now()) && Array.isArray(o.t)) return o.t.filter((x: any) => typeof x === 'string' && /^\d{2}:\d{2}$/.test(x)).slice(0, 300); } catch (e) {} return []; }
function addEnrolls(times: string[]) { try { const set = new Set<string>(enrollTimes()); times.forEach((x) => { if (/^\d{2}:\d{2}$/.test(x)) set.add(x); }); localStorage.setItem(ENK, JSON.stringify({ day: dubaiDay(Date.now()), t: Array.from(set).sort().slice(-300) })); } catch (e) {} }
// Enroll events from the bookmarklet (v5.15): he pressed Save inside
// OPERA's Enroll flow. Counted in today's enrollments (times only).
function acceptEnrollEv(p: any): boolean { try { if (!p || p.event !== 'enroll') return false; const t = Date.parse(p.at || ''); addEnrolls([dubaiHM(isNaN(t) ? Date.now() : t)]); window.dispatchEvent(new Event('hub-page')); return true; } catch (e) { return false; } }
// Preferred source: payload.enrollLog from the extension (v1.13.20+). Fallback: enroll-save entries in the click log.
function takeEnroll(p: any) { try { const e = p && p.enrollLog; if (e && typeof e === 'object' && e.type === 'opera-enroll-log' && Array.isArray(e.times)) addEnrolls(e.times.slice(0, 300).map((x: any) => sstr(x, 5))); } catch (x) {} }
function noteEnrolls(items: any[]) { try { const today = dubaiDay(Date.now()); const out: string[] = []; (items || []).forEach((c: any) => { if (c && c.label === 'enroll-save') { const t = typeof c.at === 'number' ? c.at : Date.parse(c.at || ''); if (!isNaN(t) && dubaiDay(t) === today) out.push(dubaiHM(t)); } }); if (out.length) addEnrolls(out); } catch (e) {} }
// Shift feed / enroll run state coming from the extension bridge. Counts only.
const SFK = 'hub.shiftfeed.v1';
export function sfLoad(): any { try { return JSON.parse(localStorage.getItem(SFK) || 'null'); } catch (e) { } return null; }
function sfApply(o: any) {
  try {
    // 'since' marks when the current request started, so surfaces can show
    // how long we have been waiting. Updates belonging to the same request
    // (feed replies, the relay fallback) inherit it; a fresh sfAsk sets a
    // new one.
    if (o && o.since == null && o.state !== 'requested') { const prev = sfLoad(); if (prev && typeof prev.since === 'number' && Date.now() - prev.since < 1800000) o = { ...o, since: prev.since }; }
    localStorage.setItem(SFK, JSON.stringify({ ...o, at: Date.now() }));
  } catch (e) { }
  window.dispatchEvent(new Event(EVT)); window.dispatchEvent(new Event('hub-page'));
}
export function sfAsk(kind: 'start' | 'end' | 'refresh') {
  // Phase 4: in demo mode a refresh/feed request must never reach the extension or the
  // relay — nothing real may overwrite or clear the demo dataset. Say so on the feed card
  // and stop. (In real mode a failed feed only sets the feed state; existing reads are
  // never cleared by sfAsk, so the old data stays on screen with the failure shown.)
  if (isDemo()) { sfApply({ state: 'stopped', kind, reason: 'Demo mode: Refresh from OPERA is off in demo, so the demo data stays as it is. Exit demo to refresh from OPERA.' }); return; }
  sfApply({ state: 'requested', kind, since: Date.now() });
  try { window.postMessage({ source: 'front-desk-hub', type: 'hub-shift-feed', kind }, location.origin); } catch (e) { }
  // v6.6: the feed bookmarklet lives in the OPERA tab that opened this Hub
  // tab (window.opener) and listens there — the own-window post above only
  // reaches the old extension's in-page bridge. Before this, a scan asked
  // with the bookmarklet never reached the feed at all: the request fell
  // through to the relay and the state sat on 'sent-relay' forever.
  try { if (window.opener && window.opener !== window) window.opener.postMessage({ source: 'front-desk-hub', type: 'hub-shift-feed', kind }, OPERA_ORIGIN); } catch (e) { }
  setTimeout(async () => {
    const o = sfLoad(); if (!o || o.state !== 'requested') return;
    const e = await relayCmd(kind === 'start' ? 'shift.start' : kind === 'end' ? 'shift.end' : 'shift.refresh', kind === 'start' ? 'Shift start: read OPERA' : kind === 'end' ? 'Shift end: read OPERA' : 'Refresh: read OPERA');
    if (e) sfApply({ state: 'no-bridge', kind, msg: e });
    else sfApply({ state: 'sent-relay', kind });
  }, 4000);
}
// Stop a scan/feed request: reset the stored state at once, and tell the
// feed over the same two channels sfAsk uses, so it can drop its pending
// 'finished' reply. (The feed's own page harvest already aborts on his
// input in OPERA; this only stops the scan bookkeeping here.)
export function sfStop() {
  const prev = sfLoad();
  try { window.postMessage({ source: 'front-desk-hub', type: 'hub-shift-feed', kind: 'stop' }, location.origin); } catch (e) { }
  try { if (window.opener && window.opener !== window) window.opener.postMessage({ source: 'front-desk-hub', type: 'hub-shift-feed', kind: 'stop' }, OPERA_ORIGIN); } catch (e) { }
  sfApply({ state: 'stopped', kind: prev && prev.kind, reason: 'Stopped by you.' });
}
const ERK = 'hub.enrollrun.v1';
function erLoad(): any { try { return JSON.parse(localStorage.getItem(ERK) || 'null'); } catch (e) { } return null; }
function erApply(o: any) { try { localStorage.setItem(ERK, JSON.stringify({ ...o, at: Date.now() })); } catch (e) { } window.dispatchEvent(new Event(EVT)); window.dispatchEvent(new Event('hub-page')); }
// Enrollment detail stays hidden until he asks: one button, counts only.
// ENROLL_ON (Momo, 7 Dec 2026 10:24, Fix Plan handover): enrollment
// replay is live again through the OPERA feed bookmarklet (v6.2), which
// replays one enrollment he recorded himself. The Hub sends the run and
// record commands to the OPERA tab that opened it (window.opener); the
// feed answers with opera-enroll status payloads.
const ENROLL_ON = true;
// Enrollment run/recording status from the feed bookmarklet (v6.2).
// Run states (requested/running/finished/stopped/no-bridge) replace the
// stored run; recording states (recording/recorded/none) only update the
// rec field, so a recording note never wipes a run result.
function acceptEnrollStatus(p: any): boolean {
  try {
    if (!p || p.type !== 'opera-enroll' || typeof p.state !== 'string') return false;
    const cur = erLoad() || {};
    if (p.state === 'recording' || p.state === 'recorded' || p.state === 'none' || p.state === 'rec-cleared') {
      erApply({ ...cur, rec: { state: p.state === 'rec-cleared' ? 'none' : p.state, steps: typeof p.steps === 'number' ? p.steps : 0 } });
    } else {
      erApply({ ...cur, state: p.state, done: p.done, of: p.of, enrolled: p.enrolled, failed: p.failed, skipped: p.skipped, reason: typeof p.reason === 'string' ? p.reason.slice(0, 300) : undefined });
    }
    return true;
  } catch (e) { return false; }
}
function takeClicks(p: any) { try { const e = p && p.ext; if (e && e.clickLog && typeof e.clickLog === 'object') { clickStore.on = !!e.clickLog.on; clickStore.count = typeof e.clickLog.count === 'number' ? e.clickLog.count : clickStore.count; } if (p && Array.isArray(p.clicks)) { clickStore.items = p.clicks.slice(-100).filter((c: any) => c && typeof c === 'object').map((c: any) => ({ label: sstr(c.label, 80), page: sstr(c.page, 80), at: typeof c.at === 'number' ? c.at : sstr(c.at, 30) })); if (typeof clickStore.count !== 'number') clickStore.count = clickStore.items.length; noteEnrolls(clickStore.items); } else return; persistNames(); } catch (x) {} }
export function persistNames() { try { const keep: any = {}; Object.keys(lists).forEach((k) => { keep[k] = lists[k]; }); if (Object.keys(keep).length || guestMem.size || guestPurpose.size || guestEdit.size || guestManual.size || clickStore.items.length) { localStorage.setItem(NKEY, JSON.stringify({ saved: Date.now(), clk: clickStore.items, lists: keep, guests: Array.from(guestMem.entries()), purp: Array.from(guestPurpose.entries()), edit: Array.from(guestEdit.entries()), man: Array.from(guestManual.entries()) })); daySnapPut(dubaiDay(Date.now()), { lists: keep }); } else localStorage.removeItem(NKEY); } catch (e) {} }
import { store as creditStore } from './credit';
import { acceptCheckin, clearCiEvents, confirmCiByConf, evStore } from './cievents';
import { clearRoomNotes } from './roomnotes';
import { clearReports } from './reports';
import { acceptBilling, clearBilling } from './billing';
export function clearNames() { try { localStorage.removeItem('hub.ask.v1'); } catch (e) { } guestMem.clear(); guestPurpose.clear(); guestEdit.clear(); guestManual.clear(); clickStore.items = []; clickStore.count = clickStore.items.length; Object.keys(lists).forEach((k) => delete lists[k]); try { chatData.cur = null; localStorage.removeItem('hub.chat.v1'); } catch (e) {} try { localStorage.removeItem(NKEY); localStorage.removeItem('hub.warn.dismiss.v1'); localStorage.removeItem('hub.credit.v1'); clearCiEvents(); clearReports(); clearBilling(); clearRoomNotes(); creditStore.rows = []; } catch (e) {} window.dispatchEvent(new Event('hub-page')); }
if (typeof window !== 'undefined') (window as any).__hubClear = clearNames;
(function loadNames() { try { const o = JSON.parse(localStorage.getItem(NKEY) || 'null'); if (!o) return; if (Date.now() - o.saved > NDAYS * 86400000) { localStorage.removeItem(NKEY); return; } Object.keys(o.lists || {}).forEach((k) => { const L0 = o.lists[k]; if (L0 && L0.at && dubaiDay(L0.at) !== dubaiDay(Date.now())) return; lists[k] = L0; }); } catch (e) {} })();
export const hasNames = () => { try { return !!localStorage.getItem(NKEY); } catch (e) { return false; } };
let lastKind = '';
let pendingRates: any = null;
export function saveList(lt: string, rows: any[], total: number, rates?: any, refresh?: boolean, read?: any, todayGuess?: string) { const had = !!lists[lt];
  // Partial-read guard (2.10.1): an incomplete read must never shrink the
  // stored list for the same Dubai day. acceptList() already unions the rows
  // a partial direct read missed, but the relay/sync path (mergeListFacts)
  // pushed its rows straight here, so a partial relay list could replace a
  // fuller local one. Union the missing rows back in (confirmation key, room
  // as fallback — the same keys acceptList carries by); the read's own
  // n/m/complete stay stored on the list, so the PARTIAL flag remains
  // visible. A complete read still replaces the list outright.
  const prevL: any = lists[lt];
  if (prevL && read && (read.complete === false || (Number(read.m) > 0 && Number(read.n) < Number(read.m))) && dubaiDay(prevL.at || 0) === dubaiDay(Date.now())) {
    const base: any[] = prevL.baseRows || prevL.rows || [];
    if (base.length > rows.length) {
      const ukey = (r: any) => digits(r.conf) ? 'c' + digits(r.conf) : (r.room ? 'r' + String(r.room).replace(/^0+(?=\d)/, '') : '');
      const have = new Set(rows.map((r: any) => ukey(r)).filter(Boolean));
      const carried = base.filter((r: any) => { const k = ukey(r); return k && !have.has(k); });
      if (carried.length) rows = rows.concat(carried).slice(0, 1200);
    }
  }
  lists[lt] = { rows, baseRows: rows, rawTotal: total, total, rates: rates || null, read: read || null, todayGuess: todayGuess || '', at: Date.now() }; if (fileRecs[lt]) applyMerge(lt); else reconcile(); if (guestMem.size) applyGuests(); if (!had && !refresh) lastKind = lt; persistNames(); window.dispatchEvent(new Event('hub-page')); }

// Uploaded PDF/Excel data merged into the same lists. Memory only (never stored), like the extension rows.
const LABELWORD = /^(status|name|room|rooms?\s*no\.?|balance|confirmation|arrival|departure|rate|guest|date|type|code|amount)$/i;
const fileRecs: any = {};
const digits = (v: any) => String(v || '').replace(/\D/g, '');
const FILL: [string, string][] = [['name', 'name'], ['room', 'room'], ['company', 'company'], ['roomType', 'roomType'], ['source', 'source'], ['arrival', 'arrival'], ['departure', 'departure'], ['nights', 'nights'], ['etd', 'etd'], ['rate', 'rate'], ['payment', 'pay'], ['balance', 'balance']];
function applyMerge(lt: string) {
  const f = fileRecs[lt]; if (!f) return;
  if (!lists[lt]) lists[lt] = { rows: [], baseRows: [], rawTotal: 0, total: 0, rates: null, at: Date.now(), fileOnly: true };
  if (!lists[lt].baseRows) lists[lt].baseRows = lists[lt].rows;
  const rows: any[] = lists[lt].baseRows; const byConf = new Map<string, any>(); const byRoom = new Map<string, any>();
  rows.forEach((r) => { if (digits(r.conf)) byConf.set(digits(r.conf), r); if (r.room && !byRoom.has(r.room)) byRoom.set(r.room, r); r.fs = r.fileOnly ? r.fs : []; });
  let matched = 0, filled = 0, added = 0;
  f.recs.forEach((q: any) => {
    const v: any = { name: sstr(q.nameRaw || q.name, 80), room: sstr(q.room, 8), company: sstr(q.company, 80), roomType: sstr(q.roomType, 12), source: sstr(q.src, 20), arrival: sstr(q.arr, 20), departure: sstr(q.dep, 20), nights: q.nts == null ? '' : String(q.nts), etd: sstr(q.depTime, 8), rate: sstr(q.rate, 20), pay: sstr(q.pay, 12), balance: sstr(q.balance, 20) };
    const cf = digits(q.conf);
    let row = (cf && byConf.get(cf)) || (!cf && v.room && byRoom.get(v.room)) || null;
    if (!row && cf && v.room) { const c = byRoom.get(v.room); if (c && !digits(c.conf)) row = c; }
    if (row) {
      matched++; row.fs = row.fs || [];
      FILL.forEach(([k, fk]) => { const cur = row[k]; if ((cur === undefined || cur === '' || cur === null) && v[fk]) { row[k] = v[fk]; if (!row.fs.includes(k)) { row.fs.push(k); filled++; } } });
      if (typeof q.balanceNum === 'number' && typeof row.balanceNum !== 'number' && v.balance) { row.balanceNum = q.balanceNum; }
      if (!row.adults && q.adl) { row.adults = q.adl; if (!row.fs.includes('adults')) { row.fs.push('adults'); filled++; } }
    } else {
      added++; const nr: any = { conf: cf, key: '', rateIcon: false, name: v.name, room: v.room, roomStatus: '', adults: q.adl || 0, children: q.chl || 0, balance: '', rate: v.rate, balance: v.balance, balanceNum: typeof q.balanceNum === 'number' ? q.balanceNum : undefined, payment: v.pay, etd: v.etd, company: v.company, roomType: v.roomType, source: v.source, nights: q.nts == null ? undefined : q.nts, arrival: v.arrival, departure: v.departure, fileOnly: true, fs: ['all'] };
      rows.push(nr); if (cf) byConf.set(cf, nr); if (nr.room && !byRoom.has(nr.room)) byRoom.set(nr.room, nr);
    }
  });
  rows.forEach((r) => { r.srcTag = r.fs && r.fs[0] === 'all' ? 'File only' : r.fs && r.fs.length ? 'OPERA + file: ' + r.fs.join(', ') : 'OPERA'; });
  lists[lt].mergeNote = 'Merged ' + f.label + ': ' + matched + ' matched, ' + filled + ' fields filled' + (added ? ', ' + added + ' added from file only' : '') + '. OPERA values win when both have one.';
  reconcile();
}
export function mergeFile(lt: string, recs: any[], label: string) {
  if (!Array.isArray(recs) || !recs.length) return;
  fileRecs[lt] = { recs: recs.slice(0, 1500), label: sstr(label, 60) || 'file' };
  applyMerge(lt); persistNames(); window.dispatchEvent(new Event('hub-page'));
}

// WhatsApp Web chat read by the extension. Same rule as guest names: on this device only (localStorage), deleted after 3 days, never sent anywhere.
const CKEY = 'hub.chat.v1';
export const chatData: any = { cur: null };
const TAGS: [string, string][] = [['request', 'Requests'], ['luggage', 'Luggage'], ['valet', 'Valet'], ['checkout', 'Checkouts'], ['timing', 'Timing'], ['room_change', 'Room changes'], ['maintenance', 'Maintenance'], ['handover', 'Handover'], ['guest_issue', 'Guest issues'], ['housekeeping', 'Housekeeping'], ['key_access', 'Key and access'], ['cancellation', 'Cancellations']];
function persistChat() { try { if (chatData.cur) localStorage.setItem(CKEY, JSON.stringify({ saved: Date.now(), chat: chatData.cur })); else localStorage.removeItem(CKEY); } catch (e) {} }
export function clearOperaData() { clearNames(); pages.length = 0; savePages(); try { localStorage.removeItem(KEY); localStorage.removeItem(TKEY); localStorage.removeItem(TDK); localStorage.removeItem('hub.daycounts.v1'); localStorage.removeItem(DAYK); localStorage.removeItem(SOK); localStorage.removeItem(SNK); localStorage.removeItem(ALERTK); localStorage.removeItem(GMEM_KEY); } catch (e) {} pages.length = 0; Object.keys(fileRecs).forEach((k) => delete fileRecs[k]); window.dispatchEvent(new Event(EVT)); window.dispatchEvent(new Event('hub-page')); }
export function clearFileRecs() { Object.keys(fileRecs).forEach((k) => delete fileRecs[k]); clearReports(); window.dispatchEvent(new Event(EVT)); window.dispatchEvent(new Event('hub-page')); }
export function clearChat() { chatData.cur = null; try { localStorage.removeItem(CKEY); } catch (e) {} window.dispatchEvent(new Event('hub-page')); }
(function loadChat() { try { const o = JSON.parse(localStorage.getItem(CKEY) || 'null'); if (!o) return; if (Date.now() - o.saved > 3 * 86400000) { localStorage.removeItem(CKEY); return; } chatData.cur = o.chat; } catch (e) {} })();
// Same mask the extension applies, re-applied here so a phone/card number can never show even if a payload slips one through.
const maskNum = (t: string) => String(t || '').replace(/\+?\d[\d\s\-()]{8,}\d/g, (m) => (m.replace(/\D/g, '').length >= 12 ? '[card/number]' : '[number]'));
function acceptChat(p: any): boolean {
  if (!p || p.type !== 'opera-chat' || !Array.isArray(p.messages)) return false;
  // No colleague names: sender is dropped here even if an older payload still carries it.
  const msgs = p.messages.slice(0, 3000).filter((m: any) => m && typeof m === 'object' && typeof m.text === 'string').map((m: any) => ({
    date: sstr(m.date, 24), time: sstr(m.time, 10), text: maskNum(sstr(m.text, 2000)),
    tags: (Array.isArray(m.tags) ? m.tags : []).slice(0, 8).map((t: any) => sstr(t, 24).toLowerCase().replace(/[^a-z_]/g, '')).filter(Boolean),
    rooms: (Array.isArray(m.rooms) ? m.rooms : []).slice(0, 10).map((r: any) => sstr(r, 8)).filter((r: string) => r && !isPM(r)),
  }));
  const tc: any = {}; msgs.forEach((m: any) => m.tags.forEach((t: string) => { tc[t] = (tc[t] || 0) + 1; }));
  const cor = (Array.isArray(p.checkoutRooms) ? p.checkoutRooms : []).slice(0, 200).map((r: any) => sstr(r, 8).replace(/^0+(?=\d)/, '')).filter((r: string) => r && !isPM(r));
  const reqs = (Array.isArray(p.requests) ? p.requests : []).slice(0, 200).filter((r: any) => r && typeof r === 'object').map((r: any) => ({
    room: sstr(r.room, 8).replace(/^0+(?=\d)/, ''),
    type: sstr(r.type, 24).toLowerCase().replace(/[^a-z_]/g, '') || 'note',
    time: sstr(r.time, 10), date: sstr(r.date, 24), chat: sstr(r.chat, 60),
  })).filter((r: any) => !isPM(r.room));
  chatData.cur = { checkoutRooms: cor, title: sstr(p.title, 120), readAt: sstr(p.readAt, 40), total: Number(p.total) || msgs.length, messages: msgs, requests: reqs, tagCounts: tc, privacy: sstr(p.privacy, 120), ext: sstr(p.ext && p.ext.version, 20), at: Date.now() };
  persistChat(); lastKind = 'chat'; window.dispatchEvent(new Event('hub-page')); return true;
}
// Message triage, on this device only. Own rules, no sender names. Dedupes repeats and says what each message needs.
const ACT_CUE = /\b(can you please|can u please|can you|could you|please|kindly|ensure|make sure|must|need to|needs to|have to|remind|inform|update|follow up|arrange|do not|don't|required|urgent|asap)\b/i;
const NOT_ACT = /^(please|kindly)\s+(see|find|note|check below|refer|review)\b/i;
const PRAISE_STRONG = /well ?done|great (job|work)|good job|appreciat|congrat|thank you|thanks|excellent|proud|above (the )?target|achieved|outstanding/i;
const PRAISE_WEAK = /\b(target|goal|ytd|commission|incentive|budget|forecast|revenue)\b/i;
const normTxt = (t: string) => String(t || '').toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ').trim().slice(0, 160);
const sentences = (t: string) => String(t || '').replace(/\s+/g, ' ').split(/(?<=[.!?])\s+| [-\u2013\u2014] |\bNote:\s*/i).map((x) => x.trim()).filter(Boolean);
const cut = (t: string, n: number) => (t.length <= n ? t : t.slice(0, n).replace(/\s+\S*$/, '') + '...');
const upFirst = (t: string) => t.replace(/^./, (m) => m.toUpperCase());
function triage(m: any) {
  const sents = sentences(m.text); const stripG = (x: string) => x.replace(/^(dear team|dear all|good (morning|evening|afternoon) (team|all)|hi team|hello team|hi all|team)[,:!\s-]*/i, '').trim();
  let action = ''; for (const x of sents) { if (NOT_ACT.test(stripG(x))) continue; const mm = ACT_CUE.exec(x); if (mm) { const c = x.slice(mm.index).replace(/^(can you|can u|can uou|could you)\s+/i, ''); action = upFirst(cut(c.replace(/[.!?]+$/, ''), 140)); break; } }
  const first = sents.map(stripG).find((x) => x.length > 8) || stripG(m.text);
  const strong = PRAISE_STRONG.test(m.text); const weak = PRAISE_WEAK.test(m.text);
  const kind = strong ? 'praise' : action ? 'action' : weak ? 'praise' : 'fyi';
  return { kind, summary: upFirst(cut(first.replace(/[.!?]+$/, ''), 130)), action };
}
function deriveChat(c: any) {
  const seen = new Map<string, any>(); const order: any[] = [];
  c.messages.forEach((m: any) => { const k = normTxt(m.text); if (!k) { order.push({ ...m, n: 1, times: [m.time] }); return; } const o = seen.get(k); if (o) { o.n++; o.times.push(m.time); o.time = m.time; o.date = m.date; } else { const x = { ...m, n: 1, times: [m.time] }; seen.set(k, x); order.push(x); } });
  const msgs = order.map((m) => { const tags = (m.tags || []).filter((t: string) => t !== 'cancellation' || /cancel|no[ -]?show|refund|amend/i.test(m.text)); const tr = triage(m); return { ...m, tags: tr.kind === 'praise' ? tags.filter((t: string) => t !== 'request') : tags, ...tr }; });
  const tc: any = {}; msgs.forEach((m: any) => m.tags.forEach((t: string) => { tc[t] = (tc[t] || 0) + 1; }));
  return { msgs, tc, dup: c.messages.length - msgs.length };
}
function ChatView({ go }: { go: (k: string) => void }) {
  const c = chatData.cur; const [q, setQ] = useState(''); const [room, setRoom] = useState(''); const [tag, setTag] = useState(''); const [lim, setLim] = useState<any>({});
  if (!c) return <section className="d-sec"><button className="d-back" onClick={() => go('now')}>‹ Now</button><p className="st-m">No chat read yet. Open the WhatsApp Web chat and click the WhatsApp bookmark (or use the extension).</p></section>;
  const D = deriveChat(c); const lab = (t: string) => (TAGS.find((x) => x[0] === t) || [t, t.replace(/_/g, ' ').replace(/^./, (m) => m.toUpperCase())])[1];
  const rooms: any = {}; D.msgs.forEach((m: any) => m.rooms.forEach((r: string) => { rooms[r] = (rooms[r] || 0) + 1; }));
  const ql = q.trim().toLowerCase();
  const reqs = [...(Array.isArray(c.requests) ? c.requests : [])].reverse();
  const shown = D.msgs.filter((m: any) => (!room || m.rooms.includes(room)) && (!tag || (tag === '_none' ? !m.tags.length : m.tags.includes(tag))) && (!ql || m.text.toLowerCase().includes(ql)));
  const order = [...TAGS.map((x) => x[0]), ...Object.keys(D.tc).filter((t) => !TAGS.some((x) => x[0] === t))];
  const msg = (m: any, i: number) => <div key={i} className="d-chat"><small>{[m.date, m.time].filter(Boolean).join(' ')}{m.n > 1 ? ' · sent ' + m.n + ' times' : ''}</small><p>{m.text}</p>{m.rooms.length || m.tags.length ? <div className="d-cchips">{m.rooms.map((r: string) => <button key={r} className="d-badge" onClick={() => setRoom(r)}>Room {r}</button>)}{m.tags.map((t: string) => <span key={t} className="d-tg">{lab(t)}</span>)}</div> : null}</div>;
  const block = (key: string, title: string, arr: any[]) => { if (!arr.length) return null; const n = lim[key] || 40; return <div key={key} className="d-card"><h3>{title} · {arr.length}</h3>{arr.slice(0, n).map(msg)}{arr.length > n ? <button className="op-more" onClick={() => setLim({ ...lim, [key]: n + 80 })}>Show more</button> : null}</div>; };
  const noneN = D.msgs.filter((m: any) => !m.tags.length).length;
  return <section className="d-sec"><button className="d-back" onClick={() => go('now')}>‹ Now</button>
    <h1 className="d-h1">{c.title || 'WhatsApp chat'}</h1>
    <p className="d-sub">{c.messages.length} messages{c.total > c.messages.length ? ' of ' + c.total : ''}{c.readAt ? ' · read ' + c.readAt.replace('T', ' ').slice(0, 16) : ''}{c.ext ? (String(c.ext).indexOf('bm-wa-') === 0 ? ' · WhatsApp bookmarklet' : ' · extension ' + c.ext) : ''}</p>
    {c.total > c.messages.length ? <p className="op-warn">{c.messages.length} of {c.total} messages loaded. Scroll the chat up in WhatsApp Web and send again.</p> : null}
    <input className="d-room-in" type="search" placeholder="Search messages" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search messages" />
    {(() => { const cats: [string, string, string][] = [['action', 'Action required', 'Needs something from you'], ['praise', 'Praise or target', 'For information, no action unless noted'], ['fyi', 'FYI', 'For information']]; const cn = (k: string) => D.msgs.filter((m: any) => m.kind === k).length; return <div className="d-card"><h3>Summary · {D.msgs.length} messages{D.dup ? ', ' + D.dup + ' repeat' + (D.dup === 1 ? '' : 's') + ' merged' : ''}</h3><p className="st-m">Action required {cn('action')}, praise or target {cn('praise')}, FYI {cn('fyi')}. Sorted by the wording of each message, so check anything important.</p>{cats.map(([k, t]) => { const arr = D.msgs.filter((m: any) => m.kind === k); if (!arr.length) return null; const n = lim['s' + k] || 8; return <div key={k}><div className="d-reqc">{t} · {arr.length}</div>{arr.slice(-n).reverse().map((m: any, i: number) => <div key={i} className="d-req"><div><small>{[m.date, m.time].filter(Boolean).join(' ')}{m.n > 1 ? ' · sent ' + m.n + ' times' : ''}{m.rooms.length ? ' · room ' + m.rooms.join(', ') : ''}</small><p style={{ margin: '2px 0', color: '#13203a', fontWeight: 600 }}>{m.summary}</p>{m.action && k !== 'fyi' ? <p className="st-m" style={{ margin: 0, color: '#3a4560' }}><b>{k === 'action' ? 'Needs: ' : 'Also: '}</b>{m.action}</p> : null}</div></div>)}{arr.length > n ? <button className="op-more" onClick={() => setLim({ ...lim, ['s' + k]: n + 20 })}>Show more</button> : null}</div>; })}</div>; })()}
    {reqs.length ? <div className="d-card"><h3>Requests · {reqs.length}</h3>{(() => { const shown2 = reqs.slice(0, lim.req || 40); const groups: [string, any[]][] = []; shown2.forEach((rq: any) => { const k = rq.chat || ''; const g = groups.find((x) => x[0] === k); if (g) g[1].push(rq); else groups.push([k, [rq]]); }); return groups.map(([ck, arr]) => <div key={ck || '_'}>{ck ? <div className="d-reqc">{ck}</div> : null}{arr.map((rq: any, i: number) => <div key={i} className="d-req">{rq.room ? <button className="d-badge" onClick={() => setRoom(rq.room)}>Room {rq.room}</button> : <span className="d-badge d-noroom">No room</span>}<span className="d-tg">{lab(rq.type)}</span><small>{[rq.date, rq.time].filter(Boolean).join(' ')}</small></div>)}</div>); })()}{reqs.length > (lim.req || 40) ? <button className="op-more" onClick={() => setLim({ ...lim, req: (lim.req || 40) + 80 })}>Show more</button> : null}</div> : null}
    <div className="d-filters"><button className={!tag ? 'on' : ''} onClick={() => setTag('')}>All {D.msgs.length}</button>{order.filter((t) => D.tc[t]).map((t) => <button key={t} className={tag === t ? 'on' : ''} onClick={() => setTag(tag === t ? '' : t)}>{lab(t)} {D.tc[t]}</button>)}{noneN ? <button className={tag === '_none' ? 'on' : ''} onClick={() => setTag(tag === '_none' ? '' : '_none')}>Other {noneN}</button> : null}</div>
    {Object.keys(rooms).length ? <div className="d-filters"><button className={!room ? 'on' : ''} onClick={() => setRoom('')}>Any room</button>{Object.keys(rooms).sort().map((r) => <button key={r} className={room === r ? 'on' : ''} onClick={() => setRoom(room === r ? '' : r)}>Room {r} {rooms[r]}</button>)}</div> : null}
    {!shown.length ? <p className="st-m">No messages match.</p> : tag ? block('t' + tag, tag === '_none' ? 'Other' : lab(tag), shown) : <div>{order.map((t) => block('g' + t, lab(t), shown.filter((m: any) => m.tags.includes(t))))}{block('gnone', 'Other', shown.filter((m: any) => !m.tags.length))}</div>}
    <p className="st-m">Chat text is stored on this device only (not in the cloud, not in backups). It is deleted automatically after 3 days.{c.privacy ? ' Extension note: ' + c.privacy + '.' : ''} <button className="op-x" onClick={() => { clearChat(); go('now'); }}>Clear chat</button></p>
  </section>;
}


// "To do": built from what the Hub already holds. Room numbers only, never guest names. Ticks are kept on this device for today only.
const TDK = 'hub.todo.done.v1';
const todayKey = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date());
function tdDone(): Set<string> { try { const o = JSON.parse(localStorage.getItem(TDK) || 'null'); if (o && o.day === todayKey() && Array.isArray(o.k)) return new Set(o.k.slice(0, 500).map(String)); } catch (e) {} return new Set(); }
function tdSave(s: Set<string>) { try { localStorage.setItem(TDK, JSON.stringify({ day: todayKey(), k: Array.from(s).slice(-500) })); } catch (e) {} }
const rn0 = (v: any) => String(v || '').replace(/^0+(?=\d)/, '');
type TItem = { key: string; room: string; note: string; et?: string };
type TGroup = { id: string; title: string; hint: string; items: TItem[]; info?: boolean };
const RELAY = /@(guest\.|.*(ctrip|trip\.com|booking\.com|expedia|agoda|airbnb|hotelbeds|webbeds|tripadvisor|makemytrip|despegar|fliggy|marketplace|relay|reservations?\.))/i;
function emailType(r: any): 'real' | 'relay' | 'none' | 'unknown' { try { const ov = emtLoad().map[String(r.room || '').replace(/\D/g, '').padStart(4, '0').slice(-4)]; if (ov) return ov as any; } catch (e) { } if (r.emailType) return r.emailType; const e = String(r.email || '').trim(); if (e) return RELAY.test(e) ? 'relay' : 'real'; const L: any = lists.inhouse; const has = L && (L.rows || []).some((x: any) => String(x.email || '').trim() || x.emailType === 'real' || x.emailType === 'relay'); return has ? 'none' : 'unknown'; }
function todoGroups(): TGroup[] {
  const L = (k: string) => (lists[k] ? lists[k].rows : []) as any[]; const g: TGroup[] = [];
  const inh = L('inhouse'), arr = L('arrivals'), dep = L('departures');
  if (inh.length) {
    const isId = (r: any) => /^(id|accor customer id( card)?)$/i.test(String(r.membership || '').trim());
    const noMem = inh.filter((r) => r.room && (!String(r.membership || '').trim() || isId(r)));
    const emm = emtLoad().map; const normal = noMem.filter((r) => !/^9/.test(rn0(r.room)) && emm[String(r.room || '').replace(/\D/g, '').padStart(4, '0').slice(-4)] !== 'enrolled');
    if (ENROLL_ON && lists.inhouse && inh.some((r) => String(r.membership || '').trim())) {
      const by = (f: (r: any) => boolean, note: (r: any) => string) => normal.filter(f).map((r) => ({ key: 'en' + rn0(r.room), room: String(r.room || ''), note: note(r), et: emailType(r) }));
      const idOnly = by((r) => isId(r), (r) => 'ID card only, check ALL' + (emailType(r) === 'relay' ? ' · agency relay email' : emailType(r) === 'none' ? ' · no email' : ''));
      const real = by((r) => !isId(r) && (emailType(r) === 'real' || emailType(r) === 'unknown'), (r) => emailType(r) === 'unknown' ? 'email not read yet' : '');
      const none = by((r) => !isId(r) && emailType(r) === 'none', () => 'no email on the reservation');
      const relay = by((r) => !isId(r) && emailType(r) === 'relay', () => 'agency relay email');
      const tot = real.length + none.length + relay.length + idOnly.length;
      g.push({ id: 'enroll', title: 'Enroll candidates: real email (no membership)', hint: 'Can be enrolled: ' + tot + ' rooms in all. Real email ' + real.length + ', no email ' + none.length + ', agency relay email ' + relay.length + ' (usually skipped), ID card only ' + idOnly.length + '. Normal rooms only, the 9xxx block is left out. Tick a room once done.', items: real });
      if (none.length) g.push({ id: 'enroll-none', title: 'Enroll candidates: no email', hint: 'No email on the reservation.', items: none });
      if (idOnly.length) g.push({ id: 'enroll-id', title: 'ID card only, check ALL', hint: 'The grid shows just the Accor ID. Open the reservation and check ALL for an A1-A5 tier before enrolling.', items: idOnly });
      if (relay.length) g.push({ id: 'enroll-relay', title: 'Agency relay email (not enrolled)', hint: 'Travel agency relay address, the guest cannot be reached. Info only.', info: true, items: relay });
    }
  }
  const c = chatData.cur;
  if (c && Array.isArray(c.requests)) {
    const open = c.requests.filter((q: any) => q.type !== 'checkout');
    if (open.length) g.push({ id: 'req', title: 'Requests from the work chats', hint: 'Newest first. Tick when handled.', items: [...open].reverse().slice(0, 80).map((q: any) => ({ key: 'rq' + [q.room, q.type, q.date, q.time, q.chat].join('|'), room: q.room ? rn0(q.room) : '', note: [q.type, q.time].filter(Boolean).join(' ') + (q.chat ? ' · ' + q.chat : '') })) });
  }
  const A = lists.arrivals; const pend = (A && A.rows ? A.rows : arr).filter((r: any) => !r.ciBy);
  const prep = pend.filter((r: any) => { const f = flagsOf(r); return f.vip || f.early || f.burn || r.specials || r.specialRequests; });
  if (prep.length) g.push({ id: 'prep', title: 'Arrivals to prepare', hint: 'VIP, early check-in, burn points or special requests.', items: prep.map((r: any) => { const f = flagsOf(r); return { key: 'pr' + rn0(r.room || r.conf), room: String(r.room || ''), note: [f.burn ? 'BURN POINTS' : '', f.vip ? 'VIP' : '', f.early ? 'early' : '', r.specials || r.specialRequests ? 'request' : ''].filter(Boolean).join(', ') }; }) });
  const rs = (r: any) => String(r.roomStatus || '').trim();
  const withRoom = pend.filter((r: any) => r.room);
  const notReady = withRoom.filter((r: any) => rs(r) && !/^(clean|inspected|ready|cl|ins)\b/i.test(rs(r)));
  if (pend.length) g.push({ id: 'ready', title: 'Arrival rooms not ready yet', hint: 'Ready ' + withRoom.filter((r: any) => rs(r) && !notReady.includes(r)).length + ', not ready ' + notReady.length + ', no status ' + withRoom.filter((r: any) => !rs(r)).length + ', no room assigned ' + (pend.length - withRoom.length) + '. Housekeeping status is not a check-in signal.', info: true, items: notReady.map((r: any) => ({ key: 'rd' + rn0(r.room), room: String(r.room || ''), note: rs(r).toLowerCase() })) });
  const due = dep.filter(dueRow);
  if (due.length) g.push({ id: 'due', title: 'Departures with a balance', hint: 'Collect before check-out.', items: due.map((r: any) => ({ key: 'du' + rn0(r.room || r.conf), room: String(r.room || ''), note: isOver(r) ? 'over limit' : '' })) });
  return g;
}
export function todoCount(): number { const d = tdDone(); return todoGroups().filter((x) => !x.info).reduce((a, x) => a + x.items.filter((i) => !d.has(i.key)).length, 0); }

// Ask assistant: a message box on the Hub. The text goes to the assistant through a small Google Apps Script
// (it emails the admin inbox). Replies come back the same way. Texts stay on this device 3 days. No guest names.
const ASKK = 'hub.ask.v1', ASK_URL = 'https://script.google.com/macros/s/AKfycbyRqMI6LlfNWPZRRwY8JEt2r91lNsf4UTpsLO8IGQ4-MWcmRXK8mtQruK2OZMjzV14ejQ/exec';
function askLoad(): any { try { const o = JSON.parse(localStorage.getItem(ASKK) || 'null'); if (o && Array.isArray(o.m)) { o.m = o.m.filter((x: any) => Date.now() - x.at < 3 * 864e5); return o; } } catch (e) { } return { code: '', since: 0, m: [], seen: 0 }; }
function askSave(o: any) { try { localStorage.setItem(ASKK, JSON.stringify(o)); } catch (e) { } }
export function clearAsk() { try { localStorage.removeItem(ASKK); } catch (e) { } }
function askKey(o?: any): string { const x = o || askLoad(); return x.code || x.dev || ''; }
function randDev(): string { try { const a = new Uint8Array(18); crypto.getRandomValues(a); return 'd' + Array.from(a).map((b) => b.toString(16).padStart(2, '0')).join(''); } catch (e) { return 'd' + Math.random().toString(36).slice(2) + Date.now().toString(36); } }
// Pairing is automatic: this device makes its own random key once and registers it with the relay in the
// background. Nothing to type, nothing to see. Settings can revoke this device; it then pairs fresh.
async function ensureKey(): Promise<string> {
  let o = askLoad(); if (o.code) return o.code;
  if (!o.dev) { o.dev = randDev(); askSave(o); }
  if (!o.paired || Date.now() - o.paired > 864e5) {
    try { await fetch(ASK_URL, { method: 'POST', mode: 'no-cors', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ a: 'pair', code: o.dev, id: Math.random().toString(36).slice(2, 10), text: '#pair' }) }); o = askLoad(); o.paired = Date.now(); askSave(o); } catch (e) { }
  }
  return askLoad().dev || '';
}
// Revoke this device's key at the relay, then forget it locally. The device pairs fresh on next use.
export async function askRevoke(): Promise<void> { const k = askKey(); if (k) { try { await fetch(ASK_URL, { method: 'POST', mode: 'no-cors', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ a: 'revoke', code: k, id: Math.random().toString(36).slice(2, 10), text: '#revoke' }) }); } catch (e) { } } clearAsk(); }
export async function askPost(t: string): Promise<string> {
  if (isDemo()) return 'Demo mode: nothing is sent.';
  if (askLoad().m.some((x: any) => x.from === 'u' && x.t === t && Date.now() - x.at < 60000)) return 'Already sent a moment ago. The answer shows below when it arrives.';
  const code = await ensureKey(); if (!code) return 'No connection. Try again.'; const body = JSON.stringify({ code, id: Math.random().toString(36).slice(2, 10), text: maskFreeText(t).slice(0, 800) }); let ok = false, err = '', nc = false;
  try { await fetch(ASK_URL, { method: 'POST', mode: 'no-cors', headers: { 'content-type': 'text/plain' }, body }); ok = true; nc = true; } catch (e2) { err = 'No connection.'; }
  if (ok) { const n = askLoad(); n.m.push({ from: 'u', t, at: Date.now(), nc: nc || undefined }); askSave(n); } return ok ? (nc ? 'Sent. The assistant confirms it here in a few seconds.' : '') : err; }
export function openView(k: string) { lastKind = k; nav(0); setTimeout(() => window.dispatchEvent(new Event('hub-page')), 60); }
export function openAsk() { lastKind = 'ask'; nav(0); setTimeout(() => window.dispatchEvent(new Event('hub-page')), 60); }

const EMK = 'hub.emt.v1';
function emtLoad(): { day: string; map: { [room: string]: string } } { try { const o = JSON.parse(localStorage.getItem(EMK) || 'null'); if (o && o.day === dubaiDay(Date.now()) && o.map) return o; } catch (e) { } return { day: dubaiDay(Date.now()), map: {} }; }
function emtApply(j: any) { try { if (j.d !== dubaiDay(Date.now())) return; const o = emtLoad(); const put = (arr: any, v: string) => (Array.isArray(arr) ? arr : []).forEach((r: any) => { const k = String(r).replace(/\D/g, '').padStart(4, '0').slice(-4); if (/^\d{4}$/.test(k)) o.map[k] = v; }); put(j.r, 'real'); put(j.x, 'relay'); put(j.n, 'none'); put(j.e, 'enrolled'); localStorage.setItem(EMK, JSON.stringify(o)); window.dispatchEvent(new Event('hub-page')); } catch (e) { } }
let askBusy = false;
async function relayCmd(cmd: string, label: string): Promise<string> {
  if (isDemo()) return 'Demo mode: nothing is sent.';
  if (askLoad().m.some((x: any) => x.cmd === cmd && Date.now() - x.at < 60000)) return '';
  const code = await ensureKey(); if (!code) return 'No connection. Try again.';
  const id = Math.random().toString(36).slice(2, 10);
  const body = JSON.stringify({ code, id, text: ('#cmd ' + cmd + ' ' + id).slice(0, 800) });
  try {
    await fetch(ASK_URL, { method: 'POST', mode: 'no-cors', headers: { 'content-type': 'text/plain' }, body });
    const n = askLoad(); n.m.push({ from: 'u', t: label, at: Date.now(), id, cmd, nc: 1 }); askSave(n); return '';
  } catch (e) { return 'No connection. Try again.'; }
}


// Relay replies are cut at 2000 characters, so long lists arrive in parts: {g: group id, i: part, n: parts, k: list, t: total, ar: arrival date, r: [[room, conf, dep dd-mm, vip level, type, adults, children, nights, status]]}
const lpParts: any = {};
function lp2(m: any) {
  if (!m || typeof m !== 'object' || !/^(arrivals|departures|inhouse)$/.test(m.k) || !Array.isArray(m.r) || !(m.n >= 1 && m.n <= 40) || !(m.i >= 0 && m.i < m.n)) return;
  const id = m.k + ':' + m.g; const G = lpParts[id] || (lpParts[id] = {}); G[m.i] = m;
  if (Object.keys(G).length < m.n) return;
  const rows: any[] = []; for (let i = 0; i < m.n; i++) { if (!G[i]) return; G[i].r.forEach((x: any) => rows.push(x)); }
  const yr = (dd: string, mm: string) => { const tp = dubaiDay(Date.now()).split('-').map(Number); const t0 = Date.UTC(tp[0], tp[1] - 1, tp[2]); let best = tp[0], bd = Infinity; [tp[0] - 1, tp[0], tp[0] + 1].forEach((y) => { const dist = Math.abs(Date.UTC(y, Number(mm) - 1, Number(dd)) - t0); if (dist < bd) { bd = dist; best = y; } }); return String(best); };
  const stDef = m.k === 'arrivals' ? 'Due In' : m.k === 'departures' ? 'Due Out' : 'In House';
  const out = rows.filter((x: any) => Array.isArray(x)).map((x: any) => { const dd = String(x[2] || '').match(/^(\d\d)-(\d\d)$/); return { r: String(x[0] == null ? '' : x[0]).slice(0, 8), c: String(x[1] || '').replace(/\D/g, '').slice(0, 20), dp: dd ? dd[1] + '/' + dd[2] + '/' + yr(dd[1], dd[2]) : '', v: x[3] ? 'VIP ' + String(x[3]).replace(/[^\w ]/g, '').slice(0, 6) : '', rtp: String(x[4] || '').slice(0, 12), a: Number(x[5]) || 0, h: Number(x[6]) || 0, n: x[7] == null ? '' : String(x[7]).slice(0, 4), st: String(x[8] || stDef).slice(0, 30), ar: m.k === 'arrivals' ? String(m.ar || '').slice(0, 20) : '', ci: 0 }; });
  if (out.length) mergeListFacts({ [m.k]: { at: Number(m.g) || Date.now(), total: Number(m.t) || out.length, rows: out } }, null, null, null);
}
async function askPoll() { if (isDemo()) return; let cur = askLoad(); if (!cur.code && !cur.dev) { await ensureKey(); cur = askLoad(); } const key = askKey(cur); if (!key || askBusy) return; askBusy = true; try { const r = await fetch(ASK_URL + '?a=replies&code=' + encodeURIComponent(key)); const j = await r.json(); if (j && Array.isArray(j.replies)) { j.replies.forEach((x: any) => { const t = String(x.t); if (t.startsWith('#emailtypes ')) { try { emtApply(JSON.parse(t.slice(12))); } catch (e) { } } else if (t.startsWith('#review ')) { try { rvApply(JSON.parse(t.slice(8))); } catch (e) { } } else if (t.startsWith('#shift ')) { try { shApply(JSON.parse(t.slice(7))); } catch (e) { } } else if (t.startsWith('#lists2 ')) { try { lp2(JSON.parse(t.slice(8))); } catch (e) { } } else if (t.startsWith('#lists ')) { try { const L = JSON.parse(t.slice(7)); ['arrivals', 'departures', 'inhouse'].forEach((k) => { if (L && L[k] && typeof L[k] === 'object' && !L[k].at) L[k].at = Number(x.i) || Date.now(); }); mergeListFacts(L, null, null, null); } catch (e) { } } else if (t.startsWith('#upsells ')) { try { upsApply(JSON.parse(t.slice(9))); } catch (e) { } } else if (t.startsWith('#ack ')) { const mid = t.slice(5).trim().split(/\s+/)[0]; const n = askLoad(); n.m = n.m.map((y: any) => (y.id === mid ? { ...y, ack: 1 } : y)); askSave(n); } else if (t.startsWith('#done ')) { const rest = t.slice(6); const sp = rest.search(/\s/); const mid = sp < 0 ? rest.trim() : rest.slice(0, sp).trim(); const body = sp < 0 ? '' : rest.slice(sp + 1); const n = askLoad(); let hit = false; n.m = n.m.map((y: any) => { if (y.id === mid) { hit = true; return { ...y, ack: 1, done: 1, result: body.slice(0, 2000) || undefined }; } return y; }); if (body && !hit) n.m.push({ from: 'a', t: body.slice(0, 2000), at: x.i }); askSave(n); } }); const fresh = j.replies.filter((x: any) => x.i > Math.max(cur.since || 0, cur.seen || 0) && !String(x.t).startsWith('#emailtypes ') && !String(x.t).startsWith('#review ') && !String(x.t).startsWith('#upsells ') && !String(x.t).startsWith('#shift ') && !String(x.t).startsWith('#ack ') && !String(x.t).startsWith('#done ')); if (fresh.length) { const n = askLoad(); fresh.forEach((x: any) => { const t = String(x.t); if (false) { } else n.m.push({ from: 'a', t: t.slice(0, 2000), at: x.i }); }); n.seen = Math.max(...fresh.map((x: any) => x.i)); askSave(n); } } } catch (e) { } askBusy = false; }
if (typeof window !== 'undefined') setInterval(() => { askPoll(); }, 45000);
// Quick commands: one-tap buttons that send a structured order to the assistant
// over the Ask relay (#cmd <id> <msgId> [args]). Status lives on the button card:
// Sent -> Received by assistant -> Done, with the result shown on the card.
const ASK_CMDS: [string, string][] = [
  ['shift.start', 'Shift start: read OPERA'],
  ['shift.end', 'Shift end: read OPERA'],
  ['dash.read', 'Read OPERA dashboard now'],
  ['dep.count', 'Departures count'],
  ['arr.burn', 'Arrivals + burn points'],
  ['chats.sum', 'Summarize work chats'],
  ['changes.check', 'Check Changes Log'],
];
function AskView({ go }: { go: (k: string) => void }) {
  const [o, setO] = useState(askLoad()); const [txt, setTxt] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const [room, setRoom] = useState(''); const [ups, setUps] = useState(''); const [showChat, setShowChat] = useState(false);
  const poll = async () => { await askPoll(); setO(askLoad()); };
  useEffect(() => { poll(); const t = setInterval(poll, 15000); return () => clearInterval(t); }, []);
  const fastPoll = () => { let k = 0; const t = setInterval(() => { poll(); if (++k >= 36) clearInterval(t); }, 5000); };
  // Returns '' when confirmed, 'NC' when sent but not confirmed, or an error text.
  const post = async (text: string, id: string): Promise<string> => {
    const k = await ensureKey(); if (!k) return 'No connection. Try again.';
    const body = JSON.stringify({ code: k, id, text: text.slice(0, 800) });
    try { await fetch(ASK_URL, { method: 'POST', mode: 'no-cors', headers: { 'content-type': 'text/plain' }, body }); return 'NC'; } catch (e2) { return 'No connection. Try again.'; }
  };
  const sendCmd = async (cmd: string, arg: string, label: string) => {
    if (busy) return; setBusy(true); setErr('');
    const id = Math.random().toString(36).slice(2, 10);
    const r = await post('#cmd ' + cmd + ' ' + id + (arg ? ' ' + arg : ''), id);
    setBusy(false);
    if (r && r !== 'NC') { setErr(r); return; }
    const n = askLoad(); n.m.push({ from: 'u', t: label, at: Date.now(), id, cmd, nc: r === 'NC' || undefined }); askSave(n); setO(n); fastPoll();
    if (r === 'NC') setErr('Sent. The assistant confirms it here in a few seconds.');
  };
  const send = async () => { const t = txt.trim(); if (!t || busy) return; setBusy(true); setErr(''); const id = Math.random().toString(36).slice(2, 10); const r = await post(t, id); setBusy(false); if (r && r !== 'NC') { setErr(r); return; } const n = askLoad(); n.m.push({ from: 'u', t, at: Date.now(), id, nc: r === 'NC' || undefined }); askSave(n); setO(n); setTxt(''); fastPoll(); if (r === 'NC') setErr('Sent. The assistant confirms it here in a few seconds.'); };
  const retry = async (at: number, t: string) => { if (busy) return; setBusy(true); setErr(''); const orig = askLoad().m.find((y: any) => y.at === at); const id = orig && orig.id ? orig.id : Math.random().toString(36).slice(2, 10); const r = await post(t, id); if (r && r !== 'NC') setErr(r); else { const n = askLoad(); n.m = n.m.map((x: any) => (x.at === at ? { ...x, nc: r === 'NC' || undefined } : x)); askSave(n); setO(n); fastPoll(); } setBusy(false); };
  const lastFor = (c: string) => { for (let i = o.m.length - 1; i >= 0; i--) if (o.m[i].cmd === c) return o.m[i]; return null; };
  const flying = (c: string) => { const x = lastFor(c); return !!(x && !x.done && Date.now() - x.at < 3 * 60000); };
  const cmdBar = (c: string) => { const x = lastFor(c); if (!x || x.done || Date.now() - x.at >= 3 * 60000) return null; return <div><div className="pbar"><i style={{ width: x.ack ? '66%' : '30%' }}></i></div><div className="pbar-t">{x.ack ? 'Assistant is working on it' : 'Sent to the assistant'}</div></div>; };
  const stOf = (x: any) => (!x ? '' : x.nc ? (x.ack ? 'Received by assistant' : 'Sent, waiting for confirmation') : x.done ? 'Done' : x.ack ? 'Received by assistant' : 'Sent');
  const hhmm = (v: any) => new Date(v).toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit' });
  const cmdCard = (c: string, label: string) => { const x = lastFor(c); return <div key={c} className="ask-cmd">
    <button type="button" className="ask-btn" disabled={busy || flying(c)} onClick={() => sendCmd(c, '', label)}>{label}</button>
    {cmdBar(c)}
    {x ? <span className={'ask-st' + (x.done ? ' done' : x.ack ? ' ack' : x.nc ? ' nc' : '')}>{stOf(x)} · {hhmm(x.at)}</span> : null}
    {x && x.done && x.result ? <p className="ask-res">{x.result}</p> : null}
  </div>; };
  return <section className="d-sec"><button className="d-back" onClick={() => go('now')}>‹ Now</button>
    <h1 className="d-h1">Ask assistant</h1>
    <p className="d-sub">Tap a command. The answer appears on the same card.</p>
    <div>
        <div className="d-card"><p className="st-m"><b>Never type guest names, emails, phone numbers or passwords.</b> Room numbers only. Commands go to the assistant through Google and stay on this device for 3 days.</p></div>
        {ASK_CMDS.map(([c, label]) => cmdCard(c, label))}
        <div className="ask-cmd">
          <div className="ask-row"><input className="op-in" value={room} onChange={(e) => setRoom(e.target.value.replace(/[^0-9]/g, '').slice(0, 4))} placeholder="Room number" inputMode="numeric" aria-label="Room number" />
            <button type="button" className="ask-btn" disabled={busy || flying('room.check') || !/^\d{3,4}$/.test(room.trim())} onClick={() => { sendCmd('room.check', room.trim().padStart(4, '0'), 'Check room ' + room.trim()); setRoom(''); }}>Check room</button></div>
          {cmdBar('room.check')}
          {(() => { const x = lastFor('room.check'); return x ? <><span className={'ask-st' + (x.done ? ' done' : x.ack ? ' ack' : x.nc ? ' nc' : '')}>{stOf(x)} · {hhmm(x.at)}</span>{x.done && x.result ? <p className="ask-res">{x.result}</p> : null}</> : null; })()}
        </div>
        <div className="ask-cmd">
          <div className="ask-row"><input className="op-in" value={ups} onChange={(e) => setUps(e.target.value)} placeholder="Room and item, e.g. 0512 late check-out 100" aria-label="Upsell" />
            <button type="button" className="ask-btn" disabled={busy || flying('upsell.add') || ups.trim().length < 5} onClick={() => { sendCmd('upsell.add', ups.trim(), 'Add upsell: ' + ups.trim()); setUps(''); }}>Add upsell</button></div>
          {cmdBar('upsell.add')}
          {(() => { const x = lastFor('upsell.add'); return x ? <><span className={'ask-st' + (x.done ? ' done' : x.ack ? ' ack' : x.nc ? ' nc' : '')}>{stOf(x)} · {hhmm(x.at)}</span>{x.done && x.result ? <p className="ask-res">{x.result}</p> : null}</> : null; })()}
        </div>
        {err ? <p className="st-m" style={{ color: '#b3261e' }}>{err}</p> : null}
        <div className="st-btns"><button className="d-ko" onClick={() => setShowChat(!showChat)}>{showChat ? 'Hide messages' : 'Type a message instead'}</button><button className="d-ko" onClick={() => { const n = askLoad(); n.m = []; askSave(n); setO(n); }}>Clear messages</button></div>
        {showChat ? <div>
          <div className="d-card">{!o.m.length ? <p className="st-m">No messages yet.</p> : o.m.slice(-30).map((x: any, i: number) => <p key={i} className="st-m" style={{ textAlign: x.from === 'u' ? 'right' : 'left' }}><b>{x.from === 'u' ? 'You' : 'Assistant'}</b> · {hhmm(x.at)}<br />{x.t}{x.from === 'u' && x.cmd ? <><br /><span className={'ask-st' + (x.done ? ' done' : x.ack ? ' ack' : x.nc ? ' nc' : '')}>{stOf(x)}</span></> : null}{x.from === 'u' && x.nc && !x.ack && !x.done ? <><br /><span className="st-m">Waiting for confirmation </span><button className="d-ko" onClick={() => retry(x.at, x.t)}>Send again</button></> : null}</p>)}</div>
          <div className="d-card"><textarea className="op-in" rows={3} maxLength={800} value={txt} onChange={(e) => setTxt(e.target.value)} placeholder="Type your message (room numbers only)" style={{ width: '100%' }} />
            <div className="st-btns"><button disabled={busy || !txt.trim()} onClick={send}>{busy ? 'Sending' : 'Send'}</button></div></div>
        </div> : null}
      </div>
  </section>;
}

// Start / End of shift. Counts and room numbers only, built from what the Hub already holds. Missing OPERA values are asked from the assistant through the Ask channel.
const SNK = 'hub.shift.notes.v1';
function shiftNotes(): string { try { const o = JSON.parse(localStorage.getItem(SNK) || 'null'); if (o && o.day === dubaiDay(Date.now())) return String(o.t || ''); } catch (e) { } return ''; }
const SOK = 'hub.shiftov.v1';
function shOv(): any { try { const o = JSON.parse(localStorage.getItem(SOK) || 'null'); if (o && (o.day === dubaiDay(Date.now()) || o.day === dubaiDay(Date.now() - 86400000))) return o; } catch (e) { } return null; } /* OPERA business date can still be yesterday after midnight until night audit */
function shApply(j: any) { try { const td = dubaiDay(Date.now()); const yd = dubaiDay(Date.now() - 86400000); if (!j || (j.d !== td && j.d !== yd)) return; if (j.d === yd) { const old0 = shOv(); if (old0 && old0.day === td) return; } const ex0 = shOv(); const o: any = ex0 && ex0.day === j.d ? ex0 : { day: j.d }; const num = (v: any) => (typeof v === 'number' && isFinite(v) && v >= 0 ? v : undefined); const tm = (v: any) => (typeof v === 'string' && /^\d{1,2}:\d{2}(:\d{2})?$/.test(v) ? v : undefined); const put = (k: string, v: any) => { if (v !== undefined) o[k] = v; };
  put('occRooms', num(j.occRooms)); put('persons', num(j.persons)); put('occVip', num(j.vip)); put('vac', num(j.vac)); put('vacIns', num(j.vacIns)); put('vacCln', num(j.vacCln)); put('vacPick', num(j.vacPick)); put('vacDty', num(j.vacDty)); put('rev', num(j.rev)); put('revTotal', num(j.revTotal)); put('qn', num(j.qn)); put('qw', tm(j.qw)); put('wci', tm(j.wci)); put('dep', num(j.dep)); put('depTot', num(j.depTot)); put('depAt', tm(j.depAt));
  put('arr', num(j.arr)); put('ar', num(j.ar)); put('arrNoRoom', num(j.arrNoRoom)); put('depPend', num(j.depPend)); put('inh', num(j.inh));
  const vlist = (a: any) => (Array.isArray(a) ? a : []).map((r: any) => ({ room: String(r && r.room || '').replace(/\D/g, '').padStart(4, '0').slice(-4), lvl: String(r && (r.vip_level || r.vipLevel || r.lvl) || '').replace(/[<>]/g, '').slice(0, 12) })).filter((r: any) => /^\d{4}$/.test(r.room) && !isPM(r.room)).slice(0, 60);
  if (Array.isArray(j.vip_arrivals)) o.vipArr = vlist(j.vip_arrivals); else put('vipArrN', num(j.vip_arrivals_count));
  if (Array.isArray(j.vip_inhouse)) o.vipInh = vlist(j.vip_inhouse); else put('vipInhN', num(j.vip_inhouse_count));
  o.at = Date.now(); localStorage.setItem(SOK, JSON.stringify(o)); daySnapPut(o.day, { sh: o }); window.dispatchEvent(new Event('hub-page')); } catch (e) { } }
export function canonCounts() {
  const s = shiftData();
  const t = (at: number) => (at ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(at)) : '');
  const arrAt = s.arrSrc || (lists.arrivals ? lists.arrivals.at || 0 : 0);
  const depAt = s.depSrc || (lists.departures ? lists.departures.at || 0 : 0);
  const inhAt = s.inhSrc || (lists.inhouse ? lists.inhouse.at || 0 : 0);
  return {
    arr: s.arr, ar: s.ar, arrNoRoom: s.arrNoRoom, arrAt, arrLab: t(arrAt), arrFrom: s.arrKind === 'block' ? 'OPERA read' : s.arrKind === 'dash' ? 'OPERA dashboard' : (lists.arrivals && lists.arrivals.fileOnly ? 'the Arrivals report' : 'arrivals list'), arrArrived: s.arrLive, arrTotal: s.arrTotLive,
    dep: s.dep, depTot: s.depTot, depOut: s.depOut, depAt, depLab: t(depAt), depFrom: s.depKind === 'block' ? 'OPERA read' : s.depKind === 'dash' ? 'OPERA dashboard' : (lists.departures && lists.departures.fileOnly ? 'the Departures report' : 'departures list'),
    inh: s.inhRes, inhRooms: s.inhRooms, inhPersons: s.inhPersons, inhAt, inhLab: t(inhAt), inhFrom: s.inhKind === 'block' ? 'OPERA read' : s.inhKind === 'dash' ? 'OPERA dashboard' : (lists.inhouse && lists.inhouse.fileOnly ? 'the In-house report' : 'in-house list'),
    latest: Math.max(arrAt, depAt, inhAt), latestLab: t(Math.max(arrAt, depAt, inhAt))
  };
}
function shiftData() {
  const L = (k: string) => (lists[k] ? lists[k].rows : []) as any[]; const arr = L('arrivals'), dep = L('departures'), inh = L('inhouse');
  const pend = arr.filter((r: any) => !r.ciBy); const withRoom = pend.filter((r: any) => r.room);
  const burn = pend.filter((r: any) => flagsOf(r).burn); const vm = pend.filter((r: any) => flagsOf(r).vip || String(r.membership || '').trim());
  const nowM = (() => { const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()).split(':'); return +p[0] * 60 + +p[1]; })();
  const late = pend.filter((r: any) => { const t = hhmm(r.eta); return t !== null && t < nowM; });
  const st = (re: RegExp) => withRoom.filter((r: any) => re.test(String(r.roomStatus || ''))).length;
  const d: any = loadDash() || {}; const p = d.projections || {}; const occ = p.occupiedTonight || {}; const h = d.inHouse || {}; const q = d.queue || {};
  const ov = shOv(); const pk = (k: string, v: any) => (ov && ov[k] !== undefined && (v === undefined || v === null || v === '' || ov.at > (d.receivedAt || 0)) ? ov[k] : v);
  // Still-to-arrive and pending-departure counts come in two sources with the same definition:
  // the assistant's OPERA block (ov, Checked In unticked) and the extension list minus checked-in rows.
  // Use the newer of the two; never mix one source's total with the other's parts.
  // Newest source wins per definition (block = assistant OPERA read, dash = OPERA dashboard, list = extension/report list).
  const dAr: any = d.arrivals || {}, dDp: any = d.departures || {}; const dashAt = typeof d.receivedAt === 'number' ? d.receivedAt : 0; const ovAt = ov ? ov.at || 0 : 0;
  const nnum = (v: any) => (typeof v === 'number' && isFinite(v) && v >= 0 ? v : undefined);
  const dArrExp = nnum(dAr.expected), dArrArr = nnum(dAr.arrived), dDepExp = nnum(dDp.expected && dDp.expected.rooms), dDepOut = nnum(dDp.checkedOut && dDp.checkedOut.rooms), dInh = nnum(h.rooms);
  const lA = lists.arrivals ? lists.arrivals.at || 0 : 0, lD = lists.departures ? lists.departures.at || 0 : 0, lI = lists.inhouse ? lists.inhouse.at || 0 : 0;
  const pick = (tb: number, td: number, tl: number) => (tb && tb >= td && tb > tl ? 'block' : td && td > tl ? 'dash' : 'list');
  const kA = pick(ov && typeof ov.arr === 'number' ? ovAt : 0, dArrExp !== undefined ? dashAt : 0, lA);
  const kD = pick(ov && typeof ov.depPend === 'number' ? ovAt : 0, dDepExp !== undefined ? dashAt : 0, lD);
  const kI = pick(ov && typeof ov.inh === 'number' ? ovAt : 0, dInh !== undefined ? dashAt : 0, lI);
  // FIX PLAN Phase 1 — one shared computation for headline counts and lists.
  // Definitions (also in the Data contract):
  //   Arrivals (reservations)   = arrived (checked in) + still to come; cancelled / no-show rows are
  //                               shown separately and never counted in either part.
  //   Departures (reservations) = checked out + pending; extended stays are shown separately and
  //                               are not pending. Due out (the headline total) = checked out +
  //                               pending ONLY — extended stays are never in the headline total,
  //                               on the dashboard, in the lists, in the chart or in the ticker.
  //   In house                  = reservations on the in-house list; rooms occupied and persons
  //                               (adults + children) are separate counts with their own units.
  //   Available rooms           = inspected + clean ONLY. Dirty / pickup / not-ready are separate.
  // When a list has been read, its rows are the ONE dataset for that kind: the headline count is
  // derived from the same rows the list view shows, never from a dashboard/assistant aggregate
  // read at a different time. Aggregates are only used when no list exists for that kind, and
  // then the list view warns that the count has no list behind it (see OperaPanel / CardDetail).
  const kA2 = lists.arrivals ? 'list' : kA, kD2 = lists.departures ? 'list' : kD, kI2 = lists.inhouse ? 'list' : kI;
  const bA = kA2 === 'list' ? rowBreakdown('arrivals') : null;
  const bD = kD2 === 'list' ? rowBreakdown('departures') : null;
  const inhRoomsL = kI2 === 'list' ? new Set(inh.map((r: any) => String(r.room || '').replace(/^0+(?=\d)/, '')).filter(Boolean)).size : undefined;
  const inhPersonsL = kI2 === 'list' ? inh.reduce((a: number, r: any) => a + (Number(r.adults) || 0) + (Number(r.children) || 0), 0) : undefined;
  const withRoomL = pend.filter((r: any) => r.room && !r.cancelled && !r.noShow).length;
  const ovArr = kA2 === 'block', ovDep = kD2 === 'block', ovInh = kI2 === 'block';
  const ts = tdDone(); const gs = todoGroups().filter((x) => !x.info); const tot = gs.reduce((a, x) => a + x.items.length, 0); const dn = gs.reduce((a, x) => a + x.items.filter((i) => ts.has(i.key)).length, 0);
  const day = dubaiDay(Date.now()); const ci = Object.values(evStore.rows).filter((r: any) => { const t = Date.parse(String(r.at || '')); return !isNaN(t) && dubaiDay(t) === day; }).length;
  const real = (() => { const g = gs.find((x) => x.id === 'enroll'); return g ? g.items.filter((i) => i.et === 'real' && !ts.has(i.key)).length : null; })();
  // AMENDMENT (2.1.2, Momo live test 2026-12-06): OPERA list views are filtered and partial
  // (a departures list never shows checked-out rows; an arrivals list can be a filtered view),
  // so when a FRESH OPERA dashboard exists (read < 20 min ago by the auto-feed), the dashboard
  // is the source for the headline totals — it is OPERA's own official count. Lists remain the
  // detail dataset behind each headline. Without a fresh dashboard, the Phase 1 list rule applies.
  const dashFresh = dashAt > 0 && (Date.now() - dashAt < 20 * 60000) && !!d.projections;
  const oArr = dashFresh && dArrExp !== undefined;
  const oDep = dashFresh && dDepExp !== undefined && dDepOut !== undefined;
  const oInh = dashFresh && dInh !== undefined;
  return { arrKind: oArr ? 'dash' : kA2, depKind: oDep ? 'dash' : kD2, inhKind: oInh ? 'dash' : kI2, arrLive: oArr && dArrArr !== undefined ? dArrArr : bA ? bA.done : kA2 === 'dash' ? dArrArr : undefined, arrTotLive: oArr && dArrArr !== undefined ? dArrArr + dArrExp : bA ? bA.done + bA.rem : kA2 === 'dash' && dArrExp !== undefined ? (dArrArr || 0) + dArrExp : undefined, arr: oArr ? dArrExp : ovArr ? ov.arr : kA2 === 'dash' ? dArrExp : bA ? bA.rem : pend.length, ar: ovArr ? (typeof ov.ar === 'number' ? ov.ar : withRoom.length) : bA ? withRoomL : withRoom.length, arrNoRoom: ovArr && typeof ov.arrNoRoom === 'number' ? ov.arrNoRoom : undefined, arrSrc: oArr ? dashAt : ovArr ? ov.at : kA === 'dash' ? dashAt : 0, burn: burn.map((r: any) => String(r.room || r.conf || '')).filter(Boolean), vm: vm.length, late: late.length, ins: st(/^(inspected|ins)/i), cln: st(/^(clean|cl)\b/i), dty: st(/^(dirty|dt|dr)/i), haveSt: withRoom.some((r: any) => r.roomStatus), occRooms: pk('occRooms', occ.rooms), occVip: pk('occVip', occ.vip ?? (d.vip && d.vip.inHouse)), dep: oDep ? dDepExp : ovDep ? ov.depPend : kD2 === 'dash' ? dDepExp : bD ? bD.rem : (lists.departures ? (dep.some(isDeparted) ? dep.filter((r: any) => !isDeparted(r)).length : dep.length) : pk('dep', d.departures && d.departures.total)), depOut: oDep ? dDepOut : ovDep ? ov.dep : kD2 === 'dash' ? dDepOut : bD ? bD.done : undefined, depTot: oDep ? (dDepExp as number) + (dDepOut as number) : ovDep ? ov.depTot : bD ? bD.done + bD.rem : kD2 === 'dash' && dDepExp !== undefined ? (dDepOut || 0) + dDepExp : undefined, depAt: ov ? ov.depAt : undefined, depSrc: oDep ? dashAt : ovDep ? ov.at : kD2 === 'dash' ? dashAt : 0, inhRes: ovInh ? ov.inh : kI2 === 'dash' ? dInh : inh.length, inhSrc: oInh ? dashAt : ovInh ? ov.at : kI2 === 'dash' ? dashAt : 0, inhRooms: oInh ? dInh : kI2 === 'list' ? inhRoomsL : pk('occRooms', h.rooms), inhPersons: inhPersonsL, rev: pk('rev', p.roomRevenue), qn: pk('qn', q.count ?? q.total ?? q.waiting ?? q.length), qw: pk('qw', q.avgWait ?? q.averageWait ?? q.avgWaitTime ?? q.currentAvgWait), occPct: p.percentOccupied, todoDone: dn, todoTot: tot, ci, enr: enrollTimes().length, realLeft: real, has: !!(lists.arrivals || lists.departures || lists.inhouse || d.projections) };
}
// Aurora-style ops overview data for the Hub home. Counts and amounts only,
// never names. Adds today's upsells to the shift data.
export function overviewStats(): any {
  const s: any = shiftData();
  const ups = upToday();
  const known = ups.filter((x: any) => typeof x.amt === 'number');
  const d: any = loadDash() || {}; const p = d.projections || {}; const occ = p.occupiedTonight || {};
  const vac = Array.isArray(d.vacantByStatus) ? d.vacantByStatus.filter((x: any) => typeof x === 'number') : [];
  const dp = d.departures || {}; const ar = d.arrivals || {};
  const num = (v: any) => (typeof v === 'number' && isFinite(v) ? v : undefined);
  const ovx: any = shOv();
  const fresh = ovx && (ovx.at || 0) > (d.receivedAt || 0);
  const vacOv = fresh && typeof ovx.vac === 'number' ? ovx.vac : undefined;
  const ovN = (k: string) => (fresh && typeof ovx[k] === 'number' ? ovx[k] : undefined);
  // Available rooms = inspected + clean ONLY (Phase 1 definition). Dirty and pickup are
  // not-ready and are reported separately (vacNotReady); vacAll is every vacant room.
  const vIns = ovN('vacIns') !== undefined ? ovN('vacIns') : num(vac[0]), vCln = ovN('vacCln') !== undefined ? ovN('vacCln') : num(vac[1]), vPick = ovN('vacPick') !== undefined ? ovN('vacPick') : num(vac[2]), vDty = ovN('vacDty') !== undefined ? ovN('vacDty') : num(vac[3]);
  const hasVacBreak = vIns !== undefined || vCln !== undefined || vPick !== undefined || vDty !== undefined;
  return { ...s, upN: ups.length, upAmt: known.length ? known.reduce((a: number, x: any) => a + x.amt, 0) : null,
    persons: typeof s.inhPersons === 'number' ? s.inhPersons : num(occ.persons), vipTotal: num(occ.vip) ?? num(d.vip && d.vip.total),
    vacIns: vIns, vacCln: vCln, vacPick: vPick, vacDty: vDty, shAt: ovx ? ovx.at || 0 : 0,
    vacTot: hasVacBreak ? (vIns || 0) + (vCln || 0) : vacOv !== undefined ? vacOv : (vac.length ? vac.reduce((a: number, x: number) => a + x, 0) : undefined),
    vacNotReady: hasVacBreak ? (vDty || 0) + (vPick || 0) : undefined,
    vacAll: hasVacBreak ? (vIns || 0) + (vCln || 0) + (vDty || 0) + (vPick || 0) : vacOv !== undefined ? vacOv : (vac.length ? vac.reduce((a: number, x: number) => a + x, 0) : undefined),
    minAvail: num(p.minAvailableRooms), totalRev: num(p.totalRevenue), adr: num(p.adr),
    depOut: num(dp.checkedOut && dp.checkedOut.rooms), depExp: num(dp.expected && dp.expected.rooms),
    arrArrived: num(ar.arrived), arrExp: num(ar.expected), arrTot: num(ar.total),
    dashAt: typeof d.receivedAt === 'number' ? d.receivedAt : 0 };
}
function shiftText(kind: string, notes: string): string {
  const s = shiftData(); const dash = (v: any) => (v === undefined || v === null || v === '' ? '-' : v); const dt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date());
  const tm = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
  if (kind === 'start') {
    const L = ['ملخص أول الشيفت - ' + dt + '، ' + tm, '• ' + s.arr + ' وصول لسه جاي (' + s.ar + ' متسكنين غرف' + (typeof s.arrNoRoom === 'number' ? '، ' + s.arrNoRoom + ' من غير غرفة' : '') + ')' + (s.arrSrc ? ' - OPERA ' + new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(s.arrSrc)) : '')];
    if (s.burn.length) L.push('• حرق نقط: ' + s.burn.length + ' حجوزات - غرف ' + s.burn.join(', '));
    L.push('• VIP/أعضاء في الوصول: ' + s.vm); if (s.late) L.push('• وصول عدّى الـ ETA: ' + s.late);
    L.push('• الغرف: ' + (s.haveSt ? s.ins + ' inspected و' + s.cln + ' clean و' + s.dty + ' dirty (غرف الوصول)' : '-'));
    L.push('• إشغال الليلة: ' + dash(s.occRooms) + ' غرفة، ' + dash(s.occVip) + ' VIP في الفندق');
    if (s.inhRes) L.push('• في الفندق دلوقتي: ' + s.inhRes + ' نزيل' + (s.inhSrc ? ' - OPERA ' + new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(s.inhSrc)) : ''));
    L.push(s.depTot != null && s.depSrc ? '• مغادرة النهاردة: ' + s.depTot + ' بالكامل (' + dash(s.depOut) + ' خرجوا، ' + s.dep + ' لسه)' : '• ' + dash(s.dep) + ' مغادرة لسه تخرج النهاردة');
    const ovs = shOv(); const vfmt = (a: any[]) => a.map((x) => x.room + (x.lvl ? ' (' + x.lvl + ')' : '')).join(', ');
    if (ovs && Array.isArray(ovs.vipArr) && ovs.vipArr.length) L.push('• VIP لسه جايين: ' + vfmt(ovs.vipArr));
    if (ovs && Array.isArray(ovs.vipInh) && ovs.vipInh.length) L.push('• VIP متسكنين: ' + vfmt(ovs.vipInh));
    return L.join('\n');
  }
  const L = ['End of shift handover - ' + dt, '- Arrivals still to come: ' + s.arr + ' (' + s.ar + ' pre-assigned rooms' + (typeof s.arrNoRoom === 'number' ? ', ' + s.arrNoRoom + ' without a room' : '') + ')'];
  if (s.burn.length) L.push('- Burn points: ' + s.burn.length + ' reservations - rooms ' + s.burn.join(', '));
  L.push('- Departures today: ' + dash(s.dep) + (s.depSrc && s.depTot !== undefined && s.depTot !== null ? ' pending (' + s.depTot + ' total' + (s.depAt ? ' at ' + s.depAt : '') + ')' : ' pending'), '- In house: ' + s.inhRes + ' reservations / ' + dash(s.inhRooms) + ' rooms occupied, ' + dash(s.occVip) + ' VIP', '- Room status (arrival rooms): ' + (s.haveSt ? s.ins + ' inspected, ' + s.cln + ' clean, ' + s.dty + ' dirty' : '-'), '- Room revenue: AED ' + (typeof s.rev === 'number' ? s.rev.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : dash(s.rev)), '- Queue: ' + dash(s.qn) + ', avg wait ' + dash(s.qw), '- Check-ins done this shift: ' + s.ci, '- To do ticked: ' + s.todoDone + ' of ' + s.todoTot);
  L.push(upLine()); crLines().forEach((x) => L.push(x));
  if (notes.trim()) L.push('- Notes: ' + notes.trim().replace(/\s*\n\s*/g, '; ')); return L.join('\n');
}
// Upsell sheet. Room number, item, AED, how it was sold. No guest names. Stays on this device (14 days).
const UPK = 'hub.upsell.v1'; const UP_HOW = ['Fixed charge', 'Created reservation', 'Offer in alerts', 'Extension'];
type Upsell = { id: string; day: string; room: string; item: string; amt: number | null; how: string; note: string };
function upLoad(): Upsell[] { try { const a = JSON.parse(localStorage.getItem(UPK) || '[]'); const cut = dubaiDay(Date.now() - 14 * 864e5); return (Array.isArray(a) ? a : []).filter((x: any) => x && typeof x.day === 'string' && x.day >= cut).slice(0, 500); } catch (e) { return []; } }
function upSave(a: Upsell[]) { try { localStorage.setItem(UPK, JSON.stringify(a.slice(0, 500))); } catch (e) { } }
function upToday() { const d = dubaiDay(Date.now()); return upLoad().filter((x) => x.day === d); }
function upLine(): string { const a = upToday(); if (!a.length) return '- Upsells: 0'; const tot = a.reduce((n, x) => n + (+(x.amt as any) || 0), 0); const unv = a.filter((x) => x.amt === null).length; const by = UP_HOW.map((h) => [h, a.filter((x) => x.how.split(' + ').includes(h)).length]).filter((x) => x[1] as number > 0).map((x) => x[1] + ' ' + String(x[0]).toLowerCase()).join(', '); return '- Upsells: ' + a.length + ' sold, AED ' + tot + ' (' + by + ')' + (unv ? ', ' + unv + ' amounts not verified' : ''); }
// Fixed Charges upsells (Momo, 2026-12-07): the feed reads the charges
// when the Fixed Charges popup is open, but NOTHING is filed for merely
// opening a room - Momo's rule: "when I add, not any room I open". He taps
// Add on the charge he sold (button in the reservation's Fixed charges
// table) and only that charge lands in the Upsell Sheet, with its REAL
// amount (a daily charge totals amount x days in its range). Room, item
// and amount only; no guest names, as everywhere on the sheet.
const fcIsUpsell = (d: any) => /upsell|upsel|upse|upgrade|supplement/i.test(String(d || ''));
const fcUpsellId = (res: any, fc: any): string => {
  const desc = String((fc && fc.desc) || 'Fixed charge');
  const m = String((fc && fc.begin) || '').match(/(\d{2})-(\d{2})-(\d{4})/); const b = m ? m[3] + '-' + m[2] + '-' + m[1] : '';
  return 'fc|' + (String((res && res.confirmation) || '') || String((res && res.room) || '')) + '|' + desc.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30) + '|' + b;
};
const fcFiled = (res: any, fc: any) => upLoad().some((x) => x.id === fcUpsellId(res, fc));
function fileFixedUpsells(res: any, fcs: any[]) {
  try {
    const room = String((res && res.room) || '').replace(/\D/g, '').padStart(4, '0').slice(-4);
    if (!/^\d{4}$/.test(room) || isPM(room)) return;
    let ups = upLoad(); let changed = false;
    (fcs || []).forEach((fc: any) => {
      const desc = String((fc && fc.desc) || 'Fixed charge');
      if (!fcIsUpsell(desc)) return;
      const per = aedNum(fc.amount); if (per === null) return;
      const iso = (s: any) => { const m = String(s || '').match(/(\d{2})-(\d{2})-(\d{4})/); return m ? m[3] + '-' + m[2] + '-' + m[1] : ''; };
      const b = iso(fc.begin); const e = iso(fc.end) || b; if (!b) return;
      let days = 1; if (e > b) { const ms = Date.parse(e) - Date.parse(b); if (ms > 0) days = Math.min(60, Math.round(ms / 864e5) + 1); }
      const total = Math.round(per * days * 100) / 100;
      const id = fcUpsellId(res, fc);
      const row: Upsell = { id, day: b, room, item: desc.slice(0, 60), amt: total, how: 'Fixed charge', note: ('from OPERA Fixed Charges via the feed: AED ' + per.toFixed(2) + (days > 1 ? ' x ' + days + ' days' : ' / day') + ', ' + b + (e !== b ? ' to ' + e : '')).slice(0, 120) };
      const ix = ups.findIndex((x) => x.id === id);
      if (ix >= 0) { if (ups[ix].amt !== row.amt || ups[ix].item !== row.item) { ups[ix] = row; changed = true; } } else { ups.unshift(row); changed = true; }
    });
    if (changed) { upSave(ups); window.dispatchEvent(new Event('hub-page')); }
  } catch (e) { }
}
// Upsell suggestions read from the OPERA Changes Log by the extension. Room number, staff user codes, no guest data. On this device only.
const USK = 'hub.upsugg.v1';
type Sugg = { id: string; room: string; kind: string; user: string; mine: boolean; date: string; time: string; item: string; nf: string; nt: string; st: string; at: number };
function sgLoad(): Sugg[] { try { const a = JSON.parse(localStorage.getItem(USK) || '[]'); const cut = Date.now() - 14 * 864e5; return (Array.isArray(a) ? a : []).filter((x: any) => x && typeof x.id === 'string' && x.at > cut).slice(0, 400); } catch (e) { return []; } }
function sgSave(a: Sugg[]) { try { localStorage.setItem(USK, JSON.stringify(a.slice(0, 400))); } catch (e) { } }
const SG_KIND: any = { product_added: 'Product added', fixed_rate: 'Fixed rate / charge', extension: 'Stay extended', alert_offer: 'Offer in alerts', created: 'Reservation created', created_by: 'Reservation created', updated_by: 'Reservation updated' };
const SG_HOW: any = { product_added: 'Fixed charge', fixed_rate: 'Fixed charge', extension: 'Extension', alert_offer: 'Offer in alerts', created: 'Created reservation', created_by: 'Created reservation', updated_by: 'Fixed charge' };
function upsApply(j: any) { try { if (!j || j.d !== dubaiDay(Date.now()) || !Array.isArray(j.rows)) return; let ups = upLoad(); j.rows.slice(0, 40).forEach((r: any) => { const room = String(r && r.room || '').replace(/\D/g, '').padStart(4, '0').slice(-4); if (!/^\d{4}$/.test(room) || isPM(room)) return; const item = String(r.item || '').replace(/[<>]/g, '').slice(0, 60); const hows = String(r.how || '').split('+').map((x) => x.trim()).filter((x) => UP_HOW.includes(x)); const how = hows.length ? hows.join(' + ') : 'Fixed charge'; const id = 'au|' + j.d + '|' + room; if (!item) return; const old = ups.find((x) => x.id === id); const a = typeof r.amt === 'number' && r.amt >= 0 ? Math.round(r.amt) : null; ups = ups.filter((x) => !(x.day === j.d && x.room === room && x.id.startsWith('au|') && x.id !== id)); const row: Upsell = { id, day: j.d, room, item, amt: a !== null ? a : old ? old.amt : null, how, note: String(r.note || 'upsell by assistant detection, amount not verified').replace(/[<>]/g, '').slice(0, 120) }; ups = old ? ups.map((x) => (x.id === id ? row : x)) : [row, ...ups]; }); upSave(ups); window.dispatchEvent(new Event('hub-page')); } catch (e) { } }
function acceptUpsell(p: any): boolean {
  if (!p || p.v !== 1 || !Array.isArray(p.events)) return false;
  const room = String(p.roomNumber == null ? '' : p.roomNumber).replace(/\D/g, '').padStart(4, '0').slice(-4); if (!/^\d{4}$/.test(room) || isPM(room)) return true;
  const cur = sgLoad(); const have = new Set(cur.map((x) => x.id)); let n = 0; const cl = (v: any, m: number) => String(v == null ? '' : v).replace(/[<>]/g, '').slice(0, m);
  p.events.slice(0, 60).forEach((e: any) => { if (!e || !SG_KIND[e.kind]) return; const item = cl(e.product || e.offer || '', 60); const id = [room, e.kind, cl(e.date, 12), cl(e.time, 8), cl(e.user, 40), item, cl(e.nightsTo, 4)].join('|'); if (have.has(id)) return; have.add(id); n++; cur.unshift({ id, room, kind: e.kind, user: cl(e.user, 40), mine: !!e.mine, date: cl(e.date, 12), time: cl(e.time, 8), item, nf: cl(e.nightsFrom, 4), nt: cl(e.nightsTo, 4), st: 'new', at: Date.now() }); });
  if (n) { const ups = upLoad(); const day = dubaiDay(Date.now()); cur.forEach((x) => { if (x.st === 'new' && x.mine && x.at > Date.now() - 5000) { const label = (SG_KIND[x.kind] || x.kind) + (x.item ? ': ' + x.item : '') + (x.kind === 'extension' && (x.nf || x.nt) ? ' (nights ' + (x.nf || '?') + ' to ' + (x.nt || '?') + ')' : ''); const id = 'as|' + day + '|' + x.room; const ix = ups.findIndex((y) => y.id === id); const hw = SG_HOW[x.kind] || 'Fixed charge'; if (ix < 0) ups.unshift({ id, day, room: x.room, item: label.slice(0, 60), amt: null, how: hw, note: 'upsell by assistant detection, amount not verified' }); else { const y = ups[ix]; if (!y.item.includes(label)) y.item = (y.item + '; ' + label).slice(0, 60); if (!y.how.split(' + ').includes(hw)) y.how = y.how + ' + ' + hw; } x.st = 'auto'; } }); upSave(ups); sgSave(cur); window.dispatchEvent(new Event('hub-page')); } return true;
}
function UpsellView({ go }: { go: (k: string) => void }) {
  const [, bump] = useState(0); const [room, setRoom] = useState(''); const [item, setItem] = useState(''); const [amt, setAmt] = useState(''); const [how, setHow] = useState(UP_HOW[0]); const [note, setNote] = useState(''); const [msg, setMsg] = useState(''); const [copied, setCopied] = useState(false);
  const all = upLoad(); const day = dubaiDay(Date.now()); const rows = all.filter((x) => x.day === day).sort((a, b) => a.room.localeCompare(b.room)); const older = all.filter((x) => x.day !== day).sort((a, b) => b.day.localeCompare(a.day) || a.room.localeCompare(b.room));
  const add = () => { const r = room.trim(); const a = Math.round(parseFloat(amt)); if (!/^\d{3,4}$/.test(r)) { setMsg('Enter a room number (3 or 4 digits).'); return; } if (isPM(r)) { setMsg('9xxx rooms are not real rooms.'); return; } if (!item.trim()) { setMsg('Write what was sold.'); return; } if (!(a >= 0) || isNaN(a)) { setMsg('Enter the amount in AED.'); return; } upSave([{ id: Date.now().toString(36), day, room: r, item: item.trim().slice(0, 60), amt: a, how, note: note.trim().slice(0, 120) }, ...all]); setRoom(''); setItem(''); setAmt(''); setNote(''); setMsg('Added.'); bump((n) => n + 1); };
  const del = (id: string) => { upSave(all.filter((x) => x.id !== id)); bump((n) => n + 1); };
  const tot = rows.reduce((n, x) => n + (x.amt || 0), 0);
  const txt = ['Upsell sheet - ' + day, 'Date | Room | Sold | AED | How | Notes'].concat(rows.map((x) => [x.day, x.room, x.item, x.amt === null ? '?' : x.amt, x.how, x.note || '-'].join(' | '))).concat(['Total: ' + rows.length + ' sold, AED ' + tot]).join('\n');
  const copy = async () => { try { await navigator.clipboard.writeText(txt); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch (e) { setMsg('Copy failed. Select the text and copy it.'); } };
  const tbl = (L: Upsell[]) => <div style={{ overflowX: 'auto' }}><table className="up-t" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, color: '#13203a' }}><thead><tr>{['Date', 'Room', 'Sold', 'AED', 'How', 'Notes', ''].map((h) => <th key={h} style={{ textAlign: 'left', padding: '4px 6px', borderBottom: '1px solid #ccd' }}>{h}</th>)}</tr></thead><tbody>{L.map((x) => <tr key={x.id}><td style={{ padding: '4px 6px' }}>{x.day.slice(5)}</td><td style={{ padding: '4px 6px', fontWeight: 800 }}>{x.room}</td><td style={{ padding: '4px 6px' }}>{x.item}</td><td style={{ padding: '4px 6px' }}><input className="op-in" inputMode="decimal" aria-label={'AED for ' + x.room} placeholder="?" defaultValue={x.amt === null ? '' : String(x.amt)} style={{ width: 62 }} onBlur={(e) => { const v = e.target.value.trim(); const a = v === '' ? null : Math.round(parseFloat(v)); if (a !== null && (isNaN(a) || a < 0)) return; if (a === x.amt) return; upSave(upLoad().map((y) => y.id === x.id ? { ...y, amt: a, note: a === null ? y.note : y.note.replace(/added by assistant, amount not verified/, 'added by assistant, amount edited') } : y)); bump((n) => n + 1); }} /></td><td style={{ padding: '4px 6px' }}>{x.how}</td><td style={{ padding: '4px 6px' }}>{x.note || '-'}</td><td><button className="d-ko" aria-label={'Remove ' + x.room} onClick={() => del(x.id)}>x</button></td></tr>)}</tbody></table></div>;
  return <section className="d-sec"><button className="d-back" onClick={() => go('now')}>‹ Now</button>
    <h1 className="d-h1">Upsell sheet</h1><p className="d-sub">By room number. No guest names. Kept on this device for 14 days.</p>
    {(() => { const ns = sgLoad().filter((x) => x.st === 'new'); if (!ns.length) return null; const rooms = Array.from(new Set(ns.map((x) => x.room))).sort(); const setSt = (id: string, st: string, extra?: Upsell) => { const cur = sgLoad().map((x) => (x.id === id ? { ...x, st } : x)); sgSave(cur); if (extra) upSave([extra, ...upLoad()]); bump((n) => n + 1); };
      return <div className="d-card"><h3>Suggestions from OPERA · {ns.length}</h3><p className="st-m">Read from the Changes Log you opened. Staff user codes only. Check the amount, then add or dismiss.</p>
        {rooms.map((rm) => <div key={rm} style={{ borderTop: '1px solid #dde', paddingTop: 6, marginTop: 6 }}><div style={{ fontWeight: 800, color: '#13203a' }}>Room {rm}</div>
          {ns.filter((x) => x.room === rm).map((x) => { const amtId = 'sg' + x.id; const label = (SG_KIND[x.kind] || x.kind) + (x.item ? ': ' + x.item : '') + (x.kind === 'extension' && (x.nf || x.nt) ? ' (nights ' + (x.nf || '?') + ' to ' + (x.nt || '?') + ')' : ''); const who = x.kind === 'created' || x.kind === 'created_by' ? 'Created by ' : x.kind === 'alert_offer' ? 'Offered by ' : 'Done by ';
            return <div key={x.id} style={{ color: '#13203a', fontSize: 13, margin: '6px 0' }}><div>{label}</div><div className="st-m">{who}{x.user || '-'}{x.mine ? ' (you)' : ''} · {x.date} {x.time}</div>
              <div style={{ display: 'flex', gap: 6, marginTop: 4 }}><input id={amtId} className="op-in" inputMode="decimal" placeholder="AED" style={{ width: 80 }} /><button className="d-ko" onClick={() => { const v = (document.getElementById(amtId) as HTMLInputElement).value; const a = Math.round(parseFloat(v)); if (isNaN(a) || a < 0) { setMsg('Enter the amount in AED first.'); return; } setSt(x.id, 'added', { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), day, room: x.room, item: label.slice(0, 60), amt: a, how: SG_HOW[x.kind] || 'Fixed charge', note: (who + (x.user || '-') + (x.mine ? ' (you)' : '')).slice(0, 120) }); }}>Add to sheet</button><button className="d-ko" onClick={() => setSt(x.id, 'dismissed')}>Dismiss</button></div></div>; })}</div>)}
      </div>; })()}
    <div className="d-card"><h3>Add an upsell</h3>
      <input className="op-in" inputMode="numeric" placeholder="Room number" value={room} onChange={(e) => setRoom(e.target.value.replace(/\D/g, '').slice(0, 4))} style={{ width: '100%', marginBottom: 6 }} />
      <input className="op-in" placeholder="What was sold (e.g. Room upgrade)" maxLength={60} value={item} onChange={(e) => setItem(e.target.value)} style={{ width: '100%', marginBottom: 6 }} />
      <input className="op-in" inputMode="decimal" placeholder="Amount in AED" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^\d.]/g, '').slice(0, 7))} style={{ width: '100%', marginBottom: 6 }} />
      <select className="op-in" value={how} onChange={(e) => setHow(e.target.value)} style={{ width: '100%', marginBottom: 6 }}>{UP_HOW.map((h) => <option key={h}>{h}</option>)}</select>
      <input className="op-in" placeholder="Notes (no guest names)" maxLength={120} value={note} onChange={(e) => setNote(e.target.value)} style={{ width: '100%', marginBottom: 6 }} />
      <div className="st-btns"><button onClick={add}>Add to sheet</button></div>{msg ? <p className="st-m">{msg}</p> : null}</div>
    <div className="d-card"><h3>Today: {rows.length} sold, AED {tot}</h3>{rows.length ? tbl(rows) : <p className="st-m">Nothing yet today.</p>}<div className="st-btns"><button onClick={copy}>{copied ? 'Copied' : 'Copy sheet'}</button></div></div>
    {older.length ? <div className="d-card"><h3>Earlier (14 days)</h3>{tbl(older)}</div> : null}
  </section>;
}
// Check-in review (End of shift). My check-ins today by room number. Auto where the Hub has the data, manual ticks for the rest. Counts and room numbers only.
const CRK = 'hub.cirev.v1'; const RVK = 'hub.review.v1';
const CR_STEPS: [string, string][] = [['reg', 'Registration form'], ['pass', 'Passport scanned'], ['nat', 'Nationality updated'], ['bcc', 'VCC / payment charged'], ['fee', 'Tourism fee (15 AED/night)'], ['key', 'Key and instructions']];
function crLoad(): any { try { const o = JSON.parse(localStorage.getItem(CRK) || 'null'); if (o && o.day === dubaiDay(Date.now()) && o.m) return o; } catch (e) { } return { day: dubaiDay(Date.now()), m: {} }; }
function rvLoad(): any { try { const o = JSON.parse(localStorage.getItem(RVK) || 'null'); if (o && o.day === dubaiDay(Date.now())) return o; } catch (e) { } return null; }
function rvApply(j: any) { try { if (!j || j.d !== dubaiDay(Date.now())) return; const rl = (a: any) => (Array.isArray(a) ? a : []).map((r: any) => String(r).replace(/\D/g, '').padStart(4, '0').slice(-4)).filter((r: string) => /^\d{4}$/.test(r) && !isPM(r)).slice(0, 80); const rn = (k: any) => (Array.isArray(k) ? rl(k) : null); /* a field the assistant did not read stays null: shown as 'not read', never as 'all clear' */ localStorage.setItem(RVK, JSON.stringify({ day: j.d, n: Math.max(0, Math.round(+j.n || 0)), rooms: rn(j.rooms), reg: rn(j.reg), pass: rn(j.pass), bcc: rn(j.vcc !== undefined ? j.vcc : j.bcc), agoda: rn(j.agoda) })); window.dispatchEvent(new Event('hub-page')); } catch (e) { } }
function crRooms() {
  const day = dubaiDay(Date.now()); const seen: any = {}; const src = (['arrivals', 'inhouse'] as string[]).flatMap((k) => (lists[k] ? lists[k].rows : []) as any[]);
  Object.values(evStore.rows).forEach((r: any) => { const t = Date.parse(r.at || ''); if (!r.room || isPM(r.room) || (!isNaN(t) && dubaiDay(t) !== day)) return; const k = String(r.room).replace(/\D/g, '').padStart(4, '0').slice(-4); const row = src.find((x: any) => String(x.conf || '').replace(/\D/g, '') === String(r.conf || '').replace(/\D/g, '') && r.conf) || src.find((x: any) => String(x.room || '').replace(/\D/g, '').padStart(4, '0').slice(-4) === k); seen[k] = { room: k, nat: row && row.xf && typeof row.xf.natOk === 'boolean' ? row.xf.natOk : !!(row && (row.nat || row.country)), bal: row && typeof row.balanceNum === 'number' ? row.balanceNum : null, settled: row && row.xf ? row.xf.settled : null, agoda: !!(row && ((row.xf && ['Agoda', 'MakeMyTrip', 'HotelBeds', 'Emirates'].includes(row.xf.st)) || /agoda|makemytrip|hotelbeds|emirates/i.test(String(row.source || row.agent || row.company || '')))), src: row && row.xf && row.xf.st ? row.xf.st : '', feeAed: row && row.xf && typeof row.xf.fee === 'number' ? row.xf.fee : null, booking: !!(row && row.xf && row.xf.st === 'Booking.com'), walk: !!(row && row.xf && row.xf.walkIn === true) }; });
  return Object.keys(seen).sort().map((k) => seen[k]);
}
function crStats() {
  const rooms = crRooms(); const m = crLoad().m; const rv = rvLoad(); const miss = (key: string) => rooms.filter((r) => !(key === 'nat' && r.nat) && !(m[r.room] || []).includes(key) && (key !== 'fee' || r.agoda)).map((r) => r.room);
  const reg = miss('reg'); const pass = rooms.filter((r) => !(m[r.room] || []).includes('pass') || (!r.nat && !(m[r.room] || []).includes('nat'))).map((r) => r.room); const bcc = miss('bcc'); const fee = miss('fee');
  if (rv) return { n: rv.n, rooms: rv.rooms, reg: rv.reg, pass: rv.pass, bcc: rv.bcc, fee: rv.agoda, from: 'assistant' };
  return { n: rooms.length, reg, pass, bcc, fee, from: rooms.length ? 'card' : 'none' };
}
function crLines(): string[] {
  const s = crStats(); const L = ['Shift review (your check-ins):']; if (s.from === 'none') { L.push('- Your check-ins today: -'); return L; }
  const f = (a: string[] | null) => (a == null ? 'not read' : a.length ? a.length + ' - rooms ' + a.join(', ') : '0'); L.push('- Your check-ins today: ' + s.n + ' rooms' + (s.rooms && s.rooms.length ? ' (' + s.rooms.join(', ') + ')' : ''));
  const ls = [['Registration form not filled', s.reg], ['Passport/nationality not updated', s.pass], ['VCC not charged', s.bcc], ['Tourism fee (15 AED/night) missing', s.fee]] as [string, string[]][];
  if (ls.every((x) => Array.isArray(x[1]) && !x[1].length)) L.push('- All clear'); else ls.forEach((x) => L.push('- ' + x[0] + ': ' + f(x[1])));
  return L;
}
function CheckinReview() {
  const [, bump] = useState(0); const rooms = crRooms(); const cr = crLoad();
  const tick = (room: string, k: string) => { const o = crLoad(); const a: string[] = o.m[room] || []; o.m[room] = a.includes(k) ? a.filter((x) => x !== k) : [...a, k]; try { localStorage.setItem(CRK, JSON.stringify(o)); } catch (e) { } bump((n) => n + 1); window.dispatchEvent(new Event('hub-page')); };
  return <div className="d-card"><h3>Check-in review · {rooms.length} room{rooms.length === 1 ? '' : 's'}</h3>
    <p className="st-m">Your check-ins today, read from the extension. Tick what you did. Nationality ticks itself when OPERA has it. Room numbers only. Kept on this device for today.</p>
    {!rooms.length ? <p className="st-m">No check-ins read yet today.</p> : rooms.map((r) => <div key={r.room} style={{ borderTop: '1px solid #dde', paddingTop: 6, marginTop: 6, color: '#13203a' }}><div style={{ fontWeight: 800 }}>Room {r.room} <span className="st-m" style={{ fontWeight: 400 }}>· checked in{r.settled === false ? ' · balance not settled' : r.settled === true ? ' · settled' : r.bal !== null ? (r.bal > 0 ? ' · balance AED ' + r.bal : ' · balance 0') : ''}{r.agoda ? ' · ' + (r.src && r.src !== 'other' ? r.src : 'fee source') + (r.feeAed !== null ? ' · Tourism fee (15 AED/night): ' + r.feeAed + ' AED' : '') : r.booking ? ' · Booking.com (VCC)' : ''}{r.walk ? ' · walk-in' : ''}{r.nat ? '' : ' · nationality missing'}</span></div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>{CR_STEPS.filter((x) => x[0] !== 'fee' || r.agoda).map((x) => { const on = (cr.m[r.room] || []).includes(x[0]) || (x[0] === 'nat' && r.nat); return <button key={x[0]} className="d-ko" aria-pressed={on} style={{ fontWeight: on ? 800 : 400, opacity: on ? 1 : 0.75 }} onClick={() => { if (x[0] === 'nat' && r.nat) return; tick(r.room, x[0]); }}>{on ? '✓ ' : ''}{x[1]}</button>; })}</div></div>)}
  </div>;
}
// Eligible enrollment rooms: real email, no membership, not 9xxx, not already enrolled. Rooms only.
function enrollRoomsList(): string[] {
  try {
    const L: any = lists.inhouse; if (!L) return [];
    const inh = (L.rows || []) as any[];
    if (!inh.some((r) => String(r.membership || '').trim())) return [];
    const isId = (r: any) => /^(id|accor customer id( card)?)$/i.test(String(r.membership || '').trim());
    const noMem = inh.filter((r) => r.room && (!String(r.membership || '').trim() || isId(r)));
    const emm = emtLoad().map;
    return noMem.filter((r) => !/^9/.test(rn0(r.room)) && emm[String(r.room || '').replace(/\D/g, '').padStart(4, '0').slice(-4)] !== 'enrolled')
      .filter((r) => !isId(r) && (emailType(r) === 'real' || emailType(r) === 'unknown'))
      .map((r) => String(r.room || '')).filter(Boolean).slice(0, 60);
  } catch (e) { return []; }
}
// Per-card data status: Live / Stale / Partial / Failed. Never shows a partial read as synced.
export type CardSt = { s: 'Live' | 'Stale' | 'Partial' | 'Failed' | 'None'; at: number; src: string; day: string; note: string };
export function cardStatus(k: 'arrivals' | 'departures' | 'inhouse'): CardSt {
  const c = canonCounts(); const at = k === 'arrivals' ? c.arrAt : k === 'departures' ? c.depAt : c.inhAt;
  const src = k === 'arrivals' ? c.arrFrom : k === 'departures' ? c.depFrom : c.inhFrom;
  const l: any = lists[k]; const day = dubaiDay(at || Date.now());
  if (!at) return { s: 'None', at: 0, src: '', day, note: 'No read yet' };
  const sf = sfLoad(); const failed = !!sf && (sf.state === 'stopped' || sf.state === 'no-bridge') && (sf.at || 0) > at;
  // Partial means rows READ vs the read's total: compare baseRows (every row
  // the read delivered), not rows — for arrivals, rows is only the still-to-
  // come subset after reconcile() moves checked-in guests out, so a complete
  // read was flagged "N of M rows read" as soon as anyone checked in (2.10.1).
  const readRows: any[] = (l && (l.baseRows || l.rows)) || [];
  const partial = !!l && l.rawTotal > 0 && Array.isArray(readRows) && readRows.length < l.rawTotal && /list/.test(src);
  const stale = Date.now() - at > 45 * 60000 || day !== dubaiDay(Date.now());
  const s = failed ? 'Failed' : partial ? 'Partial' : stale ? 'Stale' : 'Live';
  const note = s === 'Failed' ? 'The last feed attempt failed; showing the last good read' : s === 'Partial' ? readRows.length + ' of ' + l.rawTotal + ' rows read' : s === 'Stale' ? (day !== dubaiDay(Date.now()) ? 'From a previous business date' : 'Older than 45 minutes') : 'Recalculated from the latest read';
  return { s, at, src, day, note };
}
export function StatusPill({ st }: { st: CardSt | undefined }) {
  if (!st || st.s === 'None') return null;
  return <span className={'d-dst ' + st.s.toLowerCase()} title={st.note + ' \u00b7 ' + st.src + ' \u00b7 ' + dubaiHM(st.at) + ' Dubai \u00b7 ' + st.day}>{st.s}{st.s === 'Partial' ? ': ' + st.note : ''}</span>;
}
function DataContract({ go }: { go: (k: string) => void }) {
  const R = ({ t, c }: any) => <div className="d-card"><h3>{t}</h3><p className="st-m">{c}</p></div>;
  return <section className="d-sec"><button className="d-back" onClick={() => go('now')}>‹ Now</button>
    <h1 className="d-h1">Data contract</h1>
    <p className="d-sub">How every number is made. Counts and room numbers only. No guest names.</p>
    <R t="Recalculated, never +1 / -1" c="Every count is recalculated from the latest complete read. An older read never overwrites a newer one. Each total and its done-count come from the same read." />
    <R t="Arrivals" c="Expected = all arrivals due on the business date. Checked in = arrived status in OPERA. Remaining = expected minus checked in, no-show and cancelled. No-show or cancelled only when OPERA shows that status, never inferred. Walk-ins are counted when they appear in a read." />
    <R t="Departures" c="Due out = departures due on the business date, recalculated from the latest state. Checked out = departed in OPERA. Extended and early departures follow the latest state, nothing is inferred. Remaining = due out minus checked out. The headline Departures total is checked out + pending ONLY: extended stays are a separate labelled category and are never part of the total — not on the dashboard, not in the list breakdown, not in the chart and not in the handover ticker." />
    <R t="In house" c="Reservations, rooms and guests are separate counts, taken from the CURRENT state. A room move is one reservation with many events and never counts twice. The room number is never the key, the confirmation is." />
    <R t="Available rooms" c="Available = inspected + clean ONLY. Dirty and pickup rooms are not ready: they are shown separately as Not ready and are never included in the Available total. When a list has been read, every headline count is derived from that list's rows — the same rows the list view shows — never from a dashboard aggregate read at a different time. If a count exists but no list was read, the Hub warns instead of showing an empty list." />
    <R t="Home screen: one source" c="The home Arrivals and Departures cards and sections read the same dataset as this OPERA panel. When an OPERA list has been read for the business date it wins everywhere on the home screen and is labelled 'from OPERA'; uploaded-report rows merged into that list keep their 'File only' / 'OPERA + file' row tags, and a list that exists only because of an uploaded report is labelled as the report. Only when no OPERA list exists does the home screen use the saved report rows, labelled 'from the Arrivals report' / 'from the Departures report'. The two datasets are never mixed on one card." />
    <R t="Business date" c="Dubai date. A date change resets the day lists. It never closes a shift and never double counts." />
    <R t="Data status on each card" c="Live = read within 45 minutes, same business date. Stale = older, or from a previous date. Partial = only some rows were read, shown with the rows read. Failed = the last feed attempt failed, the last good read is shown. Each card shows source, read time and business date." />
    <R t="Shift" c="Active, Idle (uncertain) or Closed. Closing shows the last known snapshot, not a confirmed end of shift. Who ran the shift is shown as Unattributed unless it is known." />
    <R t="Excluded" c="9xxx rooms are PM rooms and are excluded everywhere. Fee and VCC are not verifiable from OPERA and are not shown." />
  </section>;
}

// Row-flag breakdown. Only OPERA status hints count; absence is never read as "no". Contract rules apply.
export function rowBreakdown(lt: string): any {
  const l: any = lists[lt]; if (!l) return null;
  const rows = ((lt === 'arrivals' ? (l.baseRows || l.rows) : l.rows) || []).filter((x: any) => !isPM(x.room));
  const f = (fn: (x: any) => boolean) => rows.filter(fn).length;
  const cn = (x: any) => x.cancelled === true || x.noShow === true;
  const wi = (x: any) => x.walkInHint === true || (x.xf && x.xf.walkIn === true);
  if (lt === 'arrivals') return { total: rows.length, done: f((x) => !!x.ciBy), cn: f(cn), noShow: f((x) => x.noShow === true), cancelled: f((x) => x.cancelled === true), walk: f(wi), rem: f((x) => !x.ciBy && !cn(x)) };
  if (lt === 'departures') return { total: rows.length, done: f((x) => isDeparted(x)), ext: f((x) => x.extended === true), early: f((x) => x.earlyDep === true), rem: f((x) => !isDeparted(x) && x.extended !== true) };
  return null;
}
function BreakdownLine({ lt }: { lt: string }) {
  const b = rowBreakdown(lt); if (!b || !b.total) return null;
  const it: [string, number][] = lt === 'arrivals' ? [['Expected', b.done + b.rem], ['Checked in', b.done], ['Remaining', b.rem], ['Cancelled', b.cancelled], ['No-show', b.noShow], ['Walk-in', b.walk]] : [['Due out', b.done + b.rem], ['Checked out', b.done], ['Remaining', b.rem], ['Extended', b.ext], ['Early', b.early]];
  const core = lt === 'arrivals' ? 3 : 3;
  return <p className="d-sub d-bk">{it.filter((x, i) => i < core || x[1] > 0).map((x) => <span key={x[0]}><b>{x[1]}</b> {x[0]}</span>)}<small>From OPERA status hints on the rows. A flag that OPERA does not show is not counted or inferred.</small></p>;
}

// Details page for a headline number: total, room numbers, last update, source, refresh, change since last read.
function CardDetail({ k, go }: { k: string; go: (k: string) => void }) {
  const [, bump] = useState(0);
  useEffect(() => { const f = () => bump((n) => n + 1); window.addEventListener('hub-page', f); window.addEventListener(EVT, f); return () => { window.removeEventListener('hub-page', f); window.removeEventListener(EVT, f); }; }, []);
  const c = canonCounts(); const o: any = overviewStats() || {};
  const rooms = (rs: any[]) => [...new Set(rs.filter((x: any) => /\d/.test(String(x.room || ''))).map((x: any) => String(x.room || '').replace(/\D/g, '').padStart(4, '0').slice(-4)).filter((r) => /^\d{4}$/.test(r) && !isPM(r)))].sort();
  const L = (n: string) => ((lists[n] ? lists[n].rows : []) as any[]);
  const tr = trendAll(); const hist = (key: string) => { const a: any[] = tr[key] || []; return a.length >= 2 ? { d: a[a.length - 1].v - a[a.length - 2].v, from: a[a.length - 2].t, to: a[a.length - 1].t } : null; };
  let title = '', total: any = null, tag = '', rs: any[] = [], st: CardSt | undefined, at = 0, src = '', hk = '', lines: [string, any][] = [], noteRooms = '';
  if (k === 'arrivals') { title = 'Arrivals'; const b = rowBreakdown('arrivals'); total = c.arr; tag = 'still to come'; st = cardStatus('arrivals'); at = c.arrAt; src = c.arrFrom; hk = 'arrivals'; rs = rooms(L('arrivals').filter((x: any) => !x.cancelled && !x.noShow)); if (b) lines = [['Expected today', b.done + b.rem], ['Checked in', b.done], ['Remaining', b.rem], ['Cancelled', b.cancelled], ['No-show', b.noShow], ['Walk-in', b.walk]]; else if (c.arrTotal != null) lines = [['Expected today', c.arrTotal], ['Arrived', c.arrArrived]]; noteRooms = 'Remaining arrivals with a room'; }
  else if (k === 'departures') { title = 'Departures'; const b = rowBreakdown('departures'); total = c.dep; tag = 'pending'; st = cardStatus('departures'); at = c.depAt; src = c.depFrom; hk = 'departures'; rs = rooms(L('departures').filter((x: any) => !isDeparted(x) && !x.extended)); if (b) lines = [['Due out', b.done + b.rem], ['Checked out', b.done], ['Remaining', b.rem], ['Extended', b.ext], ['Early', b.early]]; else if (c.depTot != null) lines = [['Due out', c.depTot], ['Checked out', c.depOut]]; noteRooms = 'Rooms still to depart'; }
  else if (k === 'inhouse') { title = 'In house'; total = c.inh; tag = 'reservations'; st = cardStatus('inhouse'); at = c.inhAt; src = c.inhFrom; hk = 'inhouse'; rs = rooms(L('inhouse')); lines = [['Reservations', c.inh], ['Rooms occupied', c.inhRooms], ['Persons', o.persons]]; noteRooms = 'Occupied rooms from the in-house list'; }
  else if (k === 'vacant') { title = 'Available rooms'; total = o.vacTot; tag = 'available (inspected + clean only)'; at = o.dashAt || o.shAt || 0; src = o.shAt && o.shAt >= (o.dashAt || 0) ? 'OPERA read' : 'OPERA dashboard'; hk = 'rooms'; lines = [['Inspected', o.vacIns], ['Clean', o.vacCln], ['Not ready (dirty + pickup)', o.vacNotReady], ['Dirty', o.vacDty], ['Pickup', o.vacPick], ['Vacant incl. not ready', o.vacAll]]; }
  else { title = 'Room revenue'; total = o.rev; tag = 'AED'; at = o.dashAt || o.shAt || 0; src = o.shAt && o.shAt >= (o.dashAt || 0) ? 'OPERA read' : 'OPERA dashboard'; lines = [['Persons in house', o.persons]]; }
  const ch = hk ? hist(hk) : null; const hm = (t: number) => (t ? dubaiHM(t) : '-');
  const num = (v: any) => (typeof v === 'number' && isFinite(v) ? nf(v) : 'Not read yet');
  const tabs: [string, string][] = [['arrivals', 'Arrivals'], ['departures', 'Departures'], ['inhouse', 'In house'], ['vacant', 'Available'], ['revenue', 'Revenue']];
  return <section className="d-sec"><button className="d-back" onClick={() => go('now')}>‹ Now</button>
    <div className="d-tabs">{tabs.map(([kk, lab]) => <button key={kk} className={kk === k ? 'on' : ''} onClick={() => go('d:' + kk)}>{lab}</button>)}</div>
    <h1 className="d-h1">{title}</h1>
    <div className="d-card d-det"><div className="d-detn"><b>{num(total)}</b><span>{tag}</span></div>
      <p className="d-sub">Last update <b>{hm(at)}</b> Dubai time · Source <b>{src || 'none yet'}</b> <StatusPill st={st} /></p>
      <p className="d-sub">Business date {dubaiDay(at || Date.now())}</p>
      <p className="d-sub">{ch ? <>Change since the last read: <b>{ch.d > 0 ? '+' + ch.d : String(ch.d)}</b> ({hm(ch.from)} to {hm(ch.to)})</> : 'No earlier read to compare yet.'}</p>
      <div className="d-bk">{lines.filter((x) => x[1] !== undefined && x[1] !== null && !(x[1] === 0 && /Cancelled|No-show|Walk-in|Extended|Early/.test(x[0]))).map((x) => <span key={x[0]}><b>{x[1]}</b> {x[0]}</span>)}</div>
      <div className="st-btns"><button className="d-ko" onClick={() => { sfAsk('refresh'); }}>Refresh from OPERA</button><button className="d-ko" onClick={() => go('contract')}>How this is counted</button>{['arrivals', 'departures', 'inhouse'].includes(hk) ? <button className="d-ko" onClick={() => go(hk)}>Open the full {title.toLowerCase()} list</button> : null}</div>
    </div>
    {hk && hk !== 'rooms' ? <div className="d-card"><h3>{noteRooms || 'Rooms'} · {rs.length}</h3>{rs.length ? <div className="d-chips2">{rs.map((r) => <button key={r} className="d-rchip" onClick={() => go('room360:' + r)}>{r}</button>)}</div> : typeof total === 'number' && total > 0 ? <p className="op-warn">Warning: the headline count is {total} but the current read produced no room list behind it. The count and the list do not match yet — open the list in OPERA and send it before relying on this number.</p> : <p className="st-m">No rooms to list from the current read.</p>}<p className="st-m">Room numbers only. 9xxx PM rooms are excluded.</p></div> : null}
  </section>;
}

function ActionsRow({ go }: { go: (k: string) => void }) {
  const [enr, setEnr] = useState(false);
  // 2.7.0: ending the shift is a two-step confirm — the first tap only arms
  // the button for ~5s (or until another action in this row), the second ends.
  const [armEnd, setArmEnd] = useState(false);
  useEffect(() => { if (!armEnd) return; const t = setTimeout(() => setArmEnd(false), 5000); return () => clearTimeout(t); }, [armEnd]);
  const n = (() => { try { return enrollRoomsList().length; } catch (e) { return 0; } })();
  const endShift = () => { sfAsk('end'); ccEnd(deskDue().cases.length + deskDue().late.length, []); go('shiftE'); };
  return <div className="d-actwrap"><ShiftStateChip /><div className="d-actions">
    <button className="d-actb t-teal" onClick={() => { setArmEnd(false); sfAsk('start'); ccStart(); go('shiftS'); }}>START OF THE SHIFT</button>
    <button className={'d-actb t-navy' + (armEnd ? ' armed' : '')} aria-pressed={armEnd} onClick={() => { if (!armEnd) { setArmEnd(true); return; } setArmEnd(false); endShift(); }}>{armEnd ? 'END SHIFT? TAP AGAIN TO CONFIRM' : 'END OF THE SHIFT'}</button>
    <button className="d-actb t-gold" onClick={() => { setArmEnd(false); go('upsell'); }}>UPSELL SHEET</button>
    <button className="d-actb t-plum" aria-expanded={enr} onClick={() => { setArmEnd(false); setEnr(!enr); }}>ENROLL NOW{n ? ' (' + n + ')' : ''}</button>
    <button className="d-actb t-slate" onClick={() => { setArmEnd(false); window.dispatchEvent(new CustomEvent('hub-tab', { detail: 'Sheet' })); }}>PURPOSE OF STAY</button>
  </div>{enr ? <EnrollButton /> : null}</div>;
}
function EnrollButton() {
  const [, bump] = useState(0);
  useEffect(() => { const f = () => bump((n) => n + 1); window.addEventListener('hub-page', f); return () => window.removeEventListener('hub-page', f); }, []);
  const rooms = enrollRoomsList(); const st = erLoad();
  if (!rooms.length && !(st && (st.state === 'running' || st.state === 'requested'))) return null;
  // v6.2: the run goes to the OPERA feed bookmarklet (window.opener — the
  // OPERA tab that opened this Hub tab) and, for the old extension, to
  // this page itself. Demo mode never sends anything. If nothing answers
  // within 4s the state is honestly 'no-bridge' — never a fake 'done'.
  // No relay fallback: enroll-by-assistant is not approved.
  const tellFeed = (type: string) => {
    const msg = { source: 'front-desk-hub', type };
    try { window.postMessage(msg, location.origin); } catch (e) { }
    try { if (window.opener && window.opener !== window) window.opener.postMessage(msg, OPERA_ORIGIN); } catch (e) { }
  };
  const run = (rs: string[]) => {
    if (isDemo()) { erApply({ state: 'stopped', of: rs.length, reason: 'Demo mode: enrollment is off in demo, so the demo data stays as it is. Exit demo to enroll.' }); return; }
    erApply({ state: 'requested', of: rs.length });
    const msg = { source: 'front-desk-hub', type: 'hub-enroll-run', rooms: rs };
    try { window.postMessage(msg, location.origin); } catch (e) { }
    try { if (window.opener && window.opener !== window) window.opener.postMessage(msg, OPERA_ORIGIN); } catch (e) { }
    setTimeout(() => { const o = erLoad(); if (o && o.state === 'requested') erApply({ ...o, state: 'no-bridge' }); }, 4000);
  };
  const rec = st && st.rec ? st.rec : null;
  const recOn = rec && rec.state === 'recording';
  const recDone = rec && rec.state === 'recorded';
  return <div className="d-card"><h3>Enrollment</h3>
    {rooms.length ? <div style={{ fontSize: 34, fontWeight: 800, lineHeight: 1.1 }}>{rooms.length} room{rooms.length === 1 ? '' : 's'} need enrollment</div> : null}
    <p className="st-m">{rooms.length ? 'Rooms: ' + rooms.join(', ') + '. ' : ''}One tap enrolls these rooms through the OPERA feed: it replays one enrollment you recorded yourself, room by room. Counts only come back here. No guest names are used.</p>
    {recOn ? <p className="st-m"><b>Recording:</b> do one enrollment in OPERA now, then press Stop &amp; save.</p> : null}
    {recDone ? <p className="st-m">Recorded enrollment: {rec.steps || 0} steps. It is replayed as-is — record again if the OPERA screens change.</p> : null}
    {!recOn && !recDone ? <p className="st-m">No enrollment recorded yet. Record one first, then Do enrollment replays it for every room above.</p> : null}
    {st && st.state === 'running' ? <p className="st-m">Enrolling: {st.done || 0} of {st.of || rooms.length}{typeof st.enrolled === 'number' ? ' · ' + st.enrolled + ' enrolled' : ''}{st.failed ? ' · ' + st.failed + ' failed' : ''}{st.skipped ? ' · ' + st.skipped + ' skipped' : ''}</p> : null}
    {st && st.state === 'requested' ? <p className="st-m">Asking the OPERA feed…</p> : null}
    {st && st.state === 'no-bridge' ? <p className="op-warn">Neither the OPERA feed nor the extension answered. Keep one OPERA tab open with the Hub feed running (click the Hub Feed bookmark there), then try again.</p> : null}
    {st && st.state === 'finished' ? <p className="st-m"><b>{st.enrolled || 0} enrolled</b>{st.failed ? ', ' + st.failed + ' failed' : ''}{st.skipped ? ', ' + st.skipped + ' skipped' : ''}.</p> : null}
    {st && st.state === 'stopped' ? <p className="op-warn">{st.reason || 'Stopped.'}</p> : null}
    {rooms.length ? <div className="st-btns"><button onClick={() => run(rooms)} disabled={!!st && (st.state === 'running' || st.state === 'requested') || !!recOn}>Do enrollment</button></div> : null}
    <div className="st-btns">
      {recOn ? <button className="d-ko" onClick={() => tellFeed('hub-enroll-rec-off')}>Stop &amp; save recording</button> : <button className="d-ko" onClick={() => tellFeed('hub-enroll-rec-on')} disabled={!!st && st.state === 'running'}>Record one enrollment</button>}
      {recDone ? <button className="d-ko" onClick={() => tellFeed('hub-enroll-rec-clear')}>Clear recording</button> : null}
    </div>
  </div>;
}
function FeedCard({ kind }: { kind: string }) {
  const [, bump] = useState(0);
  useEffect(() => { const f = () => bump((n) => n + 1); window.addEventListener('hub-page', f); return () => window.removeEventListener('hub-page', f); }, []);
  const st = sfLoad(); const mine = st && (!st.kind || st.kind === kind || st.state === 'finished' || st.state === 'stopped');
  const shAt = shOv() ? shOv().at : 0;
  const relayDone = mine && st.state === 'sent-relay' && shAt > st.at;
  const noReply = !!(mine && st.state === 'sent-relay' && !relayDone && Date.now() - (st.at || 0) > 240000);
  useEffect(() => {
    if (!mine || !st || st.state !== 'sent-relay' || relayDone) return;
    let n = 0;
    const t = setInterval(() => { askPoll().then(() => bump((x) => x + 1)); if (++n >= 30) clearInterval(t); }, 20000);
    return () => clearInterval(t);
  }, [mine, st && st.state, st && st.at, relayDone]);
  const running = !!(mine && st && st.state !== 'finished' && st.state !== 'stopped' && st.state !== 'no-bridge' && st.state !== 'bridge' && !relayDone);
  useEffect(() => { if (!running) return; const t = setInterval(() => bump((x) => x + 1), 1000); return () => clearInterval(t); }, [running]);
  const bar = ((): any => {
    if (relayDone) return { pct: 100, txt: 'Done - cards updated' };
    if (!mine || !st) return null;
    const el = (Date.now() - st.at) / 1000;
    if (st.state === 'requested' || st.state === 'starting') return { ind: true, txt: 'Asking the extension…' };
    if (st.state === 'running') return { pct: st.of ? Math.max(8, Math.min(95, Math.round(100 * (st.step || 0) / st.of))) : 50, txt: 'Reading OPERA: ' + (st.name || '') + (st.step ? ' (' + st.step + ' of ' + st.of + ')' : '') };
    if (st.state === 'sent-relay') { if (noReply) return { pct: 100, amber: true, txt: 'No reply yet — waited ' + Math.max(1, Math.round(el / 60)) + ' min' }; if (el < 15) return { pct: 8 + el, txt: 'Sent to the assistant' }; if (el < 120) return { pct: 22 + (el - 15) * 0.55, txt: 'Assistant is reading OPERA' }; return { pct: Math.min(93, 80 + (el - 120) * 0.1), txt: 'Building the summary' }; }
    return null;
  })();
  return <div className="d-card"><h3>Feed the Hub from OPERA</h3>
    {bar ? <div><div className="pbar"><i className={bar.ind ? 'indet' : ''} style={bar.ind ? undefined : { width: bar.pct + '%', ...(bar.amber ? { background: '#f0a23b' } : {}) }}></i></div><div className="pbar-t">{bar.txt}</div></div> : null}
    {mine && st.state === 'finished' ? <p className="st-m">Updated {new Date(st.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' })}{st.done && st.done.length ? ' · ' + st.done.join(', ') : ''}. Cards that got nothing keep their "no data yet" state.</p> : null}
    {mine && st.state === 'stopped' ? <p className="op-warn">{st.reason || 'Stopped.'}</p> : null}
    {mine && st.state === 'no-bridge' ? <p className="op-warn">{st.msg ? st.msg + ' (No extension on this device either.)' : 'The extension did not answer. Update it from the zip on the Hub home (chrome://extensions, reload), and keep one OPERA tab open and logged in.'}</p> : null}
    {mine && st.state === 'sent-relay' && !relayDone && !noReply ? <p className="st-m">Fetching from OPERA in the cloud - about 2-3 minutes. Works anywhere; nothing needs to run at work. This card updates when it lands.</p> : null}
    {noReply ? <p className="op-warn">No reply yet — the assistant may be offline. The bookmarklet feed still works on its own. (Waited {Math.max(1, Math.round((Date.now() - st.at) / 60000))} min so far.)</p> : null}
    {relayDone ? <p className="st-m"><b>OPERA read at {new Date(shAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' })}</b> - cards updated. The full reply is in Ask assistant.</p> : null}
    {!mine || st.state === 'finished' || st.state === 'stopped' || st.state === 'no-bridge' || st.state === 'bridge' || relayDone || noReply ? <div className="st-btns"><button className="d-ko" onClick={() => sfAsk(kind === 'start' ? 'start' : 'end')}>Feed the Hub from OPERA</button></div> : null}
    <p className="st-m">On a work computer with the extension: reads in about 30 seconds (one OPERA tab open and logged in, no dialogs). Otherwise it fetches through the cloud in about 2-3 minutes.</p>
  </div>;
}
function ShiftView({ go, kind }: { go: (k: string) => void; kind: string }) {
  const [, bump] = useState(0); const [notes, setNotes] = useState(shiftNotes()); const [msg, setMsg] = useState(''); const [copied, setCopied] = useState(false);
  useEffect(() => { const f = () => bump((n) => n + 1); window.addEventListener('hub-page', f); const t = setInterval(f, 20000); return () => { window.removeEventListener('hub-page', f); clearInterval(t); }; }, []);
  const text = shiftText(kind, notes); const lastReply = [...askLoad().m].reverse().find((x: any) => x.from === 'a');
  const saveN = (t: string) => { setNotes(t); try { localStorage.setItem(SNK, JSON.stringify({ day: dubaiDay(Date.now()), t: t.slice(0, 1000) })); daySnapPut(dubaiDay(Date.now()), { notes: t.slice(0, 1000) }); } catch (e) { } };
  const [askBusy, setAskBusy] = useState(false);
  const ask = async () => { if (askBusy) return; setAskBusy(true); const e = await askPost('SHIFT ' + (kind === 'start' ? 'START' : 'END') + ' REQUEST: please send the OPERA values the Hub does not have (check-in review (#review: my check-ins today, rooms with registration form not filled, passport/nationality not updated, VCC not charged, Agoda fee missing), room status totals, occupancy, VIP in house, departures, queue and average wait, room revenue). Counts and room numbers only.'); setMsg(e || 'Request sent. The reply shows below when it arrives.'); setAskBusy(false); };
  const copy = async () => { try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch (e) { setMsg('Copy failed. Select the text and copy it.'); } };
  return <section className="d-sec"><button className="d-back" onClick={() => go('now')}>‹ Now</button>
    <h1 className="d-h1">{kind === 'start' ? 'Start of the shift' : 'End of the shift'}</h1>
    <p className="d-sub">Built from what the Hub has read. Counts and room numbers only, no guest names.</p>
    <FeedCard kind={kind} />
    <EnrollButton />
    {!shiftData().has ? <p className="op-warn">No OPERA data yet. Send Arrivals, Departures, In House or the dashboard from the extension first.</p> : null}
    <div className="d-card"><pre style={{ whiteSpace: 'pre-wrap', margin: 0, fontFamily: 'inherit', color: '#13203a', direction: kind === 'start' ? 'rtl' : 'ltr', textAlign: kind === 'start' ? 'right' : 'left' }}>{text}</pre>
      <div className="st-btns"><button onClick={copy}>{copied ? 'Copied' : 'Copy'}</button><button disabled={askBusy} onClick={ask}>{askBusy ? 'Sending…' : 'Get missing OPERA values from the assistant'}</button></div>{msg ? <p className="st-m">{msg}</p> : null}</div>
    {kind === 'end' ? <div className="d-card"><button className="d-ko" style={{ width: '100%', justifyContent: 'center' }} onClick={() => go('upsell')}>Open the upsell sheet ({upToday().length} today)</button></div> : null}
    {kind === 'end' ? <CheckinReview /> : null}
    {kind === 'end' ? <div className="d-card"><h3>Handover notes</h3><p className="st-m">No guest names. Added to the handover above. Kept on this device for today.</p><textarea className="op-in" rows={3} maxLength={1000} style={{ width: '100%' }} value={notes} onChange={(e) => saveN(e.target.value)} placeholder="Notes for the next shift (room numbers only)" /></div> : null}
    {lastReply ? <div className="d-card"><h3>Latest reply from the assistant</h3><p className="st-m" style={{ whiteSpace: 'pre-wrap' }}>{lastReply.t}</p></div> : null}
  </section>;
}
function TodoView({ go }: { go: (k: string) => void }) {
  const [, bump] = useState(0); const done = tdDone(); const gs = todoGroups();
  const tick = (k: string) => { const s = tdDone(); if (s.has(k)) s.delete(k); else s.add(k); tdSave(s); bump((n) => n + 1); };
  return <section className="d-sec"><button className="d-back" onClick={() => go('now')}>‹ Now</button>
    <h1 className="d-h1">To do</h1><p className="d-sub">Built from what the Hub has read. Room numbers only. Ticks stay on this device and reset tomorrow.</p>
    <div className="d-card"><button className="d-ko" style={{ width: '100%', justifyContent: 'center' }} onClick={() => go('upsell')}>Upsell sheet ({upToday().length} today)</button></div>
    <div className="d-card"><button className="d-ko" style={{ width: '100%', justifyContent: 'center' }} onClick={() => go('extensions')}>Extensions today ({extensionMatches().length})</button></div>
    <div className="d-card"><button className="d-ko" style={{ width: '100%', justifyContent: 'center' }} onClick={() => go('wakeup')}>Wake-up calls ({wakeupCount()}){wakeupDue().length ? ' · ' + wakeupDue().length + ' due now' : ''}</button></div>
    <EnrollButton />
    {ENROLL_ON && (() => { const et = enrollTimes(); return <div className="d-card"><h3>Done today: {et.length} enrollment{et.length === 1 ? '' : 's'}</h3><p className="st-m">{et.length ? et.join(', ') + '. ' : ''}Counted when you press Enroll and save in OPERA (or when a replayed enrollment lands). Times only, no names.</p></div>; })()}
    {!gs.length ? <p className="st-m">Nothing yet. Send In House, Arrivals, Departures or the work chats from the extension and tasks appear here.</p> : gs.map((x) => { const n = x.items.filter((i) => !done.has(i.key)).length; return <div key={x.id} className="d-card"><h3>{x.title} · {x.info ? x.items.length : n}</h3><p className="st-m">{x.hint}</p>{x.items.map((i) => <label key={i.key} className="d-todo"><input type="checkbox" checked={done.has(i.key)} onChange={() => tick(i.key)} /><b>{i.room ? 'Room ' + i.room : 'No room'}</b>{i.note ? <small>{i.note}</small> : null}</label>)}</div>; })}
  </section>;
}


// ---- Extensions finder (HotelOps gap programme, Batch 1) ----
// Cross today's departures with today's arrivals: guests leaving today who
// hold a new booking. Matching follows the scored ladder of the colleague
// tool's arr-dep-xref, assigned greedily one-to-one (best score first, each
// departure and each arrival used at most once):
//   100 same full name + same room -> Sure
//    85 same full name, arrival has no room yet -> Sure
//    80 same full name, different room -> Sure, unless another guest
//       shares that name (ambiguous) -> Check
//    60 partial name match + same room -> Check
//    40 partial name match only -> Check
// "Partial" = one name's token set is a subset of the other's. All matching
// is computed on this device from the on-device lists; names never leave
// the device, and the checked-tick store keys by room + confirmation only.
const EXTK = 'hub.ext.done.v1';
function extDone(): Set<string> { try { const o = JSON.parse(localStorage.getItem(EXTK) || 'null'); if (o && o.day === todayKey() && Array.isArray(o.k)) return new Set(o.k.slice(0, 300).map(String)); } catch (e) {} return new Set(); }
function extSave(s: Set<string>) { try { localStorage.setItem(EXTK, JSON.stringify({ day: todayKey(), k: Array.from(s).slice(-300) })); } catch (e) {} }
const fullName = (v: any) => String(v || '').toLowerCase().replace(/[^a-z\u00c0-\u024f\u0600-\u06ff0-9]+/g, ' ').split(' ').filter((w) => w.length > 1 && !/^(mr|mrs|ms|miss|dr)$/.test(w)).join(' ');
const nameToksOf = (v: any) => new Set(fullName(v).split(' ').filter(Boolean));
const toksSubset = (p: Set<string>, q: Set<string>) => p.size > 0 && [...p].every((w) => q.has(w));
export type ExtMatch = { key: string; score: number; level: 'Sure' | 'Check'; reason: string; name: string; oldRoom: string; oldConf: string; newRoom: string; newConf: string; dep: string; nights: any; done: boolean };
export function extensionMatches(): ExtMatch[] {
  const today = dubaiDay(Date.now());
  const DL: any = lists.departures, AL: any = lists.arrivals;
  if (!DL || !AL || dubaiDay(DL.at || 0) !== today || dubaiDay(AL.at || 0) !== today) return [];
  const wrap = (r: any) => ({ r, n: fullName(r && r.name), t: nameToksOf(r && r.name) });
  const deps = (DL.rows || []).filter((r: any) => r && !r.cancelled && !r.noShow && !r.extended && !isPM(r.room)).map(wrap);
  const arrs = (AL.rows || []).filter((r: any) => r && !r.cancelled && !r.noShow && !isPM(r.room)).map(wrap);
  // A full name carried by more rows than the pair itself is shared by
  // several guests, so a moved-room match on it is ambiguous.
  const nameCount = new Map<string, number>();
  [...deps, ...arrs].forEach((w) => { if (w.n) nameCount.set(w.n, (nameCount.get(w.n) || 0) + 1); });
  type Cand = { d: any; a: any; score: number; level: 'Sure' | 'Check'; reason: string };
  const cands: Cand[] = [];
  deps.forEach((dw) => { arrs.forEach((aw) => {
    const d = dw.r, a = aw.r;
    const dc = digits(d.conf), ac = digits(a.conf);
    if (dc && ac && dc === ac) return; // the same reservation, not a rebooking
    const sameName = !!dw.n && dw.n === aw.n;
    const partName = !sameName && dw.n !== '' && aw.n !== '' && (toksSubset(dw.t, aw.t) || toksSubset(aw.t, dw.t));
    const sameRoom = !!d.room && !!a.room && rn0(d.room) === rn0(a.room);
    let score = 0, level: 'Sure' | 'Check' = 'Check', reason = '';
    if (sameName && sameRoom) { score = 100; level = 'Sure'; reason = 'Same name, same room'; }
    else if (sameName && !a.room) { score = 85; level = 'Sure'; reason = 'Same name, no room assigned yet'; }
    else if (sameName) { score = 80; level = 'Sure'; reason = 'Same name, moved rooms'; if ((nameCount.get(dw.n) || 0) > 2) { level = 'Check'; reason = 'Same name, moved rooms — the name is shared, check'; } }
    else if (partName && sameRoom) { score = 60; reason = 'Part name match, same room'; }
    else if (partName) { score = 40; reason = 'Part name match'; }
    if (score) cands.push({ d, a, score, level, reason });
  }); });
  // Greedy one-to-one assignment: best scores first, each side used once.
  cands.sort((x, y) => y.score - x.score);
  const usedD = new Set<any>(), usedA = new Set<any>(); const done = extDone(); const out: ExtMatch[] = [];
  cands.forEach((c) => { if (usedD.has(c.d) || usedA.has(c.a)) return; usedD.add(c.d); usedA.add(c.a);
    const key = rn0(c.a.room) + '|' + digits(c.a.conf);
    out.push({ key, score: c.score, level: c.level, reason: c.reason, name: c.a.name || c.d.name || '', oldRoom: String(c.d.room || ''), oldConf: digits(c.d.conf), newRoom: String(c.a.room || ''), newConf: digits(c.a.conf), dep: c.a.departure || '', nights: c.a.nights, done: done.has(key) });
  });
  return out.sort((x, y) => y.score - x.score || String(x.newRoom).localeCompare(String(y.newRoom)));
}
export function ExtensionsCard() {
  useAlertBump();
  const ms = extensionMatches();
  if (!ms.length) return null;
  const open = ms.filter((m) => !m.done).length;
  return <div className="d-card al-card"><h3>Extensions today <span className="al-n">{ms.length}</span></h3><p className="st-m">Guests leaving today who hold a new booking, matched on this device from today's lists. Nothing leaves the device.</p>
    {ms.slice(0, 4).map((m) => <div key={m.key} className="d-act al-row" role="button" tabIndex={0} onClick={() => openView('extensions')} onKeyDown={(e) => { if (e.key === 'Enter') openView('extensions'); }}>
      <i className={'d-dot ' + (m.level === 'Sure' ? 'b' : 'y')} /><span className="d-t"><b>{m.name || 'Guest'} · {m.oldRoom ? 'out of ' + m.oldRoom : 'leaving today'}{m.newRoom ? ' → room ' + m.newRoom : ''}</b><small>{m.level} · {m.reason}{m.done ? ' · checked' : ''}</small></span>
    </div>)}
    <button className="d-link" onClick={() => openView('extensions')}>{open ? 'Open extensions (' + open + ' to check) ›' : 'Open extensions ›'}</button>
  </div>;
}
function ExtensionsView({ go }: { go: (k: string) => void }) {
  const [, bump] = useState(0); const ms = extensionMatches();
  const tick = (key: string) => { const s = extDone(); if (s.has(key)) s.delete(key); else s.add(key); extSave(s); bump((n) => n + 1); };
  return <section className="d-sec"><button className="d-back" onClick={() => go('now')}>‹ Now</button>
    <h1 className="d-h1">Extensions today · {ms.length}</h1>
    <p className="d-sub">Guests leaving today who booked again, matched from today's Departures and Arrivals lists on this device. Sure = the name lines up (same room, or the new booking has no room yet); Check = only part matches — look in OPERA. Tick each one once you have checked it; ticks stay on this device and reset tomorrow.</p>
    {!ms.length ? <p className="st-m">No extensions found in today's lists. Send today's Departures and Arrivals lists from OPERA and matches appear here.</p> : ms.map((m) => <div key={m.key} className="d-card" style={m.done ? { opacity: 0.62 } : undefined}>
      <h3>{m.name || 'Guest'} <span className="d-badge">{m.level}</span></h3>
      <p className="st-m">{m.reason} · match score {m.score}</p>
      <div className="d-kv"><span>Leaving</span><b>Room {m.oldRoom || '-'}{m.oldConf ? ' · conf ' + m.oldConf : ''}</b></div>
      <div className="d-kv"><span>New booking</span><b>{m.newRoom ? 'Room ' + m.newRoom : 'No room yet'}{m.newConf ? ' · conf ' + m.newConf : ''}{m.dep ? ' · departs ' + m.dep : ''}{m.nights ? ' · ' + m.nights + ' night' + (String(m.nights) === '1' ? '' : 's') : ''}</b></div>
      <label className="d-todo"><input type="checkbox" checked={m.done} onChange={() => tick(m.key)} /><b>Mark as checked</b></label>
    </div>)}
  </section>;
}

// ---- Wake-up calls (HotelOps gap programme, Batch 1) ----
// Today's wake-up calls, kept on this device only; yesterday's never carry
// over. A due call surfaces in the Shift agent and as a banner here, and
// re-nags every 5 minutes until it is marked Called. Alerts fire while
// the Hub tab is open — the page copy says so, plainly.
const WAKK = 'hub.wakeup.v1';
export type WCall = { id: string; room: string; time: string; note: string; called: boolean; nag: number };
function wakLoad(): WCall[] { try { const o = JSON.parse(localStorage.getItem(WAKK) || 'null'); if (o && o.day === todayKey() && Array.isArray(o.calls)) return o.calls.filter((c: any) => c && /^\d{2}:\d{2}$/.test(String(c.time || ''))).slice(0, 60).map((c: any) => ({ id: String(c.id || ''), room: String(c.room || '').slice(0, 8), time: String(c.time), note: String(c.note || '').slice(0, 120), called: !!c.called, nag: Number(c.nag) || 0 })); } catch (e) {} return []; }
function wakSave(calls: WCall[]) { try { localStorage.setItem(WAKK, JSON.stringify({ day: todayKey(), calls: calls.slice(0, 60) })); } catch (e) {} }
const minsOf = (t: string) => { const m = /^(\d{2}):(\d{2})$/.exec(t); return m ? (+m[1]) * 60 + (+m[2]) : -1; };
const nowMinsDubai = () => { const p = dubaiHM(Date.now()).split(':'); return (+p[0]) * 60 + (+p[1]); };
export function wakeupDue(): WCall[] { const n = nowMinsDubai(); return wakLoad().filter((c) => !c.called && minsOf(c.time) >= 0 && minsOf(c.time) <= n); }
export function wakeupCount(): number { return wakLoad().length; }
function WakeupView({ go }: { go: (k: string) => void }) {
  const [, bump] = useState(0);
  const [room, setRoom] = useState(''); const [time, setTime] = useState(''); const [note, setNote] = useState('');
  const calls = wakLoad().slice().sort((a, b) => a.time.localeCompare(b.time));
  const due = wakeupDue();
  // Re-nag: while a call is due, refresh its nag stamp every 5 minutes and
  // re-render, so the Shift agent alert and this banner surface again
  // until Called is tapped.
  useEffect(() => { const t = setInterval(() => { const cs = wakLoad(); let changed = false; cs.forEach((c) => { if (!c.called && minsOf(c.time) >= 0 && minsOf(c.time) <= nowMinsDubai() && Date.now() - (c.nag || 0) >= 5 * 60000) { c.nag = Date.now(); changed = true; } }); if (changed) { wakSave(cs); window.dispatchEvent(new Event('hub-page')); } bump((n) => n + 1); }, 30000); return () => clearInterval(t); }, []);
  const add = () => { const r = room.replace(/\D/g, '').slice(0, 5); if (!r || !/^\d{2}:\d{2}$/.test(time)) return; const cs = wakLoad(); cs.push({ id: 'w' + Date.now().toString(36) + Math.floor(Math.random() * 999), room: r, time, note: note.trim().slice(0, 120), called: false, nag: 0 }); wakSave(cs); setRoom(''); setNote(''); bump((n) => n + 1); window.dispatchEvent(new Event('hub-page')); };
  const markCalled = (id: string) => { const cs = wakLoad(); const c = cs.find((x) => x.id === id); if (c) { c.called = true; wakSave(cs); } bump((n) => n + 1); window.dispatchEvent(new Event('hub-page')); };
  const del = (id: string) => { wakSave(wakLoad().filter((x) => x.id !== id)); bump((n) => n + 1); };
  const stateOf = (c: WCall) => c.called ? 'Called' : minsOf(c.time) <= nowMinsDubai() ? 'Due now' : 'Upcoming';
  return <section className="d-sec"><button className="d-back" onClick={() => go('now')}>‹ Now</button>
    <h1 className="d-h1">Wake-up calls · {calls.length}</h1>
    <p className="d-sub">Today's wake-up calls, kept on this device only — yesterday's do not carry over. When a call is due it appears here and in the Shift agent, and repeats every 5 minutes until you tap Called. Alerts ring while this Hub tab is open.</p>
    {due.length ? <p className="op-warn" role="alert">Wake-up call due: {due.map((c) => 'Room ' + c.room + ' at ' + c.time).join(', ')}. Ring the room, then tap Called.</p> : null}
    <div className="d-card"><h3>Add a call</h3>
      <div className="d-filters">
        <input className="d-room-in" inputMode="numeric" pattern="[0-9]*" placeholder="Room" aria-label="Room" value={room} onChange={(e) => setRoom(e.target.value.replace(/\D/g, '').slice(0, 5))} />
        <input className="d-room-in" type="time" aria-label="Wake-up time" value={time} onChange={(e) => setTime(e.target.value)} />
        <input className="d-room-in" placeholder="Note (optional)" aria-label="Note" value={note} onChange={(e) => setNote(e.target.value.slice(0, 120))} />
        <button className="d-ko" onClick={add} disabled={!room || !time}>Add call</button>
      </div>
    </div>
    {!calls.length ? <p className="st-m">No wake-up calls logged for today.</p> : calls.map((c) => <div key={c.id} className="d-card" style={c.called ? { opacity: 0.62 } : undefined}>
      <div className="d-fh"><b>{c.time} · Room {c.room}</b><span className="d-badge">{stateOf(c)}</span></div>
      {c.note ? <p className="st-m">{c.note}</p> : null}
      <div className="st-btns">{!c.called ? <button className="pri" onClick={() => markCalled(c.id)}>Called</button> : null}<button className="op-x" onClick={() => del(c.id)}>Remove</button></div>
    </div>)}
  </section>;
}

// ---- Phone/desktop sync of list facts (no names). Rows carry room, numbers and flags only.
export function listsForSync() {
  const out: any = {};
  ['arrivals', 'departures', 'inhouse'].forEach((lt) => {
    const L = lists[lt]; if (!L || L.remote) return; const rows: any[] = (L.baseRows || L.rows || []).filter((r: any) => !isPM(r.room));
    out[lt] = { at: L.at || 0, total: L.rawTotal || L.total || rows.length, rows: rows.slice(0, 700).map((r: any) => { const f = flagsOf(r); const sp = [f.early ? 'early check-in' : '', f.late ? 'late check-out' : '', f.noShow ? 'no-show' : '', r.specials || r.specialRequests ? 'special request' : ''].filter(Boolean).join('; '); return { c: String(r.conf || '').replace(/\D/g, '').slice(0, 20), r: sstr(r.room, 8), rs: sstr(r.roomStatus, 20), b: sstr(r.balance, 20), bn: typeof r.balanceNum === 'number' ? r.balanceNum : undefined, rt: sstr(r.rate, 20), e: sstr(r.etd, 8), a: Number(r.adults) || 0, h: Number(r.children) || 0, n: typeof r.nights === 'number' || typeof r.nights === 'string' ? sstr(r.nights, 4) : '', et: (() => { const t = emailType(r); return t === 'real' ? 'r' : t === 'relay' ? 'x' : t === 'none' ? 'n' : ''; })(), m: /^(id|accor customer id( card)?)$/i.test(String(r.membership || '').trim()) ? 2 : String(r.membership || '').trim() ? 1 : 0, v: f.vip ? sstr(r.vip, 12) || 'VIP' : '', sp, bp: f.burn ? 1 : 0, ci: r.checkedIn === true || r.ciBy ? 1 : 0, st: sstr(r.status, 30), ar: sstr(r.arrival, 20), dp: sstr(r.departure, 20), rtp: sstr(r.roomType, 12), ol: r.overLimit === true ? 1 : 0 }; }) };
  });
  return out;
}
export function chatForSync() { const c = chatData.cur; if (!c || c.remote || !Array.isArray(c.requests)) return null; return { title: sstr(c.title, 80), readAt: sstr(c.readAt, 40), at: c.at || 0, requests: c.requests.slice(0, 200).map((r: any) => ({ room: sstr(r && r.room, 8), type: sstr(r && r.type, 24), time: sstr(r && r.time, 10), date: sstr(r && r.date, 24), chat: sstr(r && r.chat, 60) })), tagCounts: c.tagCounts || {} }; }
export const dashForSync = () => { const d = loadDash(); return d && !d.remote ? d : null; };
export function mergeListFacts(lv: any, chat: any, dash: any, en: any): number {
  let n = 0;
  try {
    if (lv && typeof lv === 'object') ['arrivals', 'departures', 'inhouse'].forEach((lt) => {
      const R = lv[lt]; if (!R || !Array.isArray(R.rows) || !R.rows.length) return; const ra = Number(R.at) || 0; const loc = lists[lt];
      if (loc && (loc.remote ? (loc.rat || 0) >= ra : (loc.at || 0) >= ra)) return;
      const rows = R.rows.slice(0, 700).filter((x: any) => x && typeof x === 'object' && !isPM(x.r)).map((x: any) => ({ conf: sstr(x.c, 20), key: '', rateIcon: false, name: '', room: sstr(x.r, 8), roomStatus: sstr(x.rs, 20), adults: Number(x.a) || 0, children: Number(x.h) || 0, balance: sstr(x.b, 20), balanceNum: typeof x.bn === 'number' ? x.bn : undefined, rate: sstr(x.rt, 20), etd: sstr(x.e, 8), nights: x.n === '' || x.n == null ? undefined : sstr(x.n, 4), emailType: x.et === 'r' ? 'real' : x.et === 'x' ? 'relay' : x.et === 'n' ? 'none' : undefined, membership: x.m === 2 ? 'ID' : x.m ? 'member' : '', vip: sstr(x.v, 12), specials: sstr(x.sp, 80), burnPoints: x.bp ? true : undefined, checkedIn: x.ci ? true : undefined, status: sstr(x.st, 30), arrival: sstr(x.ar, 20), departure: sstr(x.dp, 20), roomType: sstr(x.rtp, 12), overLimit: x.ol ? true : undefined, company: '', source: '' }));
      if (!rows.length) return; const total = Number(R.total) || rows.length;
      pendingLists.push({ refresh: true, rates: null, listType: lt, todayGuess: '', rows, rowsRead: rows.length, totalResults: total, read: { n: rows.length, m: total, complete: rows.length >= total } });
      window.dispatchEvent(new Event('hub-reslist-refresh'));
      if (lists[lt]) { lists[lt].remote = true; lists[lt].rat = ra; lists[lt].at = ra; } n++;
    });
    if (chat && typeof chat === 'object' && Array.isArray(chat.requests) && (!chatData.cur || chatData.cur.remote)) {
      const reqs = chat.requests.slice(0, 200).filter((r: any) => r && typeof r === 'object').map((r: any) => ({ room: sstr(r.room, 8).replace(/^0+(?=\d)/, ''), type: sstr(r.type, 24).toLowerCase().replace(/[^a-z_]/g, '') || 'note', time: sstr(r.time, 10), date: sstr(r.date, 24), chat: sstr(r.chat, 60) })).filter((r: any) => !isPM(r.room));
      const sig = JSON.stringify(reqs);
      if (!chatData.cur || chatData.cur.sig !== sig) { chatData.cur = { checkoutRooms: [], title: sstr(chat.title, 120), readAt: sstr(chat.readAt, 40), total: 0, messages: [], requests: reqs, tagCounts: {}, privacy: 'synced from your other device: requests only, no message text', ext: '', at: Number(chat.at) || Date.now(), remote: true, sig }; n++; window.dispatchEvent(new Event('hub-page')); }
    }
    if (dash && typeof dash === 'object' && typeof dash.projections === 'object') { const cur = loadDash(); if (!cur || (Number(dash.receivedAt) || 0) > (Number(cur.receivedAt) || 0)) { dash.remote = true; try { localStorage.setItem(KEY, JSON.stringify(dash)); } catch (e) {} daySnapPut(typeof dash.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dash.day) ? dash.day : dubaiDay(Date.now()), { dash }); window.dispatchEvent(new Event(EVT)); n++; } }
    if (Array.isArray(en) && en.length) { const b = enrollTimes().join(','); addEnrolls(en.slice(0, 300).map((x: any) => sstr(x, 5))); if (enrollTimes().join(',') !== b) { n++; window.dispatchEvent(new Event('hub-page')); } }
  } catch (e) {}
  return n;
}
export const enrollForSync = () => enrollTimes();

// Arrivals who are already checked in leave the Arrivals list and show in In house.
// Signals: the reservation status text from the extension (Checked in / In house), or the same confirmation number being on the In house list.
const CI_RE = /checked[\s_-]*in|in[\s_-]*house/i;
export const isDeparted = (r: any) => r && (r.departed === true || /checked[\s_-]*out|departed/i.test(String(r.status || '')));
const mkey = (r: any) => digits(r.conf) || (r.room ? 'room:' + r.room : '');
function reconcile() {
  const A = lists.arrivals; let H = lists.inhouse;
  if (H && H.baseRows) { H.rows = H.baseRows; H.movedNote = ''; }
  if (!A || !A.baseRows) return;
  const hc = new Set<string>(), hr = new Set<string>(), hrn = new Map<string, string[]>(); const nm = (v: any) => String(v || '').toLowerCase().replace(/[^a-z\u0600-\u06ff ]/g, ' ').split(/\s+/).filter((w) => w.length > 1); const rn = (v: any) => String(v || '').replace(/^0+(?=\d)/, ''); (H && H.baseRows ? H.baseRows : []).forEach((r: any) => { if (digits(r.conf)) hc.add(digits(r.conf)); else if (r.room) hr.add(rn(r.room)); if (r.room) { const k = rn(r.room); hrn.set(k, (hrn.get(k) || []).concat(nm(r.name || r.nameRaw))); } });
  const hPartial = !H || (H.rawTotal && H.baseRows && H.rawTotal > H.baseRows.length);
  const cnt: any = { ext: 0, inhouse: 0, reservation: 0, manual: 0, unknown: 0 };
  const pend: any[] = [], done: any[] = [];
  A.baseRows.forEach((r: any) => {
    const m = guestManual.get(mkey(r)); let by = '';
    if (m !== undefined) by = m ? 'manual' : 'manual-not';
    else if (r.checkedIn === true || CI_RE.test(r.status || '')) by = 'ext';
    else if (CI_RE.test(r.resStatus || '')) by = 'reservation';
    else if ((digits(r.conf) && hc.has(digits(r.conf))) || (r.room && hr.has(rn(r.room))) || (r.room && hrn.has(rn(r.room)) && (() => { const a = nm(r.name || r.nameRaw), b = hrn.get(rn(r.room)) || []; return !a.length || !b.length || a.some((w) => b.includes(w)); })())) by = 'inhouse';
    r.ciBy = by === 'manual-not' ? '' : by;
    if (r.ciBy) { cnt[r.ciBy]++; done.push(r); }
    else { pend.push(r); const known = by === 'manual-not' || r.status || r.statusSource || r.checkedIn === false || r.resStatus; if (!known && hPartial) { cnt.unknown++; r.ciUnknown = true; } else r.ciUnknown = false; }
  });
  A.rows = pend; A.ciRows = done; A.sig = { ...cnt, still: pend.filter((r: any) => !(r.cancelled === true || r.noShow === true)).length, ci: done.length };
  A.total = A.rawTotal ? Math.max(A.rawTotal - done.length, pend.length) : A.rawTotal;
  A.movedNote = '';
  if (!done.length) return;
  if (!H) { H = lists.inhouse = { rows: [], baseRows: [], rawTotal: 0, total: 0, rates: null, at: Date.now(), fromArr: true }; }
  const have = new Set<string>(); (H.baseRows || []).forEach((r: any) => { if (digits(r.conf)) have.add(digits(r.conf)); });
  const add = done.filter((r: any) => !(digits(r.conf) && have.has(digits(r.conf))) && !(r.room && hr.has(rn(r.room))) && !(r.room && hrn.has(rn(r.room))) && !(r.ciBy === 'inhouse')).map((r: any) => ({ ...r, fromArrivals: true }));
  H.rows = (H.baseRows || []).concat(add);
  H.movedNote = add.length ? add.length + ' checked-in guest' + (add.length === 1 ? '' : 's') + ' added from Arrivals (marked "Checked in from Arrivals").' : '';
}
export function inhouseKeys() { const H = lists.inhouse; const conf = new Set<string>(), room = new Set<string>(); (H && H.baseRows && !H.fromArr ? H.baseRows : []).forEach((r: any) => { if (digits(r.conf)) conf.add(digits(r.conf)); if (r.room) room.add(String(r.room).replace(/^0+(?=\d)/, '')); }); const A = lists.arrivals; return { conf, room, n: conf.size || room.size ? (H.baseRows || []).length : 0, opCi: A && A.sig ? A.sig.ci : 0 }; }
function ciFoot(A: any) { const g = A && A.sig; if (!g) return ''; return 'Still arriving ' + g.still + ', checked in already ' + g.ci + '. Checked in by: extension status ' + g.ext + ', In house list ' + g.inhouse + ', opened reservation ' + g.reservation + ', marked by you ' + g.manual + '. Still arriving with no check-in signal: ' + g.unknown + '.'; }
function setManual(r: any, v: boolean) { const k = mkey(r); if (!k) return; guestManual.set(k, v); if (guestManual.size > 400) guestManual.delete(guestManual.keys().next().value as string); reconcile(); persistNames(); window.dispatchEvent(new Event('hub-page')); }

// Reservation pages the user opens in OPERA, attached to that guest's row. Like names, kept on this device only (localStorage, 3-day expiry, cleared by Clear saved names). Never sent anywhere.
export const guestMem = new Map<string, any>(); const guestPurpose = new Map<string, string>(); const guestEdit = new Map<string, any>(); const guestManual = new Map<string, boolean>();
function applyGuests() {
  ['arrivals', 'departures', 'inhouse'].forEach((lt) => {
    const L = lists[lt]; if (!L) return; const rows: any[] = L.baseRows || L.rows;
    rows.forEach((r: any) => {
      const cf = digits(r.conf); const g = cf ? guestMem.get(cf) : null; if (!g) return;
      const c: any = {}; if (g.email) c.email = g.email; if (g.nationality || g.countryCode) c.nationality = g.nationality || g.countryCode; if (g.phone) c.phone = g.phone;
      if (Object.keys(c).length) r.contact = c; if (g.status) r.resStatus = g.status;
      r.fs = r.fs || [];
      [['name', g.guestName], ['room', g.room], ['company', g.company], ['roomType', g.roomType], ['source', g.source], ['arrival', g.arrival], ['departure', g.departure], ['nights', g.nights], ['etd', g.etd], ['rate', g.rate]].forEach(([k, v]: any) => { if (v && (r[k] === undefined || r[k] === '' || r[k] === null)) { r[k] = String(v); if (!r.fs.includes(k)) r.fs.push(k); } });
    });
  });
  reconcile();
}
(function loadGuests() { try { const o = JSON.parse(localStorage.getItem(NKEY) || 'null'); if (o && Array.isArray(o.clk)) clickStore.items = o.clk.slice(-100); if (o && Array.isArray(o.man)) o.man.slice(0, 400).forEach((e: any) => { if (Array.isArray(e) && typeof e[1] === 'boolean') guestManual.set(String(e[0]), e[1]); }); if (o && Array.isArray(o.edit)) o.edit.slice(0, 300).forEach((e: any) => { if (Array.isArray(e) && e[1] && typeof e[1] === 'object') guestEdit.set(String(e[0]), { src: typeof e[1].src === 'string' ? e[1].src.slice(0, 80) : undefined, heard: typeof e[1].heard === 'string' ? e[1].heard.slice(0, 80) : undefined, nat: typeof e[1].nat === 'string' ? e[1].nat.slice(0, 80) : undefined, origin: typeof e[1].origin === 'string' ? e[1].origin.slice(0, 80) : undefined }); }); if (o && Array.isArray(o.purp)) o.purp.slice(0, 300).forEach((e: any) => { if (Array.isArray(e) && typeof e[1] === 'string') guestPurpose.set(String(e[0]), e[1].slice(0, 80)); }); if (o && Array.isArray(o.guests)) o.guests.slice(0, 600).forEach((e: any) => { if (Array.isArray(e) && e[1] && typeof e[1] === 'object') guestMem.set(String(e[0]), e[1]); }); } catch (x) {} })();
export const guestSheetCount = () => { try { return sheetRows().length; } catch (e) { return guestMem.size; } };
// Nights must be a small whole number. A money value read into the field by
// mistake (Momo, 2026-12-06: the rate showed where the nights belong) is
// rejected, and the count is derived from the arrival/departure dates instead.
export const nightsOf = (res: any, g?: any) => {
  const cands = [g && g.nights, res && res.nights];
  for (const c of cands) { const t = String(c == null ? '' : c).trim(); if (/^\d{1,2}$/.test(t) && +t >= 1 && +t <= 60) return t; }
  const pd = (s: any) => { const v = String(s || ''); const iso = v.match(/(\d{4})-(\d{2})-(\d{2})/); if (iso) return Date.UTC(+iso[1], +iso[2] - 1, +iso[3]); const m = v.match(/(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})/); return m ? Date.UTC(+m[3], +m[2] - 1, +m[1]) : NaN; };
  const A = pd(res && (res.arrivalDate || res.arrival)), D = pd(res && (res.departureDate || res.departure));
  if (A && D && D > A) { const n = Math.round((D - A) / 86400000); if (n >= 1 && n <= 60) return String(n); }
  return '';
};
function keepGuest(res: any) { const cf = digits(res && res.confirmation); if (!cf) return; const keepF: any = {}; ['confirmation', 'status', 'purposeOfStay', 'travelAgent', 'email', 'nationality', 'countryCode', 'originOfTravel', 'country', 'phone', 'guestName', 'room', 'company', 'roomType', 'source', 'arrival', 'departure', 'etd', 'rate', 'membership', 'membershipType', 'membershipLevel', 'vip'].forEach((k) => { if (res[k]) keepF[k] = String(res[k]).slice(0, 120); }); const kn = nightsOf(res); if (kn) keepF.nights = kn; const prevG = guestMem.get(cf); guestMem.set(cf, prevG ? { ...prevG, ...keepF } : keepF); if (guestMem.size > 300) guestMem.delete(guestMem.keys().next().value as string); applyGuests(); persistNames(); window.dispatchEvent(new Event('hub-page'));
  // Guest Memory (Batch 1): a reservation he opened teaches the on-device
  // memory this guest's nationality / origin / email / purpose, so the
  // sheet can pre-fill them next time. On-device only (see gmem.ts).
  try { if (res.guestName) gmemRemember(res.guestName, { nat: res.nationality || '', origin: res.originOfTravel || res.country || '', email: res.email || '', purpose: res.purposeOfStay || '' }); } catch (e) {} }

// Guest sheet: one row per guest whose reservation was read. Copy as tab-separated text to paste into Excel or Sheets.
const SHEET_H = ['Day', 'Date', 'Room', 'Confirmation No.', 'Name', 'Purpose of Stay', 'Night of Stay', 'Nationality', 'Origin of Travel', 'Email', 'Booking Source', 'How you hear about us'];
const dubaiToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
// OPERA business date (Hub 3.1.5, Momo's ruling 2026-12-08 — option 1):
// the hotel counts days by OPERA's business date, not the Dubai calendar.
// Between midnight and the night audit OPERA still works on yesterday, so
// a check-in pressed at 01:37 belongs to the earlier business day. The
// Guest sheet stamps each row with the business date in force at the
// check-in moment and groups by that stamp; the Purpose export's "today"
// is the business date currently in force. Same source priority as the
// OPERA Scan business-date check (3.1.4): the feed/read's todayGuess,
// then the dashboard's business date (the OPERA header date), then the
// Dubai calendar day.
const BIZMON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export function bizNorm(v: any): string {
  const t = String(v || '').trim(); if (!t) return ''; let m;
  if ((m = t.match(/(\d{4})-(\d{2})-(\d{2})/))) return m[1] + '-' + m[2] + '-' + m[3];
  if ((m = t.match(/(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/))) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return y + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0'); }
  if ((m = t.match(/(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -,]*(\d{2,4})/))) { const i = BIZMON.indexOf(m[2].toLowerCase()); if (i >= 0) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return y + '-' + String(i + 1).padStart(2, '0') + '-' + m[1].padStart(2, '0'); } }
  return '';
}
export function pickBizDay(o: any): string {
  return bizNorm(o && o.guess) || bizNorm(o && o.listGuess) || bizNorm(o && o.dashDay) || bizNorm(o && o.dashDate) || dubaiDay((o && o.at) || Date.now());
}
export function bizDateNow(guess?: any, atMs?: number): string {
  const d: any = loadDash() || {};
  const lg = (lists.arrivals && lists.arrivals.todayGuess) || (lists.inhouse && lists.inhouse.todayGuess) || '';
  return pickBizDay({ guess, listGuess: lg, dashDay: d.day, dashDate: d.date, at: atMs || Date.now() });
}
const dayName = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(Date.UTC(y, m - 1, d)).getUTCDay()] || ''; };
const ddmmyyyy = (iso: string) => { const [y, m, d] = iso.split('-'); const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']; return d + '-' + (MON[Number(m) - 1] || m) + '-' + String(y).slice(2); };
const PURPOSES = ['Leisure', 'Business'];
const ONLINE_RE = /booking\.com|expedia|agoda|trip\.com|tripadvisor|hotels\.com|airbnb|kayak|trivago|hotelbeds|webbeds|despegar|ctrip|makemytrip|\bota\b|online|website|brand\.com|all\.accor|accor\.com|gds|amadeus|sabre|galileo/i;
const srcOf = (g: any) => { const c = [g.travelAgent, g.company, g.source].map((x: any) => String(x || '').trim()).filter((x: string) => x && !/^[A-Z0-9]{2,4}$/.test(x) || (x && /\s|\./.test(x))); return c[0] || ''; };
// Guest Memory pre-fill (Batch 1): when a sheet row's field is still empty
// and the on-device Guest Memory knows this guest, fill it and note which
// fields came from memory (row.mem) so the sheet can mark them. His own
// entries (guestPurpose / guestEdit) are applied before this runs and win.
function memFill(row: any) {
  if (!row || !row.name) return;
  try { const gm = gmemFor(row.name); if (!gm) return; const filled: string[] = [];
    if (!row.nat && gm.nat) { row.nat = gm.nat; filled.push('nat'); }
    if (!row.origin && gm.origin) { row.origin = gm.origin; filled.push('origin'); }
    if (!row.email && gm.email) { row.email = gm.email; filled.push('email'); }
    if (!row.purpose && gm.purpose) { row.purpose = gm.purpose; filled.push('purpose'); }
    if (filled.length) row.mem = filled;
  } catch (e) {}
}
// Captured-from-OPERA profile values (Guest Profile page, feed v5.9,
// stored by name in PROFK): ranked ABOVE Guest Memory in the sheet.
// A memory value is a guess carried from an earlier stay; the profile
// is what OPERA says about this guest now. Precedence in the sheet and
// the Purpose export (Momo's live case, 2026-12-08 — memory said one
// nationality, the reservation's own profile said another):
//   his manual edit > captured from OPERA > Guest Memory > empty.
// Reservation captures proper (guestMem profiles) are applied even
// earlier, while the row is built, and likewise beat memory. Because
// rows are rebuilt from the stores on every render, a capture that
// lands after a memory pre-fill simply wins on the next build, and the
// 'memory' badge then no longer claims that field.
function capFill(row: any) {
  if (!row || !row.name) return;
  try { const hit = profileNatFor(row.name); if (!hit) return;
    if (!row.nat && hit.nat) row.nat = hit.nat;
    if (!row.origin && hit.country) row.origin = hit.country;
  } catch (e) {}
}
function sheetRows() {
  const find = (cf: string) => { for (const lt of ['inhouse', 'arrivals', 'departures', 'search']) { const L = lists[lt]; const r = L && (L.baseRows || L.rows || []).find((x: any) => digits(x.conf) === cf); if (r) return r; } return null; };
  // Momo's sheet rule (2026-12-07, final form below): the sheet holds HIS
  // check-ins only. Opened reservations (guestMem) build the enrichment
  // profiles here; which sources may CREATE a row is decided further down.
  const prof = new Map<string, any>();
  guestMem.forEach((g: any, cf: string) => { const r = find(cf) || {}; const nat = g.nationality || g.countryCode || ''; const src = srcOf(g) || (r.company && !/^[A-Z0-9]{2,4}$/.test(r.company) ? r.company : ''); const wk = r.walkInHint === true || (r.xf && r.xf.walkIn === true) || g.walkIn === true; /* his rule: a walk-in guest hears about us from a Friend (only from an explicit OPERA walk-in hint, never inferred) */ const heard = wk ? 'Friend' : ONLINE_RE.test(src) ? 'Online' : ''; prof.set(cf, { cf, room: g.room || r.room || '', conf: g.confirmation || cf, name: g.guestName || r.name || '', purpose: g.purposeOfStay || '', nights: nightsOf(r, g), nat, origin: g.originOfTravel || g.country || '', email: g.email || '', src, heard, status: g.status || '' }); });
  const out: any[] = []; const byKey = new Map<string, any>();
  const roomKey = (v: any) => { const d = digits(v); return d ? 'r' + d.padStart(4, '0').slice(-4) : ''; };
  const fillFrom = (row: any, vals: any) => { ['room', 'name', 'purpose', 'nights', 'nat', 'origin', 'email', 'src', 'heard', 'day'].forEach((k) => { if (!row[k] && vals[k]) row[k] = vals[k]; }); if (!row.conf && vals.conf) row.conf = vals.conf; };
  const addRow = (key: string, vals: any, create = true) => { if (!key) return; const ex = byKey.get(key); if (ex) { fillFrom(ex, vals); const p = prof.get(key); if (p) fillFrom(ex, p); return; } if (!create) return; const row: any = { cf: key, room: '', conf: '', name: '', purpose: '', nights: '', nat: '', origin: '', email: '', src: '', heard: '', day: '' }; const p = prof.get(key); if (p) fillFrom(row, p); fillFrom(row, vals); byKey.set(key, row); out.push(row); };
  // Momo's rule, final form (2026-12-07, his picks 1+2): a sheet row is
  // created ONLY by his own Check In click (via 'click') during his current
  // shift. Watched check-ins (a colleague's work shows up in his OPERA too),
  // the arrivals list and opened reservations only fill a row he created.
  let shiftStart = 0;
  try { const cc = ccLoad(); const ss = shiftStateLoad(); const st = cc.cur && !cc.cur.end ? cc.cur.start : (ss ? ss.startedAt : 0); if (st && Date.now() - st < 24 * 3600000 && st <= Date.now()) shiftStart = st; } catch (err) {}
  // The row's day is the OPERA business date stamped on the click event
  // when it was created (cievents 'biz', Hub 3.1.5). Events stored before
  // the stamp existed fall back to the Dubai calendar day of the click —
  // their existing behaviour; nothing is re-stamped after the fact.
  try { Object.values(evStore.rows).forEach((e: any) => { if (e.via !== 'click') return; const t = Date.parse(String(e.clickAt || e.at || '')); if (isNaN(t)) return; if (shiftStart && t < shiftStart) return; const cf = digits(e.conf); const lr: any = cf && !e.room ? find(cf) : null; addRow(cf || roomKey(e.room), { room: e.room || (lr && lr.room) || '', conf: cf, purpose: e.purpose || '', day: bizNorm(e.biz) || dubaiDay(t) }); }); } catch (err) {}
  try { Object.values(evStore.rows).forEach((e: any) => { if (e.via === 'click' || !e.confirmed) return; const cf = digits(e.conf); addRow(cf || roomKey(e.room), { room: e.room || '', conf: cf, purpose: e.purpose || '' }, false); }); } catch (err) {}
  try { const A: any = lists.arrivals; ((A && A.ciRows) || []).forEach((x: any) => { const cf = digits(x.conf); const src = x.company && !/^[A-Z0-9]{2,4}$/.test(x.company) ? x.company : (x.source || x.agent || ''); const wk = x.walkInHint === true || (x.xf && x.xf.walkIn === true) || (x.flags && x.flags.walkIn === true); addRow(cf || roomKey(x.room), { room: x.room || '', conf: cf, name: x.name || '', purpose: x.purposeOfStay || '', nights: nightsOf(x), nat: x.nat || x.country || '', email: x.email || '', src, heard: wk ? 'Friend' : ONLINE_RE.test(src) ? 'Online' : '' }, false); }); } catch (err) {}
  prof.forEach((p: any, cf: string) => { addRow(cf, p, false); });
  // His own entries in the sheet win over everything read from OPERA.
  // Field precedence (2026-12-08): his edit > captured from OPERA
  // (reservation profile while the row is built, then capFill's Guest
  // Profile capture) > Guest Memory (memFill) > the Origin derivation.
  // Origin of Travel in the sheet = the Nationality's country name (Momo's
  // ruling, 2026-12-07 21:03), applied LAST and only where no real Origin
  // exists: his own Origin edit (ed.origin — even a deliberate clear) and a
  // stored Guest Memory origin (memFill) both win, and the reservation's
  // captured residence is never overwritten — this fills the sheet cell only.
  out.forEach((row: any) => { const pp = guestPurpose.get(row.cf); if (pp !== undefined) row.purpose = pp; const ed = guestEdit.get(row.cf); const edOrigin = !!(ed && ed.origin !== undefined); if (ed) { if (ed.src !== undefined) row.src = ed.src; if (ed.heard !== undefined) row.heard = ed.heard; if (ed.nat !== undefined) row.nat = ed.nat; if (ed.origin !== undefined) row.origin = ed.origin; } capFill(row); memFill(row); if (!row.origin && row.nat && !edOrigin) row.origin = originFromNat(row.nat); });
  return out.sort((a, b) => String(a.room || 'zzzz').localeCompare(String(b.room || 'zzzz')));

}
// Purpose of Stay export (approved by Momo 2026-12-07): ALL guests who
// actually checked in on one OPERA business day, whoever checked them in —
// wider than the Guest sheet above, whose rows are only his own check-ins
// (that rule is unchanged). Rows come from the on-device lists: checked-in
// rows of an Arrivals list, plus In house rows whose stay began on the
// business day that list was read for. Enrichment mirrors sheetRows():
// opened-reservation profiles (guestMem) first, then the list row itself;
// his own Purpose/edits win.
// A field OPERA never showed stays blank — nothing is guessed. The file is
// built only when he presses the download button, in the browser, on this
// device; nothing is sent through the relay or stored anywhere.
// Hub 3.1.6 (Momo's ruling, completing 3.1.5): each row carries its OWN
// business-day stamp ('day') — the same stamp the sheet uses — so the card
// shows one business day at a time and a check-in pressed after midnight
// but before the night audit sits on the earlier business day, never under
// today. The stamp's sources, in priority order:
//   1. the check-in event's 'biz' (click or watch — acceptCheckin stamps
//      it from the business date in force at the check-in moment);
//   2. the business date of the list the row came from (listDay: the
//      feed's todayGuess for that read, else the Dubai day it was read
//      on) — the OPERA business date in force when the check-in was read;
//   3. for In house rows, the stay's arrival date (the check-in business
//      day when the stay began on the list's business day).
// The reservation's arrival date alone never decides the day: a guest
// whose stay starts today can still have checked in on yesterday's
// business date (01:37, before the audit), and the old code labelled
// every row with the current business day, so both days landed in one
// export. A row with no stamp at all falls back to the selected day,
// exactly like the sheet.
function purposeExportRows() {
  const listDay = (L: any) => normDate(L && L.todayGuess) || (L && L.at ? dubaiDay(L.at) : '');
  const find = (cf: string) => { for (const lt of ['inhouse', 'arrivals', 'departures', 'search']) { const L = lists[lt]; const r = L && (L.baseRows || L.rows || []).find((x: any) => digits(x.conf) === cf); if (r) return r; } return null; };
  const prof = new Map<string, any>();
  guestMem.forEach((g: any, cf: string) => { const r = find(cf) || {}; const nat = g.nationality || g.countryCode || ''; const src = srcOf(g) || (r.company && !/^[A-Z0-9]{2,4}$/.test(r.company) ? r.company : ''); const wk = r.walkInHint === true || (r.xf && r.xf.walkIn === true) || g.walkIn === true; const heard = wk ? 'Friend' : ONLINE_RE.test(src) ? 'Online' : ''; prof.set(cf, { cf, room: g.room || r.room || '', conf: g.confirmation || cf, name: g.guestName || r.name || '', purpose: g.purposeOfStay || '', nights: nightsOf(r, g), nat, origin: g.originOfTravel || g.country || '', email: g.email || '', src, heard, status: g.status || '' }); });
  const out: any[] = []; const byKey = new Map<string, any>();
  const roomKey = (v: any) => { const d = digits(v); return d ? 'r' + d.padStart(4, '0').slice(-4) : ''; };
  // A check-in event's business-day stamp for this reservation — the same
  // source the Guest sheet stamps its rows with. Matched by confirmation,
  // else by room (4-digit key, as the sheet matches rooms: event rooms are
  // stored zero-stripped, list rows carry the leading zero); the first
  // event carrying a stamp wins. Events stored before the stamp existed
  // (pre-3.1.5) carry none and fall through to the list's business day.
  const evDay = (cf: string, room: any) => { try { const cs = digits(cf); const rd = digits(room); const rk = rd ? rd.padStart(4, '0').slice(-4) : ''; for (const e of Object.values(evStore.rows)) { if (!e) continue; if ((cs && digits(e.conf) === cs) || (rk && digits(e.room) && digits(e.room).padStart(4, '0').slice(-4) === rk)) { const b = bizNorm(e.biz); if (b) return b; } } } catch (err) {} return ''; };
  const fillFrom = (row: any, vals: any) => { ['room', 'name', 'purpose', 'nights', 'nat', 'origin', 'email', 'src', 'heard', 'day'].forEach((k) => { if (!row[k] && vals[k]) row[k] = vals[k]; }); if (!row.conf && vals.conf) row.conf = vals.conf; };
  const addRow = (key: string, vals: any) => { if (!key) return; const ex = byKey.get(key); if (ex) { fillFrom(ex, vals); const p = prof.get(key); if (p) fillFrom(ex, p); return; } const row: any = { cf: key, room: '', conf: '', name: '', purpose: '', nights: '', nat: '', origin: '', email: '', src: '', heard: '', day: '' }; const p = prof.get(key); if (p) fillFrom(row, p); fillFrom(row, vals); byKey.set(key, row); out.push(row); };
  const fromListRow = (x: any) => { const cf = digits(x.conf); const src = x.company && !/^[A-Z0-9]{2,4}$/.test(x.company) ? x.company : (x.source || x.agent || ''); const wk = x.walkInHint === true || (x.xf && x.xf.walkIn === true) || (x.flags && x.flags.walkIn === true); return { room: x.room || '', conf: cf, name: x.name || '', purpose: x.purposeOfStay || '', nights: nightsOf(x), nat: x.nat || x.country || (x.contact && x.contact.nationality) || '', origin: x.originOfTravel || '', email: x.email || (x.contact && x.contact.email) || '', src, heard: wk ? 'Friend' : ONLINE_RE.test(src) ? 'Online' : '' }; };
  const take = (x: any, day: string) => { if (!x || x.cancelled === true || x.noShow === true || isPM(x.room)) return; addRow(digits(x.conf) || roomKey(x.room), { ...fromListRow(x), day }); };
  // A list counts for the business day IT was read for (its own
  // todayGuess), not only for the current one: a list read before the
  // night audit still holds that earlier business day's check-ins, and
  // they belong on that day's export. The arrival-date guard keeps its
  // old meaning against the list's own day — a row whose stay starts on
  // a different day than the list was read for is not a check-in of
  // that list's day.
  try { const A: any = lists.arrivals; if (A) { const ld = listDay(A); const seen = new Set<any>(); const cand: any[] = []; ((A.ciRows || []) as any[]).concat((A.baseRows || A.rows || []) as any[]).forEach((x: any) => { if (x && !seen.has(x)) { seen.add(x); cand.push(x); } }); cand.forEach((x: any) => { const isCi = (A.ciRows || []).includes(x) || x.checkedIn === true || !!x.ciBy || CI_RE.test(String(x.status || '')) || CI_RE.test(String(x.resStatus || '')); if (!isCi) return; const arr = normDate(x.arrival); if (arr && ld && arr !== ld) return; take(x, evDay(digits(x.conf), x.room) || ld); }); } } catch (err) {}
  try { const H: any = lists.inhouse; if (H) { const ld = listDay(H); (H.baseRows || H.rows || []).forEach((x: any) => { if (!x) return; const arr = normDate(x.arrival); if (!arr || (ld && arr !== ld)) return; take(x, evDay(digits(x.conf), x.room) || arr); }); } } catch (err) {}
  // Same sheet rule as sheetRows(): Origin = the Nationality's country name
  // when no real Origin exists; his Origin edit and Guest Memory win.
  out.forEach((row: any) => { const pp = guestPurpose.get(row.cf); if (pp !== undefined) row.purpose = pp; const ed = guestEdit.get(row.cf); const edOrigin = !!(ed && ed.origin !== undefined); if (ed) { if (ed.src !== undefined) row.src = ed.src; if (ed.heard !== undefined) row.heard = ed.heard; if (ed.nat !== undefined) row.nat = ed.nat; if (ed.origin !== undefined) row.origin = ed.origin; } capFill(row); memFill(row); if (!row.origin && row.nat && !edOrigin) row.origin = originFromNat(row.nat); });
  return out.sort((a, b) => String(a.room || 'zzzz').localeCompare(String(b.room || 'zzzz')));
}
// A row "has gaps" when a data column the reservation/feed should supply is
// blank: Purpose, Night of Stay, Nationality, Origin of Travel, Email or
// Booking Source (plus Room / Confirmation No. / Name). "How you hear about
// us" is excluded: blank there is the intended state for offline sources.
const purposeExportGaps = (rows: any[]) => rows.filter((r) => !r.room || !r.conf || !r.name || !r.purpose || !r.nights || !r.nat || !r.origin || !r.email || !r.src).length;
const tsvCell = (v: any) => String(v == null ? '' : v).replace(/[\t\r\n]+/g, ' ').trim();
function GuestSheet({ go }: { go: (k: string) => void }) {
  const [, bump] = useState(0); const [msg, setMsg] = useState(''); const [dlMsg, setDlMsg] = useState(''); const [day, setDay] = useState(() => bizDateNow()); const allRows = sheetRows(); const rows = allRows.filter((r) => (r.day || day) === day); const daysWithRows = Array.from(new Set(allRows.map((r) => r.day).filter(Boolean))).sort(); const okDay = /^\d{4}-\d{2}-\d{2}$/.test(day); const dn = okDay ? dayName(day) : ''; const dd = okDay ? ddmmyyyy(day) : '';
  const text = () => [SHEET_H, ...rows.map((r) => [dn, dd, r.room, r.conf, r.name, r.purpose, r.nights, r.nat, r.origin, r.email, r.src, r.heard])].map((l) => l.map(tsvCell).join('\t')).join('\n');
  const copy = async () => { try { await navigator.clipboard.writeText(text()); setMsg('Copied ' + rows.length + ' guest' + (rows.length === 1 ? '' : 's') + ' with the headers. In Excel, click the first empty Day cell of your day tab and use Paste Special, Values.'); } catch (e) { setMsg('Copy was blocked by the browser. Try again after tapping the page.'); } setTimeout(() => setMsg(''), 6000); };
  // Purpose export (Hub 3.1.6): one business day at a time, like the sheet
  // above — each row carries its own business-day stamp, so a check-in
  // pressed after midnight but before the night audit sits on the earlier
  // business day and never under today.
  const [expDay, setExpDay] = useState(() => bizDateNow());
  const expAll = purposeExportRows();
  const expRows = expAll.filter((r) => (r.day || expDay) === expDay);
  const expDays = Array.from(new Set(expAll.map((r) => r.day).filter(Boolean))).sort();
  const expDn = dayName(expDay); const expDd = ddmmyyyy(expDay); const expGaps = purposeExportGaps(expRows);
  const downloadAll = () => { const rowsNow = purposeExportRows().filter((r) => (r.day || expDay) === expDay); if (!rowsNow.length) return; const data = [SHEET_H, ...rowsNow.map((r) => [(r.day ? dayName(r.day) : expDn), (r.day ? ddmmyyyy(r.day) : expDd), r.room, r.conf, r.name, r.purpose, r.nights, r.nat, r.origin, r.email, r.src, r.heard].map(tsvCell))]; const tp = expDay.split('-'); downloadBlob(buildXlsx([{ name: tp[2] + '.' + tp[1] + '.' + tp[0], rows: data, widths: [11, 11, 7, 16, 28, 14, 8, 18, 16, 30, 18, 20], boldRows: new Set([0]) }]), 'Purpose-of-Stay-' + expDay + '.xlsx'); const g = purposeExportGaps(rowsNow); setDlMsg('Downloaded ' + rowsNow.length + ' rows, ' + g + ' with gaps: Purpose-of-Stay-' + expDay + '.xlsx'); setTimeout(() => setDlMsg(''), 8000); };
  const setEd = (cf: string, k: string, v: string) => { guestEdit.set(cf, { ...(guestEdit.get(cf) || {}), [k]: v.slice(0, 80) }); persistNames(); bump((n) => n + 1); };
  const lab = (r: any) => 'for ' + (r.name || r.room || r.conf);
  return <section className="d-sec"><button className="d-back" onClick={() => go('now')}>‹ Now</button>
    <h1 className="d-h1">Guest sheet · {rows.length}</h1>
    <p className="d-sub">One row for each guest YOU checked in during this shift - in the same columns as your Purpose of Stay day tab. Day and Date are filled with the OPERA business date below: the day OPERA was on when you checked each guest in. A check-in after midnight but before the night audit belongs to the earlier business day, exactly as OPERA counts it, so each business day has its own sheet. Choose Leisure or Business (or type it). Nationality, Origin of Travel, Booking Source and How you hear about us are filled from the reservation when OPERA shows them, and you can edit any of them. Check-ins by other shifts, and reservations you only opened, do not appear here.</p>
    <div className="st-btns"><button className="pri" onClick={copy} disabled={!rows.length}>Copy sheet</button></div>
    <label className="st-m">Date for these rows (OPERA business date) <input type="date" className="d-room-in" style={{ width: 'auto' }} value={day} onChange={(e) => setDay(e.target.value)} /></label> <span className="st-m">{dn} {dd}</span>
    {daysWithRows.length > 1 ? <div className="st-btns">{daysWithRows.map((d) => <button key={d} className={d === day ? 'pri' : ''} aria-pressed={d === day} onClick={() => setDay(d)}>{ddmmyyyy(d)} · {allRows.filter((r) => r.day === d).length}</button>)}</div> : null}
    {msg ? <p className="st-m" role="status">{msg}</p> : null}
    {!allRows.length ? <p className="st-m">No check-ins by you yet this shift. Press Check In on a reservation in OPERA with the feed on, and the room lands here.</p> : !rows.length ? <p className="st-m">No check-ins by you on this business day. Pick one of the days above to see its sheet.</p> : <div className="op-scroll"><table><thead><tr>{SHEET_H.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r) => <tr key={r.cf}><td>{dn}</td><td>{dd}</td><td>{r.room}</td><td>{r.conf}</td><td>{r.name}{r.mem ? <> <span className="d-badge" title="Filled from guest memory on this device">memory</span></> : null}</td><td><input list="purp-list" className="d-room-in" style={{ minWidth: 120 }} value={r.purpose} placeholder="Leisure or Business" aria-label={'Purpose of Stay ' + lab(r)} onChange={(e) => { guestPurpose.set(r.cf, e.target.value.slice(0, 80)); persistNames(); gmemRemember(r.name, { purpose: e.target.value.slice(0, 80) }); bump((n) => n + 1); }} /></td><td>{r.nights}</td><td><input className="d-room-in" style={{ minWidth: 90 }} value={r.nat} placeholder="Nationality" aria-label={'Nationality ' + lab(r)} onChange={(e) => { setEd(r.cf, 'nat', e.target.value); gmemRemember(r.name, { nat: e.target.value }); }} /></td><td><input className="d-room-in" style={{ minWidth: 90 }} value={r.origin} placeholder="Origin of travel" aria-label={'Origin of Travel ' + lab(r)} onChange={(e) => { setEd(r.cf, 'origin', e.target.value); gmemRemember(r.name, { origin: e.target.value }); }} /></td><td>{r.email}</td><td><input className="d-room-in" style={{ minWidth: 130 }} value={r.src} placeholder="Booking.com, company..." aria-label={'Booking Source ' + lab(r)} onChange={(e) => setEd(r.cf, 'src', e.target.value)} /></td><td><input className="d-room-in" style={{ minWidth: 90 }} value={r.heard} placeholder="Online or blank" aria-label={'How you heard about us ' + lab(r)} onChange={(e) => setEd(r.cf, 'heard', e.target.value)} /></td></tr>)}</tbody></table><datalist id="purp-list">{PURPOSES.map((x) => <option key={x} value={x} />)}</datalist></div>}
    <div className="d-card"><h3>Purpose of Stay — all check-ins this business day</h3>
    <p className="st-m">Every guest who checked in on OPERA's business day ({expDn} {expDd}), whoever checked them in — not only yours. Each row sits on the business day its check-in was pressed on: a check-in after midnight but before the night audit belongs to the earlier business day, exactly as the sheet above. {expRows.length} rows, {expGaps} with gaps. Pick the Purpose of Stay for each row (filled in only when OPERA already showed one). The file is made on this device when you press download — nothing is sent through the relay or stored on the hosted page.</p>
    {expDays.length > 1 ? <div className="st-btns">{expDays.map((d) => <button key={d} className={d === expDay ? 'pri' : ''} aria-pressed={d === expDay} onClick={() => setExpDay(d)}>{ddmmyyyy(d)} · {expAll.filter((r) => r.day === d).length}</button>)}</div> : null}
    {!expRows.length ? <p className="st-m">No check-ins read yet for this business day. Open the Arrivals list in OPERA with the feed on and they land here.</p> : <div className="op-scroll"><table><thead><tr>{SHEET_H.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{expRows.map((r) => <tr key={r.cf}><td>{r.day ? dayName(r.day) : expDn}</td><td>{r.day ? ddmmyyyy(r.day) : expDd}</td><td>{r.room}</td><td>{r.conf}</td><td>{r.name}{r.mem ? <> <span className="d-badge" title="Filled from guest memory on this device">memory</span></> : null}</td><td><select className="d-room-in" style={{ minWidth: 120 }} value={r.purpose} aria-label={'Purpose of Stay ' + lab(r)} onChange={(e) => { guestPurpose.set(r.cf, e.target.value.slice(0, 80)); persistNames(); gmemRemember(r.name, { purpose: e.target.value.slice(0, 80) }); bump((n) => n + 1); }}><option value="">Choose…</option>{r.purpose && !PURPOSES.includes(r.purpose) ? <option value={r.purpose}>{r.purpose}</option> : null}{PURPOSES.map((x) => <option key={x} value={x}>{x}</option>)}</select></td><td>{r.nights}</td><td>{r.nat}</td><td>{r.origin}</td><td>{r.email}</td><td>{r.src}</td><td>{r.heard}</td></tr>)}</tbody></table></div>}
    <div className="st-btns"><button className="pri" onClick={downloadAll} disabled={!expRows.length}>Download Purpose of Stay (.xlsx)</button></div>
    {dlMsg ? <p className="st-m" role="status">{dlMsg}</p> : null}</div>
    <p className="st-m">Saved on this device only (not in the cloud, not in backups). Deleted automatically after 3 days. <button className="op-x" onClick={() => { clearNames(); go('now'); }}>Clear saved names</button></p>
  </section>;
}
const lstr = (v: any, n = 200) => (typeof v === 'string' ? v.slice(0, n) : typeof v === 'number' ? String(v) : '');
// Guest-name token matching (titles ignored, word order ignored): two names
// match when every word of one appears in the other.
const nameToks = (x: string) => new Set(x.toLowerCase().replace(/[^a-z\u00c0-\u024f\u0600-\u06ff]+/g, ' ').split(' ').filter((w) => w.length > 1 && !/^(mr|mrs|ms|miss|dr)$/.test(w)));
const namesMatch = (a: string, b: string) => { const x = nameToks(a), y = nameToks(b); if (!x.size || !y.size) return false; const sub = (p: Set<string>, q: Set<string>) => [...p].every((w) => q.has(w)); return sub(x, y) || sub(y, x); };
// Nationality/country captured from Guest Profile pages (feed v5.9), kept on
// this device only, keyed by the guest's name as OPERA prints it.
const PROFK = 'hub.profiles.v1';
const profileNatFor = (name: string): any => { try { if (!name) return null; const store = JSON.parse(localStorage.getItem(PROFK) || '{}'); for (const k of Object.keys(store)) { if (namesMatch(k, name)) return store[k]; } } catch (e) {} return null; };
const HMAP: any = { 'confirmation number': 'conf', confirmation: 'conf', name: 'name', 'guest name': 'name', room: 'room', adults: 'adults', children: 'children', balance: 'balance', 'credit limit': 'creditLimit', rate: 'rate', etd: 'etd', 'travel agent': 'agent', nights: 'nights', source: 'source', 'rate code': 'rateCode', 'reservation type': 'resType', company: 'company', arrival: 'arrival', departure: 'departure', property: 'property' };
function pageAsList(p: any): any {
  const ts = Array.isArray(p.tables) ? p.tables : [];
  for (const t of ts) {
    const hs = (Array.isArray(t && t.headers) ? t.headers : []).map((h: any) => HMAP[lstr(h, 60).trim().toLowerCase()] || '');
    if (!hs.includes('conf') || !hs.includes('name') || !hs.includes('room')) continue;
    const lead = Number(t.leadingExtraCols) || 0;
    const rows = (Array.isArray(t.rows) ? t.rows : []).slice(0, 600).map((r: any) => { const o: any = {}; (Array.isArray(r) ? r : []).slice(lead).forEach((c: any, i: number) => { const k = hs[i]; if (k) o[k] = lstr(c, 120); }); return o; }).filter((o: any) => /^\d{6,12}$/.test(digits(o.conf)) || /^\d{3,4}$/.test(String(o.room || '')));
    const ctx = (lstr(p.title) + ' ' + lstr(p.breadcrumb) + ' ' + lstr(p.url)).toLowerCase();
    const lt = /departure/.test(ctx) ? 'departures' : /arrival/.test(ctx) ? 'arrivals' : /in[- ]?house/.test(ctx) ? 'inhouse' : /manage reservation/.test(ctx) ? 'search' : 'unknown';
    return { type: 'opera-reslist', v: 1, listType: lt, rows: rows.map((o: any) => ({ ...o, adults: Number(o.adults) || 0, children: Number(o.children) || 0 })), rowsRead: rows.length, totalResults: Number(p.totalResults) || 0 };
  }
  return null;
}
function acceptSpecial(p: any): boolean {
  const n = (v: any) => (typeof v === 'number' && isFinite(v) ? v : undefined);
  if (p.pageKind === 'reservation' && p.reservation && typeof p.reservation === 'object') {
    const r = p.reservation; const s = (k: string, m = 120) => lstr(r[k], m);
    const res: any = { confirmation: s('confirmation', 30), arrival: s('arrival', 30), departure: s('departure', 30), nights: s('nights', 6), adults: s('adults', 4), children: s('children', 4), roomType: s('roomType', 20), room: s('room', 8), rateCode: s('rateCode', 30), rate: s('rate', 30), rateNum: n(r.rateNum), balance: s('balance', 30), balanceNum: n(r.balanceNum), creditLimit: s('creditLimit', 30), creditLimitNum: n(r.creditLimitNum), payment: s('payment', 40), membership: s('membership', 40), membershipLevel: s('membershipLevel', 30), email: s('email', 120), specialRequests: s('specialRequests', 300), nationality: s('nationality', 60), originOfTravel: s('originOfTravel', 60), country: s('country', 60), vip: s('vip', 20), company: s('company', 80), source: s('source', 40), market: s('market', 40), status: s('status', 30), eta: s('eta', 12), etd: s('etd', 12), guestName: s('guestName', 80), phone: s('phone', 40), countryCode: s('countryCode', 4), totalCost: s('totalCost', 30), totalCostNum: n(r.totalCostNum), depositPayments: s('depositPayments', 30), depositPaymentsNum: n(r.depositPaymentsNum), travelAgent: s('travelAgent', 80), roomTypeToCharge: s('roomTypeToCharge', 20), fixedRate: s('fixedRate', 30), membershipType: s('membershipType', 40), membershipNumber: s('membershipNumber', 30), purposeOfStay: s('purposeOfStay', 80), pur: s('pur', 12), sourceCode: s('sourceCode', 12), resType: s('resType', 20), customRef: s('customRef', 40), acdcCard: s('acdcCard', 30), tarsRef: s('tarsRef', 40), gdsLocator: s('gdsLocator', 40), mainCro: s('mainCro', 40), subCro: s('subCro', 40), overLimit: r.overLimit === true, arrivalDate: s('arrivalDate', 12), departureDate: s('departureDate', 12) };
    { const nn = nightsOf(res); if (nn) res.nights = nn; else if (!/^\d{1,2}$/.test(res.nights || '')) res.nights = ''; };
    const ri = p.rateInfo && typeof p.rateInfo === 'object' ? p.rateInfo : null;
    const parent = lstr(p.parent, 60) || lstr(r.parent, 60);
    const links = (Array.isArray(p.links) ? p.links : []).slice(0, 30).map((x: any) => lstr(x, 40)).filter(Boolean);
    const rinfo = ri ? { rows: (Array.isArray(ri.rows) ? ri.rows : []).slice(0, 400).map((x: any) => ({ date: lstr(x && x.date, 20), rateCode: lstr(x && x.rateCode, 30), package: lstr(x && x.package, 60), subTotal: lstr(x && x.subTotal, 30), amount: lstr(x && x.amount, 30) })), sumAmount: n(ri.sumAmount), totalCost: lstr(ri.totals && ri.totals.totalCost, 30), guestPay: lstr(ri.totals && ri.totals.guestPay, 30), sumOk: ri.sumMatchesTotal === false ? false : ri.sumMatchesTotal === true ? true : null } : null;
    const pg: any = { parent, links, rinfo, kind: 'reservation', res, title: 'Reservation' + (res.room ? ' ' + res.room : ''), key: 'res|' + (res.confirmation || res.room || 'x'), at: Date.now() };
    const ix = pages.findIndex((x) => x.key === pg.key); if (ix >= 0) pages.splice(ix, 1); pages.unshift(pg); pages.length = Math.min(pages.length, 12); if (ix < 0) lastKind = 'page'; keepGuest(res); if (/checked.?in|in.?house/i.test(res.status || '')) confirmCiByConf(res.confirmation, res.room, res.purposeOfStay);
    { const fcs = Array.isArray(p.fixedCharges) ? p.fixedCharges.slice(0, 12).map((x: any) => ({ desc: lstr(x && x.desc, 60), amount: lstr(x && x.amount, 30), freq: lstr(x && x.freq, 20), begin: lstr(x && x.begin, 12), end: lstr(x && x.end, 12) })).filter((x: any) => x.amount) : []; if (fcs.length) pg.fcharges = fcs; }
    savePages();
    window.dispatchEvent(new Event('hub-page')); return true;
  }
  if (p.pageKind === 'rateinfo' && Array.isArray(p.dailyRates)) {
    const days = p.dailyRates.slice(0, 400).filter((x: any) => x && typeof x === 'object').map((x: any) => ({ date: lstr(x.date, 20), rate: lstr(x.rate, 30), rateNum: n(x.rateNum) }));
    const pg: any = { kind: 'rateinfo', days, title: 'Rate info', key: 'rate|' + lstr(p.confirmation || (p.reservation && p.reservation.confirmation), 30), at: Date.now() };
    const ix = pages.findIndex((x) => x.key === pg.key); if (ix >= 0) pages.splice(ix, 1); pages.unshift(pg); pages.length = Math.min(pages.length, 12); if (ix < 0) lastKind = 'page'; savePages();
    window.dispatchEvent(new Event('hub-page')); return true;
  }
  return false;
}
// OPERA grid chrome (toolbar text the generic reader captures as rows:
// 'View Options', 'Show All', 'Manage Columns...', 'Reorder Columns...',
// 'Detached Table', 'CancelSelect'). Never data - drop those rows from any
// captured table so pages like Manage Reports read clean.
const chromeRow = (cells: any[]): boolean => { const j = (cells || []).join(' '); if (/reorder columns|manage columns/i.test(j)) return true; const t = j.trim(); if (/^(detached table|cancelselect|show all|view options|columns)$/i.test(t)) return true; if (/view optionscolumns|show allreport/i.test(j.replace(/\s+/g, ''))) return true; return false; };
const IMMIGK = 'hub.immig.v1';
const immigLoad = () => { try { return JSON.parse(localStorage.getItem(IMMIGK) || 'null'); } catch (e) { return null; } };
function acceptPage(p: any, noList?: boolean): boolean {
  if (!p || p.type !== 'opera-page') return false;
  if (acceptSpecial(p)) return true;
  // Immigration Report (Momo, 2026-12-07): stamp every capture of its pages
  // on this device - the parameters page means he opened it, the report page
  // carries the guest rows - so the Shift Agent can remind him when a full
  // day passes without it. The rows stay in Pages on this device only.
  const isImmig = /immigration/i.test(lstr(p.title, 200) + ' ' + lstr(p.breadcrumb, 200));
  if (isImmig) {
    const isParams = /report parameters/i.test(lstr(p.title, 200));
    const rowCount = (Array.isArray(p.tables) ? p.tables : []).reduce((a: number, t: any) => a + (Array.isArray(t && t.rows) ? t.rows.length : 0), 0);
    try { localStorage.setItem(IMMIGK, JSON.stringify({ at: Date.now(), kind: isParams ? 'params' : 'report', rows: isParams ? 0 : rowCount })); } catch (e) {}
  }
  // Guest Profile capture (feed v5.9): nationality and country of residence
  // live on the profile page, never on the reservation page. File them under
  // the guest's name on this device and enrich any stored reservation whose
  // name matches, so the guest sheet can fill Nationality / Origin of Travel.
  if (p.profile && (p.profile.nationality || p.profile.country)) {
    const nm = lstr(p.profile.name, 120);
    if (nm) {
      try { const store = JSON.parse(localStorage.getItem(PROFK) || '{}'); store[nm.toLowerCase()] = { nat: lstr(p.profile.nationality, 60), country: lstr(p.profile.country, 60), at: Date.now() }; localStorage.setItem(PROFK, JSON.stringify(store)); } catch (e) {}
      guestMem.forEach((g: any) => { if (g.guestName && namesMatch(nm, String(g.guestName))) { if (p.profile.nationality) g.nationality = lstr(p.profile.nationality, 60); if (p.profile.country) g.country = lstr(p.profile.country, 60); } }); persistNames();
    }
  }
  const asList = noList || isImmig ? null : pageAsList(p); if (asList && asList.rows.length) return acceptList(asList);
  const tables = (Array.isArray(p.tables) ? p.tables : []).slice(0, 8).map((t: any) => ({
    headers: (Array.isArray(t && t.headers) ? t.headers : []).slice(0, 60).map((h: any) => lstr(h, 80)),
    leadingExtraCols: Number(t && t.leadingExtraCols) || 0, section: lstr(t && t.section, 120),
    rows: (Array.isArray(t && t.rows) ? t.rows : []).slice(0, 500).map((r: any) => (Array.isArray(r) ? r : []).slice(0, 60).map((c: any) => lstr(c))).filter((r: any) => !chromeRow(r)),
  }));
  const kv = (a: any) => (Array.isArray(a) ? a : []).slice(0, 200).map((x: any) => ({ label: lstr(x && x.label, 120), value: lstr(x && x.value, 300) }));
  const secs = Array.isArray(p.sections) ? p.sections.slice(0, 40).map((s: any) => ({ title: lstr(s && s.title, 120), pairs: (Array.isArray(s && s.pairs) ? s.pairs : []).slice(0, 300).map((x: any) => ({ label: lstr(x && x.label, 120), value: lstr(x && x.value, 300), type: lstr(x && x.type, 10), dateColumn: !!(x && x.dateColumn), repeat: !!(x && x.repeat) })) })) : null;
  const rates = cleanRates(p.rates);
  const cr = p.credit && typeof p.credit === 'object' ? { creditLimit: lstr(p.credit.creditLimit, 20), creditLimitNum: typeof p.credit.creditLimitNum === 'number' ? p.credit.creditLimitNum : null, balance: lstr(p.credit.balance, 20), balanceNum: typeof p.credit.balanceNum === 'number' ? p.credit.balanceNum : null, paymentType: lstr(p.credit.paymentType, 40), overLimit: p.credit.overLimit === true } : null;
  const gj: any = p.generic && typeof p.generic === 'object' ? p.generic : null;
  const gen = gj ? { segs: (Array.isArray(gj.segments) ? gj.segments : []).slice(0, 8).map((x: any) => lstr(x, 80)), bc: lstr(gj.breadcrumb, 200), tabs: (Array.isArray(gj.tabs) ? gj.tabs : []).slice(0, 12).map((x: any) => lstr(x, 40)), pairs: (Array.isArray(gj.pairs) ? gj.pairs : []).slice(0, 150).filter((x: any) => x && x.label).map((x: any) => ({ label: lstr(x.label, 120), value: lstr(x.value, 300) })) } : null;
  const gtitle = gen && gen.segs.length ? gen.segs.slice(-2).join(' › ') : '';
  pagePending = { gen, credit: cr, rates, rateCmp: rates ? rateCompare({ rates, confKey: p.confKey }) : null, v2: !!secs, sections: secs || [], title: gtitle || lstr(p.title, 200), breadcrumb: lstr(p.breadcrumb, 200) || (gen ? gen.bc : ''), url: lstr(p.url, 200), tables, tiles: kv(p.tiles), fields: kv(p.fields), totalResults: Number(p.totalResults) || 0, truncated: !!p.truncated, warnings: (Array.isArray(p.warnings) ? p.warnings : []).slice(0, 20).map((w: any) => lstr(w, 200)), at: Date.now() };
  const key = pagePending.title + '|' + pagePending.breadcrumb; const ix = pages.findIndex((x) => x.key === key); pagePending.key = key;
  if (ix >= 0) { const old = pages[ix]; pagePending.prevDates = dateMap(old); pages.splice(ix, 1); } pages.unshift(pagePending); pages.length = Math.min(pages.length, 12); if (ix < 0) lastKind = 'page'; savePages();
  window.dispatchEvent(new Event('hub-page'));
  return true;
}


// Shift state from the extension (counts only, no names). Event-driven, no clock times.
const SSK = 'hub.shiftst.v1';
export function shiftStateLoad(): any { try { return JSON.parse(localStorage.getItem(SSK) || 'null'); } catch (e) { } return null; }
function acceptShiftEv(p: any): boolean {
  try {
    if (!p || p.type !== 'opera-shift' || p.v !== 1) return false;
    const ev = String(p.event || ''); if (!['start', 'resume', 'mid', 'pause', 'end'].includes(ev)) return false;
    const at = Date.parse(String(p.at || '')); if (!isFinite(at) || Math.abs(Date.now() - at) > 36 * 3600000) return false;
    const st = String((p.shift && p.shift.state) || ''); const state = ev === 'end' ? 'closed' : ev === 'pause' ? 'paused' : 'active';
    void st;
    const sa = p.shift && p.shift.startedAt ? Date.parse(String(p.shift.startedAt)) : NaN;
    const flat = (o: any, out: any) => { if (!o || typeof o !== 'object') return; Object.keys(o).slice(0, 80).forEach((k) => { const v = o[k]; if (!/^[A-Za-z0-9_.]{1,40}$/.test(k)) return; if (typeof v === 'number' && isFinite(v) && v >= 0 && v < 100000) out[k] = v; }); };
    const c = p.counts && typeof p.counts === 'object' ? p.counts : {};
    const counts: any = {}; Object.keys(c).slice(0, 12).forEach((k) => { if (!/^[A-Za-z0-9_.]{1,30}$/.test(k)) return; if (c[k] && typeof c[k] === 'object') { counts[k] = {}; flat(c[k], counts[k]); } });
    const prev = shiftStateLoad() || {};
    const o: any = { state, event: ev, at, startedAt: isFinite(sa) ? sa : (ev === 'start' ? at : prev.startedAt || 0), counts, seen: Date.now() };
    if (ev === 'end') o.endedAt = at; else if (ev === 'start') o.endedAt = 0; else o.endedAt = prev.endedAt || 0;
    localStorage.setItem(SSK, JSON.stringify(o));
    const day = dubaiDay(at);
    const d = counts.dashboard || {};
    if (ev === 'start' || ev === 'end') {
      const sh: any = { d: day }; const nn = (v: any) => (typeof v === 'number' ? v : undefined);
      sh.occRooms = nn(d['occ.rooms']); sh.persons = nn(d['occ.persons']); sh.vip = nn(d['occ.vip']); sh.inh = nn(d['inHouse.rooms']);
      Object.keys(sh).forEach((k) => sh[k] === undefined && delete sh[k]);
      if (Object.keys(sh).length > 1) shApply(sh);
      if (ev === 'start') ccStart(); else { const dd = deskDue(); ccEnd(dd.cases.length + dd.late.length, []); }
    }
    daySnapPut(day, { shst: o });
    window.dispatchEvent(new Event('hub-page')); window.dispatchEvent(new Event(EVT));
    return true;
  } catch (e) { return false; }
}
export function ShiftStateChip() {
  const [, bump] = useState(0);
  useEffect(() => { const f = () => bump((n) => n + 1); window.addEventListener('hub-page', f); return () => window.removeEventListener('hub-page', f); }, []);
  const s = shiftStateLoad(); const hm = (t: number) => (t ? dubaiHM(t) : '');
  // Phase 5: while a local shift is running, its single stored start (cc.cur.start) is the
  // start every surface shows — the chip and the Shift pane timer read the same value.
  const cc = ccLoad(); const startAt = cc.cur && !cc.cur.end ? cc.cur.start : (s ? s.startedAt : 0);
  const sameDay = s && dubaiDay(startAt || s.at) >= dubaiDay(Date.now() - 86400000);
  const lab = !s || !sameDay ? 'No shift detected' : s.state === 'active' ? 'Shift active' : s.state === 'paused' ? 'Shift idle, uncertain' : 'Shift closed';
  const sub = !s || !sameDay ? 'Waiting for the extension' : s.state === 'closed' ? 'Started ' + hm(s.startedAt) + ' \u00b7 last known snapshot ' + hm(s.endedAt || s.at) : 'Started ' + hm(startAt) + ' \u00b7 last event ' + hm(s.at);
  return <div className={'d-shst ' + (s && sameDay ? s.state : 'none')} role="status"><i /><b>{lab}</b><span>{sub} {'\u00b7'} Dubai time{s && sameDay ? ' \u00b7 Unattributed' : ''}</span><button type="button" className="d-shlink" onClick={() => openView('contract')}>Data contract</button>{isDemo() ? null : <button type="button" className="d-shlink" style={{ marginLeft: 12 }} onClick={enterDemo}>Try demo</button>}</div>;
}

let started = false;
export function startOperaReceiver() {
  if (started) return; started = true;
  const handle = (d: any, origin: string, source: any, t0: number) => {
    if (!d || typeof d !== 'object') return;
    // Bookmarklet: only from the OPERA origin. Chrome extension: runs inside this page, same origin only.
    // WhatsApp bookmarklet: only opera-chat payloads, only from web.whatsapp.com.
    const ok = (d.source === 'opera-bm' && origin === OPERA_ORIGIN) || (d.source === 'opera-ext' && origin === location.origin) || (d.source === 'opera-bm' && origin === WA_ORIGIN && d.payload && d.payload.type === 'opera-chat');
    if (ok && !d.payload && (d.bridge || d.shift || d.enroll)) {
      if (d.bridge) sfApply({ state: 'bridge', v: String(d.bridge) });
      else if (d.shift && typeof d.shift === 'object') sfApply(d.shift);
      else if (d.enroll && typeof d.enroll === 'object') erApply(d.enroll);
      return;
    }
    if (ok && d.payload && typeof d.payload === 'object') {
      if (isDemo() && d.payload.__demo !== true) return;
      const ty = d.payload.type;
      // Idempotency: a payload carrying an idm already seen is acked again and not processed twice.
      const idm = typeof d.payload.idm === 'string' && /^[A-Za-z0-9_-]{8,64}$/i.test(d.payload.idm) ? d.payload.idm : '';
      const mid = typeof d.payload.mid === 'string' ? d.payload.mid.slice(0, 64) : '';
      const ackMsg = mid ? { ack: true, mid } : { ack: true };
      if (idm) { try { const seen: string[] = JSON.parse(sessionStorage.getItem('hub.idm') || '[]'); if (seen.includes(idm)) { try { source.postMessage(ackMsg, origin); } catch (x) {} return; } seen.push(idm); sessionStorage.setItem('hub.idm', JSON.stringify(seen.slice(-300))); } catch (x) {} }
      takeClicks(d.payload); takeEnroll(d.payload);
      const good = ty === 'opera-dashboard' ? accept(d.payload) : ty === 'opera-reslist' ? acceptList(d.payload) : ty === 'opera-page' ? acceptPage(d.payload) : ty === 'opera-chat' ? acceptChat(d.payload) : ty === 'opera-enroll' ? acceptEnrollStatus(d.payload) : ty === 'opera-event' ? (d.payload && d.payload.event === 'enroll' ? acceptEnrollEv(d.payload) : acceptCheckin(d.payload)) : ty === 'opera-billing' ? acceptBilling(d.payload) : ty === 'opera-upsell' ? acceptUpsell(d.payload) : ty === 'opera-shift' ? acceptShiftEv(d.payload) : false;
      if (good) { (window as any).__opGot = true; requestAnimationFrame(() => requestAnimationFrame(() => { const ms = Math.round(performance.now() - t0); (window as any).__opTiming = { type: ty, ms }; try { console.debug('[hub] ' + ty + ' received to painted: ' + ms + ' ms'); } catch (x) {} })); try { source.postMessage(ackMsg, origin); } catch (x) {} }
    } else if (origin === OPERA_ORIGIN && d.type === 'text') accept(d);
  };
  window.addEventListener('message', (e: MessageEvent) => handle(e.data, e.origin, e.source, performance.now()));
  // Messages caught by the first script before the app started
  const q: any[] = (window as any).__opQ || []; (window as any).__opLive = true; (window as any).__opQ = [];
  q.forEach((m) => handle(m.data, m.origin, m.source, m.t0));
  seedDemo();
  // Fallback: payload in the URL fragment, already moved out of the address bar by host.js
  try {
    const raw = (window as any).__dHash as string | undefined;
    if (raw) { delete (window as any).__dHash; accept(JSON.parse(decodeURIComponent(escape(atob(raw.replace(/-/g, '+').replace(/_/g, '/')))))); }
  } catch (e) {}
  // Handshake: tell the opener (bookmarklet page) we are ready.
  try { if (window.opener && window.opener !== window) window.opener.postMessage({ ready: true }, OPERA_ORIGIN); } catch (e) {}
}

const nf = (n: any) => (typeof n === 'number' ? (Math.abs(n) >= 1000 ? Math.round(n).toLocaleString('en-US') : String(Math.round(n * 100) / 100)) : n === undefined || n === null ? '-' : String(n));
const pc = (n: any) => (typeof n === 'number' ? nf(n) + '%' : '-');
const label = (k: string) => k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
function Flat({ o }: { o: any }) { return <div className="op-flat">{Object.keys(o || {}).map((k) => typeof o[k] === 'object' ? null : <div key={k} className="st-row"><span>{label(k)}</span><b>{nf(o[k])}</b></div>)}</div>; }

export function DashCard() {
  const [d, setD] = useState<any>(loadDash);
  const [open, setOpen] = useState(false);
  useEffect(() => { const f = () => setD(loadDash()); window.addEventListener(EVT, f); const t = setInterval(f, 60000); return () => { window.removeEventListener(EVT, f); clearInterval(t); }; }, []);
  if (!d) return <section className="op-card"><div className="op-h"><b>Today dashboard</b></div><p className="st-m">No OPERA data yet. Use the OPERA button on your OPERA dashboard (Settings, OPERA button).</p></section>;
  const cap = typeof d.capturedAt === 'number' ? d.capturedAt : d.capturedAt ? Date.parse(d.capturedAt) : d.receivedAt;
  const age = isFinite(cap) ? Date.now() - cap : Infinity;
  const stale = age > 3 * 3600000;
  const ago = !isFinite(age) ? 'unknown time' : age < 60000 ? 'just now' : age < 3600000 ? Math.round(age / 60000) + ' min ago' : age < 86400000 ? Math.round(age / 3600000) + ' h ago' : Math.round(age / 86400000) + ' d ago';
  const p = d.projections || {}; const occ = p.occupiedTonight || {}; const a = d.arrivals || {}; const h = d.inHouse || {}; const v = d.vip || {}; const dp = d.departures || {}; const q = d.queue || {};
  const has = (x: any) => typeof x === 'number';
  const tiles: [string, any, string][] = [
    ['Occupancy', p.percentOccupied, pc(p.percentOccupied)], ['Rooms tonight', occ.rooms, nf(occ.rooms)], ['Persons', occ.persons, nf(occ.persons)], ['VIP tonight', occ.vip, nf(occ.vip)],
    ['Arrived / total', a.total, nf(a.arrived) + '/' + nf(a.total)], ['Still expected', a.expected, nf(a.expected)], ['In house rooms', h.rooms, nf(h.rooms)], ['Adults / children', h.adults, nf(h.adults) + ' / ' + nf(h.children)],
    ['ADR', p.adr, nf(p.adr)], ['RevPAR', p.revpar, nf(p.revpar)], ['Room revenue', p.roomRevenue, nf(p.roomRevenue)], ['Min available', p.minAvailableRooms, nf(p.minAvailableRooms)],
  ];
  const miss = tiles.some((x) => !has(x[1]));
  const grp = (o: any) => o && typeof o === 'object' ? Object.keys(o).filter((k) => has(o[k])).map((k) => label(k) + ' ' + nf(o[k])).join(' · ') : '-';
  return <section className="op-card">
    <div className="op-h"><b>Today dashboard</b>{stale ? <span className="op-badge stale">Stale</span> : <span className="op-badge ok">Fresh</span>}</div>
    <p className="st-m">{d.property ? d.property + ' · ' : ''}{d.date ? d.date + ' · ' : ''}Captured {ago}</p>
    <div className="op-grid">{tiles.map(([k, raw, txt]) => <div key={k} className="op-t"><small>{k}</small>{has(raw) ? <b>{txt}</b> : <b className="op-na">-</b>}</div>)}</div>
    {miss ? <p className="st-m">Some tiles are empty. On OPERA, scroll the dashboard so every tile loads, then press the button again.</p> : null}
    {Array.isArray(d.warnings) && d.warnings.length ? <p className="st-m">Notes from capture: {d.warnings.length}</p> : null}
    {stale ? <p className="st-m">This is older than 3 hours. Press the OPERA button again for fresh numbers.</p> : null}
    <button className="op-more" onClick={() => setOpen(!open)}>{open ? 'Hide all figures' : 'Show all figures'}</button>
    {open ? <div>
      <h4>Projections</h4><Flat o={p} />
      {['individuals', 'blocks', 'occupiedTonight'].map((k) => p[k] && typeof p[k] === 'object' ? <div key={k} className="st-row"><span>{label(k)}</span><b>{grp(p[k])}</b></div> : null)}
      {Array.isArray(d.vacantByStatus) && d.vacantByStatus.length ? <><h4>Vacant by status</h4>{d.vacantByStatus.map((n: any, i: number) => <div key={i} className="st-row"><span>Status {i + 1}</span><b>{nf(n)}</b></div>)}</> : null}
      {Array.isArray(d.byRoomType) && d.byRoomType.length ? <><h4>By room type{d.byRoomTypePartial ? ' (partial)' : ''}</h4>{d.byRoomType.map((r: any, i: number) => <div key={i} className="st-row"><span>{String(r.roomType || i + 1)}</span><b>{Array.isArray(r.counts) ? r.counts.map(nf).join(' · ') : '-'}</b></div>)}</> : null}
      <h4>Arrivals and in house</h4><Flat o={a} /><Flat o={h} />
      <h4>VIP</h4><Flat o={v} />
      <h4>Departures</h4><div className="st-row"><span>Expected</span><b>{grp(dp.expected)}</b></div><div className="st-row"><span>Checked out</span><b>{grp(dp.checkedOut)}</b></div>
      <h4>Queue</h4><Flat o={q} />
    </div> : null}
    <p className="st-m">Numbers only, kept on this device. Nothing is uploaded.</p>
  </section>;
}

export function OperaSettings() {
  const ref = React.useRef<HTMLAnchorElement>(null);
  const [msg, setMsg] = useState('');
  useEffect(() => { if (ref.current && BOOKMARKLET) ref.current.setAttribute('href', BOOKMARKLET); }, []);
  const copy = async () => {
    try { await navigator.clipboard.writeText(BOOKMARKLET); setMsg('Copied'); }
    catch (e) { const ta = document.createElement('textarea'); ta.value = BOOKMARKLET; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); setMsg('Copied'); } catch (x) { setMsg('Copy failed'); } ta.remove(); }
    setTimeout(() => setMsg(''), 2500);
  };
  return <section className="st-card"><h3>Send to Hub (OPERA button)</h3>
    <div className="st-btns"><button className="pri" onClick={copy}>{msg || 'Copy bookmarklet'}</button></div>
    <ol className="st-m op-steps">
      <li>On your PC in Microsoft Edge press Ctrl+Shift+O (Favorites), then Add favorite. Or press Ctrl+Shift+B to show the favorites bar, right-click it, and choose Add favorite.</li>
      <li>Name it "Send to Hub". Paste the copied code into the URL box. Save.</li>
      <li>In OPERA open the dashboard (or a reservation list) and scroll down once so every tile or row loads.</li>
      <li>Click the "Send to Hub" favorite. Allow pop-ups for OPERA the first time. The Hub opens with the data.</li>
    </ol>
    <p className="st-m">Chrome works the same way: Ctrl+Shift+O, Add new bookmark.</p>
    <p className="st-m">On a PC you can also drag this button to the bookmarks bar: <a ref={ref} className="op-bm" draggable onClick={(e) => e.preventDefault()}>Send to Hub</a></p>
    <p className="st-m">Only the OPERA page can send data here. Reservation lists keep guest names on this device only, never in the cloud or in Export backup, and they are deleted after 3 days.</p>
    <div className="st-btns"><button onClick={() => { clearNames(); setMsg('Names cleared'); setTimeout(() => setMsg(''), 2000); }}>Clear saved names</button></div>
  </section>;
}

const tsvEsc = (s: string) => String(s).replace(/[\t\r\n]+/g, ' ');
function TableView({ t, i, title }: { t: any; i: number; title?: string }) {
  const [q, setQ] = useState(''); const [sc, setSc] = useState(-1); const [asc, setAsc] = useState(true); const [msg, setMsg] = useState('');
  const n = Math.max(t.headers.length, ...t.rows.map((r: string[]) => r.length), 0);
  const heads = Array.from({ length: n }, (_, k) => t.headers[k] || '');
  let rows: string[][] = t.rows.filter((r: string[]) => !q || r.join(' ').toLowerCase().includes(q.toLowerCase()));
  if (sc >= 0) rows = [...rows].sort((a, b) => { const x = a[sc] || '', y = b[sc] || ''; const nx = parseFloat(x.replace(/,/g, '')), ny = parseFloat(y.replace(/,/g, '')); const c = !isNaN(nx) && !isNaN(ny) ? nx - ny : x.localeCompare(y); return asc ? c : -c; });
  const copy = async () => {
    const tsv = [heads.map(tsvEsc).join('\t'), ...rows.map((r) => heads.map((_, k) => tsvEsc(r[k] || '')).join('\t'))].join('\n');
    try { await navigator.clipboard.writeText(tsv); setMsg('Copied'); } catch (e) { const ta = document.createElement('textarea'); ta.value = tsv; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); setMsg('Copied'); } catch (x) { setMsg('Copy failed'); } ta.remove(); }
    setTimeout(() => setMsg(''), 2000);
  };
  return <div className="op-tbl"><div className="op-h"><b>{title || 'Table ' + (i + 1)}</b>{q ? <span className="st-m">{rows.length} of {t.rows.length} rows</span> : null}</div>
    <div className="op-tools"><input placeholder="Search this table" value={q} onChange={(e) => setQ(e.target.value)} /><button onClick={copy}>{msg || 'Copy as TSV'}</button></div>
    <div className="op-scroll"><table><thead><tr>{heads.map((h, k) => <th key={k} onClick={() => { if (sc === k) setAsc(!asc); else { setSc(k); setAsc(true); } }}>{h || '#'}{sc === k ? (asc ? ' ▲' : ' ▼') : ''}</th>)}</tr></thead>
      <tbody>{rows.slice(0, 300).map((r, ri) => <tr key={ri}>{heads.map((_, k) => <td key={k} className={/over limit/i.test(r[k] || '') ? 'over' : ''}>{r[k] || ''}</td>)}</tr>)}</tbody></table></div>
    {rows.length > 300 ? <p className="st-m">Showing the first 300 rows. Use search, or Copy as TSV for all {rows.length}.</p> : null}</div>;
}
const GROUPS: [string, RegExp][] = [
  ['Charges and payments', /total|deposit|balance|cost|amount|payment|tax|revenue|charge|rate|fee|AED|price|folio|paid|due/i],
  ['Guests', /adult|child|guest|name|vip|national|language|email|phone|person|pax|title|membership/i],
  ['Stay', /room|night|arriv|depart|check|eta|etd|date|stay|\bpackage|^\d{2}-\d{2}-\d{4}/i],
  ['Reservation', /confirm|status|reserv|type|source|code|company|market|channel|group|block|origin|agent|segment|booking|number/i],
];
function nice(l: string) { const m = l.match(/^(\d{2}-\d{2}-\d{4})([A-Za-z]{3})$/); return m ? 'Stay date ' + m[2] + ' ' + m[1] : l; }
function groupItems(items: { label: string; value: string }[]) {
  const seen: any = {}; const out: any = {}; const order = ['Reservation', 'Stay', 'Guests', 'Charges and payments', 'Other'];
  items.forEach((it) => {
    const lab = nice(it.label || '').trim(); const val = (it.value || '').trim(); if (!lab && !val) return;
    const k = lab.toLowerCase() + '\u0001' + val; if (seen[k]) return; seen[k] = 1;
    const g = (GROUPS.find(([, re]) => re.test(it.label || '')) || ['Other'])[0];
    (out[g] = out[g] || []).push({ label: lab || '-', value: val || '-' });
  });
  return order.filter((g) => out[g]).map((g) => [g, out[g]] as [string, any[]]);
}
function flatItems(items: { label: string; value: string }[]) {
  const seen: any = {}; const o: any[] = [];
  items.forEach((it) => { const lab = nice(it.label || '').trim(); const val = (it.value || '').trim(); if (!lab && !val) return; const k = lab.toLowerCase() + '\u0001' + val; if (seen[k]) return; seen[k] = 1; o.push({ label: lab || '-', value: val || '-' }); });
  return [['Details', o]] as [string, any[]][];
}
const isAmt = (x: any) => x.type === 'amount' || /^(AED|USD|EUR)?\s?-?[\d,]+\.\d{2}$/.test(x.value || '');
function PairGrid({ pairs }: { pairs: any[] }) {
  return <div className="op-pairs">{pairs.map((x, i) => <div key={i} className="op-pair"><small>{x.label || '-'}</small><span className={isAmt(x) ? 'amt' : ''}>{x.value || '-'}</span></div>)}</div>;
}
function ByDate({ pairs, prev }: { pairs: any[]; prev: any }) {
  const num = (s: string) => parseFloat(String(s).replace(/[^\d.\-]/g, ''));
  let last: number | null = null;
  const nightly = pairs.every((x) => isAmt(x));
  return <div><h4>{nightly ? 'Rates by date' : 'By date'}</h4><div className="op-scroll"><table><thead><tr><th>Date</th><th>{nightly ? 'Rate' : 'Value'}</th>{nightly ? <th>Change</th> : null}</tr></thead><tbody>{pairs.map((x, i) => {
    const n = num(x.value); let ch = ''; if (nightly && last !== null && !isNaN(n) && n !== last) ch = (n > last ? '▲ +' : '▼ ') + (Math.round((n - last) * 100) / 100); if (nightly && !isNaN(n)) last = n;
    const was = prev && prev[x.label] && prev[x.label] !== x.value ? 'was ' + prev[x.label] : '';
    return <tr key={i}><td>{x.label}</td><td className={nightly ? 'amt' : ''}>{x.value}</td>{nightly ? <td>{[ch, was].filter(Boolean).join(' · ') || '-'}</td> : null}</tr>;
  })}</tbody></table></div></div>;
}
const money = (n: number) => (Math.round(n * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// Momo's money standard (2026-12-07): a room's money is right when the
// reservation BALANCE equals the Rate Info total (Guest Pay Total when OPERA
// prints one, else its stated total, else the sum of the daily amounts),
// minus any deposit already paid. The overview total alone is not the judge.
// v3.1.3: every surface that prints "the Rate Info total" uses payTotalOf —
// the raw row sum (sumAmount) once read 600.60 on a 1-night stay because
// the feed had counted the night twice; it is now only the last fallback.
const aedNum = (v: any): number | null => { if (typeof v === 'number' && isFinite(v)) return v; if (typeof v === 'string') { const n = parseFloat(v.replace(/[^0-9.\-]/g, '')); return isFinite(n) ? n : null; } return null; };
const payTotalOf = (rinfo: any): number | null => { if (!rinfo) return null; const g = aedNum(rinfo.guestPay); if (g !== null) return g; const t = aedNum(rinfo.totalCost); if (t !== null) return t; return typeof rinfo.sumAmount === 'number' ? rinfo.sumAmount : null; };
// OPERA rounds each night's charges; over a stay the fils drift a little.
// Tolerance: at least AED 0.05, plus a fil per night - a real money error is
// a whole charge (tens of AED), never a few fils. (Live case 2026-12-07: the
// alert fired on AED 0.02 - pure rounding noise.)
const moneyTol = (res: any): number => { const n = parseInt(String((res && res.nights) || ''), 10); return Math.max(0.05, 0.01 * (isNaN(n) ? 1 : n)); };
// Mid-stay money (Momo, 2026-12-07): OPERA posts each night's charge at
// that night's audit, so a room 5 nights into a 7-night stay holds only the
// 5 posted nights in its balance - the other 2 nights are still to come and
// must NOT count as a difference. Split the Rate Info total by its daily
// rows: nights dated before today (Dubai) are posted, the rest are to come.
const staySplit = (rinfo: any): any => {
  const t = payTotalOf(rinfo); if (t === null) return null;
  const rows = rinfo && Array.isArray(rinfo.rows) ? rinfo.rows : [];
  const today = dubaiDay(Date.now());
  let posted = 0, all = 0, postedN = 0, totalN = 0;
  rows.forEach((rw: any) => { const a = aedNum(rw && rw.amount); if (a === null) return; all += a; totalN++; const dm = String((rw && rw.date) || '').match(/(\d{2})-(\d{2})-(\d{4})/); if (dm && (dm[3] + '-' + dm[2] + '-' + dm[1]) < today) { posted += a; postedN++; } });
  if (!totalN || all <= 0) return { total: t, postedShare: t, postedN: 0, totalN: 0, remaining: 0, remainingN: 0 };
  const postedShare = t * (posted / all);
  return { total: t, postedShare, postedN, totalN, remaining: t - postedShare, remainingN: totalN - postedN };
};
const balDiffOf = (res: any, rinfo: any): number => { const sp = staySplit(rinfo); if (!sp || !res) return 0; const b = typeof res.balanceNum === 'number' ? res.balanceNum : aedNum(res.balance); if (b === null) return 0; const dep = typeof res.depositPaymentsNum === 'number' ? res.depositPaymentsNum : (aedNum(res.depositPayments) || 0); const d = Math.abs(Math.abs(b) - Math.abs(sp.postedShare - dep)); return d > moneyTol(res) ? d : 0; };
const dlt = (n: number) => (n > 0 ? '+' : n < 0 ? '-' : '') + money(Math.abs(n));
export function RatesCard({ r, cmp }: { r: any; cmp?: any }) {
  if (!r) return null;
  const spread = (r.rateCodeSpread || []).length; const hasTable = !!(r.byDate && r.byDate.length) && !(r.summary && r.summary.min === r.summary.max && !(r.byDate || []).some((x: any) => !x.rate)); // identical nightly rates are one fact, shown once elsewhere
  const chips: [number, string][] = [[r.varies || 0, 'reservations with changing rates'], [spread, 'rate codes with different rates'], [r.zeroRate || 0, 'zero rate']];
  const shown = chips.filter(([n]) => n > 0);
  const s = r.summary; const flat = s && s.min === s.max;
  let last: number | null = null;
  const diffs = (r.changes || []).filter((c: any) => c.kind === 'summary-rate-differs');
  const nothing = !shown.length && !hasTable && !cmp && !diffs.length && !(r.totalCheck && r.totalCheck.diff);
  if (nothing) return null;
  return <div className="op-rates"><h4>Rate changes</h4>
    {shown.length ? <div className="op-strip">{shown.map(([n, l], i) => <span key={i}><b>{n}</b> {l}</span>)}</div> : null}
    {cmp && ((cmp.changed && cmp.changed.length) || (cmp.was !== undefined && cmp.now !== undefined && cmp.was !== cmp.now)) ? <p className="st-m">{cmp.changed && cmp.changed.length ? 'Since the last read: ' + cmp.changed.map((x: any) => x.date + ' was ' + money(x.was) + ', now ' + money(x.now)).join('; ') + '.' : 'Average rate was ' + money(cmp.was) + ', now ' + money(cmp.now) + '.'}</p> : null}
    {s && hasTable && !flat ? <p className="st-m">Lowest {money(s.min)}, highest {money(s.max)}, average {money(s.avg)}.</p> : null}
    {hasTable ? <div className="op-scroll"><table><thead><tr><th>Date</th><th>Rate</th><th>Change</th></tr></thead><tbody>{r.byDate.map((x: any, i: number) => { const d = last === null ? 0 : x.rate - last; last = x.rate; return <tr key={i}><td>{x.date}{x.rateCode ? ' · ' + x.rateCode : ''}</td><td className="amt">{money(x.rate)}</td><td className={d > 0 ? 'up' : d < 0 ? 'down' : ''}>{d ? dlt(d) + ' AED' : '-'}</td></tr>; })}</tbody></table></div> : null}
    {diffs.map((c: any, i: number) => <p key={i} className="op-warn">The summary rate {money(c.rate)} differs from {c.nightsDifferent} night(s){c.dates && c.dates.length ? ': ' + c.dates.join(', ') : ''}.</p>)}
    {r.totalCheck && r.totalCheck.diff ? <p className="op-warn">Nights add up to {money(r.totalCheck.sumOfNights)} but Total Cost of Stay is {money(r.totalCheck.totalCostOfStay)} (difference {dlt(r.totalCheck.diff)} AED). {r.totalCheck.note}</p> : null}
    {!hasTable ? (r.rateCodeSpread || []).map((x: any, i: number) => <p key={i} className="st-m">{x.rateCode}: {x.rates.map((y: any) => money(y.rate) + ' x ' + y.count).join(', ')}</p>) : null}
  </div>;
}
function CreditBlock({ c }: { c: any }) {
  if (!c || (!c.creditLimit && c.creditLimitNum === null && !c.paymentType)) return null;
  const diff = c.overLimit && c.balanceNum !== null && c.creditLimitNum !== null ? money(c.balanceNum - c.creditLimitNum) : '';
  return <div className="op-sec"><h4>Money</h4>{c.overLimit ? <p className="op-warn">Balance {c.balance || money(c.balanceNum || 0)} is over the credit limit {c.creditLimit || money(c.creditLimitNum || 0)}{diff ? ' by ' + diff + ' AED' : ''}.</p> : null}<PairGrid pairs={[{ label: 'Credit limit', value: c.creditLimit || (c.creditLimitNum !== null ? money(c.creditLimitNum) : '-'), type: 'amount' }, { label: 'Balance', value: c.balance || (c.balanceNum !== null ? money(c.balanceNum) : '-'), type: 'amount' }, ...(c.paymentType ? [{ label: 'Payment type', value: c.paymentType }] : [])]} /></div>;
}
function GenBlock({ g }: { g: any }) {
  if (!g) return null; const seen: any = {};
  const pairs = g.pairs.filter((x: any) => { const k = x.label + '\u0001' + x.value; if (seen[k]) return false; seen[k] = 1; return true; });
  return <div className="d-gen">{g.tabs.length ? <div className="d-filters">{g.tabs.map((t: string) => <span key={t} className="d-chip">{t}</span>)}</div> : null}{pairs.length ? <div>{pairs.map((x: any, i: number) => <div className="d-kv" key={i}><span>{x.label}</span><b>{x.value}</b></div>)}</div> : null}</div>;
}
function PageV2({ p, close }: { p: any; close: () => void }) {
  const seen: any = {};
  const names = p.sections.map((s: any) => s.title);
  const dates = p.sections.flatMap((s: any) => s.pairs.filter((x: any) => x.dateColumn));
  const orphan = p.tables.map((t: any, i: number) => [t, i] as [any, number]).filter(([t]) => !names.includes(t.section));
  return <section className="op-card op-page"><div className="op-h"><b>{p.title || 'Captured page'}</b><button className="op-x" onClick={close}>Close</button></div>
    {p.breadcrumb ? <p className="st-m">{p.breadcrumb}</p> : null}
    {p.warnings.map((w: string, i: number) => <p key={i} className="op-warn">{w}</p>)}
    {p.truncated ? <p className="op-warn">Not everything was captured. Scroll the OPERA page and send again.</p> : null}
    <GenBlock g={p.gen} />
    <CreditBlock c={p.credit} />
    {!p.credit && (() => { const all = p.sections.flatMap((s: any) => s.pairs); const f = (re: RegExp) => all.find((x: any) => re.test(x.label || '')); const b = pnum(f(/^balance$/i)?.value), c = pnum(f(/credit limit/i)?.value); return b !== null && c !== null && c > 0 && b > c ? <p className="op-warn">Balance {money(b)} is over the credit limit {money(c)} by {money(b - c)} AED.</p> : null; })()}
    {p.sections.map((s: any, si: number) => {
      const skipDates = !!(p.rates && p.rates.byDate && p.rates.byDate.length) || true;
      const pairs = s.pairs.filter((x: any) => { if (x.dateColumn || x.repeat) return false; const k = (x.label || '').toLowerCase() + '\u0001' + (x.value || ''); if (seen[k]) return false; seen[k] = 1; return true; });
      const tbs = p.tables.map((t: any, i: number) => [t, i] as [any, number]).filter(([t]) => t.section === s.title);
      if (!pairs.length && !tbs.length) return null;
      return <div key={si} className="op-sec"><h4>{s.title || 'Details'}</h4>{pairs.length ? <PairGrid pairs={pairs} /> : null}{tbs.map(([t, i]) => <TableView key={i} t={t} i={i} />)}</div>;
    })}
    <RatesCard r={p.rates} cmp={p.rateCmp} />
    {dates.length && !(p.rates && p.rates.byDate.length) ? <ByDate pairs={dates} prev={p.prevDates} /> : null}
    {orphan.map(([t, i]) => <TableView key={i} t={t} i={i} />)}
    <p className="st-m">Kept in memory on this device only. It disappears when you close or reload.</p></section>;
}

const copyText = async (t: string) => { try { await navigator.clipboard.writeText(t); return true; } catch (e) { try { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); document.body.removeChild(ta); return ok; } catch (x) { return false; } } };
function ResView({ p, close }: { p: any; close: () => void }) {
  const r = p.res; const [msg, setMsg] = useState('');
  const over = r.overLimit || (typeof r.balanceNum === 'number' && typeof r.creditLimitNum === 'number' && r.creditLimitNum > 0 && r.balanceNum > r.creditLimitNum);
  const rc = pages.find((x) => x.kind === 'rateinfo'); const ch = rc ? rateChanges(rc.days) : [];
  const rows: [string, string][] = ([['Guest', r.guestName], ['Phone', r.phone], ['Stay', [r.arrivalDate || r.arrival, r.departureDate || r.departure].filter(Boolean).join(' to ') + (r.nights ? ' · ' + r.nights + ' nights' : '')], ['Guests', (r.adults ? r.adults + ' adults' : '') + (r.children && r.children !== '0' ? ', ' + r.children + ' children' : '')], ['Room type', r.roomType], ['Room type to charge', r.roomTypeToCharge && r.roomTypeToCharge !== r.roomType ? r.roomTypeToCharge : ''], ['Rate', [r.rate, r.rateCode && 'code ' + r.rateCode].filter(Boolean).join(' · ')], ['Fixed rate', r.fixedRate], ['Travel agent', r.travelAgent], ['Booked via', [r.source, r.market].filter(Boolean).join(' · ')], ['Company', r.company], ['Purpose of stay', r.purposeOfStay], ['Status', r.status], ['Arrival time', r.eta], ['Departure time', r.etd], ['VIP', r.vip], ['Membership', [r.membership, r.membershipLevel, r.membershipType, r.membershipNumber].filter(Boolean).join(' · ')], ['Nationality', r.nationality || r.countryCode], ['Email', r.email], ['ACDC card', r.acdcCard], ['TARS reference', r.tarsRef], ['GDS locator', r.gdsLocator], ['Main CRO', r.mainCro], ['Sub CRO', r.subCro], ['Special requests', r.specialRequests], ['Payment type', r.payment]] as [string, string][]).filter((x) => x[1]);
  const doCopy = async (what: string, v: string) => setMsg((await copyText(v)) ? what + ' copied' : 'Copy failed. Press and hold the text instead.');
  return <section className="d-res">
    <div className="op-h"><h1 className="d-h1">{r.room ? 'Room ' + r.room : 'Reservation'}</h1><button className="op-x" onClick={close}>Close</button></div>
    <p className="d-sub">{r.confirmation ? 'Confirmation ' + r.confirmation : ''}{p.parent ? ' · From ' + p.parent : ''}</p>
    {over ? <div className="d-alert r">Balance {r.balance} is over the credit limit {r.creditLimit}.</div> : null}
    {ch.length ? <div className="d-alert a">Rate changes between days: {ch.length}. See Rate info.</div> : null}
    {(() => { const bd = balDiffOf(r, p.rinfo); return bd ? <div className="d-alert a">By your standard, this room's money does not add up: the balance ({r.balance}) differs from what should be posted by now (the Rate Info total for the nights already posted, minus deposits) by AED{bd.toFixed(2)}. Check the reservation in OPERA.</div> : null; })()}
    {(() => { const sp = p.rinfo ? staySplit(p.rinfo) : null; return sp && sp.remainingN > 0 ? <p className="op-warn">Still to come: {sp.remainingN} of {sp.totalN} nights (about AED{sp.remaining.toFixed(2)} of the Rate Info total) are not posted yet — the balance is only expected to hold the {sp.postedN} posted night{sp.postedN === 1 ? '' : 's'}.</p> : null; })()}
    {(() => { const s = p.rinfo ? payTotalOf(p.rinfo) : null; const t = typeof r.totalCostNum === 'number' ? r.totalCostNum : null; return s !== null && t !== null && Math.abs(s - t) > moneyTol(r) ? <p className="op-warn">Note: OPERA's overview total ({r.totalCost}) differs from the Rate Info total (AED{s.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}) by AED{Math.abs(t - s).toFixed(2)} — the balance is the judge, not the overview.</p> : null; })()}
    <div className="d-grp"><span>Guest and stay</span></div>
    {rows.map(([k, v]) => <div className="d-kv" key={k}><span>{k}</span><b>{v}</b></div>)}
    {(r.balance || r.creditLimit || r.totalCost || r.depositPayments) ? <div><div className="d-grp"><span>Money</span></div>{r.balance ? <div className="d-kv"><span>Balance</span><b>{r.balance}</b></div> : null}{r.creditLimit ? <div className="d-kv"><span>Credit limit</span><b>{r.creditLimit}</b></div> : null}{r.totalCost ? <div className="d-kv"><span>Total cost of stay</span><b>{r.totalCost}</b></div> : null}{r.depositPayments ? <div className="d-kv"><span>Deposit payments</span><b>{r.depositPayments}</b></div> : null}</div> : null}
    {p.rinfo && p.rinfo.rows.length ? <div><div className="d-grp"><span>Daily rates (Rate info)</span></div>
      {p.rinfo.sumOk === false ? <div className="d-alert a">The daily amounts add up to {p.rinfo.sumAmount !== undefined ? p.rinfo.sumAmount.toFixed(2) : '?'}, not the total cost {p.rinfo.totalCost || ''}. Check the rate popup in OPERA.</div> : null}
      <div className="op-scroll"><table><thead><tr><th>Date</th><th>Rate code</th><th>Package</th><th>Sub total</th><th>Amount</th></tr></thead><tbody>{p.rinfo.rows.map((x: any, i: number) => <tr key={i}><td>{x.date}</td><td>{x.rateCode}</td><td>{x.package}</td><td>{x.subTotal}</td><td>{x.amount}</td></tr>)}</tbody></table></div></div> : null}
    {p.fcharges && p.fcharges.length ? <div><div className="d-grp"><span>Fixed charges</span></div>
      <div className="op-scroll"><table><thead><tr><th>Charge</th><th>Amount</th><th>Frequency</th><th>From</th><th>To</th><th></th></tr></thead><tbody>{p.fcharges.map((x: any, i: number) => <tr key={i}><td>{x.desc}</td><td>{x.amount}</td><td>{x.freq}</td><td>{x.begin}</td><td>{x.end}</td><td>{fcIsUpsell(x.desc) ? (fcFiled(r, x) ? <span className="st-m">In the sheet</span> : <button type="button" className="al-act" onClick={() => fileFixedUpsells(r, [x])}>Add to Upsell Sheet</button>) : null}</td></tr>)}</tbody></table></div>
      <p className="st-m">Only the upsells you add land in the Upsell Sheet - opening a room adds nothing.</p></div> : null}
    {p.links && p.links.length ? <p className="st-m">Sections available in OPERA: {p.links.join(', ')}.</p> : null}
    <div className="d-btnrow">{r.phone ? <button onClick={() => doCopy('Phone', r.phone)}>Copy phone</button> : null}{r.email ? <button onClick={() => doCopy('Email', r.email)}>Copy email</button> : null}{r.nationality ? <button onClick={() => doCopy('Nationality', r.nationality)}>Copy nationality</button> : null}</div>
    {msg ? <p className="st-m">{msg}</p> : null}
    <p className="st-m">Saved on this device only, so it is still here when you come back. Never uploaded, never synced, never in backups.</p>
  </section>;
}
const rateChanges = (days: any[]) => { const out: any[] = []; for (let i = 1; i < days.length; i++) { const a = days[i - 1].rateNum, b = days[i].rateNum; if (typeof a === 'number' && typeof b === 'number' && a !== b) out.push({ date: days[i].date, diff: Math.round((b - a) * 100) / 100 }); } return out; };
function RateView({ p, close }: { p: any; close: () => void }) {
  const ch = rateChanges(p.days); const chBy: any = {}; ch.forEach((c) => { chBy[c.date] = c.diff; });
  const nums = p.days.map((d: any) => d.rateNum).filter((x: any) => typeof x === 'number');
  const rv = pages.find((x) => x.kind === 'reservation'); const rr = rv && rv.res.rateNum; const diffRes = typeof rr === 'number' ? p.days.filter((d: any) => typeof d.rateNum === 'number' && d.rateNum !== rr).length : 0;
  return <section className="d-res">
    <div className="op-h"><h1 className="d-h1">Rate info</h1><button className="op-x" onClick={close}>Close</button></div>
    <p className="d-sub">{p.days.length} nights{nums.length ? ' · lowest ' + nf(Math.min(...nums)) + ' · highest ' + nf(Math.max(...nums)) : ''}</p>
    {ch.length ? <div className="d-alert a">The rate changes between days: {ch.length} {ch.length === 1 ? 'time' : 'times'}.</div> : <div className="d-alert g">Same rate every night.</div>}
    {diffRes ? <div className="d-alert a">{diffRes} {diffRes === 1 ? 'night differs' : 'nights differ'} from the reservation rate ({nf(rr)}).</div> : null}
    <div className="d-grp"><span>Date</span><span>Rate</span></div>
    {p.days.map((d: any, i: number) => <div className="d-kv" key={i}><span>{d.date}</span><b>{d.rate || '-'}{chBy[d.date] !== undefined ? <i className={'d-chg ' + (chBy[d.date] > 0 ? 'up' : 'dn')}>{chBy[d.date] > 0 ? '▲ +' : '▼ -'}{nf(Math.abs(chBy[d.date]))}</i> : null}</b></div>)}
    <p className="st-m">Saved on this device only.</p>
  </section>;
}

function PageView({ p, close }: { p: any; close: () => void }) {
  if (p.v2) return <PageV2 p={p} close={close} />;
  const secs = React.useMemo(() => flatItems([...p.fields, ...p.tiles]), [p]); // same order as OPERA sent them
  return <section className="op-card op-page"><div className="op-h"><b>{p.title || 'Captured page'}</b><button className="op-x" onClick={close}>Close</button></div>
    {p.breadcrumb ? <p className="st-m">{p.breadcrumb}</p> : null}
    {p.warnings.map((w: string, i: number) => <p key={i} className="op-warn">{w}</p>)}
    {p.truncated ? <p className="op-warn">Not everything was captured. Scroll the OPERA page and send again.</p> : null}
    <GenBlock g={p.gen} />
    <CreditBlock c={p.credit} />
    <RatesCard r={p.rates} cmp={p.rateCmp} />
    {secs.map(([g, its]) => <div key={g}><h4>{g}</h4><PairGrid pairs={its} /></div>)}
    {p.tables.map((t: any, i: number) => <TableView key={i} t={t} i={i} />)}
    <p className="st-m">Kept in memory on this device only. It disappears when you close or reload.</p></section>;
}
const pnum = (s: any) => { const n = parseFloat(String(s ?? '').replace(/[^\d.\-]/g, '')); return isNaN(n) ? null : n; };
const isOver = (x: any) => { if (x.overLimit === true) return true; const b = typeof x.balanceNum === 'number' ? x.balanceNum : pnum(x.balance); const c = typeof x.creditLimitNum === 'number' ? x.creditLimitNum : pnum(x.creditLimit); return b !== null && c !== null && c > 0 && b > c; };
const LH = ['Room', 'Balance', 'Credit Limit', 'Rate', 'ETD', 'Company', 'Name', 'Confirmation', 'Adults', 'Children', 'Travel Agent', 'Nights', 'Source', 'Rate Code', 'Reservation Type', 'Arrival', 'Departure', 'Property'];
const LTITLE: any = { arrivals: 'Arrivals', departures: 'Departures', inhouse: 'In house', search: 'Reservation search' };
const hhmm = (s: any) => { const m = String(s || '').match(/(\d{1,2}):(\d{2})\s*(am|pm)?/i); if (!m) return null; let h = +m[1]; const mi = +m[2]; if (m[3]) { const pm = /pm/i.test(m[3]); if (pm && h < 12) h += 12; if (!pm && h === 12) h = 0; } return h * 60 + mi; };
const dueRow = (x: any) => { const b = typeof x.balanceNum === 'number' ? x.balanceNum : pnum(x.balance); return (b !== null && b > 0) || isOver(x); };
const hourRow = (x: any) => { const t = hhmm(x.etd); if (t === null) return false; const now = dubaiMinutes(Date.now()); return t >= now && t <= now + 60; };
// VIP by code (Momo, 2026-12-07): membership/VIP codes A2 to A6 are VIP;
// A1 is a basic member, not a VIP. The code may ride the VIP field, the
// membership type or the membership level, depending on the OPERA view.
const vipCodeOf = (x: any): string => { const cands = [x && x.vip, x && x.membership, x && x.membershipType, x && x.memLevel]; for (const c of cands) { const s = String(c || '').trim().toUpperCase(); if (/^A[2-6]$/.test(s)) return s; } return ''; };
const flagsOf = (x: any) => { const t = [x.specials, x.status, x.resType].filter(Boolean).join(' '); return { early: /early\s*(check|c\/?i|arriv)/i.test(t), late: /late\s*(check|c\/?o|dep)/i.test(t), noShow: /no[\s-]?show/i.test(t), burn: x.burnPoints === true || /burn\s*-?\s*points?/i.test([x.specials, x.specialRequests, x.notes, x.comments].filter(Boolean).join(' ')), vip: (!!x.vip && !/^(0|no|none|-)$/i.test(String(x.vip))) || !!vipCodeOf(x), req: !!x.specials }; };
const anyFlag = (x: any) => { const f = flagsOf(x); return f.early || f.late || f.noShow || f.vip || f.req || f.burn; };
const FLT: any = { all: () => true, due: dueRow, hour: hourRow, flag: anyFlag, left: (x: any) => !x.ciBy && !isDeparted(x) && !x.cancelled && !x.noShow && x.extended !== true, arrived: (x: any) => !!x.ciBy || isDeparted(x) };
const roomsOf = (rows: any[], n = 4) => rows.slice(0, n).map((x) => x.room).filter(Boolean).join(', ') + (rows.length > n ? ' +' + (rows.length - n) : '');
const chips = (x: any) => { const f = flagsOf(x); const c: string[] = []; if (f.vip) c.push('VIP ' + x.vip); if (f.early) c.push('Early check-in'); if (f.late) c.push('Late check-out'); if (f.noShow) c.push('No-show'); if (f.burn) c.push('Burn points'); const sp = x.specials && !(f.early || f.late || f.noShow || f.burn) ? String(x.specials).slice(0, 60) : ''; const via = [x.source && 'Via ' + x.source, x.rateCode && 'Rate code ' + x.rateCode, x.agent && 'Agent ' + x.agent].filter(Boolean) as string[]; return c.length || sp || via.length ? <span className="d-chips">{c.map((t) => <i key={t}>{t}</i>)}{via.map((t) => <i key={t} className="via">{t}</i>)}{sp ? <i className="sp">{sp}</i> : null}</span> : null; };
const FLBL: any = { name: 'names', room: 'rooms', company: 'company', source: 'source', rateCode: 'rate code', agent: 'agent', balance: 'balance', rate: 'rate', eta: 'ETA', etd: 'ETD', arrival: 'arrival', departure: 'departure' };
const extLine = (lt: string) => { const e = listExt[lt]; if (!e) return ''; const hm = e.t ? new Date(e.t).toTimeString().slice(0, 5) : ''; const parts = ['Read by extension ' + (e.v || '?') + (hm ? ' at ' + hm : '')]; if (e.fill) { const tot = e.fill.rows !== undefined ? e.fill.rows : e.total; ['name', 'room', 'company', 'source', 'rateCode', 'agent'].forEach((k) => { if (e.fill[k] !== undefined) parts.push(FLBL[k] + ' ' + e.fill[k] + '/' + tot); }); } else { if (e.name !== undefined) parts.push('names ' + e.name + '/' + e.total); if (e.room !== undefined) parts.push('rooms ' + e.room + '/' + e.total); } if (e.mh !== undefined && e.hc !== undefined) parts.push('headers matched ' + e.mh + ' of ' + e.hc); if (e.sf) parts.push(e.sf.error ? 'check-in status: ' + e.sf.error : 'check-in status: ' + (e.sf.checkedIn || 0) + ' checked in (from status text ' + (e.sf.statusText || 0) + ', from badge ' + (e.sf.badge || 0) + ')'); if (clickStore.on !== undefined) parts.push('Click log: ' + (clickStore.on ? 'on' : 'off') + ', ' + (clickStore.count || 0) + ' logged'); return parts.join(' · '); };
const fillCounts = (lt: string) => { const L = lists[lt]; if (!L) return ''; const rs: any[] = L.baseRows || L.rows || []; const c = (f: (r: any) => any) => rs.filter((r) => f(r)).length; return 'Filled from list columns (counts of ' + rs.length + ' rows): email ' + c((r) => r.email) + ', purposeOfStay ' + c((r) => r.purposeOfStay) + ', payment ' + c((r) => r.payment) + ', nat ' + c((r) => r.nat) + ', country ' + c((r) => r.country) + ', vip ' + c((r) => r.vip) + ', market ' + c((r) => r.market) + ', notes ' + c((r) => r.specialRequests || r.specials) + ', membership ' + c((r) => r.membership); };
const diagText = (lt: string) => { const e = listExt[lt]; if (!e) return ''; const L = lists[lt]; return ['Front Desk Hub extension diagnostics (no guest data)', 'List: ' + lt, 'Extension: ' + (e.v || '?'), 'Rows: ' + (L ? L.rows.length : e.total) + (L && L.total ? ' of ' + L.total : ''), extLine(lt), extMore(lt), e.ht ? 'Header texts: ' + e.ht.join(' | ') : '', e.bd ? 'Badge diagnostics: ' + e.bd : '', e.cs ? 'Cell shapes: ' + e.cs : '', e.nm ? 'Name-miss diagnostics: ' + e.nm : '', e.sd ? 'Scroll diagnostics: ' + e.sd : '', e.lf ? 'List footer: ' + e.lf : '', e.cl ? 'Extension click log: ' + (e.cl.on ? 'on' : 'off') + ', sent ' + e.cl.count + ', seen ' + e.cl.seen + ', labelled ' + e.cl.labelled + ', unlabelled ' + e.cl.unlabelled : '', fillCounts(lt), clickStore.on !== undefined ? 'Click log: ' + (clickStore.on ? 'on' : 'off') + ', ' + (clickStore.count || 0) + ' logged (labels stay on this device, not in this report)' : '', lt === 'arrivals' && L && L.sig ? 'Check-in split: ' + ciFoot(L) : ''].filter(Boolean).join('\n'); };
const extMore = (lt: string) => { const e = listExt[lt]; if (!e) return ''; const p: string[] = []; if (e.fill) { const tot = e.fill.rows !== undefined ? e.fill.rows : e.total; ['balance', 'rate', 'eta', 'etd', 'arrival', 'departure'].forEach((k) => { if (e.fill[k] !== undefined) p.push(FLBL[k] + ' ' + e.fill[k] + '/' + tot); }); } if (e.pj) p.push('room join: ' + Object.entries(e.pj).map(([k, v]) => k + ' ' + v).join(', ')); if (e.hs) p.push('side scroll: ' + e.hs); return p.join(' · '); };
// A captured reservation belongs to its room's own row in its own list (Momo, 2026-12-06):
// match by confirmation first, then by room number, so the details sit in the row itself.
const resForRow = (x: any) => (x.conf ? pages.find((pg: any) => pg.kind === 'reservation' && pg.res && String(pg.res.confirmation) === String(x.conf)) : null) || (x.room ? pages.find((pg: any) => pg.kind === 'reservation' && pg.res && rn0(pg.res.room) === rn0(x.room)) : null) || null;
function ListRow({ x, tog, openRoom }: { x: any; tog?: { label: string; on: () => void }; openRoom?: (x: any) => void }) {
  const due = dueRow(x);
  // Phase 3: every row opens a detail panel (room, status, expected times, purpose, VIP).
  const [open, setOpen] = useState(false);
  const f = flagsOf(x);
  const status = x.ciBy ? 'Checked in' : isDeparted(x) ? 'Checked out' : x.extended ? 'Extended stay' : x.cancelled ? 'Cancelled' : x.noShow ? 'No-show' : x.status || x.statusHint || '-';
  const kv = (a: string, b: any) => (b === undefined || b === null || b === '' ? null : <div className="d-kv" key={a}><span>{a}</span><b>{String(b)}</b></div>);
  const guests = (Number(x.adults) || 0) + (Number(x.children) || 0) ? (Number(x.adults) || 0) + ' adults' + ((Number(x.children) || 0) ? ', ' + x.children + ' children' : '') : '';
  return <><div className="d-row" role="button" tabIndex={0} aria-expanded={open} title="Tap for details" onClick={() => setOpen(!open)} onKeyDown={(e) => { if (e.key === 'Enter') setOpen(!open); }}><div className={'d-rn' + (due ? ' due' : '')}>{x.room || '-'}</div>
    <div className="d-nm"><b>{x.name || '-'}</b><small>{x.company || 'No company'}{x.etd ? ' · ETD ' + x.etd : ''}{x.eta ? ' · ETA ' + x.eta : ''}{x.roomType ? ' · Type ' + x.roomType : ''}{x.queue ? ' · Queue ' + x.queue : ''}{x.resType ? ' · ' + x.resType : ''}{x.roomStatus ? ' · Room ' + x.roomStatus : ''}{x.locked ? ' · Room locked' : ''}{x.rateIcon ? ' · Rate changed' : ''}</small>{x.contact ? <small>{[x.contact.nationality, x.contact.phone, x.contact.email].filter(Boolean).join(' · ')}</small> : null}{resForRow(x) ? <small className="d-src">Reservation details saved — tap the row</small> : null}{x.fromArrivals ? <small className="d-src">Checked in from Arrivals</small> : null}{x.fs && x.fs.length ? <small className="d-src">{x.fs[0] === 'all' ? 'From file only' : 'Filled in: ' + x.fs.slice(0, 2).join(', ') + (x.fs.length > 2 ? ' +' + (x.fs.length - 2) : '')}</small> : null}{chips(x)}</div>
    <div className="d-am"><b>{x.balance || '0.00'}</b>{isOver(x) ? <span className="d-badge">Over limit{x.creditLimit ? ' ' + x.creditLimit : ''}</span> : <small>{x.rate || ''}</small>}</div>{tog ? <button type="button" className="op-x d-tog" onClick={(e) => { e.stopPropagation(); tog.on(); }}>{tog.label}</button> : null}{x.ciBy ? <span className="d-badge">Arrived</span> : null}{isDeparted(x) ? <span className="d-badge">Departed</span> : null}{x.ciBy && x.ciBy !== 'manual' ? <small className="d-src">Checked in: {x.ciBy === 'ext' ? 'extension status' : x.ciBy === 'inhouse' ? 'on In house list' : 'opened reservation'}</small> : x.ciBy === 'manual' ? <small className="d-src">Checked in: marked by you</small> : null}{x.ciUnknown ? <small className="d-src">No check-in signal</small> : null}</div>
  {open ? <div className="d-rowdet">{kv('Room', x.room || 'Not assigned yet')}{kv('Status', status)}{kv('ETA', x.eta || x.arrTime)}{kv('ETD', x.etd)}{kv('Arrival', x.arrival)}{kv('Departure', x.departure)}{kv('Nights', x.nights)}{kv('Guests', guests)}{kv('Purpose of stay', x.purposeOfStay)}{kv('VIP', f.vip ? (x.vip || 'VIP') : '')}{kv('Room status', x.roomStatus)}{kv('Room type', x.roomType)}{kv('Rate', x.rate)}{kv('Rate code', x.rateCode)}{kv('Balance', x.balance)}{kv('Source', x.source || x.agent)}{kv('Company', x.company)}{kv('Special requests', x.specials || x.specialRequests)}
    {(() => { const rp = resForRow(x); if (!rp) return null; const r = rp.res; const at = rp.at ? new Date(rp.at).toTimeString().slice(0, 5) : ''; return <div className="d-resdet"><div className="d-grp"><span>From the OPERA reservation{at ? ' · read ' + at : ''}</span></div>{kv('Guest', r.guestName)}{kv('Total cost of stay', r.totalCost)}{kv('Credit limit', r.creditLimit)}{kv('Deposit payments', r.depositPayments)}{kv('Room type to charge', r.roomTypeToCharge && r.roomTypeToCharge !== r.roomType ? r.roomTypeToCharge : '')}{kv('Membership', [r.membership, r.membershipType, r.membershipNumber].filter(Boolean).join(' · '))}{kv('Travel agent', r.travelAgent)}{kv('Payment', r.payment)}{kv('Purpose of stay', r.purposeOfStay)}{kv('Special requests (OPERA)', r.specialRequests)}<div className="st-btns"><button type="button" className="d-ko" onClick={() => window.dispatchEvent(new CustomEvent('hub-open-res', { detail: rp.key }))}>Open full reservation details</button></div></div>; })()}
    {x.room && openRoom ? <div className="st-btns"><button type="button" className="d-ko" onClick={() => openRoom(x)}>Open Room 360 for {x.room}</button></div> : null}</div> : null}</>;
}
function ListView({ lt, l, close, flt, setFlt, go }: { lt: string; l: any; close: () => void; flt: string; setFlt: (f: string) => void; go: (k: string) => void }) {
  const fullArr = lt === 'arrivals' && Array.isArray(l.baseRows) && l.baseRows.length > l.rows.length;
  const depSig = lt === 'departures' && l.rows.some(isDeparted);
  const r: any[] = fullArr ? l.baseRows : l.rows; const [tbl, setTbl] = useState(false); const [more, setMore] = useState(false);
  const nArrived = fullArr ? r.filter((x: any) => x.ciBy).length : depSig ? r.filter(isDeparted).length : 0;
  const nGone = r.filter((x: any) => (fullArr ? !x.ciBy && (x.cancelled || x.noShow) : depSig ? !isDeparted(x) && x.extended : false)).length;
  const nDue = r.filter(dueRow).length, nHour = r.filter(hourRow).length, nFlag = r.filter(anyFlag).length;
  const shownRows = r.filter(FLT[flt] || FLT.all);
  const due = shownRows.filter(dueRow), rest = shownRows.filter((x) => !dueRow(x));
  const cols = listCols[lt] && listCols[lt].length ? listCols[lt] : null; const shown = cols ? cols.filter((c: any) => more || !c.more) : null;
  const hasCL = r.some((x: any) => x.creditLimit || typeof x.creditLimitNum === 'number');
  const xc: any[] = [...(r.some((x: any) => x.roomType) && !(shown || []).some((c: any) => c.key === 'roomType') ? [{ key: 'roomType', label: 'Room Type' }] : []), ...(r.some((x: any) => x.srcTag && x.srcTag !== 'OPERA') ? [{ key: 'srcTag', label: 'Source' }] : []), ...(r.some((x: any) => x.queue) && !(shown || []).some((c: any) => c.key === 'queue') ? [{ key: 'queue', label: 'Queue' }] : [])];
  if (shown) shown.push(...xc);
  const tb = shown ? { headers: shown.map((c: any) => c.label), leadingExtraCols: 0, rows: shownRows.map((x: any) => shown.map((c: any) => (x[c.key] === undefined || x[c.key] === null ? '' : String(x[c.key]) + (c.key === 'balance' && isOver(x) ? ' · Over limit' : '')))) } : { headers: [...(hasCL ? LH : LH.filter((h) => h !== 'Credit Limit')), ...xc.map((c: any) => c.label)], leadingExtraCols: 0, rows: shownRows.map((x: any) => [x.room, isOver(x) ? x.balance + ' · Over limit' : x.balance, ...(hasCL ? [x.creditLimit] : []), x.rate, x.etd, x.company, x.name, x.conf, String(x.adults), String(x.children), x.agent, String(x.nights ?? ''), x.source, x.rateCode, x.resType, x.arrival, x.departure, x.property, ...xc.map((c: any) => x[c.key] || '')]) };
  const sum = (k: string) => r.reduce((a, x) => a + (Number(x[k]) || 0), 0);
  return <section className="d-sec"><button className="d-back" onClick={() => go('now')}>‹ Now</button>
    <div className="d-tabs">{['arrivals', 'departures', 'inhouse'].map((k) => { const bb = k !== 'inhouse' ? rowBreakdown(k) : null; const badge = !lists[k] ? '' : bb && bb.total ? ' ' + bb.rem + '/' + (bb.done + bb.rem) : ' ' + lists[k].rows.length; return <button key={k} className={k === lt ? 'on' : ''} onClick={() => go(k)}>{LTITLE[k]}{badge}</button>; })}</div>
    <h1 className="d-h1">{LTITLE[lt]} · {depSig ? (r.length - nArrived - nGone) + ' still to depart of ' + (r.length - nGone) : fullArr ? (r.length - nArrived - nGone) + ' still to come of ' + (r.length - nGone) : r.length}</h1>
    <BreakdownLine lt={lt} />
    {fullArr ? <p className="d-sub">Full list for the day: {nArrived} arrived (marked below), {r.length - nArrived - nGone} remaining. The count drops as guests check in.</p> : null}
    {lt === 'departures' ? (() => { const cc = canonCounts(); return cc.depTot != null && cc.depFrom !== 'departures list' ? <p className="d-sub">OPERA {cc.depLab}: {cc.dep} pending of {cc.depTot} today ({cc.depOut != null ? cc.depOut : '-'} checked out). The list below is the full day.</p> : null; })() : null}
    <p className="d-sub">{new Set(r.map((x) => x.room).filter(Boolean)).size} rooms · {sum('adults')} adults · {sum('children')} {sum('children') === 1 ? 'child' : 'children'}</p>
    {l.read && l.read.m ? <p className="st-m">{l.read.n} of {l.read.m} read{l.read.complete === false ? ' · partial read. Open the other pages of the list in OPERA; each page is added automatically.' : ''}</p> : null}
    {lt === 'arrivals' && l.sig ? <p className="st-m">{ciFoot(l)}</p> : null}
    {lt === 'arrivals' ? <EnrollButton /> : null}
    {l.movedNote ? <p className="st-m">{l.movedNote}</p> : null}
    {l.mergeNote ? <p className="st-m">{l.mergeNote}</p> : null}
    {extLine(lt) ? <div className="d-ext">{extLine(lt)}<button type="button" className="op-more" onClick={() => { try { navigator.clipboard.writeText(diagText(lt)); } catch (x) {} }}>Copy diagnostics</button>{extMore(lt) ? <details><summary>More</summary>{extMore(lt)}</details> : null}</div> : null}
    {listWarn[lt] ? <p className="op-warn">{listWarn[lt]}{extLine(lt) ? ' (' + extLine(lt) + ')' : ''}</p> : null}
    {l.total && l.total > r.length ? <p className="op-warn">{r.length} of {l.total} rows loaded. Scroll OPERA to load the rest and send again.</p> : null}
    <div className="d-filters">{[['all', 'All', r.length], ['due', 'Balance due', nDue], ['hour', 'Next hour', nHour], ...(fullArr || depSig ? [['left', 'Remaining', r.filter(FLT.left).length], [depSig ? 'arrived' : 'arrived', depSig ? 'Departed' : 'Arrived', nArrived]] : []), ...(nFlag ? [['flag', 'Requests', nFlag]] : [])].map(([k, n, c]: any) => <button key={k} className={flt === k ? 'on' : ''} onClick={() => setFlt(k)}>{n}{k !== 'all' ? ' ' + c : ''}</button>)}<button className={tbl ? 'on' : ''} onClick={() => setTbl(!tbl)}>Table</button></div>
    {tbl ? <div><TableView t={tb} i={0} title="Reservations" />{cols && cols.some((c: any) => c.more) ? <button className="op-more" onClick={() => setMore(!more)}>{more ? 'Fewer columns' : 'More columns'}</button> : null}</div> : <div>
      {due.length ? <div><div className="d-grp"><span>Balance due</span><span>{due.length}</span></div>{due.map((x, i) => <ListRow key={'d' + i} x={x} openRoom={(y) => go('room360:' + String(y.room || '').replace(/\D/g, '').padStart(4, '0').slice(-4))} tog={lt === 'arrivals' ? { label: 'Mark checked in', on: () => setManual(x, true) } : undefined} />)}</div> : null}
      {rest.length ? <div><div className="d-grp"><span>{due.length ? 'Everyone else' : 'All'}</span><span>{rest.length}</span></div>{rest.map((x, i) => <ListRow key={'r' + i} x={x} openRoom={(y) => go('room360:' + String(y.room || '').replace(/\D/g, '').padStart(4, '0').slice(-4))} tog={lt === 'arrivals' ? { label: 'Mark checked in', on: () => setManual(x, true) } : undefined} />)}</div> : null}
      {!shownRows.length ? <p className="st-m">Nothing matches this filter.</p> : null}      {lt === 'arrivals' && l.ciRows ? <details className="hub-more"><summary>Checked in already {l.ciRows.length}</summary>{l.ciRows.length ? l.ciRows.map((x: any, i: number) => <ListRow key={'c' + i} x={x} openRoom={(y) => go('room360:' + String(y.room || '').replace(/\D/g, '').padStart(4, '0').slice(-4))} tog={{ label: 'Mark not checked in', on: () => setManual(x, false) }} />) : <p className="st-m">None yet.</p>}</details> : null}</div>}
    <p className="st-m">Names are stored on this device only (not in the cloud, not in backups). They are deleted automatically after 3 days. <button className="op-x" onClick={() => { clearNames(); close(); }}>Clear saved names</button></p>
    <button className="op-x" onClick={close}>Close this list</button></section>;
}
const ago = (t: number) => { const a = Date.now() - t; return a < 60000 ? 'just now' : a < 3600000 ? Math.round(a / 60000) + ' min ago' : a < 86400000 ? Math.round(a / 3600000) + ' h ago' : Math.round(a / 86400000) + ' d ago'; };

const rnorm = (s: any) => String(s || '').replace(/\D/g, '').replace(/^0+/, '');
function RoomLookup() {
  const [q, setQ] = useState(''); const [msg, setMsg] = useState('');
  const k = rnorm(q);
  const LBL: any = { arrivals: 'Arrivals', departures: 'Departures', inhouse: 'In house' };
  const hits: any[] = []; if (k) ['arrivals', 'departures', 'inhouse'].forEach((lt) => { (lists[lt] ? lists[lt].rows : []).forEach((x: any) => { if (rnorm(x.room) === k) hits.push({ lt, x }); }); });
  const resPages = pages.filter((x) => x.kind === 'reservation' && k && (rnorm(x.res.room) === k || hits.some((h) => h.x.conf && h.x.conf === x.res.confirmation)));
  const confs = new Set<string>([...hits.map((h) => h.x.conf), ...resPages.map((x) => x.res.confirmation)].filter(Boolean));
  const ratePages = pages.filter((x) => x.kind === 'rateinfo' && [...confs].some((c) => x.key === 'rate|' + c));
  const res = resPages[0] ? resPages[0].res : null; const h0 = hits[0] ? hits[0].x : null;
  const get = (...v: any[]) => v.find((y) => y !== undefined && y !== null && y !== '') || '';
  const conf = get(h0 && h0.conf, res && res.confirmation);
  const rows: [string, string][] = k && (hits.length || res) ? ([
    ['Name', get(h0 && h0.name, res && res.guestName)], ['Phone', get(res && res.phone)], ['Confirmation', conf], ['Found in', hits.map((h) => LBL[h.lt]).concat(res ? ['Reservation view'] : []).concat(ratePages.length ? ['Rate info'] : []).join(', ')],
    ['Stay', [get(res && res.arrivalDate, res && res.arrival, h0 && h0.arrival), get(res && res.departureDate, res && res.departure, h0 && h0.departure)].filter(Boolean).join(' to ') + (get(res && res.nights, h0 && h0.nights) ? ' · ' + get(res && res.nights, h0 && h0.nights) + ' nights' : '')],
    ['Rate', [get(res && res.rate, h0 && h0.rate), get(res && res.rateCode, h0 && h0.rateCode) && 'code ' + get(res && res.rateCode, h0 && h0.rateCode)].filter(Boolean).join(' · ')],
    ['Fixed rate', get(res && res.fixedRate)], ['Travel agent', get(res && res.travelAgent, h0 && h0.agent)], ['Booked via', [get(res && res.source, h0 && h0.source), get(res && res.market)].filter(Boolean).join(' · ')], ['Company', get(res && res.company, h0 && h0.company)], ['Purpose of stay', get(res && res.purposeOfStay)],
    ['Arrival time', get(res && res.eta, h0 && h0.eta)], ['Departure time', get(res && res.etd, h0 && h0.etd)],
    ['Balance', get(res && res.balance, h0 && h0.balance)], ['Credit limit', get(res && res.creditLimit, h0 && h0.creditLimit)], ['Total cost of stay', get(res && res.totalCost)], ['Deposit payments', get(res && res.depositPayments)],
    ['Guests', (() => { const a = get(res && res.adults, h0 && h0.adults), c = get(res && res.children, h0 && h0.children); return a ? a + ' adults' + (c && String(c) !== '0' ? ', ' + c + ' children' : '') : ''; })()],
    ['Room type', get(res && res.roomType, h0 && h0.roomType)], ['Room type to charge', res && res.roomTypeToCharge && res.roomTypeToCharge !== res.roomType ? res.roomTypeToCharge : ''], ['Status', get(res && res.status, h0 && h0.status)], ['VIP', get(res && res.vip, h0 && h0.vip)],
    ['Membership', res ? [res.membership, res.membershipLevel, res.membershipType, res.membershipNumber].filter(Boolean).join(' · ') : ''], ['ACDC card', get(res && res.acdcCard)], ['TARS reference', get(res && res.tarsRef)], ['GDS locator', get(res && res.gdsLocator)], ['Main CRO', get(res && res.mainCro)], ['Sub CRO', get(res && res.subCro)], ['Special requests', get(res && res.specialRequests, h0 && h0.specials)],
  ] as [string, string][]).filter((r) => r[1]) : [];
  const days = ratePages[0] ? ratePages[0].days : null; const chg = days ? rateChanges(days).length : 0;
  const cp = async (what: string, v: string) => setMsg((await copyText(v)) ? what + ' copied' : 'Copy failed');
  const over = !!(res && res.overLimit) || !!(res && typeof res.balanceNum === 'number' && typeof res.creditLimitNum === 'number' && res.creditLimitNum > 0 && res.balanceNum > res.creditLimitNum) || !!(h0 && isOver(h0));
  const any = ['arrivals', 'departures', 'inhouse'].some((lt) => lists[lt]) || pages.some((x) => x.kind === 'reservation');
  return <div className="d-card d-find"><h3>Find a room</h3>
    <input className="d-room-in" inputMode="numeric" pattern="[0-9]*" autoComplete="off" placeholder="Room number" aria-label="Room number" value={q} onChange={(e) => { setQ(e.target.value.replace(/\D/g, '').slice(0, 5)); setMsg(''); }} />
    {k && rows.length ? <div className="d-found"><div className="d-fh"><b>Room {q}</b>{over ? <span className="d-badge">Over limit</span> : null}</div>
      {rows.map(([a, b]) => <div className="d-kv" key={a}><span>{a}</span><b>{b}</b></div>)}
      {days ? <div className="d-kv"><span>Rate info</span><b>{days.length} nights{chg ? ', changes ' + chg + (chg === 1 ? ' time' : ' times') : ', same rate'}</b></div> : null}
      {res && (res.email || res.nationality || res.phone) ? <div className="d-btnrow">{res.phone ? <button onClick={() => cp('Phone', res.phone)}>Copy phone</button> : null}{res.email ? <button onClick={() => cp('Email', res.email)}>Copy email</button> : null}{res.nationality ? <button onClick={() => cp('Nationality', res.nationality)}>Copy nationality</button> : null}</div> : null}
      {msg ? <p className="st-m">{msg}</p> : null}</div>
    : k ? <p className="st-m">{any ? 'Room ' + q + ' is not in any list or reservation read so far.' : 'Nothing has been read yet. Send an Arrivals, Departures or In house list from OPERA first.'}</p> : <p className="st-m">Type a room number to see its details from the lists and reservations you read. Kept in memory on this device only.</p>}
  </div>;
}

// ---- Needs-attention card: rendered inside the Hub dashboard (merged home) ----
export function NeedsCard() {
  const [, bump] = useState(0);
  useEffect(() => { const f = () => bump((n) => n + 1); window.addEventListener(EVT, f); window.addEventListener('hub-page', f); return () => { window.removeEventListener(EVT, f); window.removeEventListener('hub-page', f); }; }, []);
  const L = (k: string) => (lists[k] ? lists[k].rows : []) as any[];
  const dep = L('departures'), arr = L('arrivals'), inh = L('inhouse');
  const dueAll = [...dep, ...inh].filter(dueRow); const depDue = dep.filter(dueRow);
  const hour = dep.filter(hourRow); const over = [...dep, ...arr, ...inh].filter(isOver);
  const d = loadDash(); const vip = d && d.vip && typeof d.vip.arrivals === 'number' ? d.vip.arrivals : 0;
  const rateN = pages.filter((x) => (x.kind === 'rateinfo' && rateChanges(x.days).length > 0) || (x.kind !== 'rateinfo' && x.kind !== 'reservation' && ((x.rateCmp && x.rateCmp.changed && x.rateCmp.changed.length) || (x.rates && (x.rates.changes || []).some((c: any) => c.kind === 'night-to-night'))))).length;
  type A = { c: string; t: string; s: string; n: number; to: string; f: string };
  const acts: A[] = [];
  { const tc = todoCount(); if (tc) acts.push({ c: 'b', t: 'To do', s: 'Enrolls, requests, arrivals to prepare', n: tc, to: 'todo', f: 'all' }); }
  if (over.length) acts.push({ c: 'r', t: 'Over credit limit', s: roomsOf(over), n: over.length, to: dep.some(isOver) ? 'departures' : arr.some(isOver) ? 'arrivals' : 'inhouse', f: 'due' });
  if (depDue.length) acts.push({ c: 'r', t: 'Balances due on departures', s: roomsOf(depDue), n: depDue.length, to: 'departures', f: 'due' });
  if (hour.length) acts.push({ c: 'y', t: 'Departing in the next hour', s: 'Next: ' + hour[0].room + (hour[0].etd ? ' at ' + hour[0].etd : ''), n: hour.length, to: 'departures', f: 'hour' });
  if (vip && !arr.some((x: any) => flagsOf(x).vip)) acts.push({ c: 'b', t: 'VIP arrivals', s: 'From the OPERA dashboard', n: vip, to: 'dash', f: 'all' });
  if (rateN) acts.push({ c: 'y', t: 'Rate changed since last read', s: 'Open the reservation page', n: rateN, to: 'pages', f: 'all' });
  const lab = (x: any) => x.room || (x.name ? String(x.name).split(',')[0] : '');
  const vipRows = arr.filter((x: any) => flagsOf(x).vip), reqRows = [...arr, ...dep, ...inh].filter((x: any) => { const f = flagsOf(x); return f.req && !f.vip; }), nsRows = arr.filter((x: any) => flagsOf(x).noShow), elRows = [...arr, ...dep].filter((x: any) => { const f = flagsOf(x); return f.early || f.late; });
  const bpRows = arr.filter((x: any) => flagsOf(x).burn);
  if (bpRows.length) acts.push({ c: 'y', t: 'Burn points', s: bpRows.slice(0, 4).map(lab).join(', '), n: bpRows.length, to: 'arrivals', f: 'flag' });
  if (nsRows.length) acts.push({ c: 'r', t: 'No-shows', s: nsRows.slice(0, 4).map(lab).join(', '), n: nsRows.length, to: 'arrivals', f: 'flag' });
  if (elRows.length) acts.push({ c: 'y', t: 'Early check-in and late check-out', s: elRows.slice(0, 4).map(lab).join(', '), n: elRows.length, to: arr.some((x: any) => flagsOf(x).early || flagsOf(x).late) ? 'arrivals' : 'departures', f: 'flag' });
  if (vipRows.length) acts.push({ c: 'b', t: 'VIP arrivals', s: vipRows.slice(0, 4).map(lab).join(', '), n: vipRows.length, to: 'arrivals', f: 'flag' });
  if (reqRows.length) acts.push({ c: 'b', t: 'Special requests', s: reqRows.slice(0, 4).map(lab).join(', '), n: reqRows.length, to: arr.some((x: any) => x.specials) ? 'arrivals' : 'inhouse', f: 'flag' });
  const dd = deskDue();
  if (dd.cases.length) acts.push({ c: 'r', t: 'Guest follow-ups due', s: dd.cases.slice(0, 4).map((c: any) => 'Room ' + (c.room || '-')).join(', '), n: dd.cases.length, to: 'cases', f: 'all' });
  if (dd.late.length) acts.push({ c: 'r', t: 'Supervisor tasks overdue', s: dd.late.slice(0, 2).map((t: any) => t.text.slice(0, 24)).join(', '), n: dd.late.length, to: 'tasks', f: 'all' });
  else if (dd.tasks.length) acts.push({ c: 'y', t: 'Supervisor tasks open', s: dd.tasks.slice(0, 2).map((t: any) => t.text.slice(0, 24)).join(', '), n: dd.tasks.length, to: 'tasks', f: 'all' });
  const inhDue = inh.filter(dueRow).length; if (inhDue && !over.length) acts.push({ c: 'y', t: 'In-house balances', s: roomsOf(inh.filter(dueRow)), n: inhDue, to: 'inhouse', f: 'due' });
  const times = [lists.departures, lists.arrivals, lists.inhouse].filter(Boolean).map((x: any) => x.at).concat(d && d.receivedAt ? [d.receivedAt] : []);
  const last = times.length ? Math.max(...times) : 0;
  const go = (k: string) => openView(k);
  return <div className="d-top"><div><h2 className="d-h2">{acts.length ? (acts.length === 1 ? '1 thing needs you' : acts.length + ' things need you') : 'Nothing needs you right now'}</h2>
    <p className="d-sub">{last ? 'Updated ' + ago(last) + ' from OPERA' : 'No OPERA data yet. Use the OPERA button on an OPERA list or the dashboard.'}</p></div>
    <div className="d-card"><h3>Needs action now</h3>
      {acts.length ? acts.map((x, i) => <button key={i} className="d-act" onClick={() => go(x.to)}><i className={'d-dot ' + x.c} /><span className="d-t"><b>{x.t}</b><small>{x.s}</small></span><span className="d-n">{x.n}</span><span className="d-chev">›</span></button>) : <p className="st-m">Balances due, departures in the next hour, VIPs, requests and follow-ups show up here after you send lists from OPERA.</p>}
      <button className="d-link" onClick={() => go('dash')}>All dashboard figures ›</button>
      {pages.length ? <button className="d-link" onClick={() => go('pages')}>Captured pages · {pages.length} ›</button> : null}
    </div></div>;
}

// ---- Smart Alerts: one list on the home, computed from the OPERA reads already on this device ----
const ALERTK = 'hub.alerts.dismissed.v1';
const alertLoadAll = (): any => { try { const o = JSON.parse(localStorage.getItem(ALERTK) || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } };
// Dismissals are scoped to the Dubai day, so each day's alerts stand on their own.
const alertLoad = (): any => { const o = alertLoadAll(); const t = dubaiDay(Date.now()); if (o[t] && typeof o[t] === 'object') return o[t]; const out: any = {}; Object.keys(o).forEach((k) => { if (typeof o[k] === 'number' && dubaiDay(o[k]) === t) out[k] = o[k]; }); return out; };
const alertDismiss = (sig: string) => { try { const all = alertLoadAll(); const t = dubaiDay(Date.now()); const nu: any = {}; Object.keys(all).filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k) && k !== t).sort().slice(-2).forEach((k) => { nu[k] = all[k]; }); nu[t] = alertLoad(); nu[t][sig] = Date.now(); localStorage.setItem(ALERTK, JSON.stringify(nu)); } catch (e) {} };
export type SmartAlert = { c: string; t: string; s: string; n: number | string; to: string; sig: string; act?: { label: string; to: string } };
export function smartAlerts(): SmartAlert[] {
  const arr = ((lists.arrivals ? lists.arrivals.rows : []) as any[]).filter((x: any) => !isPM(x.room));
  const notReady = (x: any) => String(x.roomStatus || '').toUpperCase() !== 'INSPECTED';
  const hm = (x: any) => { const m = /^([01]?\d|2[0-3]):([0-5]\d)/.exec(String(x.arrTime || x.eta || '')); return m ? (+m[1]) * 60 + (+m[2]) : -1; };
  const nowM = (() => { const p = dubaiHM(Date.now()).split(':'); return (+p[0]) * 60 + (+p[1]); })();
  const soonMin = (x: any) => { const t = hm(x); if (t < 0) return -1; let dff = t - nowM; if (dff < -720) dff += 1440; return dff; };
  const noRoom = arr.filter((x: any) => !x.room);
  const ccA = canonCounts();
  const noRoomN = (ccA.arrFrom === 'OPERA read' && typeof ccA.arrNoRoom === 'number') ? ccA.arrNoRoom : noRoom.length;
  const vipNR = arr.filter((x: any) => flagsOf(x).vip && notReady(x));
  const soon = arr.filter((x: any) => { const dff = soonMin(x); return dff >= 0 && dff <= 60 && notReady(x) && !vipNR.includes(x); });
  const dd = deskDue(); const nTasks = dd.late.length + dd.cases.length;
  const times = [lists.departures, lists.arrivals, lists.inhouse].filter(Boolean).map((x: any) => x.at); const ddash = loadDash(); if (ddash && ddash.receivedAt) times.push(ddash.receivedAt);
  const last = times.length ? Math.max(...times) : 0;
  const stale = last && Date.now() - last > 45 * 60000;
  const rooms = (xs: any[]) => xs.map((x: any) => x.room).filter(Boolean).slice(0, 5).join(', ');
  const all: SmartAlert[] = [];
  if (noRoomN) all.push({ c: 'r', t: 'Arrival without a room', s: noRoomN + ' arrival' + (noRoomN === 1 ? '' : 's') + ' not assigned yet' + (ccA.arrFrom === 'OPERA read' && typeof ccA.arrNoRoom === 'number' ? ' (OPERA ' + ccA.arrLab + ')' : ''), n: noRoomN, to: 'ready', sig: 'noroom|' + noRoomN });
  if (vipNR.length) all.push({ c: 'r', t: 'VIP room not ready', s: rooms(vipNR) || vipNR.length + ' VIP, no room yet', n: vipNR.length, to: 'ready', sig: 'vip|' + vipNR.map((x: any) => x.room || x.conf).join(',') });
  if (soon.length) all.push({ c: 'y', t: 'Arriving soon, room not ready', s: rooms(soon), n: soon.length, to: 'ready', sig: 'soon|' + soon.map((x: any) => x.room || x.conf).join(',') });
  if (nTasks) all.push({ c: 'r', t: 'Overdue tasks and follow-ups', s: dd.cases.length + ' follow-up' + (dd.cases.length === 1 ? '' : 's') + ', ' + dd.late.length + ' task' + (dd.late.length === 1 ? '' : 's'), n: nTasks, to: dd.late.length ? 'tasks' : 'cases', sig: 'tasks|' + nTasks });
  if (stale) all.push({ c: 'y', t: 'OPERA data is stale', s: 'Last read ' + ago(last) + '. Send a fresh list or dashboard.', n: '', to: 'dash', sig: 'stale|' + Math.floor((Date.now() - last) / 60000 / 30) });
  const ovA = shOv(); const vfmtA = (a: any[]) => a.slice(0, 5).map((x: any) => x.room + (x.lvl ? ' ' + x.lvl : '')).join(', ');
  if (ovA && Array.isArray(ovA.vipArr) && ovA.vipArr.length) {
    const nr = ovA.vipArr.filter((x: any) => { const row = arr.find((r: any) => String(r.room || '').replace(/\D/g, '').padStart(4, '0').slice(-4) === x.room); return row && notReady(row); });
    if (nr.length) all.push({ c: 'r', t: 'VIP arriving, room not ready', s: vfmtA(nr), n: nr.length, to: 'ready', sig: 'vipnr|' + nr.map((x: any) => x.room).join(',') });
    all.push({ c: 'b', t: 'VIP today', s: 'Arriving: ' + vfmtA(ovA.vipArr) + (Array.isArray(ovA.vipInh) && ovA.vipInh.length ? ' · In house: ' + vfmtA(ovA.vipInh) : ''), n: ovA.vipArr.length + (Array.isArray(ovA.vipInh) ? ovA.vipInh.length : 0), to: 'dash', sig: 'viptd|' + ovA.vipArr.map((x: any) => x.room).join(',') + '|' + (Array.isArray(ovA.vipInh) ? ovA.vipInh.map((x: any) => x.room).join(',') : '') });
  }
  const chatOpen = (chatData.cur && Array.isArray(chatData.cur.requests) ? chatData.cur.requests : []).filter((q: any) => q && q.type !== 'checkout' && !isPM(q.room));
  if (chatOpen.length) all.push({ c: 'r', t: 'Work chat needs action', s: chatOpen.slice(0, 4).map((q: any) => (q.room ? 'Room ' + q.room : '') + (q.type ? ' ' + String(q.type).replace(/_/g, ' ') : '')).filter(Boolean).join(', '), n: chatOpen.length, to: 'chat', sig: 'chat|' + chatOpen.map((q: any) => String(q.room) + q.type).join(',') });
  // Phase: complete the alerts (2026-12-06) - the operational cases a front-desk shift
  // actually chases, computed from the reads already on this device.
  const dep = ((lists.departures ? lists.departures.rows : []) as any[]).filter((x: any) => !isPM(x.room) && !x.cancelled && !x.noShow && !isDeparted(x) && !x.ciBy);
  const etdM = (x: any) => { const t = hhmm(x.etd); return t === null ? -1 : t; };
  const depOver = dep.filter((x: any) => { const t = etdM(x); return t >= 0 && t < nowM - 15; });
  if (depOver.length) all.push({ c: 'r', t: 'Departure overdue', s: rooms(depOver) + ' - ETD passed, still in house', n: depOver.length, to: 'departures', sig: 'depover|' + depOver.map((x: any) => x.room || x.conf).join(',') });
  const depDue = dep.filter((x: any) => dueRow(x));
  if (depDue.length) all.push({ c: depDue.some((x: any) => isOver(x)) ? 'r' : 'y', t: 'Departing with a balance', s: rooms(depDue), n: depDue.length, to: 'departures', sig: 'depdue|' + depDue.map((x: any) => x.room || x.conf).join(',') });
  const etaLate = arr.filter((x: any) => { const t = hm(x); return t >= 0 && t < nowM - 30 && !x.ciBy && !isDeparted(x) && !x.cancelled && !x.noShow; });
  if (etaLate.length) all.push({ c: 'y', t: 'Arrival overdue', s: rooms(etaLate) + ' - ETA passed, not arrived yet', n: etaLate.length, to: 'arrivals', sig: 'etalate|' + etaLate.map((x: any) => x.room || x.conf).join(',') });
  const roomOf = (p: any) => { if (p.res.room) return p.res.room; const cf = digits(p.res.confirmation); if (cf) { for (const lt of ['arrivals', 'inhouse', 'departures', 'search']) { const L = lists[lt]; const r = L && (L.baseRows || L.rows || []).find((x: any) => digits(x.conf) === cf); if (r && r.room) return r.room; } } return ''; };
  const mm = pages.filter((p: any) => p.kind === 'reservation' && p.res && p.rinfo && balDiffOf(p.res, p.rinfo) > 0.01);
  if (mm.length) all.push({ c: 'y', t: 'Room money check', s: mm.slice(0, 4).map((p: any) => { const rm = roomOf(p); return (rm ? 'Room ' + rm : 'Reservation ' + String(p.res.confirmation || '').slice(-4)) + ': balance off what should be posted by now by AED ' + balDiffOf(p.res, p.rinfo).toFixed(2); }).join(', '), n: mm.length, to: 'pages', sig: 'totmm|' + mm.map((p: any) => p.res.confirmation).join(',') });
  // Taught by the 2026-12-07 routine: his own Check In clicks must land -
  // confirmed on screen, and with a room read. Watch both, by his standard.
  const evRoom = (e: any) => { if (/^\d{3,4}$/.test(String(e.room || ''))) return String(e.room); const cf = digits(e.conf); if (!cf) return ''; for (const lt of ['arrivals', 'inhouse', 'departures', 'search']) { const L = lists[lt]; const r = L && (L.baseRows || L.rows || []).find((x: any) => digits(x.conf) === cf); if (r && r.room) return r.room; } const g: any = guestMem.get(cf); return g && g.room ? String(g.room) : ''; };
  const myClicks = Object.values(evStore.rows).filter((e: any) => e && e.via === 'click' && Date.now() - (Date.parse(e.clickAt || e.at) || 0) < 20 * 3600000);
  const unconf = myClicks.filter((e: any) => e.conf && !e.confirmed && Date.now() - (Date.parse(e.clickAt || e.at) || 0) > 15 * 60000);
  if (unconf.length) all.push({ c: 'y', t: 'Check-in not confirmed', s: unconf.slice(0, 4).map((e: any) => { const rm = evRoom(e); return (rm ? 'Room ' + rm : 'Reservation ' + String(e.conf || '').slice(-4)) + ' - clicked, not confirmed yet'; }).join(', '), n: unconf.length, to: 'pages', sig: 'ciunc|' + unconf.map((e: any) => e.conf).join(',') });
  const noroomCi = myClicks.filter((e: any) => e.conf && !evRoom(e));
  if (noroomCi.length) all.push({ c: 'y', t: 'Check-in room not read', s: noroomCi.slice(0, 4).map((e: any) => 'Reservation ' + String(e.conf || '').slice(-4) + ' - open it in OPERA so the feed reads its room').join(', '), n: noroomCi.length, to: 'pages', sig: 'cinoroom|' + noroomCi.map((e: any) => e.conf).join(',') });
  // Immigration Report duty (Momo, 2026-12-07): a full day without the
  // report being opened or run on this device earns a reminder.
  const imm = immigLoad();
  if (!imm || Date.now() - (imm.at || 0) > 24 * 3600000) all.push({ c: 'y', t: 'Immigration report', s: imm ? 'Last seen ' + ago(imm.at) + ' on this device - not in the last 24 hours' : 'Not opened on this device yet - run it in OPERA when your shift does it', n: '', to: 'pages', sig: 'immig|' + dubaiDay(Date.now()) });
  // Wake-up calls (Batch 1): a due, uncalled call keeps surfacing here
  // until it is marked Called on the Wake-up page.
  const wdue = wakeupDue();
  if (wdue.length) all.push({ c: 'r', t: 'Wake-up call due', s: wdue.slice(0, 4).map((c: any) => 'Room ' + c.room + ' at ' + c.time).join(', '), n: wdue.length, to: 'wakeup', sig: 'wake|' + wdue.map((c: any) => c.id).join(',') });
  // The agent layer (Momo, 2026-12-06): every alert carries the suggested next step.
  const ACTS: any = { noroom: ['Open room readiness', 'ready'], vip: ['Open room readiness', 'ready'], vipnr: ['Open room readiness', 'ready'], soon: ['Open room readiness', 'ready'], tasks: ['Review tasks and follow-ups', 'tasks'], stale: ['Open the dashboard', 'dash'], viptd: ['Open the dashboard', 'dash'], chat: ['Open work chat', 'chat'], depover: ['Open departures', 'departures'], depdue: ['Open departures', 'departures'], etalate: ['Open arrivals', 'arrivals'], totmm: ['Open the reservation', 'pages'], ciunc: ['Open the reservation', 'pages'], cinoroom: ['Open the reservation', 'pages'], immig: ['See the captured pages', 'pages'], wake: ['Open wake-up calls', 'wakeup'] };
  all.forEach((a) => { const m = ACTS[a.sig.split('|')[0]]; a.act = m ? { label: m[0], to: m[1] } : { label: 'Open', to: a.to }; });
  const dis = alertLoad(); return all.filter((a) => !dis[a.sig]);
}
function useAlertBump() { const [, bump] = useState(0); useEffect(() => { const f = () => bump((n) => n + 1); window.addEventListener(EVT, f); window.addEventListener('hub-page', f); const t = setInterval(f, 60000); return () => { window.removeEventListener(EVT, f); window.removeEventListener('hub-page', f); clearInterval(t); }; }, []); return bump; }
// VIP arrivals (Momo, 2026-12-07: "no place for VIP details", then
// "I WANT ONLY VIP ARRIVAL") - a dedicated card in Today at a glance
// listing today's VIP arrivals ONLY, with their level (the A2-A6 code,
// or OPERA's own VIP label), room, name and status. Sources: the OPERA
// arrivals list on this device, reservations he opened, and the relay's
// VIP arrival rooms. Names stay on the device, as everywhere in the Hub.
export function VipToday() {
  useAlertBump();
  const lvl = (r: any) => vipCodeOf(r) || String((r && r.vip) || '').trim();
  const arr = ((lists.arrivals && lists.arrivals.rows) || []).filter((r: any) => flagsOf(r).vip);
  const ov: any = shOv() || {};
  const key = (x: any) => String((x && x.room) || '').replace(/\D/g, '');
  const seenA = new Set(arr.map(key));
  const seenC = new Set(arr.map((r: any) => digits(r.conf || r.confirmation || '')));
  // Second source: reservations he opened one by one (guestMem keeps the
  // membership fields since 2.6.20). A VIP arrival he opened must show
  // even when the list read has not landed yet. Arrivals ONLY (Momo,
  // 2026-12-07: 'I WANT ONLY VIP ARRIVAL') - in-house VIPs are not shown.
  const isoOf = (s: any) => { const m = String(s || '').match(/(\d{2})-(\d{2})-(\d{4})/); return m ? m[3] + '-' + m[2] + '-' + m[1] : ''; };
  const today = dubaiDay(Date.now());
  const memA: any[] = [];
  guestMem.forEach((g: any, cf: string) => { if (!g || !flagsOf(g).vip) return; if (seenC.has(cf) || seenA.has(key(g))) return; if (/checked.?in|in.?house/i.test(g.status || '')) return; if (isoOf(g.arrival) === today) { memA.push(g); seenA.add(key(g)); } });
  const relA = (Array.isArray(ov.vipArr) ? ov.vipArr : []).filter((x: any) => key(x) && !seenA.has(key(x)));
  const total = arr.length + memA.length + relA.length;
  // OPERA's own dashboard counts VIP arrivals even before any list
  // detail is read (his 2026-12-07 video: dashboard said 1, card said 0).
  const dsh: any = loadDash() || {};
  const dvArr = dsh.vip && typeof dsh.vip.arrivals === 'number' ? dsh.vip.arrivals : 0;
  const badge = total > 0 ? total : dvArr;
  const dashNote = dvArr > total ? 'OPERA\u2019s dashboard counts ' + dvArr + ' VIP arrival' + (dvArr === 1 ? '' : 's') + ' today' + (total ? ' - more than the list detail read so far shows' : '') + '. The rooms and names appear here once the Arrivals list is read with the feed on.' : '';
  const line = (r: any, bits: any[]) => bits.filter(Boolean).join(' · ');
  return <div className="d-card al-card"><h3>VIP arrivals <span className="al-n">{badge}</span></h3><p className="st-m">VIP means a membership code from A2 to A6. From the OPERA data on this device - nothing leaves the device.</p>
    {total === 0 && !dashNote ? <p className="st-m">No VIP arrivals in the current OPERA data.</p> : null}
    {dashNote ? <p className="op-warn">{dashNote}</p> : null}
    {arr.map((r: any, i: number) => <div key={'va' + i} className="d-act al-row" role="button" tabIndex={0} onClick={() => openView('arrivals')} onKeyDown={(e) => { if (e.key === 'Enter') openView('arrivals'); }}>
      <i className="d-dot y" /><span className="d-t"><b>Room {r.room || '-'} · {lvl(r) || 'VIP'}</b><small>{line(r, [r.name, r.ciBy ? 'arrived' : 'still to come', r.eta ? 'ETA ' + r.eta : '', r.roomStatus || ''])}</small></span>
    </div>)}
    {relA.map((x: any, i: number) => <div key={'vr' + i} className="d-act al-row" role="button" tabIndex={0} onClick={() => openView('arrivals')} onKeyDown={(e) => { if (e.key === 'Enter') openView('arrivals'); }}>
      <i className="d-dot y" /><span className="d-t"><b>Room {x.room} · {x.lvl || 'VIP'}</b><small>still to come</small></span>
    </div>)}
    {memA.map((g: any, i: number) => <div key={'vm' + i} className="d-act al-row" role="button" tabIndex={0} onClick={() => openView('arrivals')} onKeyDown={(e) => { if (e.key === 'Enter') openView('arrivals'); }}>
      <i className="d-dot y" /><span className="d-t"><b>Room {g.room || '-'} · {lvl(g) || 'VIP'}</b><small>{line(g, [g.guestName, 'still to come', 'from an opened reservation'])}</small></span>
    </div>)}
  </div>;
}
export function AlertsCard() {
  const bump = useAlertBump();
  const shown = smartAlerts();
  if (!shown.length) return null;
  return <div className="d-card al-card"><h3>Shift agent <span className="al-n">{shown.length}</span></h3><p className="st-m">Watching the OPERA data on this device and suggesting the next step. Nothing leaves the device.</p>
    {shown.map((a) => <div key={a.sig} className="d-act al-row" role="button" tabIndex={0} onClick={() => openView(a.to)} onKeyDown={(e) => { if (e.key === 'Enter') openView(a.to); }}>
      <i className={'d-dot ' + a.c} /><span className="d-t"><b>{a.t}</b><small>{a.s}</small></span>{a.n !== '' ? <span className="d-n">{a.n}</span> : null}<button className="al-act" onClick={(e) => { e.stopPropagation(); openView(a.act ? a.act.to : a.to); }}>{a.act ? a.act.label : 'Open'}</button>
      <button className="al-x" aria-label="Dismiss alert" onClick={(e) => { e.stopPropagation(); alertDismiss(a.sig); bump((n) => n + 1); }}>x</button>
    </div>)}
  </div>;
}
export function AlertsBanner() {
  const bump = useAlertBump(); const [open, setOpen] = useState(false);
  const shown = smartAlerts();
  if (!shown.length) return null;
  const hot = shown.some((a) => a.c === 'r'); const top = shown[0];
  return <div className={'al-ban' + (hot ? ' hot' : '')}>
    <div className="al-ban-top" role="button" tabIndex={0} onClick={() => setOpen(!open)} onKeyDown={(e) => { if (e.key === 'Enter') setOpen(!open); }}>
      <svg viewBox="0 0 24 24" className="al-ico"><path d="M12 3 L22 20 H2 Z M12 10v4 M12 17.5v.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
      <span className="d-t"><b>{shown.length} warning{shown.length === 1 ? '' : 's'} · {top.t}</b><small>{top.s}</small></span>
      <span className="al-chev">{open ? '−' : '+'}</span>
      <button className="al-x" aria-label="Dismiss this warning" onClick={(e) => { e.stopPropagation(); alertDismiss(top.sig); bump((n) => n + 1); }}>x</button>
    </div>
    {open ? <div className="al-ban-list">{shown.map((a) => <div key={a.sig} className="d-act al-row" role="button" tabIndex={0} onClick={() => openView(a.to)} onKeyDown={(e) => { if (e.key === 'Enter') openView(a.to); }}>
      <i className={'d-dot ' + a.c} /><span className="d-t"><b>{a.t}</b><small>{a.s}</small></span>{a.n !== '' ? <span className="d-n">{a.n}</span> : null}<button className="al-act" onClick={(e) => { e.stopPropagation(); openView(a.act ? a.act.to : a.to); }}>{a.act ? a.act.label : 'Open'}</button>
      <button className="al-x" aria-label="Dismiss alert" onClick={(e) => { e.stopPropagation(); alertDismiss(a.sig); bump((n) => n + 1); }}>x</button>
    </div>)}</div> : null}
  </div>;
}
export function AlertsBadge() {
  useAlertBump();
  const n = smartAlerts().length;
  return n ? <span className="al-bd">{n}</span> : null;
}

// ---- Room 360: everything the Hub knows about one room. Room numbers and counts only, never guest names. ----
function Room360View({ go, room0 }: { go: (k: string) => void; room0?: string }) {
  const [, bump] = useState(0); const [room, setRoom] = useState(room0 || '');
  useEffect(() => { const f = () => bump((n) => n + 1); window.addEventListener('hub-page', f); window.addEventListener(EVT, f); return () => { window.removeEventListener('hub-page', f); window.removeEventListener(EVT, f); }; }, []);
  const norm = room.replace(/\D/g, '').padStart(4, '0').slice(-4); const ok = /^\d{4}$/.test(norm);
  const rk = rn0(norm);
  const find = (lt: string) => { const L = lists[lt]; return L && ok ? ((L.rows || []) as any[]).find((r) => rn0(r.room) === rk) : null; };
  const a = find('arrivals'), d = find('departures'), h = find('inhouse');
  // Merge every list row for this room (departures freshest, then arrivals, then in-house):
  // one tidy picture instead of whichever single list happened to be read last.
  const merged: any = {};
  [h, a, d].forEach((r) => { if (!r) return; Object.keys(r).forEach((k) => { const v = r[k]; if (v !== undefined && v !== null && v !== '') merged[k] = v; }); });
  const row = (a || d || h) ? merged : null;
  const where = a ? 'Arriving' + (merged.arrTime || merged.eta ? ' · ETA ' + (merged.arrTime || merged.eta) : '') : d ? 'Departing' + (merged.etd ? ' · ETD ' + merged.etd : '') : h ? 'In house' : '';
  // The captured OPERA reservation for this room, if he opened it (saved on this device).
  const pg = ok ? (pages.find((p: any) => p.kind === 'reservation' && p.res && rn0(p.res.room) === rk) || (merged.conf ? pages.find((p: any) => p.kind === 'reservation' && p.res && String(p.res.confirmation) === String(merged.conf)) : null)) : null;
  const res = pg ? pg.res : null;
  const f = row ? flagsOf(row) : null;
  const chatR = ok && chatData.cur && Array.isArray(chatData.cur.requests) ? chatData.cur.requests.filter((q: any) => rn0(q.room) === rk) : [];
  const chatOut = ok && chatData.cur && Array.isArray(chatData.cur.checkoutRooms) ? chatData.cur.checkoutRooms.some((q: any) => rn0(q) === rk) : false;
  const ups = ok ? upLoad().filter((x) => rn0(x.room) === rk) : [];
  const sug = ok ? sgLoad().filter((x) => rn0(x.room) === rk) : [];
  const emt = ok ? (emtLoad().map || {})[norm] : undefined;
  const rv = ok ? rvLoad() : null;
  const rvHas = (arr: any) => Array.isArray(arr) && arr.some((r: any) => rn0(r) === rk);
  const R = ({ t, children }: any) => <div className="d-card"><h3>{t}</h3>{children}</div>;
  const row2 = (t: string, v: any) => (v === undefined || v === null || v === '' || v === false ? null : <div className="d-ko" key={t}><span>{t}</span><b className="g">{String(v)}</b></div>);
  const guests = (ad: any, ch: any) => { const A = Number(ad) || 0, C = Number(ch) || 0; return A || C ? [A ? A + (A === 1 ? ' adult' : ' adults') : '', C ? C + (C === 1 ? ' child' : ' children') : ''].filter(Boolean).join(' · ') : ''; };
  const stayRows = [
    row2('Room', norm), row2('Status', where), row2('Room status', (res && res.roomStatus) || merged.roomStatus || undefined),
    row2('Arrival', (res && (res.arrivalDate || res.arrival)) || merged.arrival || undefined), row2('Departure', (res && (res.departureDate || res.departure)) || merged.departure || undefined),
    row2('Nights', (res && res.nights) || merged.nights || undefined), row2('Guests', guests(res ? res.adults : merged.adults, res ? res.children : merged.children)),
    row2('Room type', (res && (res.roomTypeToCharge || res.roomType)) || merged.roomType || undefined),
    row2('VIP', merged.vip && !/^(0|no|none|-)$/i.test(String(merged.vip)) ? String(merged.vip) : (res && res.vip) || undefined),
    f && (f.early || f.late || f.noShow || f.burn || f.req) ? row2('Flags', [f.early && 'early check-in', f.late && 'late check-out', f.noShow && 'no-show', f.burn && 'burn points', f.req && 'special request'].filter(Boolean).join(', ')) : null,
  ].filter(Boolean);
  const moneyRows = [
    row2('Rate', res && res.rate ? res.rate + (res.rateCode ? ' · ' + res.rateCode : '') : merged.rate || undefined),
    row2('Total cost of stay', res ? res.totalCost : undefined),
    row2('Balance', res && res.balance ? res.balance : merged.balance !== undefined && merged.balance !== '' ? merged.balance + (merged.creditLimit ? ' / limit ' + merged.creditLimit : '') : undefined),
    row2('Credit limit', res ? res.creditLimit : undefined), row2('Deposit payments', res ? res.depositPayments : undefined),
    row && dueRow(row) ? row2('Balance due', 'Yes') : null, row && isOver(row) ? row2('Over credit limit', 'Yes') : null,
  ].filter(Boolean);
  const mismatch = pg && pg.rinfo && res && typeof res.totalCostNum === 'number' && payTotalOf(pg.rinfo) !== null && Math.abs(res.totalCostNum - (payTotalOf(pg.rinfo) as number)) > moneyTol(res) ? Math.abs(res.totalCostNum - (payTotalOf(pg.rinfo) as number)) : 0;
  const balMis = pg && pg.rinfo && res ? balDiffOf(typeof res.balanceNum === 'number' || res.balance ? res : { ...res, balance: merged.balance }, pg.rinfo) : 0;
  const resRows = res ? [
    row2('Guest', res.guestName), row2('Confirmation', res.confirmation),
    row2('Source', [res.source, res.sourceCode].filter(Boolean).join(' · ') || merged.source || undefined), row2('Company', res.company), row2('Travel agent', res.travelAgent || merged.agent || undefined),
    row2('Membership', [res.membership, res.membershipType, res.membershipNumber].filter(Boolean).join(' · ')), row2('Payment', res.payment), row2('Purpose of stay', res.purposeOfStay),
    row2('Special requests', res.specialRequests),
  ].filter(Boolean) : [];
  const todayRows = [
    emt ? row2('Enrollment', emt === 'enrolled' ? 'Enrolled' : emt === 'real' ? 'Real member' : emt === 'relay' ? 'Relay member' : 'Not enrolled') : null,
    rvHas(rv && rv.reg) ? row2('Registration form', 'Not filled') : null,
    rvHas(rv && rv.pass) ? row2('Passport / nationality', 'Not updated') : null,
    rvHas(rv && rv.bcc) ? row2('VCC', 'Not charged') : null,
    rvHas(rv && rv.agoda) ? row2('Agoda fee', 'Missing') : null,
  ].filter(Boolean);
  return <section className="d-sec"><button className="d-back" onClick={() => go('now')}>‹ Now</button>
    <h1 className="d-h1">Room 360</h1>
    <p className="d-sub">Everything the Hub knows about one room, in one tidy place. On this device only.</p>
    <div className="st-btns"><input className="op-in" style={{ maxWidth: 140 }} inputMode="numeric" placeholder="Room number" value={room} onChange={(e) => setRoom(e.target.value.replace(/[^0-9]/g, '').slice(0, 4))} /></div>
    {ok && isPM(norm) ? <p className="op-warn">9xxx rooms are not real rooms.</p> : null}
    {ok && !isPM(norm) ? <p className="st-m">Room {norm}</p> : null}
    {ok && !isPM(norm) && !row && !pg && !chatR.length && !ups.length && !sug.length && !emt ? <p className="op-warn">Nothing read for room {norm} yet. Send the OPERA lists or the work chat, or ask the assistant.</p> : null}
    {ok && stayRows.length ? <R t="Stay">{stayRows}</R> : null}
    {ok && moneyRows.length ? <R t="Money">{moneyRows}{balMis ? <p className="op-warn">By your standard this room's money needs a check: the balance differs from the Rate Info total by AED {balMis.toFixed(2)}.</p> : null}{mismatch ? <p className="op-warn">Note: OPERA's overview total differs from its Rate Info total by AED {mismatch.toFixed(2)} — the balance is the judge, not the overview.</p> : null}</R> : null}
    {ok && res ? <R t="Reservation">{resRows}<div className="st-btns"><button type="button" className="d-ko" onClick={() => window.dispatchEvent(new CustomEvent('hub-open-res', { detail: pg.key }))}>Open full reservation details</button></div></R> : null}
    {ok && (chatR.length || chatOut) ? <R t="Work chat">
      {chatR.map((q: any, i: number) => <div className="d-ko" key={i}><span>{String(q.type || 'request').replace(/_/g, ' ')}</span><b className="g">{[q.date, q.time].filter(Boolean).join(' ')}</b></div>)}
      {chatOut ? row2('Check-out mentioned in chat', 'Yes') : null}
    </R> : null}
    {ok && (ups.length || sug.length) ? <R t="Upsell">
      {ups.map((x) => <div className="d-ko" key={x.id}><span>{x.day} · {x.item}</span><b className="g">{x.amt === null ? 'amount not verified' : 'AED ' + x.amt}</b></div>)}
      {sug.map((x) => <div className="d-ko" key={x.id}><span>{x.date} · {(SG_KIND[x.kind] || x.kind) + (x.item ? ': ' + x.item : '')}</span><b className="g">{x.mine ? 'you' : x.user || ''}</b></div>)}
    </R> : null}
    {ok && todayRows.length ? <R t="Today">{todayRows}</R> : null}
  </section>;
}
function ReadyBoard({ go, openRoom }: { go: (k: string) => void; openRoom: (r: string) => void }) {
  const [, bump] = useState(0);
  useEffect(() => { const f = () => bump((n) => n + 1); window.addEventListener('hub-page', f); window.addEventListener(EVT, f); return () => { window.removeEventListener('hub-page', f); window.removeEventListener(EVT, f); }; }, []);
  const L = lists.arrivals;
  if (!L) { const o: any = overviewStats(); const hasVac = o && (o.vacIns != null || o.vacCln != null || o.vacDty != null || o.vacPick != null);
    // Phase 4: no arrivals list, but the OPERA dashboard read still has real room-status
    // data — show it (labelled) instead of only changing the heading to a banner.
    return <section className="d-sec"><button className="d-back" onClick={() => go('now')}>‹ Now</button><h1 className="d-h1">Room readiness</h1>{hasVac ? <><p className="op-warn">The Arrivals list has not been read yet, so readiness per arrival is not available. The room status below is from the OPERA dashboard read — send the Arrivals list for the per-arrival board.</p><div className="d-card"><h3>Vacant rooms by status</h3>{[['Inspected', o.vacIns], ['Clean', o.vacCln], ['Dirty', o.vacDty], ['Pickup', o.vacPick], ['Available (inspected + clean)', o.vacTot], ['Not ready (dirty + pickup)', o.vacNotReady]].filter((x: any) => x[1] != null).map((x: any) => <div className="d-kv" key={x[0]}><span>{x[0]}</span><b>{x[1]}</b></div>)}</div></> : <p className="st-m">No arrivals list yet. Open the Arrivals list in OPERA and send it.</p>}</section>; }
  const arr = (L.rows as any[]).filter((x) => !isPM(x.room));
  const mins = (x: any) => { const m = /^([01]?\d|2[0-3]):([0-5]\d)/.exec(String(x.arrTime || x.eta || '')); return m ? (+m[1]) * 60 + (+m[2]) : 9999; };
  const stU = (x: any) => String(x.roomStatus || '').toUpperCase();
  const noRoom = arr.filter((x) => !x.room).sort((x, y) => mins(x) - mins(y));
  const notReady = arr.filter((x) => x.room && stU(x) !== 'INSPECTED').sort((x, y) => mins(x) - mins(y));
  const ready = arr.filter((x) => x.room && stU(x) === 'INSPECTED').sort((x, y) => mins(x) - mins(y));
  const G = ({ t, c, rows, showSt }: any) => <div className="d-card"><h3>{t} · {rows.length}</h3>
    {rows.length ? rows.map((x: any, i: number) => <button key={i} className="d-ko" onClick={() => x.room ? openRoom(String(x.room)) : go('arrivals')}><i className={'d-st ' + c} /><span>{x.room || 'Conf ' + (x.conf || '?')}{flagsOf(x).vip ? ' · ' + x.vip : ''}</span><b className={c}>{[x.arrTime || x.eta || '', showSt ? stU(x) : ''].filter(Boolean).join(' · ')}</b></button>) : <p className="st-m">None.</p>}</div>;
  return <section className="d-sec"><button className="d-back" onClick={() => go('now')}>‹ Now</button>
    <h1 className="d-h1">Room readiness</h1>
    <p className="d-sub">Arrivals still to check in, sorted by arrival time. Tap a room for Room 360. No guest names.</p>
    <G t="No room assigned" c="r" rows={noRoom} showSt={false} />
    <G t="Room not ready" c="y" rows={notReady} showSt={true} />
    <G t="Ready" c="g" rows={ready} showSt={false} />
  </section>;
}
function DayStrip({ view, setView }: { view: string; setView: (d: string) => void }) {
  const days = [0, 1, 2].map((i) => dubaiDay(Date.now() - i * 864e5));
  const label = (d: string, i: number) => (i === 0 ? 'Today' : i === 1 ? 'Yesterday' : new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }));
  return <div className="d-filters d-days">{days.map((d, i) => <button key={d} className={view === d ? 'on' : ''} onClick={() => setView(d)}>{label(d, i)}{daySnap(d) ? ' •' : ''}</button>)}</div>;
}
function DayView({ day, back }: { day: string; back: () => void }) {
  const [arm, setArm] = useState(false);
  const s = daySnap(day); const sh = s && s.sh; const d = s && s.dash; const p = (d && d.projections) || {};
  const occ = p.occupiedTonight || {}; const a = (d && d.arrivals) || {}; const h = (d && d.inHouse) || {}; const dp = (d && d.departures) || {};
  const num = (x: any) => (typeof x === 'number' ? nf(x) : '-');
  const cnt = (o: any) => (o && typeof o.rooms === 'number' ? o.rooms : undefined);
  const lsts = (s && s.lists) || {}; const ln = (k: string) => (lsts[k] && Array.isArray(lsts[k].rows) ? lsts[k].rows.length : 0);
  const title = new Date(day + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  const shRow = (t: string, v: any) => (v === undefined || v === null || v === '' ? null : <div className="d-ko" key={t}><span>{t}</span><b className="g">{String(v)}</b></div>);
  const vacTxt = sh && sh.vac !== undefined ? String(sh.vac) + (sh.vacIns !== undefined || sh.vacCln !== undefined || sh.vacDty !== undefined || sh.vacPick !== undefined ? ' (' + [sh.vacIns !== undefined ? sh.vacIns + ' inspected' : '', sh.vacCln !== undefined ? sh.vacCln + ' clean' : '', sh.vacDty !== undefined ? sh.vacDty + ' dirty' : '', sh.vacPick !== undefined ? sh.vacPick + ' pickup' : ''].filter(Boolean).join(', ') + ')' : '') : undefined;
  return <section className="d-sec d-light"><button className="d-back" onClick={back}>‹ Back to today</button>
    <h1 className="d-h1">{title}</h1>
    <p className="d-sub">Past day. Kept on this device for 3 days. View only.</p>
    {!s ? <p className="op-warn">Nothing saved for this day yet.</p> : null}
    {d ? <div className="d-card"><h3>Dashboard read{d.receivedAt ? ' · ' + dubaiHM(d.receivedAt) : ''}</h3><div className="d-kpis">
      {([['Arrivals', a.expected], ['Departures', cnt(dp.expected)], ['In house', h.rooms], ['Rooms tonight', occ.rooms], ['ADR', p.adr], ['RevPAR', p.revpar]] as any[]).map(([t, v]) => <div key={t} className="d-kpi"><small>{t}</small><b>{num(v)}</b></div>)}
    </div></div> : null}
    {sh ? <div className="d-card"><h3>Shift summary{sh.at ? ' · ' + dubaiHM(sh.at) : ''}</h3>
      {shRow('Occupied rooms', sh.occRooms)}{shRow('Persons in house', sh.persons)}{shRow('VIP in house', sh.occVip)}{shRow('Vacant', vacTxt)}{shRow('Room revenue', sh.rev !== undefined ? 'AED ' + nf(sh.rev) : undefined)}{shRow('Queue', sh.qn)}{shRow('Average wait', sh.qw)}{shRow('Wait for check-in', sh.wci)}{shRow('Departures', sh.dep !== undefined ? String(sh.dep) + ' of ' + (sh.depTot !== undefined ? sh.depTot : '?') : undefined)}
    </div> : null}
    {s && (ln('arrivals') || ln('departures') || ln('inhouse')) ? <div className="d-card"><h3>Lists read</h3>{shRow('Arrivals list', ln('arrivals') + ' rows')}{shRow('Departures list', ln('departures') + ' rows')}{shRow('In-house list', ln('inhouse') + ' rows')}</div> : null}
    {s && s.notes ? <div className="d-card"><h3>Shift notes</h3><p style={{ whiteSpace: 'pre-wrap' }}>{s.notes}</p></div> : null}
    {s ? <div className="st-btns"><button className={arm ? 'clr-arm' : ''} onClick={() => { if (!arm) { setArm(true); return; } clearDay(day); back(); }}>{arm ? 'Tap again to erase this day' : 'Clear this day'}</button></div> : null}
  </section>;
}
export function OperaPanel() {
  const [, bump] = useState(0);
  const [sel, setSel] = useState(() => { const k = lastKind; lastKind = ''; return k ? (k === 'page' ? 'pages' : k) : 'now'; });
  const [viewDay, setViewDay] = useState(() => dubaiDay(Date.now()));
  const [room360, setRoom360] = useState('');
  const [flt, setFlt] = useState('all'); const [pi, setPi] = useState(0);
  useEffect(() => {
    const f = () => { bump((n) => n + 1); if (lastKind) { setSel(lastKind === 'page' ? 'pages' : lastKind); setPi(0); lastKind = ''; } };
    window.addEventListener('hub-page', f); window.addEventListener(EVT, f); return () => { window.removeEventListener('hub-page', f); window.removeEventListener(EVT, f); };
  }, []);
  useEffect(() => {
    const f = (e: any) => { const ix = pages.findIndex((x) => x.key === (e && e.detail)); if (ix >= 0) { setPi(ix); setSel('pages'); window.scrollTo({ top: 0 }); } };
    window.addEventListener('hub-open-res', f); return () => window.removeEventListener('hub-open-res', f);
  }, []);
  const go = (k: string, f = 'all') => { if (k === 'cases') { nav(2, 3); return; } if (k === 'tasks') { nav(1, undefined, 'g-task'); return; } setSel(k); setFlt(f); window.scrollTo({ top: 0 }); };
  // Closing a list view only leaves the view — it must NOT delete the list dataset.
  // (It used to delete lists[lt], so a list opened once could never be reopened from
  // the sidebar; in demo mode there was no way to read it again at all.)
  const closeList = (lt: string) => () => { setSel('now'); bump((n) => n + 1); };
  if (['arrivals', 'departures', 'inhouse'].includes(sel)) { if (lists[sel]) return <ListView lt={sel} l={lists[sel]} close={closeList(sel)} flt={flt} setFlt={setFlt} go={go} />;
    // No list read yet. The "No list yet" banner is only honest when there is also no count:
    // if a headline count exists (dashboard / OPERA read), say so loudly instead of implying zero.
    const cc = canonCounts(); const head = sel === 'arrivals' ? Math.max(cc.arr || 0, cc.arrTotal || 0) : sel === 'departures' ? Math.max(cc.dep || 0, cc.depTot || 0) : (cc.inh || 0);
    return <section className="d-sec"><button className="d-back" onClick={() => go('now')}>‹ Now</button><h1 className="d-h1">{LTITLE[sel]}</h1>{head > 0 ? <><p className="op-warn">Counts mismatch: OPERA reports {head} for today, but no {LTITLE[sel].toLowerCase()} list has been read yet, so there is no list to show. Open the {LTITLE[sel]} list in OPERA and send it — until then, treat the count as unverified.</p><div className="st-btns"><button className="d-ko" onClick={() => go('d:' + sel)}>See the count and its source</button></div></> : <p className="st-m">No {LTITLE[sel].toLowerCase()} list yet. Open that list in OPERA and send it.</p>}</section>; }
  if (sel === 'chat') return <ChatView go={go} />;
  if (sel === 'todo') return <TodoView go={go} />;
  if (sel === 'extensions') return <ExtensionsView go={go} />;
  if (sel === 'wakeup') return <WakeupView go={go} />;
  if (sel === 'ask') return <AskView go={go} />;
  if (sel === 'upsell') return <UpsellView go={go} />;
  if (sel === 'room360') return <Room360View go={go} room0={room360} />;
  if (sel === 'ready') return <ReadyBoard go={go} openRoom={(r) => { setRoom360(r); setSel('room360'); }} />
  if (sel === 'shiftS' || sel === 'shiftE') return <ShiftView go={go} kind={sel === 'shiftS' ? 'start' : 'end'} />;
  if (sel === 'contract') return <DataContract go={go} />;
  if (sel.startsWith('d:')) return <CardDetail k={sel.slice(2)} go={go} />;
  if (sel.startsWith('room360:')) { return <Room360View go={go} room0={sel.slice(8)} />; }
  if (sel === 'sheet') return <GuestSheet go={go} />;
  if (sel === 'dash') return <section className="d-sec"><button className="d-back" onClick={() => go('now')}>‹ Now</button><DashCard /></section>;
  if (sel === 'reports') { // Phase 4: Daily Reports is a real view (saved per-day snapshots), not a dead sidebar item.
    if (viewDay !== dubaiDay(Date.now())) return <DayView day={viewDay} back={() => setViewDay(dubaiDay(Date.now()))} />;
    return <section className="d-sec"><button className="d-back" onClick={() => go('now')}>‹ Now</button><h1 className="d-h1">Daily Reports</h1><p className="d-sub">One saved report per day, kept on this device for 3 days. Pick a day to open its report.</p><DayStrip view={viewDay} setView={setViewDay} /><div className="d-card"><h3>Today</h3><p className="st-m">Today's report is still being built — it is live on the Now screen as the day is read. Yesterday and the day before open as saved reports above.</p></div></section>; }
  if (viewDay !== dubaiDay(Date.now())) return <DayView day={viewDay} back={() => setViewDay(dubaiDay(Date.now()))} />;
  if (sel === 'pages') { const pg = pages[Math.min(pi, pages.length - 1)]; return <section className="d-sec"><button className="d-back" onClick={() => go('now')}>‹ Now</button>{pg ? <div>{pages.length > 1 ? <div className="d-filters">{pages.map((x, i) => <button key={x.key} className={i === pi ? 'on' : ''} onClick={() => setPi(i)}>{(x.title || 'Page').slice(0, 22)}</button>)}</div> : null}{pg.kind === 'reservation' ? <ResView p={pg} close={() => { pages.splice(pi, 1); savePages(); setPi(0); bump((n) => n + 1); if (!pages.length) setSel('now'); }}  /> : pg.kind === 'rateinfo' ? <RateView p={pg} close={() => { pages.splice(pi, 1); savePages(); setPi(0); bump((n) => n + 1); if (!pages.length) setSel('now'); }}  /> : <PageView p={pg} close={() => { pages.splice(pi, 1); savePages(); setPi(0); bump((n) => n + 1); if (!pages.length) setSel('now'); }} />}</div> : <p className="st-m">No captured pages yet. Open any OPERA report or page and send it.</p>}</section>; }
  // ---- Now screen: what needs you first
  const L = (k: string) => (lists[k] ? lists[k].rows : []) as any[];
  const dep = L('departures'), arr = L('arrivals'), inh = L('inhouse');
  const dueAll = [...dep, ...inh].filter(dueRow); const depDue = dep.filter(dueRow);
  const hour = dep.filter(hourRow); const over = [...dep, ...arr, ...inh].filter(isOver);
  const d = loadDash(); const vip = d && d.vip && typeof d.vip.arrivals === 'number' ? d.vip.arrivals : 0;
  const rateN = pages.filter((x) => (x.kind === 'rateinfo' && rateChanges(x.days).length > 0) || (x.kind !== 'rateinfo' && x.kind !== 'reservation' && ((x.rateCmp && x.rateCmp.changed && x.rateCmp.changed.length) || (x.rates && (x.rates.changes || []).some((c: any) => c.kind === 'night-to-night'))))).length;
  type A = { c: string; t: string; s: string; n: number; to: string; f: string };
  const acts: A[] = [];
  { const tc = todoCount(); if (tc) acts.push({ c: 'b', t: 'To do', s: 'Enrolls, requests, arrivals to prepare', n: tc, to: 'todo', f: 'all' }); }
  if (over.length) acts.push({ c: 'r', t: 'Over credit limit', s: roomsOf(over), n: over.length, to: dep.some(isOver) ? 'departures' : arr.some(isOver) ? 'arrivals' : 'inhouse', f: 'due' });
  if (depDue.length) acts.push({ c: 'r', t: 'Balances due on departures', s: roomsOf(depDue), n: depDue.length, to: 'departures', f: 'due' });
  if (hour.length) acts.push({ c: 'y', t: 'Departing in the next hour', s: 'Next: ' + hour[0].room + (hour[0].etd ? ' at ' + hour[0].etd : ''), n: hour.length, to: 'departures', f: 'hour' });
  if (vip && !arr.some((x: any) => flagsOf(x).vip)) acts.push({ c: 'b', t: 'VIP arrivals', s: 'From the OPERA dashboard', n: vip, to: 'dash', f: 'all' });
  if (rateN) acts.push({ c: 'y', t: 'Rate changed since last read', s: 'Open the reservation page', n: rateN, to: 'pages', f: 'all' });
  const lab = (x: any) => x.room || (x.name ? String(x.name).split(',')[0] : '');
  const vipRows = arr.filter((x: any) => flagsOf(x).vip), reqRows = [...arr, ...dep, ...inh].filter((x: any) => { const f = flagsOf(x); return f.req && !f.vip; }), nsRows = arr.filter((x: any) => flagsOf(x).noShow), elRows = [...arr, ...dep].filter((x: any) => { const f = flagsOf(x); return f.early || f.late; });
  const bpRows = arr.filter((x: any) => flagsOf(x).burn);
  if (bpRows.length) acts.push({ c: 'y', t: 'Burn points', s: bpRows.slice(0, 4).map(lab).join(', '), n: bpRows.length, to: 'arrivals', f: 'flag' });
  if (nsRows.length) acts.push({ c: 'r', t: 'No-shows', s: nsRows.slice(0, 4).map(lab).join(', '), n: nsRows.length, to: 'arrivals', f: 'flag' });
  if (elRows.length) acts.push({ c: 'y', t: 'Early check-in and late check-out', s: elRows.slice(0, 4).map(lab).join(', '), n: elRows.length, to: arr.some((x: any) => flagsOf(x).early || flagsOf(x).late) ? 'arrivals' : 'departures', f: 'flag' });
  if (vipRows.length) acts.push({ c: 'b', t: 'VIP arrivals', s: vipRows.slice(0, 4).map(lab).join(', '), n: vipRows.length, to: 'arrivals', f: 'flag' });
  if (reqRows.length) acts.push({ c: 'b', t: 'Special requests', s: reqRows.slice(0, 4).map(lab).join(', '), n: reqRows.length, to: arr.some((x: any) => x.specials) ? 'arrivals' : 'inhouse', f: 'flag' });
  const dd = deskDue();
  if (dd.cases.length) acts.push({ c: 'r', t: 'Guest follow-ups due', s: dd.cases.slice(0, 4).map((c: any) => 'Room ' + (c.room || '-')).join(', '), n: dd.cases.length, to: 'cases', f: 'all' });
  if (dd.late.length) acts.push({ c: 'r', t: 'Supervisor tasks overdue', s: dd.late.slice(0, 2).map((t: any) => t.text.slice(0, 24)).join(', '), n: dd.late.length, to: 'tasks', f: 'all' });
  else if (dd.tasks.length) acts.push({ c: 'y', t: 'Supervisor tasks open', s: dd.tasks.slice(0, 2).map((t: any) => t.text.slice(0, 24)).join(', '), n: dd.tasks.length, to: 'tasks', f: 'all' });
  const inhDue = inh.filter(dueRow).length; if (inhDue && !over.length) acts.push({ c: 'y', t: 'In-house balances', s: roomsOf(inh.filter(dueRow)), n: inhDue, to: 'inhouse', f: 'due' });
  const times = [lists.departures, lists.arrivals, lists.inhouse].filter(Boolean).map((x: any) => x.at).concat(d && d.receivedAt ? [d.receivedAt] : []);
  const last = times.length ? Math.max(...times) : 0;
  const num = (x: any) => (typeof x === 'number' ? nf(x) : '-');
  const p = (d && d.projections) || {}; const occ = p.occupiedTonight || {}; const a = (d && d.arrivals) || {}; const h = (d && d.inHouse) || {}; const dp = (d && d.departures) || {};
  const cnt = (o: any) => (o && typeof o.rooms === 'number' ? o.rooms : undefined);
  const depN = dep.length || cnt(dp.expected); const arrN = arr.length || a.expected; const inhN = inh.length || h.rooms;
  const Ic = ({ p }: { p: string }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={p} /></svg>;
  const ROLES: [string, string, string, () => void][] = [
    ['Front Office', 'Check-in · Check-out · Requests', 'M12 4a2 2 0 0 1 2 2M4 18h16M6 18a6 6 0 0 1 12 0M12 8v4', () => nav(1, undefined, 'g-ci')],
    ['Supervisor', 'Team · Standards · Escalation', 'M5 4h14v17H5zM9 9h6M9 13h6M9 17h3', () => nav(1, undefined, 'g-sv')],
    ['Guest Relations', 'Cases · Follow-up · Replies', 'M4 6h16v10H9l-5 4z', () => nav(2, 3)],
  ];
  const QL: [string, string, () => void][] = [
    ['To do', 'M5 12l4 4 10-10', () => go('todo')], ['Wake-up calls', 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z', () => go('wakeup')], ['Room 360', 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.3-4.3', () => go('room360')], ['Room readiness', 'M3 5h18v14H3zM3 10h18M9 10v9', () => go('ready')], ['Work chat', 'M4 6h16v10H9l-5 4z', () => go('chat')], ['Ask assistant', 'M8 10h.01M12 10h.01M16 10h.01M21 12a8 8 0 1 1-3.5-6.6L21 4l-.6 3.5A8 8 0 0 1 21 12z', () => go('ask')], ['Arrivals', 'M3 12h14M12 6l6 6-6 6', () => go('arrivals')], ['Departures', 'M21 12H7M12 6l-6 6 6 6', () => go('departures')],
    ['Checklists', 'M5 12l4 4 10-10', () => nav(1, undefined, 'g-ci')], ['Guest cases', 'M4 6h16v10H9l-5 4z', () => nav(2, 3)], ['Settings', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM4 12h2M18 12h2M12 4v2M12 18v2', () => nav(4)],
  ];
  const tr = trendAll();
  const Spark = ({ k }: { k: string }) => {
    const pts: any[] = tr[k] || [];
    if (pts.length < 2) return <svg className="d-spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-label="Trend appears after more readings"><line x1="2" y1="22" x2="98" y2="22" stroke="#d6a84a" strokeOpacity=".5" strokeWidth="1.5" strokeDasharray="3 4" /></svg>;
    const vs = pts.map((x) => x.v); const lo = Math.min(...vs), hi = Math.max(...vs); const span = hi - lo || 1;
    const xy = pts.map((x, i) => [2 + (96 * i) / (pts.length - 1), 26 - ((x.v - lo) / span) * 22] as [number, number]);
    const line = xy.map((q) => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' ');
    return <svg className="d-spark" viewBox="0 0 100 30" preserveAspectRatio="none"><polygon points={'2,30 ' + line + ' 98,30'} fill="#d6a84a" fillOpacity=".18" /><polyline points={line} fill="none" stroke="#e6bd5c" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" /><circle cx={xy[xy.length - 1][0]} cy={xy[xy.length - 1][1]} r="2.6" fill="#f6e3b0" /></svg>;
  };
  const delta = (k: string) => { const pts: any[] = tr[k] || []; if (pts.length < 2) return 'First reading'; const dv = pts[pts.length - 1].v - pts[pts.length - 2].v; return dv === 0 ? 'No change since last reading' : (dv > 0 ? '▲ ' : '▼ ') + nf(Math.abs(Math.round(dv * 100) / 100)) + ' since last reading'; };
  const dv = (x: any, y: any) => (typeof x === 'number' ? x : y);
  const KPI: [string, string, any, string][] = [
    ['arrivals', 'Arrivals', dv(a.expected, arr.length || undefined), 'arrivals'], ['departures', 'Departures', dv(cnt(dp.expected), dep.length || undefined), 'departures'], ['inhouse', 'In house', dv(h.rooms, inh.length || undefined), 'inhouse'],
    ['rooms', 'Rooms tonight', occ.rooms, 'dash'], ['adr', 'ADR', p.adr, 'dash'], ['revpar', 'RevPAR', p.revpar, 'dash'],
  ];
  const kpis = <div className="d-kpis">{KPI.map(([k, t, v, to]) => <button key={k} className="d-kpi" onClick={() => go(to)}><small>{t}</small><b>{num(v)}</b><Spark k={k} /><em>{delta(k)}</em></button>)}</div>;
  const age = last ? Date.now() - last : Infinity;
  const KO: [string, string, string, () => void][] = [];
  const lst = (l: any[], has: boolean, f: (x: any) => boolean, ok: string, bad: (n: number) => string, to: string, ff: string): [string, string, () => void] => { if (!has) return ['n', 'No list yet', () => go(to)]; const n = l.filter(f).length; return n ? ['a', bad(n), () => go(to, ff)] : ['g', ok, () => go(to)]; };
  const rowsKO: [string, [string, string, () => void]][] = [
    ['Balances due', lst([...dep, ...inh], !!(lists.departures || lists.inhouse), dueRow, 'Clear', (n) => n + ' to collect', 'departures', 'due')],
    ['Over credit limit', lst([...dep, ...arr, ...inh], !!(lists.departures || lists.arrivals || lists.inhouse), isOver, 'Clear', (n) => n + ' to check', 'departures', 'due')],
    ['Departing next hour', lst(dep, !!lists.departures, hourRow, 'Clear', (n) => n + ' due out', 'departures', 'hour')],
    ['Guest follow-ups', dd.cases.length ? ['a', dd.cases.length + ' due', () => go('cases')] : ['g', 'Clear', () => go('cases')]],
    ['Supervisor tasks', dd.late.length ? ['a', dd.late.length + ' overdue', () => go('tasks')] : dd.tasks.length ? ['g', dd.tasks.length + ' open', () => go('tasks')] : ['g', 'Clear', () => go('tasks')]],
    ...(guestSheetCount() ? [['Guest sheet', ['g', guestSheetCount() + ' guest' + (guestSheetCount() === 1 ? '' : 's'), () => go('sheet')]] as [string, [string, string, () => void]]] : []),
    ...(chatData.cur ? [['WhatsApp chat', ['g', chatData.cur.messages.length + ' messages', () => go('chat')]] as [string, [string, string, () => void]]] : []),
    ['OPERA data', age < 3 * 3600000 ? ['g', 'Updated ' + ago(last), () => go('dash')] : last ? ['a', 'Updated ' + ago(last), () => go('dash')] : ['n', 'Nothing sent yet', () => go('dash')]],
  ];
  const keyOps = <div className="d-card"><h3>Key operations</h3>{rowsKO.map(([t, [c, s, f]]) => <button key={t} className="d-ko" onClick={f}><i className={'d-st ' + c} /><span>{t}</span><b className={c}>{s}</b></button>)}</div>;
  const ART: any = {
    fo: <svg viewBox="0 0 160 70" aria-hidden="true"><circle cx="120" cy="30" r="40" fill="#d6a84a" fillOpacity=".10" /><path d="M20 58h120" stroke="#d6a84a" strokeWidth="3" strokeLinecap="round" /><path d="M52 58a28 28 0 0 1 56 0z" fill="#d6a84a" /><rect x="76" y="22" width="8" height="8" rx="2" fill="#f1d58b" /><path d="M70 22h20" stroke="#f1d58b" strokeWidth="3" strokeLinecap="round" /><circle cx="130" cy="20" r="2" fill="#f6e3b0" /><circle cx="140" cy="34" r="1.5" fill="#f6e3b0" /></svg>,
    sv: <svg viewBox="0 0 160 70" aria-hidden="true"><circle cx="40" cy="30" r="40" fill="#d6a84a" fillOpacity=".10" /><rect x="62" y="10" width="46" height="54" rx="6" fill="none" stroke="#d6a84a" strokeWidth="3" /><path d="M72 26l5 5 10-11M72 42l5 5 10-11" fill="none" stroke="#f1d58b" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" /><path d="M96 28h6M96 44h6" stroke="#d6a84a" strokeWidth="3" strokeLinecap="round" /><circle cx="130" cy="18" r="2" fill="#f6e3b0" /></svg>,
    gr: <svg viewBox="0 0 160 70" aria-hidden="true"><circle cx="110" cy="35" r="40" fill="#d6a84a" fillOpacity=".10" /><path d="M46 14h56a8 8 0 0 1 8 8v22a8 8 0 0 1-8 8H72l-14 12V52h-12a8 8 0 0 1-8-8V22a8 8 0 0 1 8-8z" fill="none" stroke="#d6a84a" strokeWidth="3" strokeLinejoin="round" /><path d="M62 35l7 7 16-16" fill="none" stroke="#f1d58b" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" /><circle cx="128" cy="16" r="2" fill="#f6e3b0" /></svg>,
  };
  const ROLES2: [string, string, string[], string, () => void][] = [
    ['Front Office', 'fo', ['Check-in and check-out', 'Reservations and room moves', 'Guest requests'], 'Serve every guest', () => nav(1, undefined, 'g-ci')],
    ['Supervisor', 'sv', ['Team and standards', 'Tasks and follow-ups', 'Escalation'], 'Lead the shift', () => nav(1, undefined, 'g-sv')],
    ['Guest Relations', 'gr', ['Open cases', 'Follow-up reminders', 'Reply templates'], 'Make stays memorable', () => nav(2, 3)],
  ];
  const roles = <div className="d-roles">{ROLES2.map(([t, k, bl, btn, f]) => <div key={t} className="d-role"><div className="d-art">{ART[k]}<b>{t}</b></div><ul>{bl.map((x) => <li key={x}>{x}</li>)}</ul><button onClick={f}>{btn}</button></div>)}</div>;
  const quick2 = <div className="d-card"><h3>Quick links</h3><div className="d-quick">{QL.map(([t, p, f]) => <button key={t} onClick={f}><span><Ic p={p} /></span>{t}</button>)}</div></div>;
  const banner = <div className="d-banner"><svg className="d-bart" viewBox="0 0 420 140" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
    <defs><radialGradient id="bg1" cx=".7" cy=".3" r=".8"><stop offset="0" stopColor="#d6a84a" stopOpacity=".35" /><stop offset="1" stopColor="#d6a84a" stopOpacity="0" /></radialGradient></defs>
    <rect width="420" height="140" fill="url(#bg1)" />
    {[250, 290, 330, 370, 410].map((x) => <circle key={x} cx={x} cy={x % 80 ? 28 : 44} r="5" fill="#f6e3b0" fillOpacity=".55" />)}
    <path d="M230 112h190" stroke="#d6a84a" strokeWidth="3" /><rect x="230" y="112" width="190" height="28" fill="#0a1730" fillOpacity=".6" />
    <path d="M300 112a38 38 0 0 1 76 0z" fill="#d6a84a" /><path d="M306 104a32 32 0 0 1 20-24" stroke="#f6e3b0" strokeWidth="3" fill="none" strokeLinecap="round" />
    <rect x="334" y="62" width="8" height="10" rx="2" fill="#f1d58b" /><path d="M326 62h24" stroke="#f1d58b" strokeWidth="4" strokeLinecap="round" /><path d="M290 112h96" stroke="#f1d58b" strokeWidth="4" strokeLinecap="round" />
    <path d="M392 112c-4-26 4-40 16-50 4 14 2 34-6 50z" fill="#f3efe4" fillOpacity=".85" /><path d="M402 112c-8-20-4-36 4-44" stroke="#c9d3ec" strokeWidth="2" fill="none" />
    <path className="sweep" d="M0 140C80 120 150 70 240 20" stroke="#d6a84a" strokeWidth="3" fill="none" strokeOpacity=".8" /></svg>
    <div className="d-btxt"><svg className="d-blogo" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="22" fill="#0a1730" stroke="#d6a84a" strokeWidth="2.5" /><path d="M16 31a8 8 0 0 1 16 0M24 19v-3M21 16h6" fill="none" stroke="#d6a84a" strokeWidth="2.4" strokeLinecap="round" /><path d="M13 35h22" stroke="#f1d58b" strokeWidth="2.4" strokeLinecap="round" /></svg>
      <div><h1>Hotel Operations Hub</h1><p>PLAN · OPERATE · DELIGHT</p><small>Together for an exceptional guest experience</small></div></div></div>;
  return <section className="d-sec d-light">
    {banner}
    <DayStrip view={viewDay} setView={setViewDay} />
    {kpis}
    <ActionsRow go={go} />

</section>;
}
