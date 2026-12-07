// @ts-nocheck
// Guest Memory viewer (Settings). Lists what the on-device Guest Memory
// holds, with per-profile delete and a clear-all. The store itself lives
// in gmem.ts and never leaves this device (Phase 7).
import React, { useState } from 'react';
import { gmemAll, gmemRemove, gmemClear } from './gmem';

const dayOf = (t: number) => { try { return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', day: '2-digit', month: 'short' }).format(new Date(t)); } catch (e) { return ''; } };

export function GuestMemoryViewer() {
  const [, bump] = useState(0); const [arm, setArm] = useState('');
  const all = gmemAll();
  const bits = (e: any) => [e.nat ? 'Nationality: ' + e.nat : '', e.origin ? 'Origin: ' + e.origin : '', e.email ? 'Email: ' + e.email : '', e.purpose ? 'Purpose: ' + e.purpose : ''].filter(Boolean).join(' · ');
  return <section className="st-card"><h3>Guest memory — stays on this device only, never synced</h3>
    <p className="st-m">When you correct a guest's nationality, origin of travel, email or purpose of stay in the Guest sheet, the Hub remembers it here and fills it in next time that guest appears (marked "memory"). This memory is kept on this device only: it is never synced, never sent to the assistant relay or to any AI, and is not part of any backup export. Your newest correction always wins.</p>
    {!all.length ? <p className="st-m">Nothing remembered yet. Correct a field in the Guest sheet and it appears here.</p> : all.map((e) => <div key={e.name} className="st-row" style={{ flexWrap: 'wrap', gap: 8 }}>
      <span><b>{e.name}</b><br /><small>{bits(e) || 'No fields yet'} · seen {e.seen || 1}×{e.last ? ' · last ' + dayOf(e.last) : ''}</small></span>
      <span className="st-btns"><button type="button" onClick={() => { gmemRemove(e.name); bump((n) => n + 1); }}>Forget</button></span>
    </div>)}
    {all.length ? <div className="st-btns" style={{ marginTop: 10 }}><button type="button" className={arm ? 'clr-arm' : 'warn'} onClick={() => { if (arm !== 'all') { setArm('all'); return; } gmemClear(); setArm(''); bump((n) => n + 1); }}>{arm === 'all' ? 'Tap again to forget everyone' : 'Forget everyone (clear guest memory)'}</button></div> : null}
  </section>;
}
