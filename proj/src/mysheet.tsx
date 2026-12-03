// @ts-nocheck
import React, { useMemo, useState } from 'react';
import { Callout, FileButton, Group, Paragraph, Caption, CopyButton } from '@instinct/files';
import { xlsxSheets } from './extract';
import { parseCheckins } from './checkin';
import { buildXlsx, downloadBlob, toTsv } from './xlsxwrite';
import { monthlyReport, monthlySheets } from './monthly';
import { cleanLog, repeatGuests } from './clean';

const MTABS = ['Overview', 'Cleaning', 'Compare months', 'Repeat guests'];
const MINFO = {
  'Overview': 'This month in numbers: nationalities, purpose of stay, booking source, how guests heard, busiest days.',
  'Cleaning': 'What was changed in your copy, and what was left alone.',
  'Compare months': 'What went up or down between two months.',
  'Repeat guests': 'Guests who checked in more than once.',
};
const myMONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const mymonthLabel = (m) => `${myMONTHS[+m.slice(5, 7) - 1] || m} ${m.slice(0, 4)}`;
const mypct = (n, t) => (t ? Math.round((n / t) * 1000) / 10 : 0);

function MyDrop({ onFiles, busy, loaded }) {
  const [over, setOver] = useState(false);
  const take = (list) => { const fs = [...(list || [])]; if (fs.length) onFiles(fs); };
  return <div className={'hub-drop' + (over ? ' is-over' : '') + (loaded ? ' is-compact' : '')}
    onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
    onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer && e.dataTransfer.files); }}>
    <div className="hub-drop-title">{busy ? 'Reading…' : loaded ? 'Add another month' : 'Drop your monthly check-in workbook here'}</div>
    {!loaded && <div className="hub-meta">Excel (.xlsx) with one sheet per day. You can add several months. Everything is read in this page, nothing is uploaded.</div>}
    <label className="file-button hub-pick" data-variant="primary" data-compact="true">Choose files
      <input type="file" multiple accept=".xlsx,.xlsm" aria-label="Choose workbook files" onChange={(e) => { take(e.target.files); e.target.value = ''; }} />
    </label>
  </div>;
}
const MyStat = ({ n, l }) => <div><b>{n}</b><span>{l}</span></div>;
const MyFold = ({ k, title, count, open = true, children, why }) => <details className="hub-sec hub-fold" data-k={k} open={open ? true : undefined}><summary className="hub-h3"><span className="hub-sum-t">{title}</span>{count != null && <span className="hub-count">{count}</span>}</summary><div className="hub-fold-body">{why && <p className="hub-why">{why}</p>}{children}</div></details>;
const MyRows = ({ c }) => <>{c.list.slice(0, 10).map((e) => <div className="hub-row" key={e.key} style={{ gridTemplateColumns: '1fr auto auto' }}><span className="hub-reason" style={{ color: 'var(--ds-ink)' }}>{e.label}</span><b>{e.n}</b><span className="hub-pill">{e.pct}%</span></div>)}{c.list.length > 10 && <Caption>Top 10 of {c.list.length}. The Excel has all of them.</Caption>}</>;

function myleftover(rep) { return Object.entries(rep.clean).filter(([k, g]) => g.length && k !== 'Nationality'); }

function mycompare(a, b) {
  const labels = new Map(); const add = (c, i) => c.list.forEach((e) => { const x = labels.get(e.key) || { label: e.label, n: [0, 0] }; x.n[i] = e.n; labels.set(e.key, x); });
  const out = {};
  for (const f of ['nat', 'purpose', 'source', 'heard']) { labels.clear(); add(a[f], 0); add(b[f], 1); out[f] = [...labels.values()].map((x) => ({ label: x.label, a: x.n[0], b: x.n[1], pa: mypct(x.n[0], a[f].total), pb: mypct(x.n[1], b[f].total), d: x.n[1] - x.n[0] })).sort((p, q) => Math.abs(q.d) - Math.abs(p.d) || q.b - p.b); }
  return out;
}

function mybuildWorkbook(logs, cleaned, reps, repeats, asRows) {
  const all = cleaned.flatMap((c) => c.rows);
  const H = ['Day sheet', 'Date', 'Room', 'Confirmation No.', 'Name', 'Purpose of Stay', 'Night of Stay', 'Nationality', 'Origin of Travel', 'Email', 'Booking Source', 'How you hear about us'];
  const data = [H, ...all.map((r) => [r.sheet, r.dateText, r.room, r.conf, r.name, r.purpose, r.nights, r.nat, r.origin, r.email, r.source, r.heard])];
  const uniq = (f) => [...new Set(all.map((r) => r[f]).filter((v) => v && !/@/.test(v)))].sort((a, b) => a.localeCompare(b));
  const lc = [...new Set(logs.flatMap((l) => l.lists.countries))]; const lp = [...new Set(logs.flatMap((l) => l.lists.purposes))];
  const cols = [lc.length ? lc : uniq('nat'), lp.length ? lp : uniq('purpose'), uniq('source'), uniq('heard')];
  const n = Math.max(...cols.map((c) => c.length), 1);
  const lists = [['Nationality', 'Purpose of Stay', 'Booking Source', 'How you hear about us'], ...Array.from({ length: n }, (_, i) => cols.map((c) => c[i] || ''))];
  const last = data.length + 200; const L = (c, len) => `Lists!$${c}$2:$${c}$${Math.max(len, 1) + 1}`;
  const validations = [{ sqref: `F2:F${last}`, formula: L('B', cols[1].length) }, { sqref: `H2:H${last}`, formula: L('A', cols[0].length) }, { sqref: `K2:K${last}`, formula: L('C', cols[2].length) }, { sqref: `L2:L${last}`, formula: L('D', cols[3].length) }];
  const log = [['Day sheet', 'Row', 'Field', 'Was', 'Now', 'Why'], ...cleaned.flatMap((c) => c.log).map((x) => [x.sheet, x.row, x.field, x.from, x.to, x.rule])];
  const left = [['Day sheet', 'Row', 'Field', 'Value', 'Why left as is'], ...cleaned.flatMap((c) => c.untouched).map((x) => [x.sheet, x.row, x.field, x.value, x.why])];
  const sheets = [{ name: 'Cleaned data', rows: data, widths: [12, 10, 7, 14, 28, 14, 8, 18, 16, 30, 18, 20], boldRows: new Set([0]), validations },
    { name: 'Change log', rows: log, widths: [12, 6, 20, 26, 26, 50], boldRows: new Set([0]) },
    { name: 'Not touched', rows: left, widths: [12, 6, 20, 30, 50], boldRows: new Set([0]) },
    { name: 'Lists', rows: lists, widths: [24, 18, 24, 24], boldRows: new Set([0]) }];
  const cur = reps[reps.length - 1];
  if (cur) monthlySheets(cur.rep, mymonthLabel(cur.month)).forEach((s) => sheets.push(s));
  const rg = [['Name', 'Check-ins', 'Day sheets', 'Nationality', 'Email'], ...repeats.map((e) => [e.name, e.stays.length, e.stays.join(', '), e.nat, e.email])];
  sheets.push({ name: 'Repeat guests', rows: rg, widths: [30, 10, 50, 18, 30], boldRows: new Set([0]) });
  if (reps.length > 1) {
    const a = reps[reps.length - 2], b = reps[reps.length - 1]; const cmp = mycompare(a.rep, b.rep); const R = []; const bd = new Set();
    R.push([`${mymonthLabel(a.month)} against ${mymonthLabel(b.month)}`]); bd.add(0);
    [['nat', 'Nationality'], ['purpose', 'Purpose of Stay'], ['source', 'Booking Source'], ['heard', 'How you hear about us']].forEach(([f, t]) => { R.push([]); bd.add(R.length); R.push([t, mymonthLabel(a.month), '%', mymonthLabel(b.month), '%', 'Change']); bd.add(R.length - 1); cmp[f].forEach((x) => R.push([x.label, x.a, x.pa, x.b, x.pb, x.d])); });
    sheets.push({ name: 'Month vs month', rows: R, widths: [30, 14, 8, 14, 8, 10], boldRows: bd });
  }
  return asRows ? sheets : buildXlsx(sheets);
}

export function MySheet() {
  const [logs, setLogs] = useState([]); const [items, setItems] = useState([]); const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('Overview'); const [mi, setMi] = useState(-1);
  const onFiles = async (files) => {
    setBusy(true); const out = [];
    for (const f of files) {
      try {
        if (!/\.xls[xm]$/i.test(f.name)) throw new Error('Only .xlsx workbooks are read here.');
        const sheets = await xlsxSheets(await f.arrayBuffer());
        if (!sheets.some((s) => /^\d{2}\.\d{2}\.\d{4}$/.test(s.name.trim()))) throw new Error('No day sheets (like 01.11.2026) found.');
        const res = parseCheckins(sheets); const month = res.rows.length ? res.rows[0].sheetIso.slice(0, 7) : '';
        if (!month) throw new Error('No check-in rows found.');
        setLogs((old) => [...old.filter((l) => l.month !== month), { ...res, month }].sort((a, b) => a.month.localeCompare(b.month)));
        out.push({ name: f.name, label: `${mymonthLabel(month)}: ${res.rows.length} rows from ${res.perSheet.length} day sheets` });
      } catch (e) { out.push({ name: f.name, error: e.message || 'Could not read this file.' }); }
    }
    setItems((old) => [...out, ...old].slice(0, 8)); setBusy(false);
  };
  const demo = () => {
    const N = ['Alex Sample', 'Sam Example', 'Jo Testname', 'Pat Demo', 'Kim Fakeman', 'Lee Invented'];
    const rows = []; const d = ['02', '05', '09', '14', '20', '27'];
    d.forEach((day, k) => N.forEach((n, j) => { if ((k + j) % 3 === 0 || (j === 0) || (j === 1 && k < 3)) rows.push({ sheet: `${day}.11.2026`, sheetIso: `2026-11-${day}`, dateText: `${day}.11.2026`, room: String(300 + j * 7 + k), conf: String(1000 + k * 10 + j), name: n, purpose: 'Leisure', nights: '1', nat: 'UAE', origin: 'Dubai', email: '', source: 'Booking.com', heard: 'Online' }); }));
    setLogs([{ rows, lists: {}, perSheet: [], month: '2026-11' }]); setItems([{ name: 'Fake demo', label: 'Invented data, not real guests' }]);
  };
  const cleaned = useMemo(() => logs.map((l) => cleanLog(l.rows, l.lists)), [logs]);
  const reps = useMemo(() => logs.map((l, i) => ({ month: l.month, rep: monthlyReport(cleaned[i].rows) })), [logs, cleaned]);
  const repeats = useMemo(() => repeatGuests(logs.map((l, i) => ({ rows: cleaned[i].rows }))), [logs, cleaned]);
  const idx = mi >= 0 && mi < logs.length ? mi : logs.length - 1;
  const cur = reps[idx]; const cl = cleaned[idx];
  const totalChanges = cleaned.reduce((a, c) => a + c.log.length, 0);
  const grouped = useMemo(() => { const m = new Map(); (cl ? cl.log : []).forEach((x) => { const k = `${x.field}|${x.from}|${x.to}`; const e = m.get(k) || { ...x, n: 0 }; e.n++; m.set(k, e); }); return [...m.values()].sort((a, b) => b.n - a.n); }, [cl]);
  const left = cl ? cl.untouched : [];
  return <>
    <p className="hub-meta">Your own analysis. It is built only from what you drop here, kept apart from the hotel sheet, and never saved.</p>
    <div className="hub-actions"><FileButton variant="secondary" compact onClick={demo}>Show fake demo</FileButton></div>
    <MyDrop onFiles={onFiles} busy={busy} loaded={logs.length > 0} />
    {items.length > 0 && <div className="hub-loaded">{items.map((it, i) => <div key={i} className={'hub-chip' + (it.error ? ' is-bad' : '')}><b>{it.error ? '!' : '✓'}</b><span><i>{it.name}</i>{it.error ? it.error : it.label}</span></div>)}</div>}
    {logs.length > 0 && <>
      {repeats.length > 0 && <button type="button" className="hub-repeat-banner" onClick={() => setTab('Repeat guests')}><b>{repeats.length}</b><span>guests came more than once. Tap to see who and how many times.</span></button>}
      <div className="hub-actions"><CopyButton variant="primary" compact label="Copy cleaned sheet (paste into Excel)" text={toTsv(mybuildWorkbook(logs, cleaned, reps, repeats, true)[0].rows)} />
        <CopyButton variant="secondary" compact label="Copy repeat guests" text={toTsv([['Name', 'Check-ins', 'Day sheets', 'Rooms', 'Nationality', 'Email'], ...repeats.map((e) => [e.name, e.stays.length, e.stays.join(', '), e.rooms.join(', '), e.nat, e.email])])} /></div>
      <Caption>Downloads are blocked inside this page, so copy and paste into Excel or Google Sheets instead (click a cell, paste). The change log and other sheets are on the tabs below.</Caption>
      {logs.length > 1 && <div className="hub-bar"><label className="hub-label" htmlFor="mm">Month shown</label><select id="mm" value={idx} onChange={(e) => setMi(+e.target.value)}>{logs.map((l, i) => <option key={l.month} value={i}>{mymonthLabel(l.month)}</option>)}</select></div>}
      <nav className="hub-subnav" aria-label="Sections">{MTABS.map((t) => <button key={t} type="button" aria-current={tab === t ? 'page' : undefined} onClick={() => setTab(t)}>{t}</button>)}</nav>
      <p className="hub-purpose">{MINFO[tab]}</p>
    </>}
    {logs.length > 0 && tab === 'Overview' && cur && <Group label={mymonthLabel(cur.month)}>
      <div className="hub-stat hub-stat3"><MyStat n={cur.rep.total} l="Check-ins" /><MyStat n={cur.rep.walk} l="Walk-ins" /><MyStat n={cur.rep.total ? mypct(cur.rep.walk, cur.rep.total) + '%' : '0%'} l="Walk-in share" /></div>
      <Caption>Counts use the cleaned values. Percentages are of the rows that have an answer.</Caption>
      <MyFold k="names" title="Nationality" count={cur.rep.nat.total}><Caption>{cur.rep.nat.blank} blank.</Caption><MyRows c={cur.rep.nat} /></MyFold>
      <MyFold k="guest" title="Purpose of Stay" count={cur.rep.purpose.total}><Caption>{cur.rep.purpose.blank} blank.</Caption><MyRows c={cur.rep.purpose} /></MyFold>
      <MyFold k="long" title="Booking Source" count={cur.rep.source.total}><Caption>{cur.rep.source.blank} blank.</Caption><MyRows c={cur.rep.source} /></MyFold>
      <MyFold k="names" title="How you hear about us" count={cur.rep.heard.total}><Caption>{cur.rep.heard.blank} blank.</Caption><MyRows c={cur.rep.heard} /></MyFold>
      <MyFold k="money" title="Still looks inconsistent" count={myleftover(cur.rep).reduce((a, [, g]) => a + g.length, 0)} open={myleftover(cur.rep).length > 0} why="After cleaning, these spellings still look alike but were not merged because it was not safe to guess. Decide in your sheet.">
        {!myleftover(cur.rep).length && <Caption>Nothing found.</Caption>}
        {myleftover(cur.rep).map(([f, g]) => <div key={f}><label className="hub-label">{f}</label>{g.map((grp, i) => <div className="hub-meta" key={i}>{grp.map((x) => `${x.text} (${x.n})`).join('  |  ')}</div>)}</div>)}</MyFold>
      <MyFold k="long" title="Busiest days" open={false}>{cur.rep.busiest.map((d) => <div className="hub-meta" key={d.sheet}>{d.sheet}: {d.n} check-ins</div>)}</MyFold>
    </Group>}
    {logs.length > 0 && tab === 'Cleaning' && cl && <Group label="Cleaning">
      <div className="hub-stat hub-stat3"><MyStat n={cl.log.length} l="Values changed" /><MyStat n={cl.changedRows} l="Rows touched" /><MyStat n={cl.untouched.length} l="Left as is" /></div>
      <Caption>{mymonthLabel(cur.month)}. All months together: {totalChanges} values changed. The full list is in the Excel (Change log and Not touched sheets).</Caption>
      <MyFold k="guest" title="What was changed" count={grouped.length} why="Grouped by the same change. Rules: known spellings (Web to Website, Walk In to Walk-in), the most common spelling when answers look the same, and nationality or purpose matched to your Lists sheet.">
        {grouped.slice(0, 40).map((x, i) => <div className="hub-row" key={i} style={{ gridTemplateColumns: '1fr auto' }}><span className="hub-reason" style={{ color: 'var(--ds-ink)' }}>{x.field}: {x.from} to {x.to}<br /><small>{x.rule}</small></span><b>{x.n}</b></div>)}
        {grouped.length > 40 && <Caption>First 40 of {grouped.length} shown. The Excel has all of them.</Caption>}</MyFold>
      <MyFold k="money" title="Left as is" count={left.length} open={false} why="Not changed: values not in your Lists, values that look like they belong to another column, and rows with problems.">
        {left.slice(0, 40).map((x, i) => <div className="hub-meta" key={i}>{x.sheet} row {x.row}, {x.field}{x.value ? `: ${x.value}` : ''}. {x.why}.</div>)}
        {left.length > 40 && <Caption>First 40 of {left.length} shown. The Excel has all of them.</Caption>}</MyFold>
    </Group>}
    {logs.length > 0 && tab === 'Compare months' && <Group label="Compare months">
      {reps.length < 2 ? <Callout title="Add a second month" tone="note">Drop another month's workbook above to see what went up or down.</Callout> : (() => {
        const a = reps[reps.length - 2], b = reps[reps.length - 1]; const cmp = mycompare(a.rep, b.rep);
        return <><Paragraph>{mymonthLabel(a.month)} against {mymonthLabel(b.month)} (the two latest months loaded).</Paragraph>
          {[['purpose', 'Purpose of Stay'], ['nat', 'Nationality'], ['source', 'Booking Source'], ['heard', 'How you hear about us']].map(([f, t]) => <MyFold k="guest" title={t} key={f} open={f === 'purpose'}>
            {cmp[f].slice(0, 10).map((x) => <div className="hub-row" key={x.label} style={{ gridTemplateColumns: '1fr auto auto' }}><span className="hub-reason" style={{ color: 'var(--ds-ink)' }}>{x.label}<br /><small>{x.a} ({x.pa}%) to {x.b} ({x.pb}%)</small></span><b>{x.b}</b><span className="hub-pill">{x.d > 0 ? '+' : ''}{x.d}</span></div>)}</MyFold>)}</>;
      })()}
    </Group>}
    {logs.length > 0 && tab === 'Repeat guests' && <Group label="Repeat guests">
      <Paragraph>{repeats.length} guests with more than one check-in across the {logs.length} month{logs.length > 1 ? 's' : ''} loaded. Matched by the same name (title and word order ignored). Two different people with the same name would be counted as one, so check before using it for offers.</Paragraph>
      <div className="hub-td">{repeats.map((e, i) => <div className="hub-rep-row" key={i}><b>{e.stays.length}x</b><span className="hub-rep-name">{e.name}</span><span>{e.pairs.join(', ')}{e.nat ? ` · ${e.nat}` : ''}</span></div>)}</div>
    </Group>}
  </>;
}
