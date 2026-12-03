// @ts-nocheck
import React, { useMemo, useState } from 'react';
import { Callout, Caption, CopyButton } from '@instinct/files';
import { guestKey, cleanLog } from './clean';

const cap = (s) => String(s || '').trim().replace(/\b\w/g, (c) => c.toUpperCase());
const tally = (list, f) => { const m = new Map(); list.forEach((r) => { const raw = f(r); const k = String(raw || '').trim().toLowerCase(); if (!k) return; const e = m.get(k) || { label: cap(raw), n: 0 }; e.n++; m.set(k, e); }); return [...m.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)); };
const daysBetween = (a, b) => (a && b ? Math.round((Date.parse(b) - Date.parse(a)) / 86400000) : 0);

const DEMO = (() => {
  const nats = ['United Kingdom', 'India', 'Germany', 'Saudi Arabia', 'Russia', 'United Kingdom', 'India', 'Egypt', 'Germany', 'India'];
  const rows = []; const names = ['Doe, Jane', 'Roe, Sam', 'Poe, Alex', 'Lee, Kim', 'Ray, Pat', 'Fox, Jo', 'Gray, Max', 'Hill, Eli', 'Moon, Sky', 'Park, Ren', 'Stone, Dee', 'Wood, Ari'];
  for (let i = 0; i < 24; i++) rows.push({ name: names[i % 12], nat: nats[i % 10], nights: String(i === 3 ? 20 : 1 + (i % 5)), purpose: i % 3 ? 'Leisure' : 'Business', source: i % 4 ? 'Booking.com' : 'Walk-in', sheetIso: `2026-${i < 10 ? '10' : '11'}-${String(1 + (i % 27)).padStart(2, '0')}`, room: String(200 + i) });
  return rows;
})();

export function Stats({ hist, checkin, ar, dr }) {
  const [demo, setDemo] = useState(false); const [month, setMonth] = useState('All');
  const all = useMemo(() => {
    if (demo) return DEMO;
    const src = hist.length ? hist.map((h) => cleanLog(h.res.rows, h.res.lists).rows) : checkin ? [cleanLog(checkin.rows, checkin.lists).rows] : [];
    return src.flat();
  }, [demo, hist, checkin]);
  const months = useMemo(() => [...new Set(all.map((r) => r.sheetIso.slice(0, 7)))].sort(), [all]);
  const rows = month === 'All' ? all : all.filter((r) => r.sheetIso.slice(0, 7) === month);
  const nightsOf = (r) => (/^\d+$/.test(r.nights) ? +r.nights : 0);
  const withN = rows.filter((r) => nightsOf(r) > 0);
  const totalN = withN.reduce((s, r) => s + nightsOf(r), 0);
  const guests = new Set(rows.map((r) => guestKey(r.name)).filter(Boolean));
  const longest = [...withN].sort((a, b) => nightsOf(b) - nightsOf(a)).slice(0, 5);
  const nat = tally(rows, (r) => r.nat); const purpose = tally(rows, (r) => r.purpose); const src = tally(rows, (r) => r.source);
  const perMonth = months.map((m) => [m, all.filter((r) => r.sheetIso.slice(0, 7) === m).length]);
  const stays = new Map(); all.forEach((r) => { const k = guestKey(r.name); if (k && k.includes(' ')) { const e = stays.get(k) || { name: r.name, n: 0 }; e.n++; stays.set(k, e); } });
  const repeat = [...stays.values()].filter((e) => e.n > 1).sort((a, b) => b.n - a.n).slice(0, 5);
  const avg = withN.length ? Math.round((totalN / withN.length) * 10) / 10 : 0;
  const walk = rows.filter((r) => /walk/i.test(r.source || '')).length;
  const now = [];
  if (ar.recs.length) { const n = ar.recs.reduce((s, r) => s + (daysBetween(r.arr, r.dep) || 0), 0); now.push(`${ar.recs.length} arrivals loaded, ${n} room nights booked`); }
  if (dr.recs.length) now.push(`${dr.recs.length} departures loaded, ${dr.recs.reduce((s, r) => s + (r.nts || 0), 0)} nights stayed`);
  const bar = (list, max = 6) => <div className="hub-stat-bars">{list.slice(0, max).map((e, i) => <div key={i}><span>{e.label}</span><i style={{ width: `${Math.max(6, Math.round((e.n / list[0].n) * 100))}%` }} /><b>{e.n}</b></div>)}</div>;
  const raw = demo ? [] : (hist.length ? hist.map((h) => h.res.rows) : checkin ? [checkin.rows] : []).flat();
  const excelText = raw.map((r) => [r.day, r.sheetIso, r.room, r.conf, r.name, r.purpose, r.nights, r.nat, r.origin, r.email, r.source, r.heard].map((v) => String(v == null ? '' : v).replace(/[\t\r\n]+/g, ' ').trim()).join('\t')).join('\n');
  const text = [`Stats ${month === 'All' ? '' : month}`.trim(), `${rows.length} check-ins, ${guests.size} different guests`, `${totalN} room nights, average ${avg} nights`, nat.length ? 'Top nationalities: ' + nat.slice(0, 5).map((e) => `${e.label} ${e.n}`).join(', ') : '', purpose.length ? 'Purpose: ' + purpose.slice(0, 4).map((e) => `${e.label} ${e.n}`).join(', ') : ''].filter(Boolean).join('\n');
  return <div>
    {!all.length && <Callout title="Drop your monthly check-in log" tone="note">Statistics come from the check-in logs you load (Excel with one sheet per day). Arrivals and Departures add a live line on top. Nothing is stored: when you close the tab the numbers go.</Callout>}
    {raw.length > 0 && <div><div className="hub-actions"><CopyButton text={excelText} label={`Copy ${raw.length} rows for the Excel sheet`} variant="primary" compact /></div><Caption>Then open hotel-statistics-your-log.xlsx, go to the Data sheet, click cell A2 and paste (Ctrl+V). The charts fill by themselves.</Caption></div>}
    <div className="hub-actions"><button type="button" className="hub-chipbtn" onClick={() => { setDemo(!demo); setMonth('All'); }}>{demo ? 'Hide fake demo' : 'Show fake demo'}</button></div>
    {months.length > 1 && <div className="hub-seg">{['All', ...months].map((m) => <button key={m} type="button" aria-pressed={month === m} onClick={() => setMonth(m)}>{m}</button>)}</div>}
    {now.length > 0 && <Caption>{now.join(' · ')}</Caption>}
    {rows.length > 0 && <div>
      <div className="hub-stat"><div><b>{rows.length}</b><span>Check-ins{month === 'All' ? '' : ' in ' + month}</span></div><div><b>{guests.size}</b><span>Different guests</span></div><div><b>{totalN}</b><span>Room nights</span></div><div><b>{avg}</b><span>Average nights</span></div></div>
      <div className="hub-actions"><CopyButton text={text} label="Copy numbers" variant="secondary" compact /></div>
      {perMonth.length > 1 && <div><h4 className="hub-h4">By month</h4>{bar(perMonth.map(([m, n]) => ({ label: m, n })), 12)}</div>}
      <h4 className="hub-h4">Longest stays</h4>
      <div className="hub-need-list">{longest.map((r, i) => <div className="hub-need" key={i}><b>{nightsOf(r)}</b><span className="hub-need-name">{r.name}</span><span>{nightsOf(r) === 1 ? 'night' : 'nights'}{r.nat ? ', ' + cap(r.nat) : ''}</span></div>)}</div>
      {nat.length > 0 && <div><h4 className="hub-h4">Nationalities</h4>{bar(nat, 8)}</div>}
      {purpose.length > 0 && <div><h4 className="hub-h4">Purpose of stay</h4>{bar(purpose, 5)}</div>}
      {src.length > 0 && <div><h4 className="hub-h4">Booking source</h4>{bar(src, 6)}<Caption>{walk} walk-ins</Caption></div>}
      {repeat.length > 0 && <div><h4 className="hub-h4">Most repeat guests</h4><div className="hub-need-list">{repeat.map((e, i) => <div className="hub-need" key={i}><b>{e.n}</b><span className="hub-need-name">{e.name}</span><span>stays in the logs</span></div>)}</div></div>}
    </div>}
    <Caption>Counted from the check-in log rows exactly as written. Different spellings of one nationality count separately, so clean the sheet first. Guests are matched by full name.</Caption>
  </div>;
}
