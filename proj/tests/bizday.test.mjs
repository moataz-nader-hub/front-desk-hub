// Hub 3.1.5 — Guest sheet day = OPERA business date (node, no browser).
// Momo's ruling (2026-12-08, option 1): the sheet stamps each row with
// the OPERA business date in force at the check-in moment, not the Dubai
// calendar day. A click at 01:37 — OPERA still on 07 Dec, night audit
// pending — belongs to business day 07; the morning's clicks belong to
// 08, and the two land on separate day sheets.
// Priority (same as the 3.1.4 scan check): the feed/read's todayGuess,
// then the dashboard's business date, then the Dubai calendar day.
// Run: node proj/tests/bizday.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.join(here, '..', 'src');
let pass = 0, fail = 0;
const eq = (name, cond, extra) => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, extra || ''); } };

// ---- extract bizNorm + pickBizDay from opera.tsx and compile with esbuild ----
const operaSrc = fs.readFileSync(path.join(srcDir, 'opera.tsx'), 'utf8');
function extract(name) {
  const i = operaSrc.indexOf('export function ' + name + '(');
  if (i < 0) throw new Error('not found: ' + name);
  let p = operaSrc.indexOf('(', i), pd = 0, k = p;
  for (; k < operaSrc.length; k++) {
    if (operaSrc[k] === '(') pd++;
    else if (operaSrc[k] === ')') { pd--; if (!pd) break; }
  }
  let j = operaSrc.indexOf('{', k), depth = 0;
  for (k = j; k < operaSrc.length; k++) {
    if (operaSrc[k] === '{') depth++;
    else if (operaSrc[k] === '}') { depth--; if (!depth) break; }
  }
  return operaSrc.slice(i, k + 1);
}
function extractArray(name) {
  const i = operaSrc.indexOf('const ' + name + ' =');
  if (i < 0) throw new Error('not found: ' + name);
  const j = operaSrc.indexOf('];', i);
  return operaSrc.slice(i, j + 2);
}
const tmpTs = path.join('/tmp', 'bizday-under-test.ts');
const tmpMjs = path.join('/tmp', 'bizday-under-test.mjs');
fs.writeFileSync(tmpTs, [
  "export const dubaiDay = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date(t));",
  extractArray('BIZMON'),
  extract('bizNorm'),
  extract('pickBizDay'),
  '',
].join('\n'));
const esbuild = path.join(here, '..', '..', 'node_modules', '.bin', 'esbuild');
execFileSync(esbuild, [tmpTs, '--format=esm', '--outfile=' + tmpMjs], { stdio: 'inherit' });
const { pickBizDay, bizNorm, dubaiDay } = await import(tmpMjs);

// 01:37 Dubai on 08 Dec 2026 = 21:37 UTC on 07 Dec; 10:00 Dubai = 06:00 UTC.
const t0137 = Date.parse('2026-12-07T21:37:00Z');
const t1000 = Date.parse('2026-12-08T06:00:00Z');

eq('sanity: the 01:37 click is calendar day 08 in Dubai', dubaiDay(t0137) === '2026-12-08', dubaiDay(t0137));
eq('(a) 01:37 click, dashboard business date 07 -> stamp 2026-12-07', pickBizDay({ dashDate: 'Monday, 07 Dec, 2026', at: t0137 }) === '2026-12-07', pickBizDay({ dashDate: 'Monday, 07 Dec, 2026', at: t0137 }));
eq('(a) 01:37 click, feed todayGuess 07-12-2026 -> stamp 2026-12-07', pickBizDay({ guess: '07-12-2026', dashDate: 'Monday, 07 Dec, 2026', at: t0137 }) === '2026-12-07');
eq('(b) 10:00 click, dashboard business date 08 -> stamp 2026-12-08', pickBizDay({ dashDate: 'Tuesday, 08 Dec, 2026', at: t1000 }) === '2026-12-08');
eq('(c) no business-date source -> Dubai day of the click (08)', pickBizDay({ at: t0137 }) === '2026-12-08');
eq('(c) no business-date source, 10:00 click -> 2026-12-08', pickBizDay({ at: t1000 }) === '2026-12-08');
eq('priority: the read guess beats the dashboard date', pickBizDay({ guess: '2026-12-07', dashDate: 'Tuesday, 08 Dec, 2026', at: t1000 }) === '2026-12-07');
eq('priority: a list todayGuess beats the dashboard date', pickBizDay({ listGuess: '07-12-2026', dashDate: 'Tuesday, 08 Dec, 2026', at: t1000 }) === '2026-12-07');
eq('bizNorm parses the OPERA header date', bizNorm('Monday, 07 Dec, 2026') === '2026-12-07');
eq('bizNorm parses an ISO day', bizNorm('2026-12-08') === '2026-12-08');
eq('bizNorm parses DD-MM-YYYY', bizNorm('07-12-2026') === '2026-12-07');
eq('bizNorm of nothing is empty', bizNorm('') === '' && bizNorm(null) === '' && bizNorm(undefined) === '');

// Grouping: rows stamped by the two clicks land on different day sheets.
const rows = [
  { room: '0301', day: pickBizDay({ guess: '07-12-2026', at: t0137 }) },
  { room: '0405', day: pickBizDay({ dashDate: 'Tuesday, 08 Dec, 2026', at: t1000 }) },
];
const groups = {};
rows.forEach((r) => { (groups[r.day] = groups[r.day] || []).push(r); });
eq('grouping: the two clicks land on two different day sheets', Object.keys(groups).length === 2 && (groups['2026-12-07'] || []).length === 1 && (groups['2026-12-08'] || []).length === 1, JSON.stringify(groups));

// ---- source shape: the stamp is wired where rows are created and read ----
const ciSrc = fs.readFileSync(path.join(srcDir, 'cievents.tsx'), 'utf8');
eq('cievents stamps via bizDateNow at accept time', /bizDateNow\(p\.todayGuess/.test(ciSrc));
eq('cievents never overwrites an existing stamp', /\(old && old\.biz\)/.test(ciSrc));
eq('cievents bucket key untouched (still at.slice(0, 10))', /at\.slice\(0, 10\)/.test(ciSrc));
eq('Guest sheet rows carry the event stamp', /day: bizNorm\(e\.biz\) \|\| dubaiDay\(t\)/.test(operaSrc));
eq('Guest sheet defaults to the business date in force', /useState\(\(\) => bizDateNow\(\)\)/.test(operaSrc));
eq('Guest sheet filters rows by the selected stamp day', /allRows\.filter\(\(r\) => \(r\.day \|\| day\) === day\)/.test(operaSrc));
eq('Purpose export "today" is the business date in force', /const today = bizDateNow\(\);/.test(operaSrc));
const demoSrc = fs.readFileSync(path.join(srcDir, 'demo.tsx'), 'utf8');
eq('demo seed version is 3.1.5', /DEMO_SEED_V = '3\.1\.5'/.test(demoSrc));
eq('demo 9001 click carries yesterday as its feed todayGuess', /confirmation: '9001'[\s\S]{0,300}todayGuess: yday/.test(demoSrc));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
