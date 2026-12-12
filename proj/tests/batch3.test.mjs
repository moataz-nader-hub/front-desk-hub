// Hub 3.2.0 — HotelOps Batch 3 core computations (node, no browser).
// Nationality Report, Rented Rooms & Beds, Package Audit vs IN-Gauge
// (proposals only, never auto-applied), Roster, Trends.
// Run: node proj/tests/batch3.test.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const here = path.dirname(fileURLToPath(import.meta.url));
const tmpMjs = path.join('/tmp', 'batch3-under-test.mjs');
const esbuild = path.join(here, '..', '..', 'node_modules', '.bin', 'esbuild');
execFileSync(esbuild, [path.join(here, '..', 'src', 'batch3.ts'), '--format=esm', '--outfile=' + tmpMjs], { stdio: 'inherit' });
const B = await import(tmpMjs);
let pass = 0, fail = 0;
const eq = (name, cond, extra) => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, extra || ''); } };

// Demo-shaped in-house rows (placeholder data only).
const inh = [
  { room: '0301', adults: 2, children: 0, nights: 4, nat: 'India', country: 'United Arab Emirates', roomType: 'Classic King' },
  { room: '0405', adults: 2, children: 0, nights: 4, nat: 'Egypt', country: 'Egypt', roomType: 'Classic Twin' },
  { room: '0620', adults: 1, children: 1, nights: 4, nat: 'Philippines', country: 'United Arab Emirates', roomType: 'Family Room' },
  { room: '0725', adults: 1, children: 1, nights: 4, nat: 'United Kingdom', country: 'United Kingdom', roomType: 'Superior King' },
  { room: '0811', adults: 2, children: 0, nights: 1, nat: 'India', country: 'India', roomType: 'Classic King', cancelled: true },
];
const nat = B.nationalityReport(inh);
eq('nationality: cancelled excluded, 4 reservations / 8 persons', nat.total === 4 && nat.persons === 8, JSON.stringify(nat.total));
eq('nationality: 4 nationalities, none missing', nat.nationality.length === 4 && nat.missingNat === 0);
eq('nationality: residence kept separate (UAE x2)', (nat.residence.find((r) => r.name === 'United Arab Emirates') || {}).reservations === 2);
eq('nationality: share adds up per row', nat.nationality.every((r) => r.share === 25));
const stat = B.parseStatCountry('Country\tGuests\tRooms\tNights\nIndia\t412\t268\t731\nEgypt\t356\t229\t588\nTotal\t768\t497\t1319');
eq('stat_countrybymon: header mapped, total line skipped', stat.headerMapped && stat.rows.length === 2 && stat.totals.guests === 768);
const statNoHead = B.parseStatCountry('India  412  268  731\nEgypt  356  229  588');
eq('stat_countrybymon: no header -> guests/rooms/nights order', statNoHead.rows[0].guests === 412 && statNoHead.rows[0].rooms === 268 && statNoHead.rows[0].nights === 731);

const rr = B.rentedRooms(inh);
eq('rented rooms: 4 rooms, 8 beds/persons, 6 adults + 2 children', rr.rooms === 4 && rr.beds === 8 && rr.adults === 6 && rr.children === 2);
eq('rented rooms: by type, 2 persons per room', rr.byType.length === 4 && rr.perRoom === 2);
const rt = B.parseStatRoomType('Room Type\tRooms\tGuests\tNights\tRevenue\nClassic King\t812\t1406\t812\t196400\nClassic Twin\t540\t1018\t540\t118800');
eq('statroomtype: header mapped with totals', rt.headerMapped && rt.totals.rooms === 1352 && rt.totals.revenue === 315200);

const s = B.samplePackage();
const audit = B.packageAudit(s.opera, s.ingauge, B.parseExpectedRules('Room upgrade = 150'));
eq('package audit: 1 matched exactly', audit.matched === 1, JSON.stringify(audit));
eq('package audit: amount-diff, missing-opera, missing-ingauge proposed', ['amount-diff', 'missing-opera', 'missing-ingauge'].every((k) => audit.proposals.some((p) => p.kind === k)), JSON.stringify(audit.proposals.map((p) => p.kind)));
eq('package audit: seller attribution carried', audit.proposals.find((p) => p.kind === 'missing-opera').seller === 'Sara');
eq('package audit: proposals only, nothing auto-applied', audit.proposals.every((p) => /^Propose:/.test(p.action) && !('applied' in p)));
const exp = B.packageAudit([{ room: '512', code: 'UPG', item: 'Room upgrade', amount: 100 }], [{ room: '512', code: 'UPG', item: 'Room upgrade', amount: 100, seller: 'Sara' }], B.parseExpectedRules('UPG = 150'));
eq('package audit: expected-amount rule proposes adjustment', exp.proposals.length === 1 && exp.proposals[0].kind === 'expected-diff');
const parsed = B.parsePackageText('Room\tCode\tItem\tAmount\tSeller\n0512\tUPG\tRoom upgrade\t150\tSara\n0301\tBRK\tBreakfast package\t120\tOmar');
eq('package parser: header columns incl. seller', parsed.length === 2 && parsed[0].room === '512' && parsed[0].seller === 'Sara' && parsed[1].amount === 120);

const roster = B.parseRosterText('Sara\t2026-12-12\tMorning\nOmar, 12/12/2026, Night\nLina  2026-12-12  15:00-23:00');
eq('roster parser: TSV/CSV/times all read', roster.length === 3 && roster[0].shift === 'Morning' && roster[1].date === '2026-12-12' && roster[2].start === '15:00');
const gen = B.generateRoster('Me', '2026-12-12', 'M, E, N, O', 8);
eq('roster pattern: rotating M/E/N/O with times', gen.length === 8 && gen[0].shift === 'Morning' && gen[0].start === '07:00' && gen[3].shift === 'Off' && gen[4].date === '2026-12-16');
eq('roster day: today sorted by start', B.rosterDay([...roster, ...gen], '2026-12-12').map((e) => e.name).join(',') === 'Me,Sara,Lina,Omar');

let days = B.sampleTrends('2026-12-12');
eq('trends sample: 14 days ending today', days.length === 14 && days[13].day === '2026-12-12');
days = B.mergeSnapshot(days, { day: '2026-12-12', arrivals: 7, departures: 4, inhouseRooms: 4, persons: 8, revenue: 48250, upsells: 2, upsellAmt: 250, noShows: 0, topNat: 'India' });
eq('trends merge: same day replaced, not duplicated', days.length === 14 && days[13].revenue === 48250);
const panel = B.monthPanel(days, '2026-12');
eq('trends month panel: totals and averages', panel.days === 12 && panel.arrivals > 0 && panel.avgRooms > 0 && panel.revenue > 48250);

// --- 3.2.1 demo seed -> page read round-trip ---------------------------
// Regression: 3.2.0 seeded hub.roster.v1 / hub.trends.v1 bare, but the
// pages read them through useLocalState, whose host bridge persists under
// the 'hub.state.' prefix — demo Roster/Trends were empty. Simulate the
// exact storage the seed writes and the exact read the pages perform.
const storage = new Map();
const seedWrite = (storeKey, value) => storage.set(B.localStateStorageKey(storeKey), JSON.stringify(value));
const pageRead = (storeKey, fallback) => { const v = storage.get('hub.state.' + storeKey); return v == null ? fallback : JSON.parse(v); };
eq('store keys: roster/trends storage keys carry the host prefix',
  B.localStateStorageKey(B.ROSTER_STORE_KEY) === 'hub.state.hub.roster.v1' &&
  B.localStateStorageKey(B.TRENDS_STORE_KEY) === 'hub.state.hub.trends.v1');
seedWrite(B.ROSTER_STORE_KEY, { entries: B.demoRoster('2026-12-12') });
seedWrite(B.TRENDS_STORE_KEY, { days: B.demoTrendDays('2026-12-12') });
const rosterBack = pageRead(B.ROSTER_STORE_KEY, { entries: [] }).entries;
eq('seed->read roster: sample reaches the page, 3 on today (You/Sara/Omar)',
  rosterBack.length === 7 && B.rosterDay(rosterBack, '2026-12-12').map((e) => e.name + ' ' + e.shift).join(',') === 'You Morning,Sara Khalil Evening,Omar Farouk Night',
  JSON.stringify(rosterBack));
eq('seed->read roster: next days populated, not all empty',
  B.rosterDay(rosterBack, '2026-12-13').length === 2 && B.rosterDay(rosterBack, '2026-12-14').length === 1);
const trendsBack = pageRead(B.TRENDS_STORE_KEY, { days: [] }).days;
eq('seed->read trends: 13 sample days before today reach the page',
  trendsBack.length === 13 && trendsBack[0].day === '2026-11-29' && trendsBack[12].day === '2026-12-11',
  JSON.stringify(trendsBack.map((d) => d.day)));
const trendsMerged = B.mergeSnapshot(trendsBack, { day: '2026-12-12', arrivals: 7, departures: 4, inhouseRooms: 4, persons: 8, revenue: 48250, upsells: 2, upsellAmt: 250, noShows: 0, topNat: 'India' });
eq('seed->read trends: today records on top, month panel + 14-day table fill',
  trendsMerged.length === 14 && B.monthPanel(trendsMerged, '2026-12').days === 12 && trendsMerged.slice(-14).length === 14);
// Source-shape guards so seed and pages keep sharing the constants.
const demoSrc = readFileSync(path.join(here, '..', 'src', 'demo.tsx'), 'utf8');
const viewSrc = readFileSync(path.join(here, '..', 'src', 'batch3view.tsx'), 'utf8');
const hostSrc = readFileSync(path.join(here, '..', '..', 'tools', 'host.js'), 'utf8');
eq('seed source: demo writes prefixed keys via shared constants, no bare-key seed left',
  demoSrc.includes('localStateStorageKey(ROSTER_STORE_KEY)') && demoSrc.includes('localStateStorageKey(TRENDS_STORE_KEY)') &&
  !demoSrc.includes("setItem('hub.roster.v1'") && !demoSrc.includes("setItem('hub.trends.v1'") &&
  /DEMO_SEED_V = '3\.2\.1'/.test(demoSrc));
eq('page source: roster/trends read via shared constants; host prefix is hub.state.',
  viewSrc.includes('useLocalState(ROSTER_STORE_KEY') && viewSrc.includes('useLocalState(TRENDS_STORE_KEY') &&
  hostSrc.includes("var P = 'hub.state.'"));
eq('trends page: snapshot waits for store hydration (ready flag)',
  viewSrc.includes('trendsState.ready') && viewSrc.includes('recorded.current'));
eq('nationality rows: tappable/focusable controls (role+tabIndex+aria-expanded)',
  viewSrc.includes("role: 'button', tabIndex: 0, 'aria-expanded'") && viewSrc.includes('rowProps(open === r.name'));
const themeSrc = readFileSync(path.join(here, '..', 'src', 'theme.css'), 'utf8');
eq('checks layout: scroll margins clear sticky chrome; batch3 tables always shown',
  themeSrc.includes('scroll-margin-top:216px') && themeSrc.includes('scroll-margin-bottom:140px') &&
  themeSrc.includes('.hub-table.b3-table{display:table'));
// 3.2.2 root cause: .hubx .hub-nav{display:grid} (style.css, specificity
// 0,2,0) beat the 2.6.0 .hub-nav{display:flex} + display:contents rows, so
// all group+page buttons stacked full-width in a sticky nav 1082px tall on
// Checks, covering every Checks page. Guard the two-row fix and its winning
// specificity (.shg-hub .hubx .hub-nav ...) so the stack cannot return.
const navBlock = themeSrc.slice(themeSrc.indexOf('.shg-hub .hubx .hub-nav{display:block'));
eq('checks layout 3.2.2: nav is a bounded two-row sticky bar, not a button stack',
  navBlock.includes('.shg-hub .hubx .hub-nav{display:block;position:sticky;top:60px;z-index:20') &&
  navBlock.includes('.shg-hub .hubx .hub-nav .hub-groups-row{display:flex;flex-wrap:nowrap;overflow-x:auto') &&
  navBlock.includes('.shg-hub .hubx .hub-nav .hub-pages{display:flex;flex-wrap:nowrap;overflow-x:auto') &&
  navBlock.includes('.shg-hub .hubx .hub-nav .hub-g{flex:none;white-space:nowrap}') &&
  navBlock.includes('.shg-hub .hubx .hub-nav .hub-pages button{flex:none;white-space:nowrap}') &&
  !navBlock.includes('display:contents') && !navBlock.includes('display:grid'));
const appSrc = readFileSync(path.join(here, '..', 'src', 'App.tsx'), 'utf8');
eq('checks layout 3.2.2: active page button scrolled into its sideways row',
  appSrc.includes(`document.querySelector('.hub-pages button[aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })`));

console.log(`\nbatch3: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
