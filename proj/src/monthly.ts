// @ts-nocheck
// Monthly report from the check-in log rows. Counts only. Never merges or corrects values.
const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
const cap = (s) => s.replace(/\b\w/g, (c) => c.toUpperCase());
function lev(a, b) {
  const m = a.length, n = b.length; if (Math.abs(m - n) > 2) return 3;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
  return prev[n];
}
// Spellings that look like the same answer: one starts with the other (3+ letters) or they are 1 to 2 letters apart (5+ letters).
const similar = (a, b) => { const [s, l] = a.length <= b.length ? [a, b] : [b, a]; if (s.length >= 3 && l.startsWith(s)) return true; return s.length >= 5 && lev(a, b) <= 2; };
function count(rows, f, show) {
  const m = new Map(); let blank = 0;
  rows.forEach((r) => { const raw = f(r); if (!raw || !norm(raw)) { blank++; return; } const k = norm(raw); const e = m.get(k) || { key: k, label: show ? show(raw) : String(raw).trim(), n: 0, spellings: new Map() }; e.n++; e.spellings.set(String(raw).trim(), (e.spellings.get(String(raw).trim()) || 0) + 1); m.set(k, e); });
  const list = [...m.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label));
  const total = list.reduce((a, e) => a + e.n, 0);
  list.forEach((e) => { e.pct = total ? Math.round((e.n / total) * 1000) / 10 : 0; });
  return { list, total, blank };
}
function dirty(c) {
  const out = []; const seen = new Set();
  c.list.forEach((a, i) => { if (seen.has(a.key)) return; const grp = [a]; c.list.forEach((b, j) => { if (j > i && !seen.has(b.key) && grp.some((g) => similar(g.key, b.key))) { grp.push(b); seen.add(b.key); } }); if (grp.length > 1) out.push(grp.map((g) => ({ text: g.label, n: g.n }))); });
  return out;
}
export function monthlyReport(rows) {
  const nat = count(rows, (r) => r.nat, cap);
  const purpose = count(rows, (r) => r.purpose, cap);
  const source = count(rows, (r) => r.source);
  const heard = count(rows, (r) => r.heard);
  const days = new Map(); rows.forEach((r) => { const e = days.get(r.sheet) || { sheet: r.sheet, iso: r.sheetIso, n: 0 }; e.n++; days.set(r.sheet, e); });
  const dayList = [...days.values()].sort((a, b) => b.n - a.n || a.iso.localeCompare(b.iso));
  const walk = rows.filter((r) => r.walkin).length;
  return { total: rows.length, walk, nat, purpose, source, heard, busiest: dayList.slice(0, 5), clean: { 'Nationality': dirty(nat), 'Purpose of Stay': dirty(purpose), 'Booking Source': dirty(source), 'How you hear about us': dirty(heard) } };
}
export function monthlySheets(rep, month) {
  const S = []; const bold = new Set();
  const h = (t) => { if (S.length) S.push([]); bold.add(S.length); S.push([t]); };
  S.push([`Monthly report${month ? ' ' + month : ''}`]); bold.add(0);
  S.push([`${rep.total} check-ins, ${rep.walk} walk-ins`]);
  const sect = (title, c) => { h(`${title} (${c.total} answered, ${c.blank} blank)`); bold.add(S.length); S.push(['Answer', 'Count', '%']); c.list.forEach((e) => S.push([e.label, e.n, e.pct])); };
  sect('Nationality', rep.nat); sect('Purpose of Stay', rep.purpose); sect('Booking Source', rep.source); sect('How you hear about us', rep.heard);
  h('Busiest days'); bold.add(S.length); S.push(['Day', 'Check-ins']); rep.busiest.forEach((d) => S.push([d.sheet, d.n]));
  const C = []; const cb = new Set([0]); C.push(['Needs cleaning: spellings that look like the same answer. Nothing was merged. Fix them in your sheet.']);
  let any = false;
  Object.entries(rep.clean).forEach(([f, g]) => g.forEach((grp) => { any = true; if (C.length === 1) { C.push([]); cb.add(2); C.push(['Field', 'Spellings found']); } C.push([f, grp.map((x) => `${x.text} (${x.n})`).join('  |  ')]); }));
  if (!any) C.push(['Nothing found.']);
  return [{ name: 'Monthly report', rows: S, widths: [34, 12, 10], boldRows: bold }, { name: 'Needs cleaning', rows: C, widths: [26, 90], boldRows: cb }];
}
