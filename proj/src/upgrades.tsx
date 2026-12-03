// @ts-nocheck
import React from 'react';
import { Callout, Caption, CopyButton } from '@instinct/files';
import { noteText } from './needs';

const RANK = { diamond: 0, platinum: 1, gold: 2, silver: 3, limitless: 4 };
const UP = /\b(platinum|gold|diamond|silver|limitless)\s+member\s+room\s+upgrade:?\s*eligible/i;
export function findUpgrades(recs) {
  const out = [];
  for (const r of recs) {
    const m = noteText(r).match(UP);
    if (m) out.push({ room: r.room || '', name: r.name || '', tier: m[1][0].toUpperCase() + m[1].slice(1).toLowerCase(), roomType: r.roomType || '', nts: r.nts || '', dep: r.dep || '' });
  }
  return out.sort((a, b) => RANK[a.tier.toLowerCase()] - RANK[b.tier.toLowerCase()] || String(a.room).localeCompare(String(b.room)));
}
export function Upgrades({ ar }) {
  if (!ar.recs.length) return <Callout title="Drop the Arrivals report" tone="note">Upgrade chances are read from the member notes in the Arrivals: Detailed report.</Callout>;
  const list = findUpgrades(ar.recs);
  const text = [`Upgrade chances (${list.length})`, ...list.map((u) => `Room ${u.room || 'not assigned'} · ${u.tier} · booked ${u.roomType || '?'}${u.nts ? ` · ${u.nts} night${u.nts > 1 ? 's' : ''}` : ''}`)].join('\n');
  return <div>
    <div className="hub-stat"><div><b>{list.length}</b><span>Upgrade eligible</span></div><div><b>{ar.recs.length}</b><span>Arrivals</span></div></div>
    <div className="hub-actions"><CopyButton text={text} label="Copy upgrade list" variant="secondary" compact /></div>
    {!list.length ? <Caption>No arrival is marked upgrade eligible in the notes.</Caption> :
      <div className="hub-need-list">{list.map((u, i) => <div className="hub-need" key={i}><b>{u.room || '----'}</b><span className="hub-need-name">{u.name}</span><span>{u.tier} · booked {u.roomType || '?'}{u.nts ? ` · ${u.nts} night${u.nts > 1 ? 's' : ''}` : ''}</span></div>)}</div>}
    <Caption>Eligible means the reservation note says so. It does not show whether you gave the upgrade. Best tier first. The copied list has rooms only, no guest names.</Caption>
  </div>;
}
