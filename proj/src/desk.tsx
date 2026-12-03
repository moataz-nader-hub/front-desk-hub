// @ts-nocheck
// Desk guides: check-in/out and supervisor checklists, escalation card, complaint cases.
// Own wording. Everything stays on this device (localStorage), never in the cloud or backups.
// No guest names: the case form takes a room number only.
import React, { useState } from 'react';
import { CopyButton } from '@instinct/files';

export const nav = (tab, sub, anchor) => window.dispatchEvent(new CustomEvent('hub-nav', { detail: { tab, sub, anchor } }));
const KEY = 'hub.desk.v1';
const isLate = (due) => { const t = Date.parse(due || ''); return !isNaN(t) && t <= Date.now(); };
export function deskDue() { const s = load(); const cases = (s.cases || []).filter((c) => c.status === 'Open' && isLate(c.due)); const tasks = (s.tasks || []).filter((t) => t.status !== 'Done'); const late = tasks.filter((t) => isLate(t.due)); return { cases, tasks, late }; }
const day = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const load = () => { try { const j = JSON.parse(localStorage.getItem(KEY) || '{}'); return { ticks: {}, esc: {}, cases: [], tasks: [], ...j }; } catch (e) { return { ticks: {}, esc: {}, cases: [] }; } };
const save = (s) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {} };
function useDesk() {
  const [s, setS] = useState(() => { const x = load(); Object.keys(x.ticks).forEach((k) => { if (x.ticks[k].d !== day()) x.ticks[k] = { d: day(), i: [] }; }); return x; });
  const upd = (fn) => setS((o) => { const n = fn(o); save(n); return n; });
  return [s, upd];
}

const LISTS = {
  ci: ['Check-in', [
    'Welcome the guest and find the booking',
    'Check ID the way your hotel requires',
    'Confirm dates, room type, number of guests and requests',
    'Check the payment guarantee or deposit',
    'Check the room is clean and ready',
    'Check the rate and any notes on the profile',
    'Ask about ALL membership and add the number if given',
    'Make the keys and explain how they work',
    'Say breakfast time, Wi-Fi and where the lift is',
    'Offer help with luggage',
  ], 'Escalate: room not ready, rate dispute, payment problem, wrong room type, safety concern, unhappy guest.'],
  co: ['Check-out', [
    'Confirm the room number quietly',
    'Read the bill and any new charges',
    'Fix questions about charges before payment',
    'Take payment or refund the approved way',
    'Give the invoice or receipt if asked',
    'Check the room status and tell housekeeping',
    'Note feedback or problems for handover',
    'Thank the guest and offer help with transport',
  ], 'Never write card details or ID numbers in notes.'],
  sv: ['Supervisor day', [
    'Before shift: read handover and open cases',
    'Before shift: check arrivals, departures, VIPs and groups',
    'Before shift: check out-of-order rooms and room availability',
    'Before shift: check staff, duties, printers and key machine',
    'During shift: hold a short team briefing',
    'During shift: watch the lobby and waiting time',
    'During shift: check uniform and service standard',
    'During shift: help with hard check-ins, bills and room moves',
    'During shift: follow up with housekeeping, engineering, security, F&B',
    'End of shift: give every open case an owner',
    'End of shift: check reports and cash as your hotel requires',
    'End of shift: write the handover with times',
    'End of shift: report repeated problems to the manager',
  ], ''],
};
const ESC = [
  ['Guest complaint inside your authority', 'Listen, say sorry, ask what they need, act, write it down', 'Duty manager if not solved'],
  ['Bill or rate dispute', 'Check the facts and records first', 'Supervisor, finance or duty manager'],
  ['Room not ready or wrong room', 'Check live room status and other rooms', 'Housekeeping or duty manager'],
  ['Safety, medical or security concern', 'Follow the emergency procedure at once', 'Security, duty manager, emergency services'],
  ['Card or guest data seen by the wrong person', 'Stop sharing, keep the facts, follow incident policy', 'Manager, IT, data protection contact'],
];

function Check({ k, s, upd }) {
  const [title, items, note] = LISTS[k]; const t = s.ticks[k] || { d: day(), i: [] };
  const done = t.i.length;
  return <>
    <h2 id={'g-' + k}>{title} checklist · {done}/{items.length}</h2>
    {items.map((x, i) => { const on = t.i.includes(i); return <div className="row" key={i}><button type="button" className={'chk' + (on ? ' on' : '')} onClick={() => upd((o) => ({ ...o, ticks: { ...o.ticks, [k]: { d: day(), i: on ? t.i.filter((n) => n !== i) : [...t.i, i] } } }))}><span className="box">{on ? '✓' : ''}</span><span className="t">{x}</span></button></div>; })}
    {note ? <p className="m">{note}</p> : null}
    <div className="acts"><button type="button" className="b g" onClick={() => upd((o) => ({ ...o, ticks: { ...o.ticks, [k]: { d: day(), i: [] } } }))}>Reset the list</button></div>
  </>;
}
export function DeskGuides() {
  const [s, upd] = useDesk(); const [edit, setEdit] = useState(false);
  return <>
    <Check k="ci" s={s} upd={upd} /><Check k="co" s={s} upd={upd} /><Check k="sv" s={s} upd={upd} /><SupTasks />
    <h2 id="g-esc">Who to escalate to</h2>
    <p className="m">Put your hotel's real names or roles in the last column. It is saved on this phone only.</p>
    {ESC.map((r, i) => <div className="row" key={i} style={{ display: 'block', padding: '10px 12px' }}>
      <b>{r[0]}</b><div className="m">First: {r[1]}</div>
      {edit ? <input aria-label={'Escalate to for ' + r[0]} value={s.esc[i] === undefined ? r[2] : s.esc[i]} onChange={(e) => upd((o) => ({ ...o, esc: { ...o.esc, [i]: e.target.value } }))} />
        : <div className="m">Then: <b>{s.esc[i] === undefined ? r[2] : s.esc[i]}</b></div>}</div>)}
    <p className="m">Do not promise compensation, upgrades, refunds or exceptions outside what you are allowed to give.</p>
    <div className="acts"><button type="button" className="b g" onClick={() => setEdit(!edit)}>{edit ? 'Done editing' : 'Edit names'}</button>
      {Object.keys(s.esc).length ? <button type="button" className="b g" onClick={() => upd((o) => ({ ...o, esc: {} }))}>Back to defaults</button> : null}</div>
  </>;
}


const TS = ['Open', 'Doing', 'Done'];
export function SupTasks() {
  const [s, upd] = useDesk(); const [f, setF] = useState({ text: '', owner: '', due: '' }); const tasks = s.tasks || [];
  const add = () => { if (!f.text.trim()) return; upd((o) => ({ ...o, tasks: [{ ...f, text: f.text.trim(), id: Date.now(), status: 'Open' }, ...(o.tasks || [])].slice(0, 100) })); setF({ text: '', owner: '', due: '' }); };
  const open = tasks.filter((t) => t.status !== 'Done').length;
  return <>
    <h2 id="g-task">Supervisor tasks · {open} open</h2>
    <p className="m">Tasks for the team. Use a role or first name for the owner, no guest names.</p>
    <label htmlFor="st-t">Task</label><input id="st-t" value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} />
    <label htmlFor="st-o">Owner</label><input id="st-o" value={f.owner} onChange={(e) => setF({ ...f, owner: e.target.value })} />
    <label htmlFor="st-d">Due</label><input id="st-d" type="datetime-local" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} />
    <button type="button" className="b" onClick={add}>Add task</button>
    {!tasks.length && <p className="m">No tasks yet.</p>}
    {tasks.map((t) => <div className="job" key={t.id}><div className="jh"><strong>{t.text}</strong><button type="button" className="x" aria-label="Delete task" onClick={() => upd((o) => ({ ...o, tasks: o.tasks.filter((x) => x.id !== t.id) }))}>×</button></div>
      <div className="m">{t.owner || 'No owner'}{t.due ? ' · due ' + t.due.replace('T', ' ') : ''}{t.status !== 'Done' && isLate(t.due) ? ' · overdue' : ''}</div>
      <div className="pills">{TS.map((st) => <button key={st} type="button" className="p" aria-pressed={st === t.status} onClick={() => upd((o) => ({ ...o, tasks: o.tasks.map((x) => x.id === t.id ? { ...x, status: st } : x) }))}>{st}</button>)}</div></div>)}
    {tasks.some((t) => t.status === 'Done') ? <div className="acts"><button type="button" className="b g" onClick={() => upd((o) => ({ ...o, tasks: o.tasks.filter((x) => x.status !== 'Done') }))}>Delete done tasks</button></div> : null}
  </>;
}

const CATS = ['Room', 'Noise', 'Billing', 'Service', 'Facilities', 'Other'];
const empty = () => ({ room: '', cat: CATS[0], what: '', act: '', by: '', owner: '', due: '', informed: false });
const caseText = (c) => 'Guest case - Room ' + (c.room || '___') + '\nDate: ' + c.date + '\nCategory: ' + c.cat + '\nConcern: ' + c.what + '\nImmediate action: ' + (c.act || '-') + '\nSolution approved by: ' + (c.by || '-') + '\nFollow-up owner: ' + (c.owner || '-') + (c.due ? ' by ' + c.due : '') + '\nGuest informed: ' + (c.informed ? 'yes' : 'no') + '\nStatus: ' + c.status + (c.learn ? '\nPrevention: ' + c.learn : '');
export function ComplaintCases() {
  const [s, upd] = useDesk(); const [f, setF] = useState(empty()); const set = (k) => (e) => setF((o) => ({ ...o, [k]: e.target.value }));
  const add = () => { if (!f.what.trim()) return; upd((o) => ({ ...o, cases: [{ ...f, id: Date.now(), date: day(), status: 'Open', learn: '' }, ...o.cases].slice(0, 50) })); setF(empty()); };
  const cs = s.cases;
  return <>
    <h2>New guest case</h2>
    <p className="m">Room number only. Do not write the guest name, ID or card details.</p>
    <label htmlFor="gc-room">Room</label><input id="gc-room" inputMode="numeric" value={f.room} onChange={set('room')} />
    <div className="pills">{CATS.map((c) => <button key={c} type="button" className="p" aria-pressed={c === f.cat} onClick={() => setF((o) => ({ ...o, cat: c }))}>{c}</button>)}</div>
    <label htmlFor="gc-what">What the guest said</label><textarea id="gc-what" value={f.what} onChange={set('what')} />
    <label htmlFor="gc-act">What you did straight away</label><textarea id="gc-act" value={f.act} onChange={set('act')} />
    <label htmlFor="gc-by">Solution approved by</label><input id="gc-by" value={f.by} onChange={set('by')} placeholder="Role, e.g. duty manager" />
    <label htmlFor="gc-own">Follow-up owner</label><input id="gc-own" value={f.owner} onChange={set('owner')} placeholder="Role or department" />
    <label htmlFor="gc-due">Follow-up by</label><input id="gc-due" type="datetime-local" value={f.due} onChange={set('due')} />
    <div className="row"><button type="button" className={'chk' + (f.informed ? ' on' : '')} onClick={() => setF((o) => ({ ...o, informed: !o.informed }))}><span className="box">{f.informed ? '✓' : ''}</span><span className="t">Guest has been told the result</span></button></div>
    <button type="button" className="b" onClick={add}>Save case</button>
    <h2>Cases · {cs.filter((c) => c.status === 'Open').length} open</h2>
    {!cs.length && <p className="m">No cases yet. They are kept on this phone only.</p>}
    {cs.map((c) => <div className="job" key={c.id}><div className="jh"><strong>Room {c.room || '-'} · {c.cat}</strong><span className="m" dir="ltr">{c.date}</span>
      <button type="button" className="x" aria-label="Delete case" onClick={() => upd((o) => ({ ...o, cases: o.cases.filter((x) => x.id !== c.id) }))}>×</button></div>
      <div className="m">{c.what}</div>{c.act ? <div className="m">Done: {c.act}</div> : null}
      {c.owner || c.due ? <div className="m">Follow-up: {c.owner || '-'}{c.due ? ' by ' + c.due.replace('T', ' ') : ''}{c.status === 'Open' && isLate(c.due) ? ' · overdue' : ''}</div> : null}
      <div className="pills">{['Open', 'Closed'].map((st) => <button key={st} type="button" className="p" aria-pressed={st === c.status} onClick={() => upd((o) => ({ ...o, cases: o.cases.map((x) => x.id === c.id ? { ...x, status: st } : x) }))}>{st}</button>)}</div>
      {c.status === 'Closed' ? <input aria-label="What would stop this next time" placeholder="What would stop this next time?" value={c.learn || ''} onChange={(e) => upd((o) => ({ ...o, cases: o.cases.map((x) => x.id === c.id ? { ...x, learn: e.target.value } : x) }))} /> : null}
      <div className="acts"><CopyButton variant="secondary" compact label="Copy case" text={caseText(c)} /></div></div>)}
    {cs.length ? <div className="acts"><button type="button" className="b g" onClick={() => upd((o) => ({ ...o, cases: o.cases.filter((x) => x.status === 'Open') }))}>Delete closed cases</button></div> : null}
  </>;
}
