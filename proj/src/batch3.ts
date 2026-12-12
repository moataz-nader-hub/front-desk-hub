// @ts-nocheck
// Batch 3 (HotelOps gap programme, Hub 3.2.0): Nationality Report, Rented
// Rooms & Beds, Package Audit vs IN-Gauge, Roster, Trends. Pure computation
// and parsers only — no imports, so node tests can bundle this file alone.
// Everything here works on data already on the device; guest names are
// never needed by any of these computations (room numbers and counts only).

const num = (v) => { const n = Number(String(v ?? '').replace(/[^0-9.\-]/g, '')); return isFinite(n) ? n : 0; };
const personsOf = (r) => (Number(r.adults) || 0) + (Number(r.children) || 0);
const roomOf = (r) => String((r && r.room) || '').replace(/\D/g, '').replace(/^0+(?=\d)/, '');
const live = (rows) => (rows || []).filter((r) => r && !r.cancelled && !r.noShow);

/* ---------------- Nationality Report ---------------- */
// Counts by nationality (nat/nationality) with residence (country) kept as
// its own table — the two chips are different facts and are never merged.
export function nationalityReport(rows) {
  const src = live(rows);
  const build = (pick) => {
    const m = new Map();
    src.forEach((r) => {
      const k = String(pick(r) || '').trim() || 'Not recorded';
      const e = m.get(k) || { name: k, reservations: 0, roomsSet: new Set(), persons: 0, nights: 0, roomList: [] };
      e.reservations++; if (roomOf(r)) { e.roomsSet.add(roomOf(r)); e.roomList.push(String(r.room)); }
      e.persons += personsOf(r); e.nights += Number(r.nights) || 0;
      m.set(k, e);
    });
    const total = src.length || 1;
    return [...m.values()].map((e) => ({ name: e.name, reservations: e.reservations, rooms: e.roomsSet.size, persons: e.persons, nights: e.nights, share: Math.round((e.reservations / total) * 1000) / 10, roomList: [...new Set(e.roomList)].sort() }))
      .sort((a, b) => b.reservations - a.reservations || a.name.localeCompare(b.name));
  };
  return {
    total: src.length,
    persons: src.reduce((a, r) => a + personsOf(r), 0),
    nationality: build((r) => r.nat || r.nationality),
    residence: build((r) => r.country || r.originOfTravel),
    missingNat: src.filter((r) => !(r.nat || r.nationality)).length,
  };
}

// Monthly stat_countrybymon, delimited export: one country per line with
// numeric columns. Header names are mapped when present; without a header
// the numbers are taken in order as guests, rooms, nights (the assumption
// is stated in the UI — a real file from Momo proves the column order).
export function parseStatCountry(text) {
  const lines = String(text || '').split(/\r?\n/).filter((l) => l.trim());
  let cols = null; const rows = [];
  const split = (l) => l.includes('\t') ? l.split('\t').map((x) => x.trim()) : l.includes(',') && !/^\D[^,]*\d/.test(l) ? l.split(',').map((x) => x.trim()) : l.trim().split(/\s{2,}/).map((x) => x.trim());
  for (const l of lines) {
    const cells = split(l);
    if (!cols && /country|nationality/i.test(l) && /guest|room|night|arrival|person/i.test(l)) {
      cols = { name: cells.findIndex((c) => /country|nationality/i.test(c)), guests: cells.findIndex((c) => /guest|person|arrival/i.test(c)), rooms: cells.findIndex((c) => /room/i.test(c)), nights: cells.findIndex((c) => /night/i.test(c)) };
      continue;
    }
    if (/^(total|grand total)/i.test(l.trim())) continue;
    const nums = cells.map((c, i) => ({ i, v: num(c), isNum: /^-?[\d,]+(\.\d+)?$/.test(c) })).filter((x) => x.isNum);
    const name = (cols && cols.name >= 0 ? cells[cols.name] : cells.find((c) => c && !/^-?[\d,]+(\.\d+)?$/.test(c)) || '').trim();
    if (!name || !nums.length || /country|nationality|statistic|report|page/i.test(name)) continue;
    const at = (ix, fallback) => (cols && ix >= 0 && cells[ix] !== undefined ? num(cells[ix]) : nums[fallback] ? nums[fallback].v : 0);
    rows.push({ name, guests: at(cols && cols.guests, 0), rooms: at(cols && cols.rooms, 1), nights: at(cols && cols.nights, 2) });
  }
  return { rows, totals: { guests: rows.reduce((a, r) => a + r.guests, 0), rooms: rows.reduce((a, r) => a + r.rooms, 0), nights: rows.reduce((a, r) => a + r.nights, 0) }, headerMapped: !!cols };
}
export const sampleStatCountry = () => ({ rows: [
  { name: 'India', guests: 412, rooms: 268, nights: 731 }, { name: 'Egypt', guests: 356, rooms: 229, nights: 588 },
  { name: 'Philippines', guests: 201, rooms: 154, nights: 402 }, { name: 'United Kingdom', guests: 148, rooms: 96, nights: 311 },
  { name: 'United Arab Emirates', guests: 132, rooms: 88, nights: 176 }], totals: { guests: 1249, rooms: 835, nights: 2208 }, headerMapped: true, sample: true });

/* ---------------- Rented Rooms & Beds ---------------- */
// From the in-house list: rooms occupied (unique rooms), reservations,
// adults/children/persons. "Beds" = persons in house — the OPERA list
// carries no bed count, and the UI says so plainly.
export function rentedRooms(rows) {
  const src = live(rows).filter((r) => roomOf(r));
  const byType = new Map();
  src.forEach((r) => {
    const t = String(r.roomType || '').trim() || 'Not recorded';
    const e = byType.get(t) || { type: t, reservations: 0, roomsSet: new Set(), adults: 0, children: 0, roomList: [] };
    e.reservations++; e.roomsSet.add(roomOf(r)); e.roomList.push(String(r.room));
    e.adults += Number(r.adults) || 0; e.children += Number(r.children) || 0;
    byType.set(t, e);
  });
  const rooms = new Set(src.map(roomOf)).size;
  const adults = src.reduce((a, r) => a + (Number(r.adults) || 0), 0);
  const children = src.reduce((a, r) => a + (Number(r.children) || 0), 0);
  return {
    reservations: src.length, rooms, adults, children, persons: adults + children, beds: adults + children,
    perRoom: rooms ? Math.round(((adults + children) / rooms) * 100) / 100 : 0,
    byType: [...byType.values()].map((e) => ({ type: e.type, reservations: e.reservations, rooms: e.roomsSet.size, adults: e.adults, children: e.children, persons: e.adults + e.children, roomList: [...new Set(e.roomList)].sort() }))
      .sort((a, b) => b.rooms - a.rooms || a.type.localeCompare(b.type)),
  };
}

// Monthly/yearly statroomtype, delimited export: one room type per line.
// Without a header the numbers are taken in order as rooms, guests, nights.
export function parseStatRoomType(text) {
  const lines = String(text || '').split(/\r?\n/).filter((l) => l.trim());
  let cols = null; const rows = [];
  const split = (l) => l.includes('\t') ? l.split('\t').map((x) => x.trim()) : l.trim().split(/\s{2,}|,/).map((x) => x.trim());
  for (const l of lines) {
    const cells = split(l);
    if (!cols && /room type|roomtype/i.test(l) && /room|guest|night|revenue/i.test(l)) {
      cols = { name: cells.findIndex((c) => /room type|roomtype|type/i.test(c)), rooms: cells.findIndex((c) => /rooms?\b/i.test(c) && !/type/i.test(c)), guests: cells.findIndex((c) => /guest|person/i.test(c)), nights: cells.findIndex((c) => /night/i.test(c)), revenue: cells.findIndex((c) => /revenue|amount/i.test(c)) };
      continue;
    }
    if (/^(total|grand total)/i.test(l.trim())) continue;
    const nums = cells.map((c) => ({ v: num(c), isNum: /^-?[\d,]+(\.\d+)?$/.test(c) })).filter((x) => x.isNum);
    const name = (cols && cols.name >= 0 ? cells[cols.name] : cells.find((c) => c && !/^-?[\d,]+(\.\d+)?$/.test(c)) || '').trim();
    if (!name || !nums.length || /room type|statistic|report|page/i.test(name)) continue;
    const at = (ix, fallback) => (cols && ix >= 0 && cells[ix] !== undefined ? num(cells[ix]) : nums[fallback] ? nums[fallback].v : 0);
    rows.push({ type: name, rooms: at(cols && cols.rooms, 0), guests: at(cols && cols.guests, 1), nights: at(cols && cols.nights, 2), revenue: at(cols && cols.revenue, 3) });
  }
  const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
  return { rows, totals: { rooms: sum('rooms'), guests: sum('guests'), nights: sum('nights'), revenue: sum('revenue') }, headerMapped: !!cols };
}
export const sampleStatRoomType = () => ({ rows: [
  { type: 'Classic King', rooms: 812, guests: 1406, nights: 812, revenue: 196400 }, { type: 'Classic Twin', rooms: 540, guests: 1018, nights: 540, revenue: 118800 },
  { type: 'Superior King', rooms: 296, guests: 551, nights: 296, revenue: 88800 }, { type: 'Family Room', rooms: 121, guests: 402, nights: 121, revenue: 45375 }],
  totals: { rooms: 1769, guests: 3377, nights: 1769, revenue: 449375 }, headerMapped: true, sample: true });

/* ---------------- Package Audit vs IN-Gauge ---------------- */
// IN-Gauge seller rules only PROPOSE edits — nothing here is ever applied
// automatically. A proposal is a sentence a human acts on, with the seller
// attribution carried from the IN-Gauge side when it exists.
const normItem = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export function parsePackageText(text) {
  const lines = String(text || '').split(/\r?\n/).filter((l) => l.trim());
  let cols = null; const rows = [];
  const split = (l) => l.includes('\t') ? l.split('\t').map((x) => x.trim()) : l.includes(',') ? l.split(',').map((x) => x.trim()) : l.trim().split(/\s{2,}/).map((x) => x.trim());
  for (const l of lines) {
    const cells = split(l);
    if (!cols && /room/i.test(l) && /amount|price|charge|total/i.test(l)) {
      cols = { room: cells.findIndex((c) => /room/i.test(c)), code: cells.findIndex((c) => /code/i.test(c)), item: cells.findIndex((c) => /item|package|description|product|charge(?!s)/i.test(c)), amount: cells.findIndex((c) => /amount|price|total|charge/i.test(c)), seller: cells.findIndex((c) => /seller|user|agent|by\b/i.test(c)) };
      continue;
    }
    if (/^(total|grand total)/i.test(l.trim())) continue;
    const roomCell = cols && cols.room >= 0 ? cells[cols.room] : cells.find((c) => /^\d{3,4}$/.test(c.replace(/^0+(?=\d)/, '')) || /^\d{4}$/.test(c));
    const room = String(roomCell || '').replace(/\D/g, '').replace(/^0+(?=\d)/, '');
    if (!room) continue;
    const amountCell = cols && cols.amount >= 0 ? cells[cols.amount] : [...cells].reverse().find((c) => /^-?[\d,]+(\.\d+)?$/.test(c) && c.replace(/\D/g, '') !== room);
    const item = (cols && cols.item >= 0 ? cells[cols.item] : cells.find((c) => c && !/^-?[\d,]+(\.\d+)?$/.test(c) && c.replace(/\D/g, '') !== room) || '').trim();
    rows.push({ room, code: cols && cols.code >= 0 ? String(cells[cols.code] || '').trim() : '', item, amount: num(amountCell), seller: cols && cols.seller >= 0 ? String(cells[cols.seller] || '').trim() : '' });
  }
  return rows;
}
export function parseExpectedRules(text) {
  const rules = [];
  String(text || '').split(/\r?\n/).forEach((l) => { const m = l.match(/^\s*(.+?)\s*[=:]\s*([\d,]+(?:\.\d+)?)\s*$/); if (m) rules.push({ match: normItem(m[1]), code: m[1].trim(), amount: num(m[2]) }); });
  return rules;
}
export function packageAudit(operaRows, ingaugeRows, expectedRules) {
  const key = (r) => r.room + '|' + (r.code ? 'c' + normItem(r.code) : normItem(r.item));
  const agg = (rows) => { const m = new Map(); (rows || []).forEach((r) => { const k = key(r); const e = m.get(k) || { room: r.room, code: r.code || '', item: r.item || '', amount: 0, count: 0, seller: '' }; e.amount += Number(r.amount) || 0; e.count++; if (r.seller) e.seller = r.seller; if (!e.item && r.item) e.item = r.item; m.set(k, e); }); return m; };
  const O = agg(operaRows), G = agg(ingaugeRows);
  const proposals = [];
  const money = (n) => 'AED ' + (Math.round(n * 100) / 100).toFixed(2);
  const label = (e) => (e.item || e.code || 'Package charge') + ' · room ' + e.room;
  G.forEach((g, k) => {
    const o = O.get(k);
    if (!o) proposals.push({ kind: 'missing-opera', room: g.room, item: g.item, code: g.code, seller: g.seller, ingauge: g.amount, opera: null, action: 'Propose: post ' + money(g.amount) + ' in OPERA for ' + label(g) + (g.seller ? ' (sold by ' + g.seller + ' in IN-Gauge)' : '') + ' — check the reservation first, nothing was changed.' });
    else if (Math.abs(o.amount - g.amount) > 0.005) proposals.push({ kind: 'amount-diff', room: g.room, item: g.item || o.item, code: g.code || o.code, seller: g.seller, ingauge: g.amount, opera: o.amount, action: 'Propose: adjust OPERA from ' + money(o.amount) + ' to ' + money(g.amount) + ' for ' + label(g) + (g.seller ? ' (seller ' + g.seller + ')' : '') + ' — or correct IN-Gauge if OPERA is right.' });
  });
  O.forEach((o, k) => {
    if (!G.has(k)) proposals.push({ kind: 'missing-ingauge', room: o.room, item: o.item, code: o.code, seller: o.seller, ingauge: null, opera: o.amount, action: 'Propose: add ' + money(o.amount) + ' to IN-Gauge for ' + label(o) + ' with the seller who sold it, or verify the OPERA charge belongs there.' });
  });
  (expectedRules || []).forEach((rule) => {
    O.forEach((o) => {
      if ((rule.match && (normItem(o.item) === rule.match || normItem(o.code) === rule.match)) && Math.abs(o.amount - rule.amount) > 0.005)
        proposals.push({ kind: 'expected-diff', room: o.room, item: o.item, code: o.code, seller: o.seller, ingauge: null, opera: o.amount, expected: rule.amount, action: 'Propose: ' + label(o) + ' is ' + money(o.amount) + ' in OPERA, expected ' + money(rule.amount) + ' — adjust the charge or the expected amount.' });
    });
  });
  const order = { 'missing-opera': 0, 'amount-diff': 1, 'expected-diff': 2, 'missing-ingauge': 3 };
  proposals.sort((a, b) => order[a.kind] - order[b.kind] || String(a.room).localeCompare(String(b.room), undefined, { numeric: true }));
  return { proposals, operaCount: O.size, ingaugeCount: G.size, matched: [...G.keys()].filter((k) => O.has(k) && Math.abs(O.get(k).amount - G.get(k).amount) <= 0.005).length };
}
export const samplePackage = () => ({
  opera: [
    { room: '512', code: 'UPG', item: 'Room upgrade', amount: 150, seller: '' },
    { room: '301', code: 'BRK', item: 'Breakfast package', amount: 90, seller: '' },
    { room: '618', code: 'LCO', item: 'Late check-out', amount: 100, seller: '' }],
  ingauge: [
    { room: '512', code: 'UPG', item: 'Room upgrade', amount: 150, seller: 'Sara' },
    { room: '301', code: 'BRK', item: 'Breakfast package', amount: 120, seller: 'Omar' },
    { room: '405', code: 'UPG', item: 'Room upgrade', amount: 150, seller: 'Sara' }],
});

/* ---------------- Roster ---------------- */
export const SHIFT_TIMES = { Morning: ['07:00', '15:00'], Evening: ['15:00', '23:00'], Night: ['23:00', '07:00'], Off: ['', ''] };
const isoDay = (d) => d.toISOString().slice(0, 10);
export function addDays(day, n) { const d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return isoDay(d); }
export function parseRosterText(text, fallbackYear) {
  const entries = []; const year = fallbackYear || new Date().getFullYear();
  const normShift = (s) => { const t = String(s || '').trim().toLowerCase(); if (t === 'm' || /^(morning|am\b|صباح)/.test(t)) return 'Morning'; if (t === 'e' || /^(evening|pm\b|مساء)/.test(t)) return 'Evening'; if (t === 'n' || /^(night|ليل)/.test(t)) return 'Night'; if (t === 'o' || /^(off|rest|إجازة|اجازة)/.test(t)) return 'Off'; return ''; };
  const normDate = (s) => {
    const t = String(s || '').trim();
    let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return m[1] + '-' + m[2] + '-' + m[3];
    m = t.match(/^(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{2,4}))?/); if (m) { const y = m[3] ? (m[3].length === 2 ? '20' + m[3] : m[3]) : year; return y + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0'); }
    return '';
  };
  String(text || '').split(/\r?\n/).forEach((l) => {
    if (!l.trim() || /^(name|employee|date)\b/i.test(l.trim())) return;
    const cells = (l.includes('\t') ? l.split('\t') : l.includes(',') ? l.split(',') : l.trim().split(/\s{2,}/)).map((x) => x.trim()).filter(Boolean);
    if (cells.length < 3) return;
    const dateIx = cells.findIndex((c) => normDate(c));
    const shiftIx = cells.findIndex((c) => normShift(c));
    const timeM = l.match(/(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})/);
    if (dateIx < 0 || (shiftIx < 0 && !timeM)) return;
    const name = cells.find((c, i) => i !== dateIx && i !== shiftIx && !/^\d{1,2}:\d{2}/.test(c)) || '';
    if (!name) return;
    const shift = shiftIx >= 0 ? normShift(cells[shiftIx]) : 'Custom';
    const [ds, de] = SHIFT_TIMES[shift] || ['', ''];
    entries.push({ name, date: normDate(cells[dateIx]), shift, start: timeM ? timeM[1].padStart(5, '0') : ds, end: timeM ? timeM[2].padStart(5, '0') : de });
  });
  return entries;
}
export function generateRoster(name, startDay, patternText, days) {
  const toks = String(patternText || '').split(/[,\s]+/).filter(Boolean).map((t) => {
    const x = t.toLowerCase();
    if (/^(m|morning)$/.test(x)) return 'Morning'; if (/^(e|evening)$/.test(x)) return 'Evening';
    if (/^(n|night)$/.test(x)) return 'Night'; if (/^(o|off|rest)$/.test(x)) return 'Off';
    return t[0].toUpperCase() + t.slice(1);
  });
  if (!name || !startDay || !toks.length) return [];
  const out = [];
  for (let i = 0; i < Math.min(Math.max(days || 28, 1), 92); i++) {
    const shift = toks[i % toks.length]; const [start, end] = SHIFT_TIMES[shift] || ['', ''];
    out.push({ name, date: addDays(startDay, i), shift, start, end });
  }
  return out;
}
// Store keys for the Roster/Trends pages. The pages hold these through
// useLocalState, whose host bridge persists them in localStorage under the
// 'hub.state.' prefix (tools/host.js) — so anything seeding the stores
// directly (the demo seed) must write localStateStorageKey(key), NOT the
// bare key. Hub 3.2.0 seeded the bare keys and the demo roster/trends
// never reached the pages; 3.2.1 shares these constants so seed and read
// cannot drift apart again.
export const ROSTER_STORE_KEY = 'hub.roster.v1';
export const TRENDS_STORE_KEY = 'hub.trends.v1';
export const localStateStorageKey = (key) => 'hub.state.' + key;
// Demo sample roster around `day` (placeholder names only).
export function demoRoster(day) {
  return [
    { name: 'You', date: day, shift: 'Morning', start: '07:00', end: '15:00' },
    { name: 'Sara Khalil', date: day, shift: 'Evening', start: '15:00', end: '23:00' },
    { name: 'Omar Farouk', date: day, shift: 'Night', start: '23:00', end: '07:00' },
    { name: 'You', date: addDays(day, 1), shift: 'Evening', start: '15:00', end: '23:00' },
    { name: 'Sara Khalil', date: addDays(day, 1), shift: 'Morning', start: '07:00', end: '15:00' },
    { name: 'You', date: addDays(day, 2), shift: 'Night', start: '23:00', end: '07:00' },
    { name: 'You', date: addDays(day, 3), shift: 'Off', start: '', end: '' }];
}
export function rosterDay(entries, day) {
  return (entries || []).filter((e) => e.date === day).slice().sort((a, b) => String(a.start || '99').localeCompare(String(b.start || '99')) || a.name.localeCompare(b.name));
}

/* ---------------- Trends ---------------- */
// On-device daily snapshots, counts and amounts only — never synced.
export function mergeSnapshot(list, snap) {
  const out = (list || []).filter((s) => s && s.day && s.day !== snap.day);
  out.push(snap);
  return out.sort((a, b) => a.day.localeCompare(b.day)).slice(-400);
}
export function monthPanel(list, month) {
  const rows = (list || []).filter((s) => String(s.day).startsWith(month));
  const sum = (k) => rows.reduce((a, s) => a + (Number(s[k]) || 0), 0);
  const avg = (k) => (rows.length ? Math.round((sum(k) / rows.length) * 10) / 10 : 0);
  return { month, days: rows.length, arrivals: sum('arrivals'), departures: sum('departures'), revenue: sum('revenue'), upsells: sum('upsells'), upsellAmt: sum('upsellAmt'), noShows: sum('noShows'), avgRooms: avg('inhouseRooms'), avgPersons: avg('persons'), avgRevenue: avg('revenue') };
}
export function sampleTrends(today) {
  const out = [];
  for (let i = 13; i >= 0; i--) {
    const w = Math.sin(i * 1.7) * 0.5 + 0.5;
    out.push({ day: addDays(today, -i), arrivals: 18 + Math.round(w * 14), departures: 16 + Math.round((1 - w) * 12), inhouseRooms: 190 + Math.round(w * 45), persons: 300 + Math.round(w * 80), revenue: 42000 + Math.round(w * 18000), upsells: 2 + Math.round(w * 5), upsellAmt: 250 + Math.round(w * 650), noShows: i % 5 === 0 ? 2 : i % 3 === 0 ? 1 : 0, topNat: ['India', 'Egypt', 'Philippines'][i % 3], sample: true });
  }
  return out;
}
// Demo seed: the 13 sample days BEFORE today; the Trends page records
// today itself from the demo figures when it opens.
export const demoTrendDays = (today) => sampleTrends(today).filter((d) => d.day < today);
