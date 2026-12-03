// @ts-nocheck
import React, { useMemo, useState } from 'react';
import { Callout, CopyButton, Group, Paragraph, Caption } from '@instinct/files';
import { matchMine } from './ratecheck';

const Seg = ({ value, set, options }) => <div className="hub-seg">{options.map((o) => <button key={o} type="button" aria-pressed={value === o} onClick={() => set(o)}>{o}</button>)}</div>;
const Stat = ({ n, l }) => <div><b>{n}</b><span>{l}</span></div>;
const R4 = (r) => String(r).padStart(4, '0');
const money = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const SIZES = { Any: 0, 'Over 10': 10, 'Over 50': 50, 'Over 100': 100 };

export function RateCheck({ rc, log, checkin }) {
  const [scope, setScope] = useState(''); const [show, setShow] = useState('Variance'); const [size, setSize] = useState('Any'); const [hide, setHide] = useState(true); const [q, setQ] = useState('');
  const mine = useMemo(() => (rc ? matchMine(rc, log, checkin) : null), [rc, log, checkin]);
  if (!rc) return <Group label="Rate check"><Callout title="Drop the Rate Check report" tone="note">Drop the OPERA "Guests In House Rate Check" PDF in the box at the top. Add your check-in log (Excel or the User Activity Log) to see only your own check-ins.</Callout></Group>;
  const sc = scope || (mine ? 'My check-ins' : 'All guests');
  const min = SIZES[size];
  const base = rc.rows.map((r, i) => ({ ...r, mine: mine ? mine.hit.has(i) : false })).filter((r) => !(hide && r.cxl)).filter((r) => sc === 'All guests' || !mine || r.mine);
  const f = {
    Variance: (r) => r.varianceOn && Math.abs(r.variance) >= min, Payment: (r) => r.vcc || r.dnc, Requests: (r) => r.request || r.note || r.tags.length,
    'No email': (r) => r.noEmail, All: () => true,
  }[show];
  const rows = base.filter(f).filter((r) => !q || `${r.room} ${r.name} ${r.code}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => (show === 'Variance' ? Math.abs(b.variance) - Math.abs(a.variance) : Number(a.room) - Number(b.room)));
  const c = (fn) => base.filter(fn).length;
  const tone = (v) => (v < 0 ? 'hub-bad' : 'hub-warn');
  const text = rows.map((r) => `${R4(r.room)} ${r.code} ${r.arr} to ${r.dep}: code ${money(r.codeAmt)}, rate ${money(r.rateAmt)}, variance ${money(r.variance)}${r.dnc ? ', DO NOT CHARGE CARD' : r.vcc ? `, virtual card${r.vccFrom ? ' from ' + r.vccFrom : ''}${r.vccAmt ? ', AED ' + r.vccAmt : ''}` : ''}${r.noEmail ? ', email missing' : ''}`).join('\n');
  return <Group label="Rate check">
    <Paragraph>{`In-house rate check for ${rc.repDate}${rc.pages ? `, ${rc.pages} pages` : ''}. Variance is the number OPERA prints: rate code amount minus the rate amount. A negative variance means the room is charged more than the rate code.`}</Paragraph>
    {mine && <div className="hub-bar"><Seg value={sc} set={setScope} options={['My check-ins', 'All guests']} /></div>}
    <div className="hub-stat"><Stat n={base.length} l={sc === 'My check-ins' && mine ? 'My rooms' : 'Rooms'} /><Stat n={c((r) => r.varianceOn)} l="With variance" /><Stat n={c((r) => r.vcc)} l="Virtual card" /><Stat n={c((r) => r.dnc)} l="Do not charge" /><Stat n={c((r) => r.request || r.note)} l="Requests or notes" /><Stat n={c((r) => r.noEmail)} l="No email" /></div>
    <div className="hub-bar"><Seg value={show} set={setShow} options={['Variance', 'Payment', 'Requests', 'No email', 'All']} />{show === 'Variance' && <Seg value={size} set={setSize} options={Object.keys(SIZES)} />}</div>
    <div className="hub-bar"><input aria-label="Search" placeholder="Search room, name or rate code" value={q} onChange={(e) => setQ(e.target.value)} /><label className="hub-check"><input type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} /> Hide cancelled (CXL)</label></div>
    {mine && sc === 'My check-ins' && (mine.missing.length > 0 || mine.diffs.length > 0) && <Callout title={`Your check-in log against this report: ${mine.diffs.length + mine.missing.length} difference${mine.diffs.length + mine.missing.length === 1 ? '' : 's'}`} tone="note">
      {mine.diffs.map((d, i) => <div key={'d' + i}>{`Room ${R4(d.room)}: ${d.text}`}</div>)}
      {mine.missing.map((m, i) => <div key={'m' + i}>{`Room ${R4(m.room)} (${m.name || 'no name'}), checked in ${m.date} per ${m.src}: not found in this report. Moved, left, or a different arrival date.`}</div>)}
    </Callout>}
    {mine && sc === 'My check-ins' && !mine.missing.length && !mine.diffs.length && <Caption>{`${mine.count} check-ins in your log, none differ from this report.`}</Caption>}
    {!mine && <Caption>No check-in log loaded, so all guests are shown. Drop your check-in log Excel or the User Activity Log to see only your own.</Caption>}
    <div className="hub-list">{rows.map((r, i) => <div className="hub-card" key={i + r.room + r.arr}>
      <div className="hub-card-top"><div className="hub-card-name">{`Room ${R4(r.room)}`}</div><div className={r.varianceOn ? tone(r.variance) : 'hub-ok'}>{r.varianceOn ? `${r.variance > 0 ? '+' : ''}${money(r.variance)}` : 'No variance'}</div></div>
      <div className="hub-meta">{r.name} · {r.arr} to {r.dep}, {r.nights} night{r.nights === 1 ? '' : 's'} · {r.pax} guest{r.pax === 1 ? '' : 's'} · {r.status}{r.mine ? ' · your check-in' : ''}</div>
      <div className="hub-meta">{`Rate code ${r.code}: code ${money(r.codeAmt)}, charged ${money(r.rateAmt)}${r.varianceOn ? (r.variance < 0 ? ` (${money(-r.variance)} more than the code)` : ` (${money(r.variance)} less than the code)`) : ''}`}</div>
      {(r.dnc || r.vcc) && <div className="hub-meta"><span className="hub-tag">{r.dnc ? 'Do not charge card' : 'Virtual card'}</span>{r.vcc && !r.dnc ? `${r.vccFrom ? `charge from ${r.vccFrom}` : ''}${r.vccAmt ? `${r.vccFrom ? ', ' : ''}AED ${r.vccAmt}` : ''}` : r.dnc ? 'Guest pays at the property' : ''}</div>}
      {r.noEmail && <div className="hub-meta"><span className="hub-tag">No email</span>Add it to the profile</div>}
      {(r.tags.length > 0 || r.request || r.note) && <div className="hub-meta">{r.tags.map((t) => <span className="hub-tag" key={t}>{t}</span>)}{[r.request, r.note ? `Profile note: ${r.note}` : ''].filter(Boolean).join(' | ')}</div>}
    </div>)}</div>
    {!rows.length && <Caption>Nothing to show in this view.</Caption>}
    <div className="hub-actions"><CopyButton text={text} label="Copy this list (no names)" variant="secondary" compact /></div>
  </Group>;
}
