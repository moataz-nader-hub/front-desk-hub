import { strict as assert } from 'node:assert';
import {
  analyzeMatrix, parseReportText, parseAndAnalyzeText, processReport,
  normalizeProfile, profileForExport, parseDateValue, COLUMN_DEFS, PACKAGE_DEFAULTS,
} from '../src/opera-report-logic.mjs';

let pass = 0;
let fail = 0;
function check(name, fn) {
  try { fn(); pass++; console.log('PASS', name); }
  catch (error) { fail++; console.log('FAIL', name, error.message); }
}

const headers = ['GROUPBY1_COL', 'SHORT_RESV_STATUS', 'PRODUCTS', 'ADULTS', 'PERSONS', 'CHL', 'CONFIRMATION_NO', 'ROWNUM', 'ADL_ARRIVAL', 'RMS_ARRIVAL', 'ROOM_CATEGORY_LABEL'];
const fixture = [
  headers,
  ['08-12-26', 'RESERVED', 'USS100EC; UPS40BB; BBSUM', '2', '2', '1', 'C1', '1', '5', '2', 'DBL'],
  ['08-12-26', 'RESERVED', 'USS100EC; BBWIN', '1', '1', '0', 'C2', '2', '5', '2', 'SGL'],
  ['08-12-26', 'CANCELLED', 'USS100LC; BBSUM', '1', '1', '0', 'C3', '3', '5', '2', 'SGL'],
  ['08-12-26', 'RESERVED', 'USS100LC; BBSUM', '2', '2', '0', 'C1', '1', '5', '2', 'DBL'],
  ['09-12-26', 'RESERVED', 'HBINC; UPS80BB', '0', '1', '1', 'C4', '4', '1', '1', 'TWC'],
];

check('CSV parser preserves empty columns and quoted commas', () => {
  const matrix = parseReportText('DATE,STATUS,PRODUCTS,NOTE\n08-12-26,OK,"BBSUM, USS100EC","arrived, early"\n', 'csv');
  assert.equal(matrix[1][1], 'OK');
  assert.equal(matrix[1][2], 'BBSUM, USS100EC');
  assert.equal(matrix[1][3], 'arrived, early');
  const blanks = parseReportText('A,B,C\nx,,z\n', 'csv');
  assert.deepEqual(blanks[1], ['x', '', 'z']);
});

check('header detection skips a report title and maps known Opera aliases', () => {
  const report = analyzeMatrix([['Novotel Dubai arrivals'], ...fixture], 'fixture.tsv');
  assert.equal(report.rowCount, 5);
  assert.equal(report.mapping.dateLabel, 0);
  assert.equal(report.mapping.status, 1);
  assert.equal(report.mapping.products, 2);
  assert.equal(report.mapping.confNo, 6);
  assert.equal(report.mapping.adlArr, 8);
  assert.equal(report.requiredMissing.length, 0);
});

check('detected product codes are uppercase tokens with row counts', () => {
  const report = analyzeMatrix(fixture, 'fixture.tsv');
  const codes = Object.fromEntries(report.productCodes.map((x) => [x.code, x.rows]));
  assert.equal(codes.USS100EC, 2);
  assert.equal(codes.BBSUM, 3);
  assert.equal(codes.UPS40BB, 1);
});

check('reference defaults remain editable starter package mappings', () => {
  const profile = normalizeProfile({});
  assert.deepEqual(profile.pkgData, PACKAGE_DEFAULTS);
  assert.equal(profile.counts.upsell, 'room');
  assert.equal(profile.counts.fo, 'pax');
  assert.equal(profile.counts.fb, 'pax');
});

check('daily processing uses Opera totals, adds children, excludes status, and deduplicates packages', () => {
  const report = analyzeMatrix(fixture, 'fixture.tsv');
  const result = processReport(report, { excludedStatuses: ['CANCELLED'] });
  assert.equal(result.error, undefined);
  assert.equal(result.useOperaTotals, true);
  assert.deepEqual(result.days.map((d) => [d.date, d.rooms, d.pax, d.upsellRooms, d.fbWith, d.fbWithout, d.foUpsell]), [
    ['2026-12-08', 2, 5, 2, 4, 1, 3],
    ['2026-12-09', 1, 1, 0, 2, 0, 2],
  ]);
  assert.deepEqual(result.totals, { rooms: 3, pax: 6, upsellRooms: 2, fbWith: 6, fbWithout: 1, foUpsell: 5 });
});

check('row-sum mode deduplicates by Opera row number and counts pax fallbacks', () => {
  const report = analyzeMatrix(fixture, 'fixture.tsv');
  report.mapping.adlArr = -1;
  report.mapping.rmsArr = -1;
  const result = processReport(report, { excludedStatuses: ['CANCELLED'] });
  assert.equal(result.useOperaTotals, false);
  assert.equal(result.totals.rooms, 3);
  assert.equal(result.totals.pax, 6);
});

check('persons is accepted as a pax fallback when the adults header is unavailable', () => {
  const matrix = [
    ['ARRIVAL_DATE', 'RESV_STATUS', 'PRODUCTS', 'PERSONS', 'CONF_NO'],
    ['2026-12-08', 'RESERVED', 'USS100EC', '2', 'C10'],
  ];
  const report = analyzeMatrix(matrix);
  assert.equal(report.requiredMissing.length, 0);
  const result = processReport(report, {});
  assert.equal(result.totals.pax, 2);
  assert.equal(result.totals.upsellRooms, 1);
});

check('manual column overrides recalculate detected product codes', () => {
  const matrix = [['DATE', 'STATUS', 'NOTE', 'ADULTS', 'CONF_NO'], ['08-12-26', 'RESERVED', 'BBSUM', '2', 'C1']];
  const report = analyzeMatrix(matrix, '', { products: 2 });
  assert.equal(report.mapping.products, 2);
  assert.equal(report.productCodes[0].code, 'BBSUM');
});

check('date parser handles OPERA day-first, ISO, and month-name dates', () => {
  assert.equal(parseDateValue('08-12-26'), '2026-12-08');
  assert.equal(parseDateValue('2026-12-08'), '2026-12-08');
  assert.equal(parseDateValue('8 Dec 2026'), '2026-12-08');
  assert.equal(parseDateValue('not a date'), '');
});

check('invalid dates are skipped and reported instead of being counted', () => {
  const report = analyzeMatrix([
    ['DATE', 'STATUS', 'PRODUCTS', 'ADULTS', 'CONF_NO'],
    ['not a date', 'RESERVED', 'USS100EC', '2', 'C1'],
  ]);
  const result = processReport(report, {});
  assert.match(result.error, /No rows/);
  assert.equal(result.skippedDateRows, 1);
});

check('blank reservation status can be excluded', () => {
  const report = analyzeMatrix([
    ['DATE', 'STATUS', 'PRODUCTS', 'ADULTS', 'CONF_NO'],
    ['08-12-26', '', 'USS100EC', '2', 'C1'],
  ]);
  const result = processReport(report, { excludedStatuses: ['(BLANK)'] });
  assert.equal(result.totals.rooms, 0);
  assert.equal(result.totals.upsellRooms, 0);
});

check('profiles accept and export reference-compatible preferences without report rows', () => {
  const loaded = normalizeProfile({ pkgData: { upsell: ['XUP'], fo: ['XFO'], fb: ['XFB'] }, upsellMode: 'starts', foCount: 'room', exclStatus: 'CANCELLED,NO SHOW' });
  assert.deepEqual(loaded.pkgData, { upsell: ['XUP'], fo: ['XFO'], fb: ['XFB'] });
  assert.equal(loaded.modes.upsell, 'starts');
  assert.equal(loaded.counts.fo, 'room');
  assert.deepEqual(loaded.excludedStatuses, ['CANCELLED', 'NO SHOW']);
  const exported = profileForExport(loaded);
  assert.equal(exported.schema, 'front-desk-hub-arrivals-profile-v1');
  assert.equal(Object.keys(exported).some((key) => /rows|guest|report/i.test(key)), false);
  assert.equal(JSON.stringify(exported).includes('C1'), false);
});

check('required columns are enforced before any totals are returned', () => {
  const report = analyzeMatrix([['STATUS', 'ADULTS'], ['RESERVED', '1']]);
  const result = processReport(report, {});
  assert.match(result.error, /arrival date/);
  assert.match(result.error, /confirmation number/);
});

check('impossible calendar dates are rejected instead of normalized', () => {
  assert.equal(parseDateValue('31/02/2026'), '');
  assert.equal(parseDateValue('29/02/2025'), '');
  assert.equal(parseDateValue('29/02/2024'), '2024-02-29');
});

check('long package-code tokens remain detectable and matchable', () => {
  const code = 'PACKAGE_CODE_123456789012345678';
  const report = analyzeMatrix([
    ['DATE', 'STATUS', 'PRODUCTS', 'ADULTS', 'CONF_NO'],
    ['08-12-26', 'RESERVED', code, '2', 'LONG1'],
  ]);
  assert.equal(report.productCodes[0].code, code);
  const result = processReport(report, { pkgData: { upsell: [code] }, modes: { upsell: 'exact' } });
  assert.equal(result.totals.upsellRooms, 1);
});

check('F&B without totals use the same room-or-Pax unit as the package count', () => {
  const report = analyzeMatrix([
    ['DATE', 'STATUS', 'PRODUCTS', 'ADULTS', 'CONF_NO'],
    ['08-12-26', 'RESERVED', 'BBSUM', '2', 'C1'],
    ['08-12-26', 'RESERVED', '', '2', 'C2'],
  ]);
  const roomResult = processReport(report, { pkgData: { upsell: [], fo: [], fb: ['BBSUM'] }, counts: { fb: 'room' } });
  assert.deepEqual([roomResult.totals.fbWith, roomResult.totals.fbWithout], [1, 1]);
  const paxResult = processReport(report, { pkgData: { upsell: [], fo: [], fb: ['BBSUM'] }, counts: { fb: 'pax' } });
  assert.deepEqual([paxResult.totals.fbWith, paxResult.totals.fbWithout], [2, 2]);
});

check('pax source heuristic examines rows beyond the first 20', () => {
  const matrix = [
    ['DATE', 'STATUS', 'PRODUCTS', 'ADULTS', 'CHL', 'CONF_NO'],
    ...Array.from({ length: 25 }, (_, i) => ['08-12-26', 'RESERVED', '', '0', '0', `C${i}`]),
    ['08-12-26', 'RESERVED', '', '0', '1', 'C25'],
  ];
  const result = processReport(analyzeMatrix(matrix), {});
  assert.equal(result.totals.pax, 26);
});

check('blank Opera totals fall back to row sums while complete days use Opera values', () => {
  const report = analyzeMatrix([
    headers,
    ['08-12-26', 'RESERVED', '', '2', '2', '0', 'C1', '1', '', '', 'DBL'],
    ['08-12-26', 'RESERVED', '', '1', '1', '0', 'C2', '2', '', '', 'SGL'],
    ['09-12-26', 'RESERVED', '', '2', '2', '0', 'C3', '3', '7', '3', 'DBL'],
    ['09-12-26', 'RESERVED', '', '1', '1', '0', 'C4', '4', '', '', 'DBL'],
  ]);
  const result = processReport(report, {});
  assert.equal(result.operaTotalsDays, 1);
  assert.deepEqual(result.days.map((day) => [day.rooms, day.pax, day.usedOperaTotals]), [[2, 3, false], [3, 7, true]]);
});

check('inconsistent Opera total pairs are surfaced and the first complete pair is used', () => {
  const report = analyzeMatrix([
    headers,
    ['08-12-26', 'RESERVED', '', '2', '2', '0', 'C1', '1', '5', '2', 'DBL'],
    ['08-12-26', 'RESERVED', '', '1', '1', '0', 'C2', '2', '8', '3', 'SGL'],
  ]);
  const result = processReport(report, {});
  assert.deepEqual(result.inconsistentOperaDates, ['2026-12-08']);
  assert.equal(result.days[0].rooms, 2);
  assert.equal(result.days[0].pax, 5);
});

check('duplicate required column mappings are blocked', () => {
  const report = analyzeMatrix(fixture);
  report.mapping.confNo = report.mapping.dateLabel;
  const result = processReport(report, {});
  assert.match(result.error, /use the same column/);
});

console.log(`\nTOTAL: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
