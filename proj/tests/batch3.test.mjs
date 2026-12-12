// Hub 3.2.0 — HotelOps Batch 3 core computations (node, no browser).
// Nationality Report, Rented Rooms & Beds, Package Audit vs IN-Gauge
// (proposals only, never auto-applied), Roster, Trends.
// Run: node proj/tests/batch3.test.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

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

console.log(`\nbatch3: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
