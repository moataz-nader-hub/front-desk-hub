// @ts-nocheck
// Room count check: OPERA adults+children per room against VICAS rows per room. Status wording is copied
// from the FINAL_CHECK formula in the user's workbook: OK / Missing in VICAS / Extra in VICAS.
const txt = (v) => (v == null ? '' : String(v).trim());
const key = (v) => { const s = txt(v); return /^\d+(\.0+)?$/.test(s) ? String(parseInt(s, 10)) : s; };
const n0 = (v) => { const x = typeof v === 'number' ? v : parseFloat(txt(v)); return Number.isFinite(x) ? x : 0; };
const cmp = (a, b) => (+a - +b) || a.localeCompare(b);
const lc = (s) => txt(s).toLowerCase();

export function statusOf(d) { return d === 0 ? 'OK' : d > 0 ? 'Missing in VICAS' : 'Extra in VICAS'; }

export function computeRooms(roomList, operaRows, vicasRooms) {
  const op = new Map(); operaRows.forEach((r) => { if (r.room) op.set(r.room, (op.get(r.room) || 0) + n0(r.adults) + n0(r.children)); });
  const vi = new Map(); vicasRooms.forEach((k) => { if (k) vi.set(k, (vi.get(k) || 0) + 1); });
  const listed = roomList && roomList.length ? [...new Set(roomList)] : [...new Set([...op.keys(), ...vi.keys()])].sort(cmp);
  const rows = listed.map((room) => { const o = op.get(room) || 0; const v = vi.get(room) || 0; const d = o - v; return { room, opera: o, vicas: v, diff: d, status: statusOf(d) }; });
  const set = new Set(listed);
  const outside = [...new Set([...op.keys(), ...vi.keys()])].filter((k) => !set.has(k)).sort(cmp).map((room) => ({ room, opera: op.get(room) || 0, vicas: vi.get(room) || 0 }));
  return { rows, outside, hasList: !!(roomList && roomList.length), operaTotal: [...op.values()].reduce((a, b) => a + b, 0), vicasTotal: [...vi.values()].reduce((a, b) => a + b, 0) };
}

export function parseRoomWorkbook(sheets) {
  const by = (name) => sheets.find((s) => lc(s.name) === name);
  const rl = by('room_list'); const op = by('opera_raw'); const vi = by('vicas_raw');
  if (!op || !vi) return null;
  const roomList = rl ? rl.rows.slice(1).map((r) => key(r[0])).filter(Boolean) : [];
  const hdr = op.rows[0] || []; const ci = (n, d) => { const i = hdr.findIndex((c) => lc(c) === n); return i >= 0 ? i : d; };
  const [cr, ca, cc] = [ci('room', 0), ci('adults', 1), ci('children', 2)];
  const operaRows = op.rows.slice(1).map((r) => ({ room: key(r[cr]), adults: r[ca], children: r[cc] })).filter((r) => r.room);
  const vicas = vi.rows.slice(1).map((r) => key(r[0])).filter(Boolean);
  return computeRooms(roomList, operaRows, vicas);
}

// Paste mode. OPERA lines: room, adults, children. VICAS lines: one room per line.
export function parseRoomText(operaText, vicasText) {
  const splitLine = (l) => l.trim().split(/[\s,;\t]+/).filter(Boolean);
  const operaRows = (operaText || '').split(/\r?\n/).map(splitLine).filter((p) => p.length && /^\d/.test(p[0])).map((p) => ({ room: key(p[0]), adults: p[1], children: p[2] }));
  const vicas = (vicasText || '').split(/\r?\n/).map(splitLine).filter((p) => p.length && /^\d/.test(p[0])).map((p) => key(p[0]));
  return computeRooms([], operaRows, vicas);
}

export function roomCopyText(res) {
  const bad = res.rows.filter((r) => r.status !== 'OK');
  return ['Room count check', ...bad.map((r) => `${r.room}: OPERA ${r.opera}, VICAS ${r.vicas}, difference ${r.diff}, ${r.status}`)].join('\n');
}
