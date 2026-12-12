// @ts-nocheck
// One entry point: look at a dropped file and decide what it is. Everything runs in the browser.
import { pdfToText, xlsxSheets, csvToText } from './extract';
import { parseReport } from './parse';
import { isTracesText, parseTraces } from './traces';
import { isActLog, parseActLog, parsePayRows, reportDate } from './paycheck';
import { parseCheckins } from './checkin';
import { parseTd, parsePortalOnly } from './diff';
import { isJournalText, parseJournal } from './journal';
import { parseRoomWorkbook } from './roomcheck';
import { isImmigrationText, parseImmigration } from './immigration';
import { isChatExport, parseRoomChat } from './roomnotes';
import { isCreditText, parseCredit } from './credit';
import { isRateCheckText, parseRateCheck } from './ratecheck';
import { isVicasText, isOperaInHouseText, parseVicas, parseOperaInHouse } from './inhouse';
import { isTaxJournalText, parseTaxJournal } from './tdaudit';
import { isDtcmXml, parseDtcmXml } from './dtcmrecon';
import { isNoShowText, parseNoShow } from './noshow';
import { parseStatCountry, parseStatRoomType, parsePackageText } from './batch3';

export function kindOfText(name, text) {
  if (/arriv/i.test(name) && !/depart/i.test(name)) return 'A';
  if (/depart/i.test(name) && !/arriv/i.test(name)) return 'D';
  const head = text.slice(0, 3000);
  const a = /Arrivals?:?\s*(Detailed)?|Arrival Date/i.test(head); const d = /^\s*Departures\s*$/im.test(head) || /Departure Date|Dep\.\s*Time/i.test(head);
  if (a && !d) return 'A'; if (d && !a) return 'D'; return '';
}
const cellText = (v) => (v == null ? '' : typeof v === 'object' && v.d ? `${v.d.slice(8, 10)}-${v.d.slice(5, 7)}-${v.d.slice(2, 4)}` : String(v).replace(/\s+/g, ' ').trim());
export function sheetsToText(sheets) {
  return sheets.map((s) => s.rows.map((r) => r.map(cellText).filter(Boolean).join('    ')).filter(Boolean).join('\n')).join('\n\n');
}

export async function loadAny(file) {
  const name = file.name; const low = name.toLowerCase();
  if (low.endsWith('.xls') && !low.endsWith('.xlsx')) throw new Error('Old .xls files cannot be read. Save it as .xlsx and drop it again.');
  let text = '';
  if (low.endsWith('.xlsx') || low.endsWith('.xlsm')) {
    const sheets = await xlsxSheets(await file.arrayBuffer());
    if (sheets.some((s) => /^\d{2}\.\d{2}\.\d{4}$/.test(s.name.trim()))) { const res = parseCheckins(sheets); return { type: 'checkin', res, label: `Check-in log: ${res.rows.length} rows from ${res.perSheet.length} day sheets` }; }
    const gm = sheets.find((s) => s.name.trim().toLowerCase() === 'guest memory');
    if (gm) { const hr = gm.rows[0] || []; const ix = (w) => hr.findIndex((h) => String(h || '').toLowerCase().startsWith(w)); const [a, b, c, d] = [ix('name'), ix('purpose'), ix('nationality'), ix('last')]; if (a < 0) throw new Error('This guest memory file has no Name column.'); const cell = (r, i) => (i < 0 || r[i] == null ? '' : typeof r[i] === 'object' && r[i].d ? r[i].d : String(r[i]).trim()); const rows = gm.rows.slice(1).map((r) => ({ name: cell(r, a), purpose: cell(r, b), nat: cell(r, c), last: cell(r, d) })).filter((r) => r.name); return { type: 'memory', res: { rows }, label: `Guest memory: ${rows.length} guests` }; }
    const names = sheets.map((s) => s.name.toLowerCase());
    if (names.includes('opera_raw') && names.includes('vicas_raw')) { const res = parseRoomWorkbook(sheets); if (res) return { type: 'rooms', res, label: `Room count check: ${res.rows.length} rooms` }; }
    const td = parseTd(sheets);
    if (td && td.error) throw new Error(td.error);
    const po = !td && parsePortalOnly(sheets);
    if (po) return { type: 'portal', res: po, label: `Portal transaction report: ${po.portal.length} guests${po.period ? ', ' + po.period : ''}. Drop the OPERA Journal (PDF) to compare` };
    if (td) return { type: 'td', res: td, label: `Transaction report: ${td.rooms.length} rooms` };
    text = sheetsToText(sheets);
  } else if (low.endsWith('.pdf')) { try { text = await Promise.race([pdfToText(await file.arrayBuffer()), new Promise((_, rj) => setTimeout(() => rj(new Error('timed out after 40 minutes. The file is very large')), 2400000))]); } catch (e) { throw new Error(`Could not read this PDF here (${e && e.message ? e.message : e}). Reload with Ctrl+F5 and try again. If it still fails, open the report in OPERA and use the extension button instead, or copy the text and paste it in the box below.`); } }
  else if (low.endsWith('.csv')) text = csvToText(await file.text());
  else if (low.endsWith('.txt')) text = await file.text();
  else if (low.endsWith('.xml')) text = await file.text();
  else throw new Error('Use a PDF, .xlsx, .csv, .txt or .xml file.');
  return loadText(name, text);
}

export function loadText(name, text) {
  if (!text.trim()) throw new Error('No text found in this file. Even the OCR step found nothing. Check that the PDF is a readable report.');
  if (isDtcmXml(text) || /HotelTransactionReport/i.test(name)) {
    const res = parseDtcmXml(text); if (!res.count) throw new Error('Recognised as the DTCM Hotel Transaction Report but no <Details> stays could be read.');
    return { type: 'dtcm', res, label: `DTCM Hotel Transaction Report: ${res.count} stays, ${Object.keys(res.rooms).length} rooms. Drop the OPERA journal (finjrnlbytrans) to reconcile` };
  }
  if (isTaxJournalText(text) || /finjrnlbytax/i.test(name)) {
    const res = parseTaxJournal(text); if (res.error) throw new Error(res.error); if (!res.rows.length) throw new Error('Recognised as the OPERA tax journal (finjrnlbytax) but no posting rows could be read.');
    return { type: 'taxjournal', res, label: `OPERA tax journal (finjrnlbytax): ${res.rows.length} postings. TD 30-day audit is ready` };
  }
  if (/stat_countrybymon/i.test(name)) {
    const res = parseStatCountry(text); if (!res.rows.length) throw new Error('Recognised as the monthly country statistics (stat_countrybymon) but no country rows could be read.');
    return { type: 'natstat', res, label: `Monthly country statistics: ${res.rows.length} countries, ${res.totals.guests} guests. Nationality report is ready` };
  }
  if (/statroomtype/i.test(name)) {
    const res = parseStatRoomType(text); if (!res.rows.length) throw new Error('Recognised as the room-type statistics (statroomtype) but no room-type rows could be read.');
    return { type: 'roomstat', res, label: `Room-type statistics: ${res.rows.length} types, ${res.totals.rooms} rooms. Rented rooms & beds is ready` };
  }
  if (/in-?gauge/i.test(name)) {
    const res = parsePackageText(text); if (!res.length) throw new Error('Recognised as an IN-Gauge export but no rows could be read. It needs Room, Item/Code, Amount and Seller columns.');
    return { type: 'ingauge', res, label: `IN-Gauge export: ${res.length} rows. Package audit is ready` };
  }
  if (isNoShowText(text)) {
    const res = parseNoShow(text);
    return { type: 'noshow', res, label: `NA40 No Shows: ${res.rows.length} no-show guests read${res.unread ? `, ${res.unread} lines not read` : ''}` };
  }
  if (isChatExport(text)) {
    const res = parseRoomChat(text);
    return { type: 'roomchat', res, label: `Chat export: ${res.messages} messages, ${res.count} room notes for ${res.roomCount} rooms (sender numbers not kept)` };
  }
  if (isCreditText(text)) {
    const res = parseCredit(text); if (!res.rows.length) throw new Error('Recognised as the Credit Limit report but no room lines could be read. Send the PDF to be checked.');
    return { type: 'credit', res, label: `Credit Limit report: ${res.rows.length} rooms${res.repDate ? ' for ' + res.repDate : ''}, ${res.rows.filter((r) => r.exceeded).length} over limit, ${res.rows.filter((r) => r.noPost).length} with No Post` };
  }
  if (isRateCheckText(text)) {
    const res = parseRateCheck(text); if (!res.rows.length) throw new Error('Recognised as the Guests In House Rate Check but no room lines could be read. Send the PDF to be checked.');
    return { type: 'ratecheck', res, label: `Rate Check report: ${res.rows.length} room lines${res.repDate ? ' for ' + res.repDate : ''}, ${res.rows.filter((r) => r.varianceOn).length} with a rate variance` };
  }
  if (isJournalText(text)) {
    const res = parseJournal(text); if (!res.rows.length) throw new Error('Recognised as the OPERA Journal but no posting lines could be read. Send the PDF to be checked.');
    return { type: 'journal', res, label: `OPERA Journal: ${res.rows.length} postings${res.period ? ', ' + res.period : ''}${res.grand ? `, total ${res.grand.debit - res.grand.credit}` : ''}. Drop the portal Excel to compare` };
  }
  if (isTracesText(text)) {
    const res = parseTraces(text); if (!res.rows.length) throw new Error('Recognised as Reservation Traces but no trace lines could be read. Send the PDF to be checked.');
    return { type: 'traces', res, label: `Traces report: ${res.rows.length} traces${res.traceDate ? ' for ' + res.traceDate : ''}, ${res.rows.filter((r) => /^unresolved/i.test(r.status)).length} unresolved` };
  }
  if (isActLog(text)) {
    const res = parseActLog(text); if (!res.rows.length) throw new Error('Recognised as the User Activity Log but no Check In lines could be read. Send the PDF to be checked.');
    return { type: 'actlog', res, label: `Check-in log (User Activity Log): ${res.rows.length} check-ins, ${res.rows.filter((r) => !r.conf).length} without a confirmation number` };
  }
  if (isImmigrationText(text)) {
    const res = parseImmigration(text);
    if (!res.guests.length) throw new Error('This looks like the Immigration report but no guest rows could be read.');
    return { type: 'immigration', res, label: `Immigration report: ${res.guests.length} guests${res.ok ? ', count matches the last row number' : `, but the last row number is ${res.lastNo}`}` };
  }
  if (isVicasText(text)) {
    const res = parseVicas(text); const ok = res.printedGuests === null ? '' : res.printedGuests === res.rooms.length ? ', matches the printed guest count' : `, but the report says ${res.printedGuests}`;
    return { type: 'vicas', res, label: `VICAS in-house report: ${res.rooms.length} guests${ok}. ${res.visitors} visitors left out` };
  }
  if (isOperaInHouseText(text)) {
    const res = parseOperaInHouse(text); if (!res.rows.length) throw new Error('Recognised as the OPERA in-house report (Guests INH - By Room) but no room rows could be read. The columns may differ: send the PDF to be checked.'); const a = res.rows.reduce((s, r) => s + r.adults, 0); const c = res.rows.reduce((s, r) => s + r.children, 0);
    const ok = !res.printed ? '' : res.printed.adults === a && res.printed.children === c && res.printed.rooms === res.rows.length ? ', matches the printed totals' : `, but the report says ${res.printed.rooms} rooms, ${res.printed.adults} adults, ${res.printed.children} children`;
    res.pay = { rows: parsePayRows(text), repDate: reportDate(text) };
    return { type: 'operaih', res, label: `OPERA in-house report: ${res.rows.length} rooms, ${a} adults, ${c} children${ok}` };
  }
  const k = kindOfText(name, text);
  if (!k) { const title = (text.split('\n').map((x) => x.trim()).filter(Boolean).find((x, i) => i > 0 && !/^\d{1,2}:\d{2}$/.test(x) && !/\d\d-\d\d-\d\d$/.test(x)) || '').slice(0, 60); throw new Error(`Could not tell what report this is${title ? ` (its title reads "${title}")` : ''}. The hub reads Arrivals, Departures, Immigration, Guests INH - By Room, VICAS in-house, and the transaction and check-in Excel files. This one is not supported yet.`); }
  const kind = k === 'A' ? 'Arrivals' : 'Departures'; const pr = parseReport(text, k);
  const nLines = text.split(/\r?\n/).filter((x) => x.trim()).length;
  if (!pr.recs.length) throw new Error(`Recognised as ${kind}, and the PDF text was read (${nLines} lines), but no reservation lines could be read. The layout may differ. Use "Or paste Arrivals and Departures text" below, or send the PDF to be checked.`);
  const bad = pr.check.filter((c) => c.found !== c.printed);
  const tot = !pr.hasTotals ? 'no totals printed to check' : bad.length ? `TOTALS DO NOT MATCH (${bad.map((c) => `${c.label}: read ${c.found}, report ${c.printed}`).join('; ')})` : 'totals match the report';
  return { type: k === 'A' ? 'arrivals' : 'departures', text, label: `${kind} report: ${pr.recs.length} reservations read, ${tot}${pr.skipped.length ? `, ${pr.skipped.length} lines not read` : ''}` };
}

// Several reports pasted into one box: cut at each report title, merge page headers of the same report.
const MARKS = [
  ['credit', /Credit Limit/i], ['ratecheck', /Guests\s+In\s+House\s+Rate\s+Check/i], ['journal', /Journal by Cashier and Transaction Code/i], ['traces', /Reservation Traces/i], ['actlog', /User Activity Log/i],
  ['immigration', /Immigration Report/i], ['vicas', /In-House Guest Count Report/i], ['operaih', /Guests\s+INH\s*-\s*By Room/i],
  ['arrivals', /^\s*Arrivals?\s*:?\s*(Detailed)?\s*$/i], ['departures', /^\s*Departures\s*$/i],
];
const HINT = { arrivals: 'Pasted Arrivals', departures: 'Pasted Departures' };
export function splitReports(text) {
  const lines = text.replace(/\r/g, '').split('\n'); const cuts = [];
  lines.forEach((l, i) => { const m = MARKS.find(([, re]) => re.test(l) && l.trim().length < 90); if (m && (!cuts.length || cuts[cuts.length - 1].t !== m[0])) cuts.push({ t: m[0], i }); });
  if (!cuts.length) return [{ t: '', text }];
  return cuts.map((c, n) => ({ t: c.t, text: lines.slice(c.i, n + 1 < cuts.length ? cuts[n + 1].i : lines.length).join('\n') })).filter((x) => x.text.trim());
}
export function loadPasted(text) {
  const out = []; const parts = splitReports(text); let n = 0;
  for (const p of parts) {
    n++; const name = `Pasted report ${n}`;
    try { out.push({ name, r: loadText(HINT[p.t] || name, p.text) }); } catch (e) { out.push({ name, error: e && e.message ? e.message : 'could not be read' }); }
  }
  return out;
}
