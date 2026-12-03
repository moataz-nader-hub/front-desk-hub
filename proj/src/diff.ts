// @ts-nocheck
// Compares the portal block and the OPERA block of a Hotel Transaction Report, room by room.
// A "difference" means exactly the rules in RULES below. Add a rule by adding one entry.
const norm = (s) => String(s ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
const txt = (v) => (v == null ? '' : typeof v === 'object' && v.d ? v.d : String(v).trim());
const num = (v) => (v == null || v === '' ? null : typeof v === 'number' ? v : Number.isFinite(+String(v).replace(/,/g, '')) ? +String(v).replace(/,/g, '') : null);
const roomKey = (v) => { const s = txt(v); return /^\d+(\.0+)?$/.test(s) ? String(parseInt(s, 10)) : s; };
const TITLES = new Set(['mr', 'mrs', 'ms', 'miss', 'mstr', 'dr', 'prof']);
const uncut = (name) => String(name || '').replace(/\s*\S+\u2026$/, '');
const tokens = (name) => new Set(uncut(name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[.,\-]/g, ' ').split(/\s+/).filter((t) => t && !TITLES.has(t)));
const subset = (a, b) => a.size > 0 && [...a].every((t) => b.has(t));
// Two names match when every word of one appears in the other, in any order. Titles are ignored.
export const namesMatch = (a, b) => { const x = tokens(a); const y = tokens(b); return subset(x, y) || subset(y, x); };

// OPERA codes that are not real rooms (account codes). Change this pattern if another property numbers them differently.
export const ACCOUNT_LIKE = /^9\d{3}$/;
export const RULES = [
  { id: 'fee', label: 'Fee mismatch', how: 'The portal TD Fees for a room do not equal the OPERA TD Fees for that room. The OPERA code on that row is shown when there is one.',
    run: (p, o) => { if (!p.length || !o.length) return null; const a = p.reduce((s, r) => s + (r.fee || 0), 0); const b = o.reduce((s, r) => s + (r.fee || 0), 0); if (a === b) return null; const code = [...new Set(o.map((r) => r.code).filter(Boolean))].join(', '); return `Portal fee ${a}, OPERA fee ${b}${code ? `, OPERA code ${code}` : ''}`; } },
  { id: 'name', label: 'Name mismatch', how: 'A guest name in the portal has no matching OPERA name (or the other way round). Words are compared in any order, titles ignored, and a name matches when all its words appear in the other name.',
    run: (p, o) => { if (!p.length || !o.length) return null; const bad = [...p.filter((r) => !o.some((x) => namesMatch(r.name, x.name))).map((r) => `portal "${r.name}"`), ...o.filter((x) => !p.some((r) => namesMatch(r.name, x.name))).map((x) => `OPERA "${x.name}"`)]; return bad.length ? `No match for ${bad.join(' and ')}` : null; } },
  { id: 'onlyPortal', label: 'Only in portal', how: 'The room appears in the portal block but not in the OPERA block.', run: (p, o) => (p.length && !o.length ? 'Room not in OPERA block' : null) },
  { id: 'onlyOpera', label: 'Only in OPERA', how: 'The room appears in the OPERA block but not in the portal block.', run: (p, o) => (o.length && !p.length ? 'Room not in portal block' : null) },
];

// Builds the room-by-room comparison from two lists of rows: portal {tid,room,name,fee} and OPERA {room,name,fee,code}.
export function buildTd(portal, opera, meta) {
  const rooms = new Map();
  const add = (k, side, row) => { const e = rooms.get(k) || { room: k, p: [], o: [] }; e[side].push(row); rooms.set(k, e); };
  portal.forEach((r) => add(r.room, 'p', r)); opera.forEach((r) => add(r.room, 'o', r));
  // A 0-fee row sitting beside a paid row (fee above 0) in the same room and on the same side is dropped. It is listed in `dropped`.
  const dropped = [];
  rooms.forEach((e) => ['p', 'o'].forEach((side) => { if (e[side].some((r) => (r.fee || 0) > 0)) { e[side] = e[side].filter((r) => { if (r.fee === 0) { dropped.push({ room: e.room, side: side === 'p' ? 'portal' : 'OPERA', name: r.name }); return false; } return true; }); } }));
  const list = [...rooms.values()].sort((a, b) => (+a.room - +b.room) || a.room.localeCompare(b.room));
  list.forEach((e) => { e.issues = RULES.map((rule) => { const t = rule.run(e.p, e.o); return t ? { id: rule.id, label: rule.label, text: t } : null; }).filter(Boolean); e.accountLike = !e.p.length && ACCOUNT_LIKE.test(e.room); });
  const sum = (a) => a.reduce((s, r) => s + (r.fee || 0), 0);
  return { printed: {}, ...meta, portalRows: portal.length, operaRows: opera.length, portalSum: sum(portal), operaSum: sum(opera), rooms: list, dropped };
}

// A portal-only report (no OPERA block): the OPERA side comes from the Journal PDF instead.
export function parsePortalOnly(sheets) {
  for (const sh of sheets) {
    const hi = sh.rows.findIndex((r) => r.some((c) => norm(c) === 'transaction id') && r.some((c) => norm(c) === 'guest name'));
    if (hi < 0) continue;
    const h = sh.rows[hi].map(norm);
    if (h.includes('guest_full_name')) return null;
    const col = { tid: h.indexOf('transaction id'), room: h.indexOf('room no'), name: h.indexOf('guest name'), fee: h.lastIndexOf('td fees') };
    if (col.room < 0 || col.fee < 0) return null;
    let period = '';
    sh.rows.slice(0, hi).forEach((r) => r.forEach((c) => { const m = String(c ?? '').match(/From:\s*(\S+)\s*To:\s*(\S+)/i); if (m) period = m[1] === m[2] ? m[1] : `${m[1]} to ${m[2]}`; }));
    const portal = []; let printedPortal;
    sh.rows.slice(hi + 1).forEach((r) => { const room = roomKey(r[col.room]); if (txt(r[col.tid]) && room) portal.push({ tid: txt(r[col.tid]), room, name: txt(r[col.name]), fee: num(r[col.fee]) }); else if (!room && num(r[col.fee]) !== null) printedPortal = num(r[col.fee]); });
    return { sheet: sh.name, period, portal, printedPortal };
  }
  return null;
}

export function parseTd(sheets) {
  for (const sh of sheets) {
    const hi = sh.rows.findIndex((r) => r.some((c) => norm(c) === 'transaction id') && r.some((c) => norm(c) === 'guest_full_name'));
    if (hi < 0) continue;
    const h = sh.rows[hi].map(norm);
    const col = { tid: h.indexOf('transaction id'), room: h.indexOf('room no'), name: h.indexOf('guest name'), fee: h.indexOf('td fees'), rroom: h.indexOf('room'), rname: h.indexOf('guest_full_name'), rfee: h.lastIndexOf('td fees') };
    if (col.rfee === col.fee) return { error: 'Could not find the second TD Fees column (OPERA block).' };
    col.code = col.rfee + 1;
    const portal = []; const opera = []; let printed = {};
    let period = '';
    sh.rows.slice(0, hi).forEach((r) => r.forEach((c) => { const m = String(c ?? '').match(/From:\s*(\S+)\s*To:\s*(\S+)/i); if (m) period = m[1] === m[2] ? m[1] : `${m[1]} to ${m[2]}`; }));
    sh.rows.slice(hi + 1).forEach((r) => {
      const room = roomKey(r[col.room]); const rroom = roomKey(r[col.rroom]);
      if (txt(r[col.tid]) && room) portal.push({ tid: txt(r[col.tid]), room, name: txt(r[col.name]), fee: num(r[col.fee]) });
      else if (!room && !rroom && num(r[col.fee]) !== null && num(r[col.rfee]) !== null) printed = { portal: num(r[col.fee]), opera: num(r[col.rfee]) };
      if (rroom && txt(r[col.rname])) opera.push({ room: rroom, name: txt(r[col.rname]), fee: num(r[col.rfee]), code: txt(r[col.code]) });
    });
    return buildTd(portal, opera, { sheet: sh.name, period, printed });
  }
  return null;
}

export function tdCopyText(res) {
  const lines = res.rooms.filter((e) => e.issues.length).map((e) => `${e.room}: ${e.issues.map((i) => `${i.label} (${i.text})`).join('; ')}`);
  return [`Transaction report differences${res.period ? ' ' + res.period : ''}`, ...lines].join('\n');
}

// Close match: not an exact match, but every word of the shorter name has a near twin in the other name.
// Near twin = same word, one letter different (len 4+), one word is the start of the other (cut off, short one 4+ letters,
// at most 3 letters missing), or two neighbouring words written as one ("Abdul Rehman" / "Abdulrehman").
const lev1 = (a, b) => { if (a === b) return true; if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 4) return false; let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2)); const [l, sh] = a.length > b.length ? [a, b] : [b, a]; return l.slice(i + 1) === sh.slice(i); };
const near = (a, b) => lev1(a, b) || (Math.min(a.length, b.length) >= 4 && Math.abs(a.length - b.length) <= 3 && (a.startsWith(b) || b.startsWith(a)));
const wordList = (name) => uncut(name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[.,\-]/g, ' ').split(/\s+/).filter((t) => t && !TITLES.has(t));
const withJoins = (w) => { const out = new Set(w); for (let i = 0; i + 1 < w.length; i++) out.add(w[i] + w[i + 1]); return [...out]; };
export const namesClose = (a, b) => {
  const x = wordList(a); const y = wordList(b); if (!x.length || !y.length) return false;
  const coverJoined = (p, q) => { const ps = withJoins(p); const qs = withJoins(q); return p.every((t) => qs.some((u) => near(t, u))) || q.every((t) => ps.some((u) => near(t, u))); };
  return coverJoined(x, y);
};

// Name comparison, shown side by side. Each portal name is paired with the OPERA name in the same room that
// shares the most words. Status: Match (rule above), Partial (no match, but at least one word is shared:
// often a spelling variant or a missing middle name, worth a look) or No match (no word in common).
export function nameRows(e) {
  const out = []; const usedO = new Set();
  const shared = (a, b) => { const x = tokens(a); const y = tokens(b); return [...x].filter((t) => y.has(t)).length; };
  e.p.forEach((p) => {
    let best = -1; let bs = -1;
    e.o.forEach((o, i) => { if (usedO.has(i)) return; const s = namesMatch(p.name, o.name) ? 1000 : namesClose(p.name, o.name) ? 500 : shared(p.name, o.name); if (s > bs) { bs = s; best = i; } });
    const o = best >= 0 ? e.o[best] : null; if (best >= 0) usedO.add(best);
    out.push(rowOf(e.room, p.name, o && o.name, bs));
  });
  e.o.forEach((o, i) => { if (!usedO.has(i)) { const r = rowOf(e.room, null, o.name, 0); if (!e.p.length && ACCOUNT_LIKE.test(e.room)) r.status = 'Account row'; out.push(r); } });
  return out;
}
function rowOf(room, portal, opera, score) {
  let status = 'No match';
  if (portal && opera) status = score >= 1000 ? 'Match' : score >= 500 ? 'Close match' : score > 0 ? 'Partial' : 'No match';
  else status = portal ? 'No OPERA name' : 'No portal name';
  return { room, portal: portal || '', opera: opera || '', status };
}
export function namesCopyText(res, onlyIssues = true) {
  const rows = res.rooms.flatMap(nameRows).filter((r) => (!onlyIssues || r.status !== 'Match') && r.status !== 'Account row');
  return [`Name comparison${res.period ? ' ' + res.period : ''} (${rows.length} to check)`, ...rows.map((r) => `${r.room}: portal "${r.portal || '-'}" | OPERA "${r.opera || '-'}" | ${r.status}`)].join('\n');
}

// Hide rooms with a zero fee. Two modes, both always reported with a count and a list, never silent.
export const ZERO_MODES = ['0 on both sides', '0 on either side'];
export const feeSums = (e) => ({ p: e.p.reduce((s, r) => s + (r.fee || 0), 0), o: e.o.reduce((s, r) => s + (r.fee || 0), 0) });
// Both sides total 0 and every name matches on both sides: a normal room, never hidden.
export const zeroKept = (e) => { const f = feeSums(e); return f.p === 0 && f.o === 0 && e.p.length > 0 && e.o.length > 0 && e.p.every((p) => e.o.some((o) => namesMatch(p.name, o.name))) && e.o.every((o) => e.p.some((p) => namesMatch(p.name, o.name))); };
// Both sides total 0, both sides have rows, but the names differ: a problem, never hidden, never long stay.
export const zeroProblem = (e) => { const f = feeSums(e); return f.p === 0 && f.o === 0 && e.p.length > 0 && e.o.length > 0 && !zeroKept(e); };
export const zeroHidden = (e, mode) => { if (zeroProblem(e)) return false; const f = feeSums(e); return mode === ZERO_MODES[1] ? f.p === 0 || f.o === 0 : f.p === 0 && f.o === 0; };
export function applyZero(td, on, mode) {
  if (!td) return { view: td, hidden: [] };
  if (!on) return { view: td, hidden: [] };
  const hidden = td.rooms.filter((e) => zeroHidden(e, mode));
  return { view: { ...td, rooms: td.rooms.filter((e) => !zeroHidden(e, mode)) }, hidden };
}
