// @ts-nocheck
import React, { useMemo, useState } from 'react';
import { Callout, Caption, CopyButton } from '@instinct/files';
import { guestKey, cleanLog } from './clean';
import { findNeeds } from './needs';
import { findTonight } from './tonight';
import { findUpgrades } from './upgrades';
import { show } from './parse';

const k0 = (x) => String(x || '').replace(/^0+(?=\d)/, '');
const TITLE = /^(mr|mrs|ms|miss|mstr|dr|prof)\.?\s+/i;

// Past stays by name, from check-in logs and guest memory loaded in this visit. Never stored.
export function buildPast(hist, mem) {
  const m = new Map();
  const put = (name, last) => { const k = guestKey(name); if (!k || k.split(' ').length < 2) return; const e = m.get(k) || { n: 0, last: '' }; e.n += 1; if (last && last > e.last) e.last = last; m.set(k, e); };
  mem.forEach((r) => { const k = guestKey(r.name); if (!k || k.split(' ').length < 2) return; const e = m.get(k) || { n: 0, last: '' }; e.n = Math.max(e.n, 1); if (r.last && r.last > e.last) e.last = r.last; m.set(k, e); });
  hist.forEach((h) => cleanLog(h.res.rows, h.res.lists).rows.forEach((r) => put(r.name, r.sheetIso)));
  return m;
}
export const returning = (ar, past) => ar.recs.map((r) => ({ r, p: past.get(guestKey(r.name)) })).filter((x) => x.p).map(({ r, p }) => ({ room: r.room || '', name: r.name || '', n: p.n, last: p.last }));
const seen = (x) => `${x.n > 1 ? `${x.n} stays` : 'stayed before'}${x.last ? `, last ${x.last}` : ''}`;

export function Returning({ ar, past }) {
  if (!ar.recs.length) return <Callout title="Drop the Arrivals report" tone="note">Returning guests are matched by name against your check-in logs and guest memory.</Callout>;
  const list = returning(ar, past);
  const text = [`Returning guests (${list.length})`, ...list.map((x) => `Room ${x.room || 'not assigned'} · ${seen(x)}`)].join('\n');
  return <div>
    <div className="hub-stat"><div><b>{list.length}</b><span>Returning guests</span></div><div><b>{past.size}</b><span>Guests in memory</span></div></div>
    {list.length > 0 && <div className="hub-actions"><CopyButton text={text} label="Copy list" variant="secondary" compact /></div>}
    {!past.size ? <Callout title="No past stays loaded" tone="note">Drop your monthly check-in logs or a guest memory file on the Sheets page first. Without them the hub has nothing to match against.</Callout> :
      !list.length ? <Caption>No arrival matches a past guest.</Caption> :
      <div className="hub-need-list">{list.map((x, i) => <div className="hub-need" key={i}><b>{x.room || '----'}</b><span className="hub-need-name">{x.name}</span><span>{seen(x)}</span></div>)}</div>}
    <Caption>Matched by full name only, so two different people with one name can match. The copied list has rooms only.</Caption>
  </div>;
}

export function FindRoom({ ar, dr, traces, tdList, past }) {
  const [q, setQ] = useState('');
  const key = k0(q.trim());
  const hit = (r) => key && (k0(r.room) === key || k0(r.lastRoom) === key);
  const A = key ? ar.recs.filter(hit) : []; const D = key ? dr.recs.filter(hit) : [];
  const tr = key && traces ? traces.rows.filter((t) => k0(t.room) === key && !/^resolved/i.test(t.status)) : [];
  const td = key ? tdList.filter((x) => k0(x.room) === key) : [];
  const needs = key ? findNeeds(A) : [];
  const line = (r, t) => <div className="hub-card" key={t + r.conf + r.name}><div className="hub-card-top"><div className="hub-card-name">{r.name}</div><div className="hub-card-name">{r.room || (r.lastRoom ? `Was ${r.lastRoom}` : 'No room')}</div></div>
    <div className="hub-meta"><span className={'hub-tag' + (t === 'D' ? ' dep' : '')}>{t === 'A' ? 'Arrival' : 'Departure'}</span>{show(r.arr)} to {show(r.dep)}, {r.nts} nts, {r.adl} adl{r.chl ? ` + ${r.chl} chl` : ''}, {r.roomType}{r.company ? `, ${r.company}` : ''}{r.conf ? `, conf ${r.conf}` : ''}{r.arrTime ? `, arrives ${r.arrTime}` : ''}</div>
    {past.get(guestKey(r.name)) && <div className="hub-meta">Returning guest: {seen(past.get(guestKey(r.name)))}</div>}</div>;
  const none = key && !A.length && !D.length && !tr.length && !td.length;
  return <div>
    <input className="hub-box" aria-label="Room number" inputMode="numeric" placeholder="Type a room number, for example 0105" value={q} onChange={(e) => setQ(e.target.value)} style={{ minHeight: 48, fontSize: 18, width: '100%' }} />
    {!ar.recs.length && !dr.recs.length && <Caption>Drop the Arrivals and Departures reports first. Traces and TD problems are added when loaded.</Caption>}
    {none && <Caption>Nothing found for room {q}.</Caption>}
    {A.map((r) => line(r, 'A'))}{D.map((r) => line(r, 'D'))}
    {needs.map((n, i) => <div className="hub-need" key={'n' + i}><b>Needs</b><span className="hub-need-name"></span><span>{n.text}</span></div>)}
    {tr.length > 0 && <div><label className="hub-label">Open traces</label>{tr.map((t, i) => <div className="hub-meta" key={i}>{t.text}</div>)}</div>}
    {td.length > 0 && <div><label className="hub-label">TD problems</label>{td.map((t, i) => <div className="hub-meta" key={i}>{t.type}: {t.detail}</div>)}</div>}
  </div>;
}

export function EndShift({ ar, traces, tdList }) {
  const [done, setDone] = useState({});
  const items = useMemo(() => {
    const out = [];
    const open = traces ? traces.rows.filter((t) => !/^resolved/i.test(t.status)) : [];
    open.forEach((t) => out.push({ g: 'Traces', t: `Room ${String(t.room).padStart(4, '0')}: ${t.text}` }));
    tdList.forEach((x) => out.push({ g: 'TD', t: `Room ${x.room}: ${x.type}. ${x.detail}` }));
    ar.recs.filter((r) => !r.room).forEach((r) => out.push({ g: 'Rooms', t: `Arrival without a room: ${r.roomType || 'room type ?'}, ${r.nts} nts` }));
    findNeeds(ar.recs).forEach((n) => out.push({ g: 'Requests', t: `Room ${n.room || 'no room yet'}: ${n.text}` }));
    const tn = findTonight(ar.recs);
    tn.late.forEach((x) => out.push({ g: 'Late', t: `Room ${x.room || 'no room yet'}: ${x.why}` }));
    tn.occ.forEach((x) => out.push({ g: 'Occasion', t: `Room ${x.room || 'no room yet'}: ${x.what}` }));
    findUpgrades(ar.recs).forEach((u) => out.push({ g: 'Upgrade', t: `Room ${u.room || 'no room yet'}: ${u.tier} member, upgrade eligible` }));
    return out;
  }, [ar, traces, tdList]);
  if (!items.length) return <Callout title="Nothing to list yet" tone="note">Drop the Arrivals, Traces and TD files. The checklist fills itself from open traces, TD problems, arrivals without a room, requests, late arrivals, occasions and upgrades.</Callout>;
  const left = items.filter((_, i) => !done[i]);
  const text = `Still to do (${left.length})\n` + left.map((x) => `[ ] ${x.g}: ${x.t}`).join('\n');
  return <div>
    <div className="hub-stat"><div><b>{left.length}</b><span>Still to do</span></div><div><b>{items.length - left.length}</b><span>Done</span></div></div>
    <div className="hub-actions"><CopyButton text={text} label="Copy what is left" variant="secondary" compact /></div>
    <div className="hub-td">{items.map((x, i) => <label className="hub-td-row" key={i} style={{ cursor: 'pointer', opacity: done[i] ? .45 : 1 }}><input type="checkbox" checked={!!done[i]} onChange={() => setDone((d) => ({ ...d, [i]: !d[i] }))} style={{ width: 22, height: 22 }} /><span><b>{x.g}</b> {x.t}</span></label>)}</div>
    <Caption>Ticks are kept only while this page is open. The copied list has rooms only, no guest names.</Caption>
  </div>;
}

// Top 5 things for the shift, ranked: open traces, TD problems, arrivals with no room, late arrivals, occasions, top-tier upgrades, requests.
export function MatterNow({ ar, traces, tdList }) {
  const list = useMemo(() => {
    const out = [];
    const open = traces ? traces.rows.filter((t) => !/^resolved/i.test(t.status)) : [];
    open.forEach((t) => out.push({ g: 'Open trace', t: `Room ${String(t.room).padStart(4, '0')}: ${t.text}` }));
    if (tdList.length) { const rooms = [...new Set(tdList.map((x) => x.room))]; out.push({ g: 'TD problems', t: `${tdList.length} line${tdList.length > 1 ? 's' : ''} in ${rooms.length} room${rooms.length > 1 ? 's' : ''}: ${rooms.slice(0, 6).join(', ')}${rooms.length > 6 ? '...' : ''}` }); }
    const nr = ar.recs.filter((r) => !r.room).length;
    if (nr) out.push({ g: 'No room yet', t: `${nr} arrival${nr > 1 ? 's' : ''} without a room` });
    const tn = findTonight(ar.recs);
    tn.late.forEach((x) => out.push({ g: 'Late arrival', t: `Room ${x.room || 'no room yet'}: ${x.why}` }));
    tn.occ.forEach((x) => out.push({ g: 'Occasion', t: `Room ${x.room || 'no room yet'}: ${x.what}` }));
    findUpgrades(ar.recs).filter((u) => /diamond|platinum/i.test(u.tier)).forEach((u) => out.push({ g: 'Upgrade', t: `Room ${u.room || 'no room yet'}: ${u.tier} member, upgrade eligible` }));
    findNeeds(ar.recs).forEach((n) => out.push({ g: 'Request', t: `Room ${n.room || 'no room yet'}: ${n.text}` }));
    return out;
  }, [ar, traces, tdList]);
  if (!list.length) return <Callout title="Nothing to show yet" tone="note">Drop the Arrivals, Traces and TD files. The five most important things for the shift appear here.</Callout>;
  const top = list.slice(0, 5);
  const text = top.map((x, i) => `${i + 1}. ${x.g}: ${x.t}`).join('\n');
  return <div>
    <div className="hub-td">{top.map((x, i) => <div className="hub-td-row" key={i}><b>{i + 1}</b><span className="hub-td-type">{x.g}</span><span>{x.t}</span></div>)}</div>
    <div className="hub-actions"><CopyButton text={text} label="Copy top 5" variant="secondary" compact /></div>
    <Caption>{list.length > 5 ? `${list.length - 5} more on the End of shift page.` : 'That is everything.'} Order: open traces, TD problems, no room, late arrivals, occasions, Platinum and Diamond upgrades, requests. The copied list has rooms only.</Caption>
  </div>;
}
