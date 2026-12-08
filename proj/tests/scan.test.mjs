// Hub 3.1.4 — OPERA Scan checks (node, no browser).
// The business-date check in scan.tsx verify() must judge a list against
// OPERA's business date, not the Dubai calendar: between midnight and
// the night audit OPERA still works on yesterday and its lists carry
// that date (live: 08 Dec 01:42 Dubai, OPERA header "Monday, 07 Dec,
// 2026", arrivals dated 07-12 — every list verdict was 'Check').
// Priority: the read's own todayGuess, then the dashboard's business
// date (bizDate), then the calendar day.
// Run: node proj/tests/scan.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.join(here, '..', 'src');
let pass = 0, fail = 0;
const eq = (name, cond, extra) => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, extra || ''); } };

// ---- extract toDay + verify from scan.tsx and compile them with esbuild ----
const scanSrc = fs.readFileSync(path.join(srcDir, 'scan.tsx'), 'utf8');
function extract(name) {
  const i = scanSrc.indexOf('export function ' + name + '(');
  if (i < 0) throw new Error('not found: ' + name);
  // Skip the parameter list first: it can hold object types with braces.
  let p = scanSrc.indexOf('(', i), pd = 0, k = p;
  for (; k < scanSrc.length; k++) {
    if (scanSrc[k] === '(') pd++;
    else if (scanSrc[k] === ')') { pd--; if (!pd) break; }
  }
  let j = scanSrc.indexOf('{', k), depth = 0;
  for (k = j; k < scanSrc.length; k++) {
    if (scanSrc[k] === '{') depth++;
    else if (scanSrc[k] === '}') { depth--; if (!depth) break; }
  }
  return scanSrc.slice(i, k + 1);
}
function extractConst(name) {
  const i = scanSrc.indexOf('const ' + name + ' =');
  if (i < 0) throw new Error('not found: ' + name);
  let j = scanSrc.indexOf('{', i), depth = 0, k = j;
  for (; k < scanSrc.length; k++) {
    if (scanSrc[k] === '{') depth++;
    else if (scanSrc[k] === '}') { depth--; if (!depth) break; }
  }
  return scanSrc.slice(i, k + 1) + ';';
}
const tmpTs = path.join('/tmp', 'scan-under-test.ts');
const tmpMjs = path.join('/tmp', 'scan-under-test.mjs');
fs.writeFileSync(tmpTs, [
  "export const dubaiDay = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date(t));",
  "const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];",
  extract('toDay'),
  extractConst('ukey'),
  extract('verify'),
  '',
].join('\n'));
const esbuild = path.join(here, '..', '..', 'node_modules', '.bin', 'esbuild');
execFileSync(esbuild, [tmpTs, '--format=esm', '--outfile=' + tmpMjs], { stdio: 'inherit' });
const { verify, dubaiDay } = await import(tmpMjs);

// 08 Dec 2026, 01:42 in Dubai — after midnight, before the night audit.
const NOW = Date.UTC(2026, 11, 7, 21, 42);
eq('fixture clock is 2026-12-08 in Dubai', dubaiDay(NOW) === '2026-12-08', dubaiDay(NOW));

const cfg = { property: 'HC474', mode: 'off' };
const rows = (day) => [1, 2, 3].map((i) => ({ conf: '10000' + i, room: '010' + i, arrival: day, departure: day }));
const read = { n: 3, m: 3, complete: true };
const dateCheck = (v) => v.checks.find((c) => c.id === 'date');

// (a) list dated with the OPERA business date, todayGuess says so -> pass
let v = verify('arrivals', { rows: rows('07-12-2026'), totalResults: 3, read, todayGuess: '07-12-2026' }, cfg, NOW);
eq('(a) business-date list passes the date check', dateCheck(v).state === 'pass', JSON.stringify(dateCheck(v)));
eq('(a) note names the OPERA business date', /OPERA business date/.test(dateCheck(v).note), dateCheck(v).note);
eq('(a) verdict is Complete', v.verdict === 'Complete', v.verdict);

// (b) same list, but OPERA has rolled to 08-12 -> the list is stale -> fail
v = verify('arrivals', { rows: rows('07-12-2026'), totalResults: 3, read, todayGuess: '08-12-2026' }, cfg, NOW);
eq('(b) stale list fails the date check', dateCheck(v).state === 'fail', JSON.stringify(dateCheck(v)));
eq('(b) verdict is Check', v.verdict === 'Check', v.verdict);

// (c) no todayGuess and no dashboard date -> old calendar behaviour -> fail
v = verify('arrivals', { rows: rows('07-12-2026'), totalResults: 3, read }, cfg, NOW);
eq('(c) no business-date source keeps the calendar behaviour', dateCheck(v).state === 'fail', JSON.stringify(dateCheck(v)));

// (d) dashboard business date (header string) rescues the same list
v = verify('arrivals', { rows: rows('07-12-2026'), totalResults: 3, read, bizDate: 'Monday, 07 Dec, 2026' }, cfg, NOW);
eq('(d) dashboard business date passes the date check', dateCheck(v).state === 'pass', JSON.stringify(dateCheck(v)));

// (e) after the audit: list dated today, todayGuess today -> pass as today
v = verify('arrivals', { rows: rows('08-12-2026'), totalResults: 3, read, todayGuess: '08-12-2026' }, cfg, NOW);
eq('(e) same-day list passes', dateCheck(v).state === 'pass' && /today, Dubai/.test(dateCheck(v).note), JSON.stringify(dateCheck(v)));

// (f) departures take the same path through their own date field
v = verify('departures', { rows: rows('07-12-2026'), totalResults: 3, read, todayGuess: '2026-12-07' }, cfg, NOW);
eq('(f) departures business-date list passes', dateCheck(v).state === 'pass', JSON.stringify(dateCheck(v)));

// ---- source shape: the stuck-scan fixes are wired in ----
const opera = fs.readFileSync(path.join(srcDir, 'opera.tsx'), 'utf8');
eq('sfAsk also posts the command to the OPERA tab (window.opener)', opera.includes("window.opener.postMessage({ source: 'front-desk-hub', type: 'hub-shift-feed', kind }, OPERA_ORIGIN)"));
eq('sfAsk stamps the request start (since)', opera.includes("state: 'requested', kind, since: Date.now()"));
eq('sfStop exists and resets to stopped', opera.includes('export function sfStop()') && opera.includes("state: 'stopped', kind: prev && prev.kind, reason: 'Stopped by you.'"));
eq('saveList keeps the read todayGuess', opera.includes('todayGuess: todayGuess || \'\''));
eq('scan pane has the Stop button and the no-answer copy', scanSrc.includes('Stop scan') && scanSrc.includes('No answer from OPERA. Make sure the feed is running in the OPERA tab'));
eq('scan pane intro says the feed reads (not the extension)', scanSrc.includes('The feed reads Arrivals, Departures and In House from your open OPERA tab'));

console.log('\nTOTAL: ' + pass + ' pass, ' + fail + ' fail');
process.exit(fail ? 1 : 0);
