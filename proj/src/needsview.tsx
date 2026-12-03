// @ts-nocheck
import React from 'react';
import { Callout, Caption } from '@instinct/files';
import { findNeeds } from './needs';
import { show } from './parse';

export function Needs({ ar }) {
  if (!ar.recs.length) return <Callout title="Drop the Arrivals report" tone="note">Guest requests are read from the reservation notes in the Arrivals: Detailed report.</Callout>;
  const list = findNeeds(ar.recs);
  return <div>
    <Caption>{list.length} of {ar.recs.length} arrivals have a member tier, request or preference. Everyone else, system and payment notes are left out.</Caption>
    {!list.length ? <Caption>No guests with a request, preference or member tier.</Caption> :
      <div className="hub-need-list">{list.map((n, i) => <div className="hub-need" key={i}><b>{n.room || '----'}</b><span className="hub-need-name">{n.name}</span><span>{n.text}</span></div>)}</div>}
  </div>;
}
