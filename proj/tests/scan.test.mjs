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
  extract('scanDataIsNewer'),
  '',
].join('\n'));
const esbuild = path.join(here, '..', '..', 'node_modules', '.bin', 'esbuild');
execFileSync(esbuild, [tmpTs, '--format=esm', '--outfile=' + tmpMjs], { stdio: 'inherit' });
const { verify, dubaiDay, scanDataIsNewer } = await import(tmpMjs);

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
const cloudCardSrc = scanSrc.slice(scanSrc.indexOf('function CloudCard()'), scanSrc.indexOf('export function ScanPane()'));
const cloudWorkerSrc = fs.readFileSync(path.join(here, '..', '..', 'scripts', 'opera-cloud-scan.mjs'), 'utf8');
eq('Cloud Scan keeps the manual workflow as a fallback', cloudCardSrc.includes('Open workflow manually') && cloudCardSrc.includes('actions/workflows/opera-cloud-scan.yml'));
eq('Cloud Scan presents the three Hub-style steps', ['1. Request a cloud run', '2. Complete sign-in', '3. Review counts'].every((s) => cloudCardSrc.includes(s)));
eq('Cloud Scan dispatches only through the client relay', cloudCardSrc.includes('dispatchOperaScan(auth.currentUser)') && cloudCardSrc.includes('Request Cloud Scan') && !cloudCardSrc.includes('workflow_dispatch'));
eq('Cloud Scan results show only list and room-presence counts', cloudCardSrc.includes('resultLists.map') && cloudCardSrc.includes('l.read') && cloudCardSrc.includes('l.total') && cloudCardSrc.includes('l.withRoom') && cloudCardSrc.includes('l.noRoom'));
eq('Cloud Scan UI accurately promises arrivals only', cloudCardSrc.includes("filter(([k]) => k === 'arrivals')") && cloudCardSrc.includes('arrivals counts and room-presence totals will appear here'));
eq('Cloud Scan failure logs include only safe sign-in categories', cloudWorkerSrc.includes('scanFailureMessage(stage, e)') && cloudWorkerSrc.includes('safeSignInFailureCategory(error)') && !/console\.log\([^\n]*\.message/.test(cloudWorkerSrc));
eq('Authenticator challenge and one-time code stay in the signed-in Hub', cloudCardSrc.includes("scanGet('status')") && cloudCardSrc.includes("st.state === 'need-approval'") && cloudCardSrc.includes('scanSendCode'));
eq('Hub card prevents duplicate dispatch and distinguishes acceptance', cloudCardSrc.includes('dispatching') && cloudCardSrc.includes('not a scan result yet') && cloudCardSrc.includes('A dispatch is already pending'));
eq('status and result freshness are checked independently', cloudCardSrc.includes('scanDataIsNewer(st, dispatchStartedAt)') && cloudCardSrc.includes('scanDataIsNewer(res, dispatchStartedAt)') && !cloudCardSrc.includes('Math.max(nextSt?.at'));
eq('older MFA prompts are hidden and older results remain labeled', cloudCardSrc.includes("statusIsNewer && st && st.state === 'need-approval'") && cloudCardSrc.includes('Previous result — before this request'));
eq('a new status does not make an old result new', scanDataIsNewer({ at: 1001 }, 1000) && !scanDataIsNewer({ at: 999 }, 1000));
eq('missing or equal timestamps are not new', !scanDataIsNewer(null, 1000) && !scanDataIsNewer({ at: 1000 }, 1000));
eq('ambiguous dispatch warns against a quick retry', cloudCardSrc.includes('Dispatch outcome is uncertain') && cloudCardSrc.includes('wait at least 21 minutes'));

// ---- local arrivals report processor is separate and aggregate-only ----
const reportSrc = fs.readFileSync(path.join(srcDir, 'opera-report.tsx'), 'utf8');
eq('local report processor is mounted separately from Cloud Scan', scanSrc.includes('OperaReportProcessor') && reportSrc.includes('not uploaded, saved with your profile, or used to start a Cloud Scan'));
eq('imported filename is not shown as the report source', !reportSrc.includes('sourceName: file.name') && !reportSrc.includes('parseAndAnalyzeText(text, file.name'));
eq('Package room/Pax modes are reflected in UI and export labels', reportSrc.includes("profile.counts[key] === 'pax' ? 'pax' : 'rooms'") && reportSrc.includes('key === \'upsell\' ? `Upsell ${countUnit(key)}`') && reportSrc.includes("const headers = ['Date', 'Arrival Rooms', upsellLabel, 'Arrival Pax', fbWithLabel, fbWithoutLabel, foLabel]"));
eq('daily results table has an aggregate caption and scoped headers', reportSrc.includes('caption className="arrp-caption"') && reportSrc.includes('th scope="col"') && reportSrc.includes('th scope="row"'));

console.log('\nTOTAL: ' + pass + ' pass, ' + fail + ' fail');
process.exit(fail ? 1 : 0);
