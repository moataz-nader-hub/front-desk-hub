// @ts-nocheck
import React, { useMemo, useState } from 'react';
import { Callout, Caption, CopyButton, FileButton, Paragraph } from '@instinct/files';

const MCOLS = [['room', 'Room', 56], ['conf', 'Confirmation No.', 108], ['name', 'Name', 160], ['purpose', 'Purpose of Stay', 92], ['nights', 'Nights', 52], ['nat', 'Nationality', 110], ['origin', 'Origin of Travel', 110], ['email', 'Email', 170], ['source', 'Booking Source', 110], ['heard', 'How you hear about us', 130]];
const MALIAS = { gb: 'United Kingdom', uk: 'United Kingdom', us: 'United States', usa: 'United States', sy: 'Syria', uae: 'United Arab Emirates', 'n/a': 'Not stated', 'agoda.com': 'Agoda', agioda: 'Agoda', 'booking.com vcc': 'Booking.com', booking: 'Booking.com', 'walk in': 'Walk-in', walkin: 'Walk-in', 'walk-in': 'Walk-in', corpro: 'Corporate', 'ctrip.com': 'Ctrip', 'ctrip..com': 'Ctrip', expedia: 'Expedia', 'expedia.com': 'Expedia', mmt: 'MakeMyTrip', makemytrip: 'MakeMyTrip', 'makemytrip.com': 'MakeMyTrip', 'make my trip': 'MakeMyTrip', ext: 'Extension', exnsion: 'Extension', entension: 'Extension', web: 'Website', webside: 'Website', wabsite: 'Website', waebsite: 'Website', 'through booker': 'Booker' };
const mPretty = (s) => String(s).trim().toLowerCase().replace(/(^|[\s(-])([a-z\u00e0-\u024f])/g, (m, a, b) => a + b.toUpperCase());
const mFix = (v) => { const t = String(v || '').trim(); if (!t) return ''; if (/@/.test(t)) return 'Not stated'; const k = t.toLowerCase(); if (MALIAS[k]) return MALIAS[k]; if (/^booking\.com$/i.test(t)) return 'Booking.com'; if (/^all\.com$/i.test(t)) return 'All.com'; return mPretty(t); };
const mTally = (rows, f) => { const m = new Map(); rows.forEach((r) => { const v = f(r); if (!v) return; m.set(v, (m.get(v) || 0) + 1); }); return [...m].map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)); };
const MDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const mBlank = () => ({ room: '', conf: '', name: '', purpose: '', nights: '', nat: '', origin: '', email: '', source: '', heard: '' });
const mIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function mParsePaste(text) {
  const out = [];
  text.replace(/\r/g, '').split('\n').forEach((line) => {
    if (!line.trim()) return;
    const c = line.split('\t').map((x) => x.trim()); if (c.length < 4) return;
    if (/^(day|room)$/i.test(c[0]) && /^(date|confirmation)/i.test(c[1])) return;
    const off = c.length >= 12 ? 2 : 0; const g = (i) => c[off + i] || '';
    const r = { day: off ? c[0] : '', date: off ? c[1] : '', room: g(0), conf: g(1), name: g(2), purpose: g(3), nights: g(4), nat: g(5), origin: g(6), email: g(7), source: g(8), heard: g(9) };
    if (Object.values(r).some(Boolean)) out.push(r);
  });
  return out;
}
const MDEMO = (() => {
  const n = [['India', 'Business', 2, 'Booking.com', 'Website'], ['United States', 'Leisure', 3, 'Agoda', 'Online'], ['GB', 'Business', 1, 'All.com', 'Regular Guest'], ['Algeria', 'Business', 4, 'Walk in', 'Website'], ['Turkey', 'Leisure', 2, 'booking.com', 'Online'], ['India', 'Business', 1, 'Corpro', 'Regular guest'], ['France', 'Leisure', 5, 'Ctrip', 'Webside'], ['US', 'Business', 2, 'Walkin', '']];
  return n.map((x, i) => ({ day: '', date: '', room: String(201 + i * 7), conf: String(523000000 + i * 137), name: `Guest ${String(i + 1).padStart(3, '0')}`, purpose: x[1], nights: String(x[2]), nat: x[0], origin: x[0], email: '', source: x[3], heard: x[4] }));
})();

function MBars({ list, max = 8 }) {
  if (!list.length) return <Caption>Nothing yet.</Caption>;
  return <div className="hub-stat-bars">{list.slice(0, max).map((e, i) => <div key={i}><span>{e.label}</span><i style={{ width: `${Math.max(6, Math.round((e.n / list[0].n) * 100))}%` }} /><b>{e.n}</b></div>)}</div>;
}

export function MonthSheet() {
  const [rows, setRows] = useState([]); const [date, setDate] = useState(mIso(new Date())); const [paste, setPaste] = useState(''); const [tab, setTab] = useState('Sheet');
  const dn = (s) => { const d = new Date(s + 'T00:00:00'); return isNaN(d) ? '' : MDAYS[d.getDay()]; };
  const toIso = (s) => { const t = String(s || '').trim(); let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return `${m[1]}-${m[2]}-${m[3]}`; m = t.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})/); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : ''; };
  const clean = useMemo(() => rows.map((r) => ({ ...r, natC: mFix(r.nat), purC: mFix(r.purpose), srcC: mFix(r.source), heardC: mFix(r.heard) })), [rows]);
  const set = (i, k, v) => setRows((o) => o.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const total = clean.length; const nights = clean.map((r) => (/^\d+$/.test(r.nights) ? +r.nights : 0)); const roomN = nights.reduce((a, b) => a + b, 0);
  const walk = clean.filter((r) => r.srcC === 'Walk-in').length;
  const nat = mTally(clean, (r) => r.natC); const pur = mTally(clean, (r) => r.purC); const src = mTally(clean, (r) => r.srcC); const heard = mTally(clean, (r) => r.heardC);
  const perDay = mTally(clean, (r) => toIso(r.date)).sort((a, b) => a.label.localeCompare(b.label));
  const nameKey = (n) => String(n || '').toLowerCase().replace(/[.,]/g, ' ').split(/\s+/).filter((w) => w && !['mr', 'mrs', 'ms', 'miss', 'dr'].includes(w)).sort().join(' ');
  const stays = new Map(); clean.forEach((r) => { const k = nameKey(r.name); if (k) { const e = stays.get(k) || { name: r.name, n: 0 }; e.n++; stays.set(k, e); } });
  const repeat = [...stays.values()].filter((e) => e.n > 1).sort((a, b) => b.n - a.n).slice(0, 8);
  const missing = (r) => [!r.purpose && 'Purpose', !/^\d+$/.test(r.nights) && 'Nights', !r.nat && 'Nationality', !r.source && 'Booking Source', !toIso(r.date) && 'Date'].filter(Boolean);
  const bad = clean.map((r, i) => ({ r, i, m: missing(r) })).filter((x) => x.m.length);
  const longest = [...clean].filter((r) => /^\d+$/.test(r.nights)).sort((a, b) => +b.nights - +a.nights).slice(0, 5);
  const tsv = clean.map((r) => [r.day || dn(toIso(r.date)), toIso(r.date) || r.date, r.room, r.conf, r.name, r.purpose, r.nights, r.nat, r.origin, r.email, r.source, r.heard].map((v) => String(v == null ? '' : v).replace(/[\t\r\n]+/g, ' ').trim()).join('\t')).join('\n');
  const summary = [`Month so far: ${total} check-ins over ${perDay.length} days, ${walk} walk-ins${total ? ` (${Math.round((walk / total) * 100)}%)` : ''}`, `${roomN} room nights${total ? `, average ${(roomN / total).toFixed(1)}` : ''}`, nat.length ? 'Nationalities: ' + nat.slice(0, 10).map((e) => `${e.label} ${e.n}`).join(', ') : '', pur.length ? 'Purpose: ' + pur.map((e) => `${e.label} ${e.n}`).join(', ') : '', src.length ? 'Source: ' + src.slice(0, 8).map((e) => `${e.label} ${e.n}`).join(', ') : ''].filter(Boolean).join('\n');
  const addPasted = () => { const add = mParsePaste(paste).map((r) => ({ ...r, date: toIso(r.date) || date, day: r.day || dn(toIso(r.date) || date) })); if (add.length) { setRows((o) => [...o, ...add]); setPaste(''); } };
  const MC = [['date', 'Date', 100], ...MCOLS];
  return <div>
    <Paragraph>Add each day's rows under the last one. The whole month builds up here, with the month's numbers. When you are done, copy all rows into your monthly Excel. Nothing is saved: reloading the hub clears this, so copy to Excel first.</Paragraph>
    <div className="hub-bar"><div className="hub-seg">{['Sheet', 'Statistics'].map((t) => <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}>{t}</button>)}</div></div>
    {tab === 'Sheet' && <div>
      <label className="hub-label" htmlFor="ms-p">Paste the day's rows (from the daily page, the hub or Excel)</label>
      <textarea id="ms-p" className="hub-box" spellCheck={false} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={'Paste rows here: the 12 log columns, or the 10 columns from Room on'} />
      <div className="hub-bar"><label>Date for rows without one<br /><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label></div>
      <div className="hub-actions"><FileButton variant="primary" compact onClick={addPasted}>Add pasted rows</FileButton><FileButton variant="secondary" compact onClick={() => setRows((o) => [...o, { ...mBlank(), day: dn(date), date }])}>Add empty row</FileButton><FileButton variant="ghost" compact onClick={() => setRows(MDEMO.map((r, i) => ({ ...r, date: '2026-11-' + String(1 + (i % 4)).padStart(2, '0'), day: '' })))}>Show fake demo</FileButton><FileButton variant="ghost" compact onClick={() => setRows([])}>Clear all</FileButton></div>
      {total > 0 && <div className="hub-actions"><CopyButton text={tsv} label={`Copy all ${total} rows for the monthly Excel`} variant="primary" compact /></div>}
      {total === 0 ? <Callout title="No rows yet" tone="note">Paste a day's rows above, one day after another. Tap "Show fake demo" to see how it looks.</Callout> :
        <div className="hub-wide"><table className="hub-edit"><thead><tr><th>#</th>{MC.map(([k, l]) => <th key={k}>{l}</th>)}<th /></tr></thead><tbody>{clean.map((r, i) => <tr key={i} className={missing(r).length ? 'is-warn' : ''}><td>{i + 1}</td>{MC.map(([k, l, w]) => <td key={k}><input aria-label={l} style={{ width: w }} value={rows[i][k] || ''} onChange={(e) => set(i, k, e.target.value)} /></td>)}<td><button type="button" className="hub-x" aria-label="Delete row" onClick={() => setRows((o) => o.filter((_, j) => j !== i))}>x</button></td></tr>)}</tbody></table></div>}
    </div>}
    {tab === 'Statistics' && <div>
      {total === 0 ? <Callout title="No rows yet" tone="note">Add rows on the Sheet tab and the month's numbers appear here.</Callout> : <div>
        <div className="hub-stat"><div><b>{total}</b><span>Check-ins</span></div><div><b>{walk}</b><span>Walk-ins ({Math.round((walk / total) * 100)}%)</span></div><div><b>{roomN}</b><span>Room nights</span></div><div><b>{(roomN / total).toFixed(1)}</b><span>Average nights</span></div></div>
        <div className="hub-actions"><CopyButton text={summary} label="Copy numbers" variant="secondary" compact /></div>
        {bad.length > 0 && <Callout title={`${bad.length} row${bad.length === 1 ? '' : 's'} with missing fields`} tone="note">{bad.slice(0, 12).map((x) => `${x.r.room ? 'Room ' + x.r.room : 'Row ' + (x.i + 1)}: ${x.m.join(', ')}`).join(' · ')}</Callout>}
        <h4 className="hub-h4">Check-ins per day</h4><MBars list={perDay} max={31} />
        <h4 className="hub-h4">Nationalities</h4><MBars list={nat} max={10} />
        <h4 className="hub-h4">Purpose of stay</h4><MBars list={pur} />
        <h4 className="hub-h4">Booking source</h4><MBars list={src} />
        <h4 className="hub-h4">How guests heard about us</h4><MBars list={heard} />
        {longest.length > 0 && <div><h4 className="hub-h4">Longest stays</h4><Caption>{longest.map((r) => `Room ${r.room || '-'}: ${r.nights} nights${r.natC ? ', ' + r.natC : ''}`).join(' · ')}</Caption></div>}
        {repeat.length > 0 && <div><h4 className="hub-h4">Repeat guests this month</h4><Caption>{repeat.map((e) => `${e.name} ${e.n}`).join(' · ')}</Caption></div>}
        <Caption>Spellings are tidied for the count only (GB counts as United Kingdom). Your rows are not changed.</Caption>
      </div>}
    </div>}
  </div>;
}
