// @ts-nocheck
// Batch 3 pages (HotelOps gap programme, Hub 3.2.0): Nationality Report,
// Rented Rooms & Beds, Package Audit vs IN-Gauge, Roster, Trends.
// On-device only: live lists already in the Hub, dropped files parsed in
// the page, roster/trends in localStorage. Nothing here is read by the
// sync, relay or AI paths, and no guest names are needed anywhere.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Callout, Caption, CopyButton, FileButton, Group, Paragraph, useLocalState } from '@instinct/files';
import { buildXlsx, downloadBlob, toTsv } from './xlsxwrite';
import { xlsxSheets } from './extract';
import { sheetsToText } from './load';
import { lists, overviewStats, dubaiDay, isPM } from './opera';
import { isJournalText, parseJournal } from './journal';
import { useTeam } from './team';
import { isDemo } from './demo';
import {
  nationalityReport, parseStatCountry, sampleStatCountry, rentedRooms, parseStatRoomType, sampleStatRoomType,
  parsePackageText, parseExpectedRules, packageAudit, samplePackage,
  parseRosterText, generateRoster, rosterDay, addDays, SHIFT_TIMES,
  mergeSnapshot, monthPanel, sampleTrends, ROSTER_STORE_KEY, TRENDS_STORE_KEY,
} from './batch3';

export const batch3Inbox = { natstat: null, roomstat: null, ingauge: null };
export function stashBatch3(kind, res) { batch3Inbox[kind] = res; try { window.dispatchEvent(new Event('hub-batch3')); } catch (e) {} }
function useInbox(kind) {
  const [v, setV] = useState(() => batch3Inbox[kind] || null);
  useEffect(() => { const f = () => { if (batch3Inbox[kind]) setV(batch3Inbox[kind]); }; window.addEventListener('hub-batch3', f); return () => window.removeEventListener('hub-batch3', f); }, [kind]);
  return [v, setV];
}
function useHubTick() {
  const [, bump] = useState(0);
  useEffect(() => { const f = () => bump((n) => n + 1); window.addEventListener('hub-page', f); window.addEventListener('hub-reslist', f); return () => { window.removeEventListener('hub-page', f); window.removeEventListener('hub-reslist', f); }; }, []);
}
const Stat = ({ n, l }) => <div><b>{n}</b><span>{l}</span></div>;
const money = (n) => (n == null || isNaN(n) ? '-' : Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const today = () => dubaiDay(Date.now());
const Pick = ({ label, accept, onFile }) => <label className="file-button hub-pick" data-variant="secondary" data-compact="true">{label}<input type="file" accept={accept} aria-label={label} onChange={(e) => { const f = e.target.files && e.target.files[0]; if (f) onFile(f); e.target.value = ''; }} /></label>;
function Zone({ title, children, onFiles }) {
  const [over, setOver] = useState(false);
  return <div className={'hub-drop is-compact' + (over ? ' is-over' : '')} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); const fs = [...(e.dataTransfer && e.dataTransfer.files || [])]; if (fs.length) onFiles(fs); }}>
    <div className="hub-drop-title">{title}</div>{children}
  </div>;
}
async function fileText(f) {
  if (/\.xlsx$/i.test(f.name) || /\.xlsm$/i.test(f.name)) return sheetsToText(await xlsxSheets(await f.arrayBuffer()));
  return f.text();
}
const listRows = (k) => (lists[k] && Array.isArray(lists[k].rows) ? lists[k].rows : []);
// Expandable table rows as proper tappable/focusable controls (3.2.1):
// a bare <tr onClick> is neither keyboard-focusable nor announced, and
// browser hit-testing could refuse it under the sticky nav.
const rowProps = (open, toggle) => ({ role: 'button', tabIndex: 0, 'aria-expanded': !!open, style: { cursor: 'pointer' },
  onClick: toggle, onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } } });

/* ---------------- Nationality Report ---------------- */
export function NationalityPage() {
  useHubTick();
  const [src, setSrc] = useState('inhouse');
  const [stat, setStat] = useInbox('natstat');
  const [open, setOpen] = useState('');
  const [err, setErr] = useState('');
  const rows = src === 'inhouse' ? listRows('inhouse') : src === 'arrivals' ? listRows('arrivals') : [...listRows('inhouse'), ...listRows('arrivals')];
  const rep = useMemo(() => nationalityReport(rows), [rows.length, src]);
  const onFile = async (f) => { setErr(''); try { const r = parseStatCountry(await fileText(f)); if (!r.rows.length) throw new Error('No country rows could be read from that file.'); setStat(r); stashBatch3('natstat', r); } catch (e) { setErr(e && e.message ? e.message : 'could not be read'); } };
  const head = ['Nationality', 'Reservations', 'Rooms', 'Persons', 'Nights', 'Share %'];
  const table = (list) => [head, ...list.map((r) => [r.name, r.reservations, r.rooms, r.persons, r.nights, r.share])];
  const download = () => downloadBlob(buildXlsx([
    { name: 'Nationality', rows: table(rep.nationality), widths: [28, 14, 10, 10, 10, 10], boldRows: new Set([0]) },
    { name: 'Residence', rows: table(rep.residence).map((r, i) => (i === 0 ? ['Country of residence', ...r.slice(1)] : r)), widths: [28, 14, 10, 10, 10, 10], boldRows: new Set([0]) },
    ...(stat ? [{ name: 'Monthly stat', rows: [['Country', 'Guests', 'Rooms', 'Nights'], ...stat.rows.map((r) => [r.name, r.guests, r.rooms, r.nights]), ['Total', stat.totals.guests, stat.totals.rooms, stat.totals.nights]], widths: [28, 12, 12, 12], boldRows: new Set([0]) }] : []),
  ]), 'Nationality-Report.xlsx');
  return <Group label="Nationality report">
    <Paragraph>Who is in the house, by nationality — counted from the OPERA list already in the Hub, on this device. Nationality and country of residence are kept apart, exactly as OPERA shows them. Tap a country to see its rooms.</Paragraph>
    <div className="hub-bar">
      {[['inhouse', 'In house'], ['arrivals', 'Arrivals'], ['both', 'Both lists']].map(([k, l]) => <FileButton key={k} variant={src === k ? 'primary' : 'secondary'} compact onClick={() => setSrc(k)}>{l}</FileButton>)}
    </div>
    {!rows.length ? <Caption>No {src === 'arrivals' ? 'arrivals' : 'in-house'} list in the Hub yet — send it from OPERA and this report fills itself.</Caption> : <>
      <div className="hub-stat"><Stat n={rep.total} l="Reservations" /><Stat n={rep.persons} l="Persons" /><Stat n={rep.nationality.length} l="Nationalities" /><Stat n={rep.missingNat} l="Nationality not recorded" /></div>
      <div className="hub-wide"><table className="hub-table b3-table"><thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>
        {rep.nationality.map((r) => <React.Fragment key={r.name}>
          <tr {...rowProps(open === r.name, () => setOpen(open === r.name ? '' : r.name))}><td>{r.name}</td><td>{r.reservations}</td><td>{r.rooms}</td><td>{r.persons}</td><td>{r.nights}</td><td>{r.share}%</td></tr>
          {open === r.name && <tr><td colSpan={6}>Rooms: {r.roomList.join(', ') || 'no room assigned yet'}</td></tr>}
        </React.Fragment>)}
      </tbody></table></div>
      <Paragraph><b>Country of residence</b> (separate from nationality): {rep.residence.slice(0, 8).map((r) => r.name + ' ' + r.reservations).join(' · ') || 'not recorded'}</Paragraph>
      <div className="hub-actions"><CopyButton text={toTsv(table(rep.nationality))} label="Copy for Excel" variant="secondary" compact /><FileButton variant="secondary" compact onClick={download}>Download .xlsx</FileButton></div>
    </>}
    <Paragraph><b>Monthly file:</b> drop OPERA's monthly country statistics (stat_countrybymon, delimited .txt/.csv or .xlsx) and it becomes sheet-ready columns below. If the file has no header row, its numbers are read in order as guests, rooms, nights — check the first real file against OPERA once.</Paragraph>
    <Zone title="Drop the monthly country statistics file" onFiles={(fs) => fs.forEach(onFile)}>
      <Pick label="stat_countrybymon file" accept=".txt,.csv,.xlsx" onFile={onFile} />
      <FileButton variant="secondary" compact onClick={() => { setErr(''); setStat(sampleStatCountry()); }}>Try with sample data</FileButton>
    </Zone>
    {err && <Callout title="Could not read that file" tone="warning">{err}</Callout>}
    {stat && <>
      <Caption>{stat.sample ? 'Sample data. ' : ''}{stat.rows.length} countries{stat.headerMapped ? ', columns read from the file header' : ', no header found — numbers read as guests, rooms, nights'}.</Caption>
      <div className="hub-wide"><table className="hub-table b3-table"><thead><tr><th>Country</th><th>Guests</th><th>Rooms</th><th>Nights</th></tr></thead><tbody>
        {stat.rows.map((r) => <tr key={r.name}><td>{r.name}</td><td>{r.guests}</td><td>{r.rooms}</td><td>{r.nights}</td></tr>)}
        <tr><td><b>Total</b></td><td><b>{stat.totals.guests}</b></td><td><b>{stat.totals.rooms}</b></td><td><b>{stat.totals.nights}</b></td></tr>
      </tbody></table></div>
      <div className="hub-actions"><CopyButton text={toTsv([['Country', 'Guests', 'Rooms', 'Nights'], ...stat.rows.map((r) => [r.name, r.guests, r.rooms, r.nights])])} label="Copy monthly for Excel" variant="secondary" compact /></div>
    </>}
  </Group>;
}

/* ---------------- Rented Rooms & Beds ---------------- */
export function RoomsBedsPage() {
  useHubTick();
  const [stat, setStat] = useInbox('roomstat');
  const [open, setOpen] = useState('');
  const [err, setErr] = useState('');
  const rows = listRows('inhouse');
  const rep = useMemo(() => rentedRooms(rows), [rows.length]);
  const ov = overviewStats();
  const avail = (ov.vacIns || 0) + (ov.vacCln || 0);
  const onFile = async (f) => { setErr(''); try { const r = parseStatRoomType(await fileText(f)); if (!r.rows.length) throw new Error('No room-type rows could be read from that file.'); setStat(r); stashBatch3('roomstat', r); } catch (e) { setErr(e && e.message ? e.message : 'could not be read'); } };
  const download = () => downloadBlob(buildXlsx([
    { name: 'Today by type', rows: [['Room type', 'Rooms rented', 'Reservations', 'Adults', 'Children', 'Persons (beds)'], ...rep.byType.map((r) => [r.type, r.rooms, r.reservations, r.adults, r.children, r.persons]), ['Total', rep.rooms, rep.reservations, rep.adults, rep.children, rep.persons]], widths: [24, 14, 14, 10, 10, 14], boldRows: new Set([0]) },
    ...(stat ? [{ name: 'Monthly stat', rows: [['Room type', 'Rooms', 'Guests', 'Nights', 'Revenue'], ...stat.rows.map((r) => [r.type, r.rooms, r.guests, r.nights, r.revenue]), ['Total', stat.totals.rooms, stat.totals.guests, stat.totals.nights, stat.totals.revenue]], widths: [24, 12, 12, 12, 14], boldRows: new Set([0]) }] : []),
  ]), 'Rented-Rooms-and-Beds.xlsx');
  return <Group label="Rented rooms & beds">
    <Paragraph>Rooms rented and beds filled tonight, from the in-house list in the Hub. Beds are counted as persons in house — the OPERA list carries no bed count, so persons is the honest number. Available follows the Hub rule: inspected + clean only.</Paragraph>
    {!rows.length ? <Caption>No in-house list in the Hub yet — send it from OPERA and this fills itself.</Caption> : <>
      <div className="hub-stat"><Stat n={rep.rooms} l="Rooms rented" /><Stat n={rep.beds} l="Beds (persons)" /><Stat n={rep.adults} l="Adults" /><Stat n={rep.children} l="Children" /><Stat n={rep.perRoom} l="Persons per room" /><Stat n={avail || '-'} l="Available (inspected + clean)" /></div>
      <div className="hub-wide"><table className="hub-table b3-table"><thead><tr><th>Room type</th><th>Rooms</th><th>Reservations</th><th>Adults</th><th>Children</th><th>Persons</th></tr></thead><tbody>
        {rep.byType.map((r) => <React.Fragment key={r.type}>
          <tr {...rowProps(open === r.type, () => setOpen(open === r.type ? '' : r.type))}><td>{r.type}</td><td>{r.rooms}</td><td>{r.reservations}</td><td>{r.adults}</td><td>{r.children}</td><td>{r.persons}</td></tr>
          {open === r.type && <tr><td colSpan={6}>Rooms: {r.roomList.join(', ')}</td></tr>}
        </React.Fragment>)}
      </tbody></table></div>
      <div className="hub-actions"><CopyButton text={toTsv([['Room type', 'Rooms rented', 'Reservations', 'Adults', 'Children', 'Persons (beds)'], ...rep.byType.map((r) => [r.type, r.rooms, r.reservations, r.adults, r.children, r.persons])])} label="Copy for Excel" variant="secondary" compact /><FileButton variant="secondary" compact onClick={download}>Download .xlsx</FileButton></div>
    </>}
    <Paragraph><b>Monthly / yearly file:</b> drop OPERA's room-type statistics (statroomtype, delimited .txt/.csv or .xlsx) for organised totals. Without a header row its numbers are read in order as rooms, guests, nights, revenue — check the first real file against OPERA once.</Paragraph>
    <Zone title="Drop the room-type statistics file" onFiles={(fs) => fs.forEach(onFile)}>
      <Pick label="statroomtype file" accept=".txt,.csv,.xlsx" onFile={onFile} />
      <FileButton variant="secondary" compact onClick={() => { setErr(''); setStat(sampleStatRoomType()); }}>Try with sample data</FileButton>
    </Zone>
    {err && <Callout title="Could not read that file" tone="warning">{err}</Callout>}
    {stat && <>
      <Caption>{stat.sample ? 'Sample data. ' : ''}{stat.rows.length} room types{stat.headerMapped ? ', columns read from the file header' : ', no header found — numbers read as rooms, guests, nights, revenue'}.</Caption>
      <div className="hub-wide"><table className="hub-table b3-table"><thead><tr><th>Room type</th><th>Rooms</th><th>Guests</th><th>Nights</th><th>Revenue</th></tr></thead><tbody>
        {stat.rows.map((r) => <tr key={r.type}><td>{r.type}</td><td>{r.rooms}</td><td>{r.guests}</td><td>{r.nights}</td><td>{money(r.revenue)}</td></tr>)}
        <tr><td><b>Total</b></td><td><b>{stat.totals.rooms}</b></td><td><b>{stat.totals.guests}</b></td><td><b>{stat.totals.nights}</b></td><td><b>{money(stat.totals.revenue)}</b></td></tr>
      </tbody></table></div>
    </>}
  </Group>;
}

/* ---------------- Package Audit vs IN-Gauge ---------------- */
export function PackageAuditPage() {
  const [operaRows, setOperaRows] = useState(null);
  const [gaugeRows, setGaugeRows] = useInbox('ingauge');
  const [codes, setCodes] = useLocalState('hub.pkgcodes.v1', '');
  const [rules, setRules] = useLocalState('hub.pkgrules.v1', '');
  const [done, setDone] = useLocalState('hub.pkgaudit.done.v1', { day: '', keys: [] });
  const [err, setErr] = useState('');
  const day = today();
  const doneKeys = done && done.day === day && Array.isArray(done.keys) ? done.keys : [];
  const toggle = (k) => setDone({ day, keys: doneKeys.includes(k) ? doneKeys.filter((x) => x !== k) : [...doneKeys, k] });
  const readOpera = async (f) => {
    const t = await fileText(f);
    if (isJournalText(t) || /finjrnlbytrans/i.test(f.name)) {
      const j = parseJournal(t);
      const codeSet = codes.split(/[,\s]+/).filter(Boolean);
      const rows = j.rows.filter((r) => !isPM(r.room) && (codeSet.length ? codeSet.includes(r.code) : /package|upsell|upsel|upgrade|supplement|breakfast|late check/i.test(r.desc)))
        .map((r) => ({ room: r.room, code: r.code, item: r.desc, amount: r.fee, seller: '' }));
      if (!rows.length) throw new Error('Journal read, but no package postings matched' + (codeSet.length ? ' codes ' + codeSet.join(', ') : ' the package words') + '. Add the package transaction codes below and drop it again.');
      return rows;
    }
    const rows = parsePackageText(t);
    if (!rows.length) throw new Error('No package rows could be read. Drop the OPERA journal (finjrnlbytrans) or a delimited list with Room, Item/Code and Amount columns.');
    return rows;
  };
  const onOpera = async (f) => { setErr(''); try { setOperaRows(await readOpera(f)); } catch (e) { setErr(e && e.message ? e.message : 'could not be read'); } };
  const onGauge = async (f) => { setErr(''); try { const rows = parsePackageText(await fileText(f)); if (!rows.length) throw new Error('No IN-Gauge rows could be read. The export needs Room, Item/Code, Amount and ideally Seller columns (delimited .txt/.csv or .xlsx).'); setGaugeRows(rows); stashBatch3('ingauge', rows); } catch (e) { setErr(e && e.message ? e.message : 'could not be read'); } };
  const res = useMemo(() => (operaRows && gaugeRows ? packageAudit(operaRows, gaugeRows, parseExpectedRules(rules)) : null), [operaRows, gaugeRows, rules]);
  const sample = () => { const s = samplePackage(); setErr(''); setOperaRows(s.opera); setGaugeRows(s.ingauge); };
  return <Group label="Package audit vs IN-Gauge">
    <Paragraph>Upsell and package charges in IN-Gauge, reconciled against OPERA — only what still needs a change is listed, with the seller from IN-Gauge. Every line is a <b>proposal</b>: this page never changes OPERA or IN-Gauge by itself.</Paragraph>
    <details className="hub-more"><summary>How to get the files (assumption — prove it with one real drop)</summary>
      <Paragraph>OPERA side: the journal by transaction code (finjrnlbytrans, delimited .txt) — package postings are picked out by the codes below, or by package/upsell/upgrade words in the description when no codes are set. A delimited list with Room, Item/Code, Amount columns also works.<br />IN-Gauge side: its export as delimited .txt/.csv or .xlsx with Room, Item/Code, Amount and Seller columns. That column shape is an assumption until a real IN-Gauge export is dropped here — if it reads wrong, send the file shape and the parser gets fixed to it.</Paragraph>
    </details>
    <Zone title="Drop the OPERA journal / package list, then the IN-Gauge export" onFiles={(fs) => fs.forEach((f) => (/ingauge|in-gauge/i.test(f.name) ? onGauge(f) : onOpera(f)))}>
      <Pick label="OPERA side" accept=".txt,.csv,.xlsx" onFile={onOpera} />
      <Pick label="IN-Gauge export" accept=".txt,.csv,.xlsx" onFile={onGauge} />
      <FileButton variant="secondary" compact onClick={sample}>Try with sample data</FileButton>
    </Zone>
    <div className="hub-bar"><label className="hub-label" htmlFor="pkg-codes">Package transaction codes in OPERA (optional)</label><input id="pkg-codes" className="hub-input" style={{ maxWidth: 220 }} value={codes} onChange={(e) => setCodes(e.target.value)} placeholder="e.g. 4020, 4030" /></div>
    <div className="hub-bar"><label className="hub-label" htmlFor="pkg-rules">Expected amounts, one per line (optional)</label></div>
    <textarea id="pkg-rules" className="tm-ta" placeholder={'Room upgrade = 150\nBreakfast package = 120'} value={rules} onChange={(e) => setRules(e.target.value)} />
    <Caption>Codes and expected amounts are saved on this device. {operaRows ? `OPERA side: ${operaRows.length} package postings. ` : 'OPERA side: not loaded. '}{gaugeRows ? `IN-Gauge side: ${gaugeRows.length} rows.` : 'IN-Gauge side: not loaded.'}</Caption>
    {err && <Callout title="Could not read that file" tone="warning">{err}</Callout>}
    {res && <>
      <div className="hub-stat"><Stat n={res.proposals.length} l="Proposed changes" /><Stat n={res.matched} l="Already matching" /><Stat n={res.operaCount} l="OPERA charges" /><Stat n={res.ingaugeCount} l="IN-Gauge rows" /></div>
      {!res.proposals.length && <Caption>Everything reconciles — no changes proposed.</Caption>}
      {res.proposals.map((p, i) => { const k = p.kind + ':' + p.room + ':' + (p.code || p.item); const isDone = doneKeys.includes(k); return <div className="hub-card" key={k + i} style={isDone ? { opacity: 0.55 } : undefined}>
        <div className="hub-card-top"><div className="hub-card-name">Room {p.room} · {p.item || p.code}</div><label className="hub-check"><input type="checkbox" checked={isDone} onChange={() => toggle(k)} /> Done</label></div>
        <div className="hub-meta">OPERA {p.opera == null ? '—' : 'AED ' + money(p.opera)} · IN-Gauge {p.ingauge == null ? '—' : 'AED ' + money(p.ingauge)}{p.expected != null ? ' · expected AED ' + money(p.expected) : ''}{p.seller ? ' · seller ' + p.seller : ''}</div>
        <div className="hub-meta">{p.action}</div>
      </div>; })}
      {res.proposals.length > 0 && <div className="hub-actions"><CopyButton text={toTsv([['Room', 'Item', 'Code', 'Seller', 'OPERA', 'IN-Gauge', 'Proposed change'], ...res.proposals.map((p) => [p.room, p.item, p.code, p.seller, p.opera ?? '', p.ingauge ?? '', p.action])])} label="Copy proposals for Excel" variant="secondary" compact /></div>}
    </>}
    {!res && <Caption>Load both sides and the proposed changes appear here. Ticks are kept on this device for today only.</Caption>}
  </Group>;
}

/* ---------------- Roster ---------------- */
export function RosterPage() {
  const t = useTeam();
  const [store, setStore, rosterState] = useLocalState(ROSTER_STORE_KEY, { entries: [] });
  const entries = (store && store.entries) || [];
  const [name, setName] = useState(''); const [date, setDate] = useState(today()); const [shift, setShift] = useState('Morning');
  const [paste, setPaste] = useState(''); const [patName, setPatName] = useState('Me'); const [patStart, setPatStart] = useState(today()); const [pattern, setPattern] = useState('Morning, Evening, Night, Off'); const [patDays, setPatDays] = useState(28);
  const [msg, setMsg] = useState('');
  const say = (m) => { setMsg(m); if (m) setTimeout(() => setMsg(''), 4000); };
  const save = (next) => setStore({ entries: next.slice(-2000) });
  const merge = (add) => { const key = (e) => e.name.toLowerCase() + '|' + e.date; const m = new Map(entries.map((e) => [key(e), e])); add.forEach((e) => m.set(key(e), e)); save([...m.values()].sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name))); };
  const onFile = async (f) => { try { const add = parseRosterText(await fileText(f)); if (!add.length) { say('No roster rows could be read — rows need a name, a date and a shift (Morning/Evening/Night/Off or times).'); return; } merge(add); say(add.length + ' roster rows imported.'); } catch (e) { say('Could not read that file.'); } };
  const day = today();
  const onNow = (t.presence || []).filter((p) => Date.now() - (p.at || 0) < 3 * 60000);
  const week = Array.from({ length: 7 }, (_, i) => addDays(day, i));
  return <Group label="Roster">
    <Paragraph>The team's shifts and today's timeline, kept on this device. Import the roster Excel (or paste its rows: name, date, shift), generate your own rotating pattern, or add shifts one by one. No guest data, nothing leaves the device.</Paragraph>
    {(t.members || []).length > 0 && <Caption>Team workspace: {t.members.length} members{onNow.length ? ' · on now: ' + onNow.map((p) => p.name + ' (' + p.role + ')').join(', ') : ' · nobody on right now'}.</Caption>}
    <Paragraph><b>Today · {day}</b></Paragraph>
    {rosterState && !rosterState.ready ? <Caption>Loading the roster…</Caption> : !rosterDay(entries, day).length ? <Caption>No shifts rostered for today yet — import the roster or generate your pattern below.</Caption> :
      rosterDay(entries, day).map((e, i) => <div className="hub-card" key={e.name + e.date + i}><div className="hub-card-top"><div className="hub-card-name">{e.name}</div><div>{e.shift}{e.start ? ' · ' + e.start + '–' + e.end : ''}</div></div></div>)}
    <Paragraph><b>Next 7 days</b></Paragraph>
    {week.map((d) => { const list = rosterDay(entries, d); return <div className="hub-card" key={d}><div className="hub-card-top"><div className="hub-card-name">{d}</div><div>{list.length} on</div></div>
      <div className="hub-meta">{list.length ? list.map((e) => e.name + ' ' + e.shift + (e.start ? ' ' + e.start : '')).join(' · ') : 'Nobody rostered'}</div></div>; })}
    <Paragraph><b>Add a shift</b></Paragraph>
    <div className="hub-bar">
      <input className="hub-input" placeholder="Name" aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} style={{ maxWidth: 160 }} />
      <input className="hub-input" type="date" aria-label="Date" value={date} onChange={(e) => setDate(e.target.value)} style={{ maxWidth: 170 }} />
      <select className="hub-input" aria-label="Shift" value={shift} onChange={(e) => setShift(e.target.value)} style={{ maxWidth: 140 }}>{Object.keys(SHIFT_TIMES).map((s) => <option key={s} value={s}>{s}</option>)}</select>
      <FileButton variant="primary" compact onClick={() => { if (!name.trim() || !date) { say('Enter a name and a date.'); return; } const [start, end] = SHIFT_TIMES[shift]; merge([{ name: name.trim(), date, shift, start, end }]); say('Shift added.'); }}>Add shift</FileButton>
    </div>
    <Paragraph><b>Your rotating pattern</b> — shifts repeat in order from the start date (M/E/N/O also work).</Paragraph>
    <div className="hub-bar">
      <input className="hub-input" placeholder="Your name" aria-label="Your name" value={patName} onChange={(e) => setPatName(e.target.value)} style={{ maxWidth: 140 }} />
      <input className="hub-input" type="date" aria-label="Pattern start" value={patStart} onChange={(e) => setPatStart(e.target.value)} style={{ maxWidth: 170 }} />
      <input className="hub-input" placeholder="Morning, Evening, Night, Off" aria-label="Pattern" value={pattern} onChange={(e) => setPattern(e.target.value)} style={{ maxWidth: 260 }} />
      <input className="hub-input" type="number" min="1" max="92" aria-label="Days" value={patDays} onChange={(e) => setPatDays(Number(e.target.value) || 28)} style={{ maxWidth: 90 }} />
      <FileButton variant="primary" compact onClick={() => { const add = generateRoster(patName.trim(), patStart, pattern, patDays); if (!add.length) { say('Enter your name, a start date and a pattern.'); return; } merge(add); say(add.length + ' shifts generated for ' + patName.trim() + '.'); }}>Generate my shifts</FileButton>
    </div>
    <Paragraph><b>Import the team roster</b> — Excel file or pasted rows (name, date, shift per row).</Paragraph>
    <Zone title="Drop the roster Excel / CSV" onFiles={(fs) => fs.forEach(onFile)}>
      <Pick label="Roster file" accept=".xlsx,.csv,.txt" onFile={onFile} />
    </Zone>
    <textarea className="tm-ta" placeholder={'Sara\t2026-12-12\tMorning\nOmar\t2026-12-12\tNight'} value={paste} onChange={(e) => setPaste(e.target.value)} />
    <div className="hub-actions">
      <FileButton variant="secondary" compact onClick={() => { const add = parseRosterText(paste); if (!add.length) { say('No roster rows could be read from that paste.'); return; } merge(add); setPaste(''); say(add.length + ' roster rows imported.'); }}>Import pasted rows</FileButton>
      {entries.length > 0 && <FileButton variant="secondary" compact onClick={() => { save([]); say('Roster cleared on this device.'); }}>Clear roster</FileButton>}
    </div>
    {msg && <Caption><b>{msg}</b></Caption>}
    <Caption>{entries.length} roster entries on this device.</Caption>
  </Group>;
}

/* ---------------- Trends ---------------- */
function Bars({ rows, k, label, fmt }) {
  const max = Math.max(1, ...rows.map((r) => Number(r[k]) || 0));
  return <div>
    <Paragraph><b>{label}</b></Paragraph>
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 90 }}>
      {rows.map((r) => <div key={r.day} title={r.day + ': ' + (fmt ? fmt(r[k]) : r[k])} style={{ flex: 1, minWidth: 6, height: Math.max(3, ((Number(r[k]) || 0) / max) * 100) + '%', background: 'var(--hub-accent, #c9a227)', borderRadius: 2 }} />)}
    </div>
    <Caption>{rows.length ? rows[0].day + ' → ' + rows[rows.length - 1].day : ''}</Caption>
  </div>;
}
export function TrendsPage() {
  useHubTick();
  const [store, setStore, trendsState] = useLocalState(TRENDS_STORE_KEY, { days: [] });
  const [open, setOpen] = useState('');
  const days = (store && store.days) || [];
  // Record today's snapshot from what the Hub already holds (counts and
  // amounts only). Re-opening the page refreshes today, never duplicates it.
  const recorded = useRef(false);
  useEffect(() => {
    // Wait for the store to hydrate: writing on first mount (days still
    // the empty initial value) is dropped by useLocalState before ready,
    // and merging against the empty initial value would wipe history.
    if (!trendsState || !trendsState.ready || recorded.current) return;
    recorded.current = true;
    const ov = overviewStats();
    const ups = (() => { try { return JSON.parse(localStorage.getItem('hub.upsell.v1') || '[]').filter((x) => x.day === today()); } catch (e) { return []; } })();
    const nat = nationalityReport(listRows('inhouse'));
    const snap = { day: today(), arrivals: ov.arrTotLive ?? ov.arr ?? 0, departures: ov.depTot ?? ov.dep ?? 0, inhouseRooms: ov.inhRooms ?? 0, persons: ov.persons ?? 0, revenue: ov.rev ?? 0, upsells: ups.length, upsellAmt: ups.reduce((a, x) => a + (Number(x.amt) || 0), 0), noShows: 0, topNat: nat.nationality[0] && nat.nationality[0].name !== 'Not recorded' ? nat.nationality[0].name : '' };
    setStore({ days: mergeSnapshot(days, snap) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trendsState && trendsState.ready]);
  const last14 = days.slice(-14);
  const month = today().slice(0, 7);
  const panel = monthPanel(days, month);
  const prevPanel = monthPanel(days, addDays(month + '-01', -1).slice(0, 7));
  const head = ['Day', 'Arrivals', 'Departures', 'Rooms in house', 'Persons', 'Revenue AED', 'Upsells', 'Upsell AED', 'No-shows', 'Top nationality'];
  const table = [head, ...days.map((d) => [d.day, d.arrivals, d.departures, d.inhouseRooms, d.persons, d.revenue, d.upsells, d.upsellAmt, d.noShows, d.topNat || ''])];
  return <Group label="Trends">
    <Paragraph>Month panels built automatically from daily use — arrivals, departures, rooms, revenue, upsells and guest mix, counts only. A snapshot of today is recorded on this device each time you open this page; nothing is synced.</Paragraph>
    {isDemo() && <Caption>Demo mode: the past days are sample data; today refreshes from the demo figures.</Caption>}
    {!days.length ? <Caption>{trendsState && !trendsState.ready ? 'Loading snapshots…' : 'No snapshots yet — today is being recorded now.'}</Caption> : <>
      <div className="hub-stat"><Stat n={panel.days} l={'Days recorded in ' + month} /><Stat n={panel.arrivals} l="Arrivals this month" /><Stat n={'AED ' + money(panel.revenue)} l="Room revenue this month" /><Stat n={panel.avgRooms} l="Avg rooms in house" /><Stat n={panel.upsells} l="Upsells this month" /><Stat n={panel.noShows} l="No-shows this month" /></div>
      {prevPanel.days > 0 && <Caption>Last month ({prevPanel.month}, {prevPanel.days} days): {prevPanel.arrivals} arrivals · AED {money(prevPanel.revenue)} revenue · avg {prevPanel.avgRooms} rooms · {prevPanel.upsells} upsells.</Caption>}
      <Bars rows={last14} k="revenue" label="Room revenue, last 14 recorded days" fmt={(v) => 'AED ' + money(v)} />
      <Bars rows={last14} k="inhouseRooms" label="Rooms in house, last 14 recorded days" />
      <Bars rows={last14} k="arrivals" label="Arrivals, last 14 recorded days" />
      <div className="hub-wide"><table className="hub-table b3-table"><thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>
        {days.slice(-31).reverse().map((d) => <React.Fragment key={d.day}>
          <tr {...rowProps(open === d.day, () => setOpen(open === d.day ? '' : d.day))}><td>{d.day}</td><td>{d.arrivals}</td><td>{d.departures}</td><td>{d.inhouseRooms}</td><td>{d.persons}</td><td>{money(d.revenue)}</td><td>{d.upsells}</td><td>{money(d.upsellAmt)}</td><td>{d.noShows}</td><td>{d.topNat || '-'}</td></tr>
          {open === d.day && <tr><td colSpan={10}>{d.day}: {d.arrivals} arrivals, {d.departures} departures, {d.inhouseRooms} rooms / {d.persons} persons in house, revenue AED {money(d.revenue)}, {d.upsells} upsells (AED {money(d.upsellAmt)}), top nationality {d.topNat || 'not recorded'}.</td></tr>}
        </React.Fragment>)}
      </tbody></table></div>
      <div className="hub-actions"><CopyButton text={toTsv(table)} label="Copy for Excel" variant="secondary" compact />
        <FileButton variant="secondary" compact onClick={() => downloadBlob(buildXlsx([{ name: 'Trends', rows: table, widths: [12, 11, 12, 14, 10, 13, 10, 12, 10, 16], boldRows: new Set([0]) }]), 'Trends.xlsx')}>Download .xlsx</FileButton></div>
    </>}
  </Group>;
}
