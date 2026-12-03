// @ts-nocheck
import React, { useMemo, useState } from 'react';
import { Callout, Group, Paragraph } from '@instinct/files';
import { store, creditFlags } from './credit';

const Seg = ({ value, set, options }) => <div className="hub-seg">{options.map((o) => <button key={o} type="button" aria-pressed={value === o} onClick={() => set(o)}>{o}</button>)}</div>;
const Stat = ({ n, l }) => <div><b>{n}</b><span>{l}</span></div>;
const money = (n) => (n == null || isNaN(n) ? '-' : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
// Names are shown from the parsed file (memory only) when this session has it; saved rows carry no names.
export function CreditView({ cr }) {
  const [show, setShow] = useState('Flagged'); const [q, setQ] = useState('');
  const rows = (cr && cr.rows) || store.rows;
  const withFlags = useMemo(() => rows.map((r) => ({ ...r, flags: creditFlags(r) })), [rows]);
  if (!rows.length) return <Group label="Credit limit"><Callout title="Drop the Credit Limit report" tone="note">Drop the OPERA "Credit Limit" PDF (gi_authlimit) in the box at the top. It is read on this device. Card digits and approval codes are never kept, and names are only kept in memory while this page is open.</Callout></Group>;
  const c = (k) => withFlags.filter((r) => r.flags.some((f) => f.k === k)).length;
  const f = { Flagged: (r) => r.flags.some((x) => x.k !== 'split'), Over: (r) => r.exceeded, 'No Post': (r) => r.noPost, Split: (r) => r.windows > 1, All: () => true }[show];
  const list = withFlags.filter(f).filter((r) => !q || `${r.room} ${r.name || ''} ${r.code}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => Number(a.room) - Number(b.room));
  return <Group label="Credit limit">
    <Paragraph>{`Credit Limit report${store.repDate ? ' of ' + store.repDate : ''}. Balance and variance are the numbers OPERA prints. A pointer to check in OPERA, not a verdict.`}</Paragraph>
    <div className="hub-stat"><Stat n={rows.length} l="Rooms" /><Stat n={c('over')} l="Over limit" /><Stat n={c('nopost')} l="No Post" /><Stat n={c('split')} l="Split bill" /><Stat n={c('nopay') + c('cash') + c('nocard')} l="Payment" /></div>
    <div className="hub-bar"><Seg value={show} set={setShow} options={['Flagged', 'Over', 'No Post', 'Split', 'All']} /></div>
    <input className="hub-input" placeholder="Search room or code" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
    {list.slice(0, 150).map((r, i) => <div className="hub-card" key={r.room + '-' + i}>
      <div className="hub-card-top"><span className="hub-card-name">Room {r.room}{r.name ? ' · ' + r.name : ''}</span><span className="hub-tag">{r.pay || 'no pay mth'}</span></div>
      <div className="hub-meta">{r.arr} to {r.dep} · {r.code || 'no code'} {money(r.rate)} · balance {money(r.balance)} · variance {money(r.variance)}{r.limit != null ? ' · limit ' + money(r.limit) : ''}</div>
      {r.flags.map((x) => <div key={x.k} className={'hub-warn-r w-' + (x.k === 'over' || x.k === 'nopost' ? 'unpaid' : x.k === 'split' ? 'company' : 'short')}><small>{x.t}</small></div>)}
    </div>)}
    {!list.length && <Paragraph>Nothing in this view.</Paragraph>}
    {list.length > 150 && <Paragraph>{`Showing 150 of ${list.length}. Search to narrow.`}</Paragraph>}
  </Group>;
}
