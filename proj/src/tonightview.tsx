// @ts-nocheck
import React from 'react';
import { Callout, Caption, CopyButton } from '@instinct/files';
import { findTonight } from './tonight';

export const tonightText = (ar) => { const t = findTonight(ar.recs); return [`Tonight (${t.late.length} late, ${t.occ.length} occasion${t.occ.length === 1 ? '' : 's'})`, ...t.late.map((x) => `Late: room ${x.room || 'not assigned'} · ${x.why}`), ...t.occ.map((x) => `Occasion: room ${x.room || 'not assigned'} · ${x.what}`)].join('\n'); };

export function Tonight({ ar }) {
  if (!ar.recs.length) return <Callout title="Drop the Arrivals report" tone="note">Late arrivals and occasions are read from the Arrivals: Detailed report.</Callout>;
  const t = findTonight(ar.recs);
  return <div>
    <div className="hub-stat"><div><b>{t.late.length}</b><span>Late or after midnight</span></div><div><b>{t.occ.length}</b><span>Occasions</span></div></div>
    <div className="hub-actions"><CopyButton text={tonightText(ar)} label="Copy tonight list" variant="secondary" compact /></div>
    <label className="hub-label">Late arrivals (22:00 to 05:00)</label>
    {!t.late.length ? <Caption>No late arrivals found.</Caption> : <div className="hub-need-list">{t.late.map((n, i) => <div className="hub-need" key={i}><b>{n.room || '----'}</b><span className="hub-need-name">{n.name}</span><span>{n.why}</span></div>)}</div>}
    <label className="hub-label">Occasions</label>
    {!t.occ.length ? <Caption>No birthday, anniversary or similar notes found.</Caption> : <div className="hub-need-list">{t.occ.map((n, i) => <div className="hub-need" key={i}><b>{n.room || '----'}</b><span className="hub-need-name">{n.name}</span><span>{n.snip}</span></div>)}</div>}
    <Caption>{t.withTime} of {ar.recs.length} arrivals have an arrival time in this report. Guests with no time are only caught if the notes say late or after midnight.</Caption>
  </div>;
}
