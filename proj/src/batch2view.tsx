// @ts-nocheck
// Batch 2 pages (HotelOps gap programme): TD 30-Day Audit, DTCM
// Reconciliation, No-Show Tracker. Everything is parsed and kept on this
// device: the stores below are page state plus two small localStorage
// settings (the TD code, and today's reconciliation ticks). None of it is
// read by the sync, relay or AI paths.
import React, { useEffect, useMemo, useState } from 'react';
import { Callout, Caption, CopyButton, FileButton, Group, Paragraph, useLocalState } from '@instinct/files';
import { pdfToText } from './extract';
import { buildXlsx, downloadBlob, toTsv } from './xlsxwrite';
import { parseTaxJournal, auditTaxJournal, auditCopyText, longStays, sampleTaxRows, isTaxJournalText } from './tdaudit';
import { parseDtcmXml, reconCompute, sampleDtcm, sampleJournalRows, isDtcmXml } from './dtcmrecon';
import { isJournalText, parseJournal } from './journal';
import { parseNoShow, sampleNoShow } from './noshow';

// Files dropped on the app's main drop box are routed here by App.tsx
// (load.ts recognises them); the pages also accept the same files directly.
export const checksInbox = { dtcm: null, tax: null, journal: null, noshow: null };
export function stashChecks(kind, res) { checksInbox[kind] = res; try { window.dispatchEvent(new Event('hub-checks2')); } catch (e) {} }
function useInbox(kind, initial) {
  const [v, setV] = useState(() => checksInbox[kind] || initial || null);
  useEffect(() => { const f = () => { if (checksInbox[kind]) setV(checksInbox[kind]); }; window.addEventListener('hub-checks2', f); return () => window.removeEventListener('hub-checks2', f); }, [kind]);
  return [v, setV];
}

const Stat = ({ n, l }) => <div><b>{n}</b><span>{l}</span></div>;
const money = (n) => (n == null || isNaN(n) ? '-' : Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const dubaiToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date());
const Pick = ({ label, accept, onFile }) => <label className="file-button hub-pick" data-variant="secondary" data-compact="true">{label}<input type="file" accept={accept} aria-label={label} onChange={(e) => { const f = e.target.files && e.target.files[0]; if (f) onFile(f); e.target.value = ''; }} /></label>;
function Zone({ title, children, onFiles }) {
  const [over, setOver] = useState(false);
  return <div className={'hub-drop is-compact' + (over ? ' is-over' : '')} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); const fs = [...(e.dataTransfer && e.dataTransfer.files || [])]; if (fs.length) onFiles(fs); }}>
    <div className="hub-drop-title">{title}</div>{children}
  </div>;
}
const readKind = async (f) => {
  const t = await f.text();
  if (isDtcmXml(t) || /\.xml$/i.test(f.name)) { const d = parseDtcmXml(t); if (!d.count) throw new Error('No <Details> stays found in that XML. It does not look like the DTCM Hotel Transaction Report.'); return ['dtcm', d]; }
  if (isTaxJournalText(t) || /finjrnlbytax/i.test(f.name)) { const p = parseTaxJournal(t); if (p.error) throw new Error(p.error); if (!p.rows.length) throw new Error('Recognised as the OPERA tax journal (finjrnlbytax) but no posting rows could be read.'); return ['tax', p]; }
  if (isJournalText(t) || /finjrnlbytrans/i.test(f.name)) { const j = parseJournal(t); if (!j.rows.length) throw new Error('Recognised as the OPERA Journal but no posting lines could be read.'); return ['journal', j]; }
  throw new Error('That file is not one of these reports. Drop the DTCM XML, the OPERA tax journal (finjrnlbytax) or the OPERA journal (finjrnlbytrans).');
};

/* ---------------- TD 30-Day Audit ---------------- */
export function TdAuditPage() {
  const [codes, setCodes] = useLocalState('hub.tdcode.v1', '7510');
  const [tax, setTax] = useInbox('tax');
  const [dtcm, setDtcm] = useInbox('dtcm');
  const [err, setErr] = useState('');
  const onFiles = async (fs) => { setErr(''); for (const f of fs) { try { const [k, r] = await readKind(f); if (k === 'tax') { setTax(r); stashChecks('tax', r); } else if (k === 'dtcm') { setDtcm(r); stashChecks('dtcm', r); } else setErr('That was the OPERA journal (finjrnlbytrans) — this page needs the tax journal (finjrnlbytax). The journal belongs on the DTCM reconciliation page.'); } catch (e) { setErr(e && e.message ? e.message : 'could not be read'); } } };
  const res = useMemo(() => (tax && tax.rows ? auditTaxJournal(tax.rows, codes, dtcm ? dtcm.stays : null) : null), [tax, dtcm, codes]);
  return <Group label="TD 30-day audit">
    <Paragraph>OPERA charges Tourism Dirham every night, but DTCM only counts the first 30 consecutive nights of a stay. This page reads the OPERA tax journal on this device and flags every room still being charged after the cap. Matching is by room number only.</Paragraph>
    <details className="hub-more"><summary>How to get the files</summary>
      <Paragraph>1. In OPERA: Reports → Financial → "Financial Transactions by Tax Type" (internal name finjrnlbytax). Set a wide date range — 60 to 90 days back is ideal — leave the tax type unfiltered, and export as Delimited Data with a tab separator (.txt).<br />2. Optional cross-check: the DTCM Hotel Transaction Report (.xml) from the DTCM portal, exported as it is.<br />3. Drop both files below (or drop them anywhere on the app). The journal alone already gives the full result.</Paragraph>
    </details>
    <Zone title="Drop the OPERA tax journal (.txt) and, if you have it, the DTCM report (.xml)" onFiles={onFiles}>
      <Pick label="OPERA tax journal (.txt)" accept=".txt,.csv" onFile={(f) => onFiles([f])} />
      <Pick label="DTCM report (.xml)" accept=".xml" onFile={(f) => onFiles([f])} />
      <FileButton variant="secondary" compact onClick={() => { setErr(''); setTax({ rows: sampleTaxRows(), codes: { '7510': 48 } }); }}>Try with sample data</FileButton>
    </Zone>
    <div className="hub-bar"><label className="hub-label" htmlFor="td-code">Tourism Dirham code(s) in OPERA</label><input id="td-code" className="hub-input" style={{ maxWidth: 160 }} value={codes} onChange={(e) => setCodes(e.target.value)} placeholder="7510" /></div>
    <Caption>The code is saved on this device. Several codes: separate with commas.</Caption>
    {err && <Callout title="Could not read that file" tone="warning">{err}</Callout>}
    <Caption>{tax ? `Tax journal loaded: ${tax.rows.length} postings read${res ? `, ${res.postings} of them Tourism Dirham (code ${codes})` : ''}. ` : 'Tax journal: not loaded yet. '}{dtcm ? `DTCM report loaded: ${dtcm.count} stays, used as a cross-check.` : 'DTCM report: not loaded (optional).'}</Caption>
    {res && <>
      <div className="hub-stat"><Stat n={res.roomsFlagged} l="Rooms over-charged" /><Stat n={'AED ' + money(res.totalExcess)} l="Total excess" /><Stat n={res.zeroRooms} l="Zero-value rooms" /><Stat n={res.creditedRooms} l="Credited back" /><Stat n={res.rows.length} l="Stays over the cap" /></div>
      {res.rows.map((r) => <div className="hub-card" key={r.room + r.start}>
        <div className="hub-card-top"><div className="hub-card-name">Room {r.room}{r.name ? ' · ' + r.name : ''}</div><div className={r.verdict === 'over' ? 'hub-bad' : r.verdict === 'zero' ? 'hub-warn' : 'hub-ok'}>{r.verdict === 'over' ? `🔴 Over-Charged · AED ${money(r.excess)}` : r.verdict === 'zero' ? '⚪ Zero-Value Posting' : '✓ Credited back'}</div></div>
        <div className="hub-meta">{r.nights} nights · {r.start} to {r.last} · cap date {r.capDate} (night 31){r.pastN ? ` · ${r.pastN} postings after the cap` : ''}{r.zeroN ? ` · ${r.zeroN} at AED 0` : ''}{r.adj ? ` · credits after the cap AED ${money(r.adj)}` : ''}</div>
        {r.dtcmNights != null && <div className="hub-meta">DTCM cross-check: {r.dtcmNights} nights, TD AED {money(r.dtcmFees)}{r.dtcmShort ? ' — DTCM shows this stay at 30 nights or fewer, verify the room before acting' : ''}</div>}
      </div>)}
      {!res.rows.length && <Caption>No stay in this journal runs past 30 consecutive nights with a charge after the cap. Nothing to fix.</Caption>}
      {res.rows.length > 0 && <div className="hub-actions"><CopyButton text={auditCopyText(res)} label="Copy flagged rooms" variant="secondary" compact /></div>}
    </>}
    {!res && <Caption>Results appear here as soon as the tax journal is loaded.</Caption>}
  </Group>;
}

/* ---------------- DTCM Reconciliation ---------------- */
const KIND_META = { add: ['Add', 'In DTCM, missing in OPERA — post it in Opera', 'hub-bad'], reverse: ['Reverse', 'In OPERA, not in DTCM — remove it in Opera', 'hub-bad'], verify: ['Verify', 'Both sides present, amounts differ — check the reservation first', 'hub-warn'] };
export function DtcmReconPage() {
  const [codes] = useLocalState('hub.tdcode.v1', '7510');
  const [dtcm, setDtcm] = useInbox('dtcm');
  const [journal, setJournal] = useInbox('journal');
  const [tax, setTax] = useInbox('tax');
  const [done, setDone] = useLocalState('hub.dtcmrecon.done.v1', { day: '', keys: [] });
  const [err, setErr] = useState('');
  const today = dubaiToday();
  const doneKeys = done && done.day === today && Array.isArray(done.keys) ? done.keys : [];
  const toggle = (k) => setDone({ day: today, keys: doneKeys.includes(k) ? doneKeys.filter((x) => x !== k) : [...doneKeys, k] });
  const onFiles = async (fs) => { setErr(''); for (const f of fs) { try { const [k, r] = await readKind(f); if (k === 'dtcm') { setDtcm(r); stashChecks('dtcm', r); } else if (k === 'journal') { setJournal(r); stashChecks('journal', r); } else { setTax(r); stashChecks('tax', r); } } catch (e) { setErr(e && e.message ? e.message : 'could not be read'); } } };
  const res = useMemo(() => (dtcm && journal && journal.rows ? reconCompute(dtcm, journal.rows, codes) : null), [dtcm, journal, codes]);
  const long = useMemo(() => (tax && tax.rows ? longStays(tax.rows, codes) : []), [tax, codes]);
  const sample = () => { setErr(''); const d = sampleDtcm(); const j = { rows: sampleJournalRows(), period: 'sample', code: '7510' }; setDtcm(d); setJournal(j); stashChecks('dtcm', d); stashChecks('journal', j); };
  return <Group label="DTCM reconciliation">
    <Paragraph>The DTCM Hotel Transaction Report against the OPERA journal, Tourism Dirham only (code {codes}, set on the TD 30-day audit page). Totals per room, compared on this device: green means the two sides match, amber means check the listed rooms, red means corrections are needed.</Paragraph>
    <details className="hub-more"><summary>How to get the files</summary>
      <Paragraph>1. DTCM portal: Hotel Transaction Report, exported as XML (HotelTransactionReport_Dynamic.xml).<br />2. OPERA: the journal by transaction code (finjrnlbytrans) as Delimited Data (.txt) for the same period.<br />3. Optional: the tax journal (finjrnlbytax) adds a long-stay note under the result.<br />Drop the files below, or anywhere on the app — they are recognised by name and content.</Paragraph>
    </details>
    <Zone title="Drop the DTCM report (.xml) and the OPERA journal (.txt)" onFiles={onFiles}>
      <Pick label="DTCM report (.xml)" accept=".xml" onFile={(f) => onFiles([f])} />
      <Pick label="OPERA journal (.txt)" accept=".txt,.csv" onFile={(f) => onFiles([f])} />
      <FileButton variant="secondary" compact onClick={sample}>Try with sample data</FileButton>
    </Zone>
    {err && <Callout title="Could not read that file" tone="warning">{err}</Callout>}
    <Caption>{dtcm ? `DTCM loaded: ${dtcm.count} stays, ${Object.keys(dtcm.rooms).length} rooms. ` : 'DTCM report: not loaded yet. '}{journal ? `OPERA journal loaded: ${journal.rows.length} postings${journal.period ? ', ' + journal.period : ''}.` : 'OPERA journal: not loaded yet.'}</Caption>
    {res && <>
      <div className={res.verdict === 'green' ? 'hub-ok' : res.verdict === 'amber' ? 'hub-warn' : 'hub-bad'}>{res.verdict === 'green' ? `✓ OPERA matches DTCM on Tourism Dirham for all ${res.matches} rooms.` : res.verdict === 'amber' ? `Check the listed rooms: ${res.actions.length} amount difference${res.actions.length === 1 ? '' : 's'}, ${res.matches} rooms match.` : `Corrections needed: ${res.actions.filter((a) => a.kind !== 'verify').length} rooms to add or reverse, ${res.actions.filter((a) => a.kind === 'verify').length} to verify, ${res.matches} rooms match.`}</div>
      {['add', 'reverse', 'verify'].map((kind) => { const list = res.actions.filter((a) => a.kind === kind); if (!list.length) return null; const [title, sub] = KIND_META[kind]; return <div key={kind}>
        <Paragraph><b>{title}</b> — {sub} ({list.length})</Paragraph>
        {list.map((a) => { const k = kind + ':' + a.room; const isDone = doneKeys.includes(k); return <div className="hub-card" key={k} style={isDone ? { opacity: 0.55 } : undefined}>
          <div className="hub-card-top"><div className="hub-card-name">Room {a.room}</div><label className="hub-check"><input type="checkbox" checked={isDone} onChange={() => toggle(k)} /> Done</label></div>
          <div className="hub-meta">DTCM AED {money(a.dtcm)} · OPERA AED {money(a.opera)}{kind === 'verify' ? ` · difference AED ${money(Math.abs(a.diff))}` : ''}</div>
        </div>; })}
      </div>; })}
      {!res.actions.length && <Caption>Nothing to add, reverse or verify.</Caption>}
      {long.length > 0 && <Callout title={`Long stay: ${long.length} room${long.length === 1 ? '' : 's'} past 30 nights in the tax journal`} tone="note">{long.map((s) => `Room ${s.room} at ${s.nights} nights`).join(' · ')}. Tourism Dirham stops after night 30 — the TD 30-day audit page has the amounts.</Callout>}
    </>}
    {!res && <Caption>Load both files and the comparison appears here. Ticks are kept on this device for today only.</Caption>}
  </Group>;
}

/* ---------------- No-Show Tracker ---------------- */
const NS_HEAD = ['Room', 'Conf', 'Name', 'Arrival date', 'Nights', 'Rate'];
export function NoShowPage() {
  const [data, setData] = useInbox('noshow');
  const [err, setErr] = useState('');
  const onFile = async (f) => { setErr(''); try { let text = ''; if (/\.pdf$/i.test(f.name)) text = await pdfToText(await f.arrayBuffer()); else text = await f.text(); const r = parseNoShow(text); setData(r); stashChecks('noshow', r); } catch (e) { setErr(e && e.message ? e.message : 'could not be read'); } };
  const rows = (data && data.rows) || [];
  const tsv = toTsv([NS_HEAD, ...rows.map((r) => [r.room, r.conf, r.name, r.arr, r.nights, r.rate])]);
  const download = () => downloadBlob(buildXlsx([{ name: 'No-shows', rows: [NS_HEAD, ...rows.map((r) => [r.room, r.conf, r.name, r.arr, r.nights, r.rate])], widths: [8, 14, 30, 13, 8, 10], boldRows: new Set([0]) }]), 'No-Shows.xlsx');
  return <Group label="No-show tracker">
    <Paragraph>Drop the OPERA NA40 No Shows PDF and the no-show rows become a table you can copy straight into Excel. The rows are read on this device and kept in this page only — never synced or stored anywhere else.</Paragraph>
    <details className="hub-more"><summary>How to get the file</summary>
      <Paragraph>In OPERA: Night Audit → Reports → NA40 No Shows → export as PDF. Drop it below, or anywhere on the app.</Paragraph>
    </details>
    <Zone title="Drop the NA40 No Shows PDF" onFiles={(fs) => fs.forEach(onFile)}>
      <Pick label="NA40 PDF" accept=".pdf,.txt" onFile={onFile} />
      <FileButton variant="secondary" compact onClick={() => { setErr(''); setData(sampleNoShow()); }}>Try with sample data</FileButton>
    </Zone>
    {err && <Callout title="Could not read that file" tone="warning">{err}</Callout>}
    {data && <>
      <div className="hub-stat"><Stat n={data.total} l="No-show guests" />{data.unread ? <Stat n={data.unread} l="Lines not read" /> : null}</div>
      {data.unread > 0 && <Callout title={`${data.unread} line${data.unread === 1 ? '' : 's'} could not be read`} tone="warning">The NA40 layout varies, and those lines had a date but no readable room or confirmation number. The count above is the rows that were read — check the PDF for the rest.</Callout>}
      {rows.length > 0 && <div className="hub-wide"><table className="hub-table"><thead><tr>{NS_HEAD.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>
        {rows.map((r, i) => <tr key={i}><td>{r.room}</td><td>{r.conf}</td><td>{r.name}</td><td>{r.arr}</td><td>{r.nights}</td><td>{r.rate}</td></tr>)}
      </tbody></table></div>}
      {!rows.length && <Caption>No no-show rows could be read from that file.</Caption>}
      {rows.length > 0 && <div className="hub-actions"><CopyButton text={tsv} label="Copy for Excel" variant="secondary" compact /><FileButton variant="secondary" compact onClick={download}>Download .xlsx</FileButton></div>}
    </>}
    {!data && <Caption>No NA40 file loaded yet.</Caption>}
  </Group>;
}
