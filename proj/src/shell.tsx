// @ts-nocheck
// Shoghli shell: shift counters, handover notes, job tracker and the notebook,
// ported from the phone app. Everything saves on this device only, through
// useLocalState (per signed-in viewer and File). No guest names are stored.
import { SettingsPane } from './settings';
import { DemoBanner, isDemo } from './demo';
import { TeamGate } from './teamview';
import { useTeamMode, setTeamMode, useTeam, wsId } from './team';
import { OperaPanel, openView, overviewStats, AlertsBadge, AlertsBanner, sfAsk, lists, ShiftStateChip } from './opera';
import React, { useEffect, useRef, useState } from 'react';
import { Caption, CopyButton, FileButton, FileCard, useLocalState as useLocalStateSafe } from '@instinct/files';
import { HubApp } from './App';
import { ScanPane } from './scan';
import { DeskGuides, ComplaintCases, deskDue } from './desk';
import { ccLoad, ccSave, ccStart, ccEnd } from './shiftcc';
import { loadSync, pushJobs, pullJobs, scrubJob, pushUps, pullUps, scrubUp, pushNotes, pullNotes, scrubNote } from './sync';

const K = ['Check-in', 'Check-out', 'Upsell'], KEYS = ['checkin', 'checkout', 'upsell'];
const KINDS = ['Handover', 'Guest', 'Maintenance', 'Follow-up'], ST = ['To apply', 'Applied', 'Interview', 'Offer', 'Rejected'];
const TASKS = ['Reviewed arrivals', 'Reviewed in-house', 'Reviewed the DND list', 'Handed over cash and keys', 'Wrote the handover'];
const START_TASKS = ['Read the handover from the last shift', 'Reviewed arrivals', 'Reviewed in-house', 'Counted the cash float', 'Checked the queue and waiting time'];
const END_TASKS = ['Reviewed departures', 'Reviewed the DND list', 'Wrote the handover', 'Handed over cash and keys', 'Copied the handover for the next shift'];
const ccHm = (t) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit' }).format(new Date(t));
const ccDay = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date(t));
const UT = ['Room upgrade', 'Late check-out', 'Breakfast', 'Early check-in', 'Other'], UE = ['Room upgrade', 'Late check-out', 'Breakfast', 'Early check-in', 'Other'];
const IT = ['Complaint', 'Maintenance', 'Request', 'Billing', 'Other'], IE = ['complaint', 'maintenance issue', 'request', 'billing query', 'issue'];
const SUBS = ['Upsell log', 'Incident notes', 'Shift notebook', 'Guest cases'];
const GM = 'gemini-3.5-flash-lite';
const TABS = ['Hub', 'Shift', 'Notebook', 'Jobs', 'Settings', 'OPERA Scan'];
const ICONS = ['M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z', 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z', 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM9 8h6M9 12h6', 'M4 8h16v11H4zM9 8V5h6v3', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1-1-3-2 .5-1.5-1.5.5-2-3-1-1 2h-2L9 3 6 4l.5 2L5 7.5 3 7l-1 3 2 1v2l-2 1 1 3 2-.5L6.5 18l-.5 2 3 1 1-2h2l1 2 3-1-.5-2L17.5 17l2 .5 1-3-2-1z', 'M9 12l2 2 4-4M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z'];
const LABELS = ['Dashboard', 'Shift Handover', 'Notes & Follow-ups', 'Jobs', 'Settings', 'OPERA Scan'];
const XNAV: [string, string, string, number][] = [['reports', 'Daily Reports', 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M16 13H8M16 17H8M10 9H8', 2], ['arrivals', 'Arrivals', 'M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3', 3], ['departures', 'Departures', 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9', 4], ['inhouse', 'In-House Guests', 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8', 5]];
const NAVORD = [1, 14, 22, 31, 32, 15];
const XORD: any = { reports: 21, pages: 21, arrivals: 11, departures: 12, inhouse: 13 };
const GRP: [string, number][] = [['01 · Overview', 0], ['02 · Operations', 10], ['03 · Reports', 20], ['04 · System', 30]];
const SUBT = ['Drop reports, see what matters', 'Counters, checklist, handover', 'Upsell, incidents, notes', 'Your applications in one place', 'Account, sync and app options', 'Check every OPERA read before it counts'];
const greet = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };

const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const norm = (x) => String(x || '').trim().toLowerCase().replace(/\s+/g, ' ');
const money = (n) => (Math.round(n * 100) / 100).toLocaleString('en-US');
const byteLen = (s) => new TextEncoder().encode(s).length;
const ym = (d) => d.slice(0, 7);
const SEED708 = '';
// Seeded shift-handover note. uid matches the relay copy (web-note-708-1796250637104)
// so the phone app and this page merge it as one note, never twice.
const SEED708_ENTRY = { id: 70820261203, uid: 'web-note-708-1796250637104', date: '2026-12-03', room: '708', text: SEED708 };
const emptyS = () => ({ tab: 0, notes: [], counts: { checkin: 0, checkout: 0, upsell: 0 }, checks: [], jobs: [], ups: [], book: [], sub: 0, uk: 0, ik: 0, kind: KINDS[0], filter: 'All', seed708: false });

function useShellState() {
  const [raw, setRaw, saved] = useLocalStateSafe('shg.shell.v1', '');
  const [S, setS] = useState(emptyS);
  const hyd = useRef(false); const dirty = useRef(false);
  useEffect(() => {
    if (!saved.ready || hyd.current) return; hyd.current = true;
    if (dirty.current) { setRaw(fit(S)); return; }
    try { if (raw) { const j = JSON.parse(raw); if (Array.isArray(j.ups)) j.ups = j.ups.map((u) => (u && u.uid ? u : { ...u, uid: 'web-' + ((u && u.id) || Date.now()) })); if (Array.isArray(j.book)) j.book = j.book.map((n) => { if (!n) return n; if (n.id === SEED708_ENTRY.id) return { ...n, uid: SEED708_ENTRY.uid, text: SEED708 }; return n.uid ? n : { ...n, uid: 'web-' + ((n && n.id) || Date.now()) }; }); if (!j.seed708 && !(Array.isArray(j.book) && j.book.some((n) => n && n.id === SEED708_ENTRY.id))) j.book = [SEED708_ENTRY, ...(j.book || [])]; j.seed708 = true; setS({ ...emptyS(), ...j, key: undefined }); } } catch (e) {}
  }, [saved.ready]);
  const fit = (s) => { let j = JSON.stringify(s); if (byteLen(j) <= 12000) return j; const c = { ...s, book: s.book.slice(0, 60), jobs: s.jobs.slice(0, 150), notes: s.notes.slice(-80), ups: s.ups.slice(0, 300) }; j = JSON.stringify(c); while (byteLen(j) > 12000 && c.book.length) { c.book = c.book.slice(1); j = JSON.stringify(c); } while (byteLen(j) > 12000 && c.jobs.length) { c.jobs = c.jobs.slice(1); j = JSON.stringify(c); } return j; };
  const upd = (fn) => { setS((old) => { const ns = fn(old); dirty.current = true; if (saved.ready) { try { setRaw(fit(ns)); } catch (e) {} } return ns; }); };
  return { S, upd, saved };
}

function Pills({ opts, cur, onPick }) {
  return <div className="pills">{opts.map((o) => <button key={o} type="button" className="p" aria-pressed={o === cur} onClick={() => onPick(o)}>{o}</button>)}</div>;
}
function Field({ id, label, value, onChange, placeholder, area, numeric, password, dir }) {
  return <><label htmlFor={id}>{label}</label>{area
    ? <textarea id={id} dir={dir || 'auto'} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
    : <input id={id} type={password ? 'password' : 'text'} dir={dir} inputMode={numeric} placeholder={placeholder} value={value} autoComplete="off" onChange={(e) => onChange(e.target.value)} />}</>;
}

function ShiftPane({ S, upd }) {
  const [kindNote, setKindNote] = useState('');
  const handover = () => { const o = S.notes.filter((n) => !n.done); let t = 'Handover ' + today();
    KINDS.forEach((k) => { const it = o.filter((n) => n.kind === k); if (it.length) t += '\n\n' + k + ':\n' + it.map((n) => '- ' + n.text).join('\n'); });
    return t + '\n\nCheck-in: ' + S.counts.checkin + ' | Check-out: ' + S.counts.checkout + ' | Upsell: ' + S.counts.upsell; };
  const [cc, setCc] = useState(ccLoad());
  useEffect(() => { const f = () => setCc(ccLoad()); window.addEventListener('hub-shiftcc', f); return () => window.removeEventListener('hub-shiftcc', f); }, []);
  useEffect(() => { if (localStorage.getItem('hub.shiftcc.v1')) return; const s = ccLoad(); s.checksS = START_TASKS.map((t, i) => S.checks.includes(TASKS.indexOf(t)) ? i : -1).filter((i) => i >= 0); s.checksE = END_TASKS.map((t, i) => S.checks.includes(TASKS.indexOf(t)) ? i : -1).filter((i) => i >= 0); ccSave(s); }, []);
  const dd = deskDue(); const openNotes = S.notes.filter((n) => !n.done);
  const carriedN = openNotes.length + dd.cases.length + dd.late.length;
  const togCc = (key, i) => { const s = ccLoad(); const a = s[key]; s[key] = a.includes(i) ? a.filter((x) => x !== i) : [...a, i]; ccSave(s); };
  const running = !!(cc.cur && !cc.cur.end);
  // 2.7.0: ending the shift is a two-step confirm — the first tap only arms
  // the button for ~5s (or until another action), the second tap ends.
  const [armEnd, setArmEnd] = useState(false);
  useEffect(() => { if (!armEnd) return; const t = setTimeout(() => setArmEnd(false), 5000); return () => clearTimeout(t); }, [armEnd]);
  const doStart = () => { setArmEnd(false); sfAsk('start'); ccStart(); };
  const doEnd = () => { if (!armEnd) { setArmEnd(true); return; } setArmEnd(false); sfAsk('end'); ccEnd(openNotes.length, [...dd.late.map((t) => t.text), ...dd.cases.map((c) => 'Room ' + (c.room || '-'))]); };
  const chkList = (titles, key) => titles.map((t, i) => { const on = cc[key].includes(i); return <div className="row" key={t}><button type="button" className={'chk' + (on ? ' on' : '')} onClick={() => togCc(key, i)}><span className="box">{on ? '✓' : ''}</span><span className="t">{t}</span></button></div>; });
  return <>
    <h2>Shift control center</h2>
    <ShiftStateChip />
    <div className="cs" style={{ gridTemplateColumns: 'repeat(2,minmax(0,1fr))' }}>
      <div className="c"><small>Status</small><b style={{ fontSize: 15 }}>{cc.cur ? (cc.cur.end ? 'Ended ' + ccHm(cc.cur.end) : 'Running since ' + ccHm(cc.cur.start)) : 'Not started'}</b></div>
      <div className="c"><small>Carried over</small><b>{running || cc.cur ? carriedN : 0}</b></div>
    </div>
    <Field id="shg-lb" label="Who is on this shift (stays on this device only)" value={cc.label} onChange={(v) => { const s = ccLoad(); s.label = v.slice(0, 40); ccSave(s); }} placeholder="Name or initials" />
    <div className="acts"><button type="button" className="b" disabled={running} onClick={doStart}>Start the shift</button><button type="button" className={'b g' + (armEnd ? ' armed' : '')} disabled={!running} aria-pressed={armEnd} onClick={doEnd}>{armEnd ? 'End shift? Tap again to confirm' : 'End the shift'}</button></div>
    {carriedN && running ? <p className="m">Carried into this shift: {openNotes.length} open handover note(s), {dd.cases.length} follow-up(s), {dd.late.length} overdue task(s). Closing a task also removes it from the smart alerts.</p> : null}
    <h3>Start of the shift</h3>
    {chkList(START_TASKS, 'checksS')}
    <h3>End of the shift</h3>
    {chkList(END_TASKS, 'checksE')}
    <div className="acts"><button type="button" className="b g" onClick={() => { const s = ccLoad(); s.checksS = []; s.checksE = []; ccSave(s); }}>Reset both lists</button></div>
    {cc.log.length ? <>
      <h3>Last handovers</h3>
      {cc.log.slice().reverse().map((g, i) => <p className="m" key={i}>{ccDay(g.end)} · {ccHm(g.start)} to {ccHm(g.end)}{g.label ? ' · ' + g.label : ''} · handed over with {g.notesOpen} open note(s)</p>)}
    </> : null}
    <h2>Shift counter</h2>
    <div className="cs">{KEYS.map((k, i) => <div className="c" key={k}><small>{K[i]}</small><div className="r">
      <button type="button" className="st" aria-label={'Add ' + K[i]} onClick={() => upd((s) => ({ ...s, counts: { ...s.counts, [k]: s.counts[k] + 1 } }))}>+</button><b>{S.counts[k]}</b>
      <button type="button" className="st" aria-label={'Subtract ' + K[i]} onClick={() => upd((s) => ({ ...s, counts: { ...s.counts, [k]: Math.max(0, s.counts[k] - 1) } }))}>−</button></div></div>)}</div>
    <h2>Handover notes</h2>
    <Pills opts={KINDS} cur={S.kind} onPick={(v) => upd((s) => ({ ...s, kind: v }))} />
    <Field id="shg-nt" label="Note" value={kindNote} onChange={setKindNote} placeholder="Example: room 1412 asked for extra pillows" />
    <p className="m">Write the room number only, no guest name.</p>
    <button type="button" className="b" onClick={() => { const t = kindNote.trim(); if (!t) return; upd((s) => ({ ...s, notes: [...s.notes, { id: Date.now(), kind: s.kind, text: t, done: false }] })); setKindNote(''); }}>Add</button>
    {!S.notes.length && <p className="m">No notes yet.</p>}
    {S.notes.map((n) => <div className="row" key={n.id}><button type="button" className={'chk' + (n.done ? ' on' : '')} onClick={() => upd((s) => ({ ...s, notes: s.notes.map((x) => x.id === n.id ? { ...x, done: !x.done } : x) }))}><span className="box">{n.done ? '✓' : ''}</span><span className="t"><span className="tag">{n.kind}</span> {n.text}</span></button><button type="button" className="x" aria-label="Delete" onClick={() => upd((s) => ({ ...s, notes: s.notes.filter((x) => x.id !== n.id) }))}>×</button></div>)}
    <div className="acts"><CopyButton variant="secondary" compact label="Copy handover" text={handover()} /><button type="button" className="b g" onClick={() => upd((s) => ({ ...s, notes: s.notes.filter((n) => !n.done) }))}>Clear the done ones</button></div>
    <DeskGuides />
  </>;
}

function JobsPane({ S, upd, onSync }) {
  const [d, setD] = useState({ co: '', role: '', jn: '', imp: '', msg: '' });
  const parseImport = (t) => { const out = []; t = String(t || '').trim(); if (!t) return out;
    try { let j = JSON.parse(t); if (j && !Array.isArray(j)) j = j.jobs || j.applications || [j]; if (Array.isArray(j)) { j.forEach((o) => { if (o && (o.company || o.hotel)) out.push({ company: String(o.company || o.hotel), role: String(o.role || o.title || ''), date: String(o.date || today()), status: ST.includes(o.status) ? o.status : 'Applied', note: String(o.note || o.link || '') }); }); return out; } } catch (e) {}
    t.split(/\r?\n/).forEach((l) => { const p = l.split('|').map((x) => x.trim()); if (p[0]) out.push({ company: p[0], role: p[1] || '', date: /^\d{4}-\d{2}-\d{2}$/.test(p[2] || '') ? p[2] : today(), status: ST.includes(p[3]) ? p[3] : 'Applied', note: p[4] || '' }); }); return out; };
  const doImport = (t) => { const l = parseImport(t); let add = 0, dup = 0; const jobs = [...S.jobs];
    l.forEach((o) => { const k = norm(o.company) + '|' + norm(o.role) + '|' + o.date; if (jobs.some((j) => norm(j.company) + '|' + norm(j.role) + '|' + j.date === k)) dup++; else { jobs.unshift({ id: Date.now() + add + dup, company: o.company, role: o.role, status: o.status, date: o.date, note: o.note }); add++; } });
    if (add) { upd((s) => ({ ...s, jobs: [...l.filter((o, i) => i < add).map((o, i) => jobs[i]), ...s.jobs.filter((j) => !jobs.slice(0, add).some((n) => n.id === j.id))] })); if (onSync) onSync(); }
    setD((o) => ({ ...o, msg: l.length ? ('Added ' + add + ' application(s)' + (dup ? ', ' + dup + ' already existed' : '')) : 'Nothing was read. Check the text or the file.', imp: add ? '' : o.imp })); };
  const list = S.jobs.filter((j) => S.filter === 'All' || j.status === S.filter);
  return <>
    <h2>Summary</h2>
    <div className="cs" style={{ gridTemplateColumns: 'repeat(' + ST.length + ',minmax(0,1fr))' }}>{ST.map((s) => <div className="c" key={s}><small>{s}</small><b>{S.jobs.filter((j) => j.status === s).length}</b></div>)}</div>
    <p className="m">Applications the assistant sends arrive here by themselves. Only the hotel, role, date, status and city/link travel, nothing personal.</p>
    <h2>New application</h2>
    <Field id="shg-co" label="Company or hotel" value={d.co} onChange={(v) => setD((o) => ({ ...o, co: v }))} />
    <Field id="shg-ro" label="Role" value={d.role} onChange={(v) => setD((o) => ({ ...o, role: v }))} placeholder="Front Office Supervisor" />
    <Field id="shg-jn" label="Note" value={d.jn} onChange={(v) => setD((o) => ({ ...o, jn: v }))} />
    <button type="button" className="b" onClick={() => { if (!d.co.trim()) return; upd((s) => ({ ...s, jobs: [{ id: Date.now(), company: d.co.trim(), role: d.role.trim(), status: 'Applied', date: today(), note: d.jn.trim() }, ...s.jobs] })); setD((o) => ({ ...o, co: '', role: '', jn: '' })); if (onSync) onSync(); }}>Add</button>
    <h2>Import applications</h2>
    <p className="m">After each application round, the assistant sends you a file or text. Paste it here or choose the file, and the applications are added without duplicates.</p>
    <Field id="shg-im" label="" value={d.imp} onChange={(v) => setD((o) => ({ ...o, imp: v }))} placeholder="Hotel | Role | 2026-12-01" area />
    <div className="acts"><button type="button" className="b" onClick={() => doImport(d.imp)}>Import</button>
      <label className="b g" style={{ display: 'inline-flex', alignItems: 'center', margin: '10px 0 0' }}>Choose file<input type="file" accept=".json,.txt,text/plain,application/json" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files && e.target.files[0]; if (!f) return; const fr = new FileReader(); fr.onload = () => doImport(String(fr.result)); fr.readAsText(f); e.target.value = ''; }} /></label></div>
    {d.msg && <p className="m">{d.msg}</p>}
    <h2>Applications</h2>
    <Pills opts={['All', ...ST]} cur={S.filter} onPick={(v) => upd((s) => ({ ...s, filter: v }))} />
    {!list.length && <p className="m">No applications here yet.</p>}
    {list.map((j) => <div className="job" key={j.id}><div className="jh"><strong>{j.company}</strong><span className="m" dir="ltr">{j.date}</span><button type="button" className="x" aria-label="Delete" onClick={() => { upd((s) => ({ ...s, jobs: s.jobs.filter((x) => x.id !== j.id) })); if (onSync) onSync(); }}>×</button></div>
      {j.role ? <div className="m" dir="auto">{j.role}</div> : null}{j.note ? <div className="m">{j.note}</div> : null}
      <div className="pills">{ST.map((st) => <button key={st} type="button" className="p" aria-pressed={st === j.status} onClick={() => { upd((s) => ({ ...s, jobs: s.jobs.map((x) => x.id === j.id ? { ...x, status: st } : x) })); if (onSync) onSync(); }}>{st}</button>)}</div></div>)}
  </>;
}

function NotebookPane({ S, upd, onSync }) {
  const [d, setD] = useState({ ur: '', ua: '', um: '', ik: S.ik, ir: '', id: '', ia: '', ifu: '', ai: '', out: '', key: '', q: '', br: '', bt: '', cf: false });
  const set = (k) => (v) => setD((o) => ({ ...o, [k]: v }));
  const upsum = (m) => { const l = S.ups.filter((u) => ym(u.date) === m); let t = 0; l.forEach((u) => { t += u.amt; }); return { l, t }; };
  const upText = (m) => { const r = upsum(m); let t = 'Upsell summary ' + m + ': ' + r.l.length + ' upsells, AED ' + money(r.t);
    UE.forEach((e, i) => { const c = r.l.filter((u) => u.type === i); if (c.length) { let x = 0; c.forEach((u) => { x += u.amt; }); t += '\n- ' + e + ': ' + c.length + ' (AED ' + money(x) + ')'; } }); return t; };
  const mkNote = () => { const room = d.ir.trim(), e = IE[d.ik], dd = d.id.trim(), a = d.ia.trim(), f = d.ifu.trim();
    if (!room && !dd) return ''; let t = 'Profile Note - Room ' + (room || '___') + '\n' + today() + ': Guest ' + (d.ik === 2 ? 'made a request' : 'reported a ' + e) + (dd ? ': ' + dd.replace(/[.\s]+$/, '') + '.' : '.');
    if (a) t += ' Action taken: ' + a.replace(/[.\s]+$/, '') + '.'; if (f) t += ' Follow-up: ' + f.replace(/[.\s]+$/, '') + '.'; return t; };
  const gtext = (j) => { const out = []; const w = (o) => { if (!o) return; if (Array.isArray(o)) { o.forEach(w); return; } if (typeof o === 'object') { if (typeof o.text === 'string') out.push(o.text); Object.keys(o).forEach((k) => { if (k !== 'text' && typeof o[k] === 'object') w(o[k]); }); } };
    if (j && typeof j.output_text === 'string') return j.output_text; ['outputs', 'steps', 'candidates', 'output'].forEach((k) => { if (j && j[k]) w(j[k]); }); return out.length ? out[out.length - 1] : ''; };
  const aiPrompt = () => 'Write a short guest-profile note for a hotel front office, in clear professional English. Use this exact first line: Profile Note - Room ' + (d.ir.trim() || '___') + '\nThen 1 to 3 short sentences: what happened, the action taken, and any follow-up. Use ONLY the facts below, translate from Arabic if needed, do not invent anything. Never write a guest name: say \'the guest\'. Output only the note.\n\nType: ' + IE[d.ik] + '\nWhat happened: ' + aiScrub(d.id) + '\nAction taken: ' + aiScrub(d.ia) + '\nFollow-up: ' + aiScrub(d.ifu);
  const aiErr = (st) => { if (st === 0) return 'No internet or the connection dropped'; if (st === 400 || st === 403) return 'The key was not accepted (' + st + '). Check it at aistudio.google.com/apikey'; if (st === 429) return 'Free limit reached. Try again later'; if (st === 404) return 'Model not available right now (' + st + ')'; return 'Something went wrong (' + st + ')'; };
  // Phase 7 safeguard 3: sending a note to Gemini needs an explicit, per-note
  // confirmation at send time. "Write it with AI" only arms the confirmation
  // below (with the masked text shown); runAiSend is the only path that sends.
  const askAi = () => { if (!d.key.trim()) { setD((o) => ({ ...o, ai: 'Enter the key below first.' })); return; } if (!d.id.trim()) { setD((o) => ({ ...o, ai: 'Write what happened first.' })); return; }
    setD((o) => ({ ...o, cf: true, ai: '' })); };
  const runAi = () => {
    setD((o) => ({ ...o, cf: false, ai: 'busy' }));
    const fin = (txt, msg) => setD((o) => ({ ...o, out: txt, ai: msg }));
    const off = (why) => fin(mkNote(), why + '. Made the plain note instead (no AI).');
    const post = (u, body) => fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': d.key.trim() }, body }).then((r) => r.text().then((t) => ({ st: r.status, t }))).catch(() => ({ st: 0, t: '' }));
    post('https://generativelanguage.googleapis.com/v1beta/interactions', JSON.stringify({ model: GM, input: aiPrompt() })).then(({ st, t }) => {
      let j = null; try { j = JSON.parse(t); } catch (e) {}
      const x = st === 200 && j ? String(gtext(j)).trim() : '';
      if (x) { fin(x, 'Written with AI. Review it before copying.'); return; }
      if (st === 200 || st === 404 || (st === 400 && !/API key/i.test(t || ''))) {
        post('https://generativelanguage.googleapis.com/v1beta/models/' + GM + ':generateContent', JSON.stringify({ contents: [{ parts: [{ text: aiPrompt() }] }] })).then(({ st: s2, t: t2 }) => {
          let j2 = null; try { j2 = JSON.parse(t2); } catch (e) {}
          const y = s2 === 200 && j2 ? String(gtext(j2)).trim() : '';
          if (y) fin(y, 'Written with AI. Review it before copying.'); else off(aiErr(s2)); }); return; }
      off(aiErr(st)); }); };
  const sub0 = () => { const m = today().slice(0, 7), r = upsum(m);
    return <>
      <div className="cs" style={{ gridTemplateColumns: 'repeat(2,minmax(0,1fr))' }}><div className="c"><small>Upsells this month</small><b>{r.l.length}</b></div><div className="c"><small>Total (AED)</small><b>{money(r.t)}</b></div></div>
      <h2>New upsell</h2>
      <div className="pills">{UT.map((n, i) => <button key={n} type="button" className="p" aria-pressed={i === S.uk} onClick={() => upd((s) => ({ ...s, uk: i }))}>{n}</button>)}</div>
      <Field id="shg-ur" label="Room number" value={d.ur} onChange={set('ur')} numeric="numeric" />
      <Field id="shg-ua" label="Amount (AED)" value={d.ua} onChange={set('ua')} numeric="decimal" />
      <button type="button" className="b" onClick={() => { const n = parseFloat(String(d.ua).replace(/[^\d.]/g, '')); if (!(n >= 0) || d.ua.trim() === '') { setD((o) => ({ ...o, um: 'Enter the amount first.' })); return; } const tn = Date.now(); upd((s) => ({ ...s, ups: [{ id: tn, uid: 'web-' + tn, date: today(), room: d.ur.trim(), type: s.uk, amt: n }, ...s.ups] })); setD((o) => ({ ...o, ur: '', ua: '', um: 'Saved ✓' })); if (onSync) onSync(); }}>Save</button>
      {d.um && <p className="m">{d.um}</p>}
      <p className="m">Upsells sync between this page and the phone app by themselves. Only the room, type, amount and date travel, never a guest name.</p>
      <h2>By type (this month)</h2>
      {UT.map((n, i) => { const c = r.l.filter((u) => u.type === i); let x = 0; c.forEach((u) => { x += u.amt; }); return <div className="row" key={n}><span style={{ flex: 1 }}>{n}</span><span className="m" dir="ltr">{c.length} × | AED {money(x)}</span></div>; })}
      <div className="acts"><CopyButton variant="secondary" compact label="Copy monthly summary" text={upText(m)} /></div>
      <h2>Latest entries</h2>
      {!S.ups.length && <p className="m">No upsells yet.</p>}
      {S.ups.slice(0, 40).map((u) => <div className="job" key={u.id}><div className="jh"><strong>{UT[u.type]}{u.room ? ' · Room ' + u.room : ''}</strong><span className="m" dir="ltr">{u.date} | AED {money(u.amt)}</span><button type="button" className="x" aria-label="Delete" onClick={() => { upd((s) => ({ ...s, ups: s.ups.filter((x) => x.id !== u.id) })); if (onSync) onSync(); }}>×</button></div></div>)}
    </>; };
  const sub1 = () => <>
    <p className="m">Type or dictate with the keyboard mic. With AI you get a ready English note to copy. Without a key or internet it just tidies what you wrote. Write the room number only, no guest name.</p>
    <div className="pills">{IT.map((n, i) => <button key={n} type="button" className="p" aria-pressed={i === d.ik} onClick={() => setD((o) => ({ ...o, ik: i }))}>{n}</button>)}</div>
    <Field id="shg-ir" label="Room number" value={d.ir} onChange={set('ir')} numeric="numeric" />
    <Field id="shg-id" label="What happened" value={d.id} onChange={set('id')} area placeholder="Pillows were missing from the room" />
    <Field id="shg-ia" label="Action taken" value={d.ia} onChange={set('ia')} placeholder="Sent housekeeping, delivered in 10 minutes" />
    <Field id="shg-if" label="Follow-up (optional)" value={d.ifu} onChange={set('ifu')} />
    <p className="m">"Write it with AI": the text you typed is sent to Google (free Gemini, may be reviewed by people). Names, emails and numbers are masked first. No guest names or personal details, please.</p><div className="acts"><button type="button" className="b" onClick={askAi}>Write it with AI</button><button type="button" className="b g" onClick={() => setD((o) => ({ ...o, out: mkNote(), ai: '', cf: false }))}>Plain note (offline)</button></div>
    {d.cf ? <div className="job" role="alertdialog" aria-label="Confirm sending this note to Google Gemini"><div className="jh"><strong>Send this note to Google Gemini?</strong></div>
      <p className="m">This note will leave this device and go to Google (free Gemini). Names, emails and numbers are masked first — exactly what is sent is below. On the free tier Google may review it and use it to improve its products. Nothing is sent until you tap Send.</p>
      <div dir="auto" style={{ whiteSpace: 'pre-wrap' }}>{'Type: ' + IE[d.ik] + '\nWhat happened: ' + aiScrub(d.id) + '\nAction taken: ' + aiScrub(d.ia) + '\nFollow-up: ' + aiScrub(d.ifu)}</div>
      <div className="acts"><button type="button" className="b" onClick={runAi}>Send to Google Gemini</button><button type="button" className="b g" onClick={() => setD((o) => ({ ...o, cf: false }))}>Cancel</button></div></div> : null}
    {d.ai === 'busy' ? <p className="m">Writing the note...</p> : d.ai ? <p className="m">{d.ai}</p> : null}
    <h2>AI settings</h2>
    <p className="m">What you type goes to Google (Gemini) to be translated and written. On the free tier Google may use it to improve its products. Write the room number only, no guest names. On the web the key is not saved; you enter it each time you open the page. Get it free at aistudio.google.com/apikey.</p>
    <Field id="shg-gk" label="Gemini API key" value={d.key} onChange={set('key')} password placeholder="AIza..." />
    {d.out ? <><h2>The note</h2><textarea dir="ltr" style={{ minHeight: 130 }} readOnly value={d.out} />
      <div className="acts"><CopyButton variant="secondary" compact label="Copy note" text={d.out} /><button type="button" className="b g" onClick={() => { const tn = Date.now(); upd((s) => ({ ...s, book: [{ id: tn, uid: 'web-' + tn, date: today(), room: d.ir.trim(), text: d.out }, ...s.book] })); if (onSync) onSync(); }}>Save it to the notebook</button></div></> : null}
  </>;
  const sub2 = () => { const q = norm(d.q); const hint = <p className="m">Notes sync between this page and the phone app by themselves. Write room numbers only, never a guest name.</p>; const l = S.book.filter((n) => !q || norm((n.room || '') + ' ' + n.date + ' ' + n.text).includes(q));
    return <>
      {hint}
      <Field id="shg-q" label="Search (room, date, word)" value={d.q} onChange={set('q')} />
      <h2>New note</h2>
      <Field id="shg-br" label="Room number (optional)" value={d.br} onChange={set('br')} numeric="numeric" />
      <Field id="shg-bt" label="Note" value={d.bt} onChange={set('bt')} area />
      <button type="button" className="b" onClick={() => { if (!d.bt.trim()) return; const tn = Date.now(); upd((s) => ({ ...s, book: [{ id: tn, uid: 'web-' + tn, date: today(), room: d.br.trim(), text: d.bt.trim() }, ...s.book] })); setD((o) => ({ ...o, br: '', bt: '' })); if (onSync) onSync(); }}>Save</button>
      <h2>Notes</h2>
      {!l.length && <p className="m">{S.book.length ? 'No results.' : 'The notebook is empty.'}</p>}
      {l.map((n) => <div className="job" key={n.id}><div className="jh"><strong>{n.room ? 'Room ' + n.room : 'General'}</strong><span className="m" dir="ltr">{n.date}</span><button type="button" className="x" aria-label="Delete" onClick={() => { upd((s) => ({ ...s, book: s.book.filter((x) => x.id !== n.id) })); if (onSync) onSync(); }}>×</button></div><div dir="auto" style={{ whiteSpace: 'pre-wrap' }}>{n.text}</div></div>)}
    </>; };
  return <>
    <div className="pills">{SUBS.map((n, i) => <button key={n} type="button" className="p" aria-pressed={i === S.sub} onClick={() => upd((s) => ({ ...s, sub: i }))}>{n}</button>)}</div>
    {S.sub === 3 ? <ComplaintCases /> : [sub0, sub1, sub2][S.sub]()}
  </>;
}

// Pulls job applications sent to the relay mailbox (by the assistant or the
// jobs agent) and merges them without duplicates. Only company, role, date,
// status and a city/link note ever travel; the relay enforces the same.
function useJobsPull(upd, Sref) {
  const ref = useRef({ lastPull: 0 });
  useEffect(() => {
    const cfg = loadSync(); if (!cfg.url || !cfg.key) return;
    const pull = async () => {
      const now = Date.now(); if (now - ref.current.lastPull < 15000) return; ref.current.lastPull = now;
      try {
        const list = await pullJobs(cfg, 'web');
        const fresh = [];
        list.forEach((o) => {
          const j = scrubJob(o); if (!j.company) return;
          const k = norm(j.company) + '|' + norm(j.role) + '|' + j.date;
          if (Sref.current.jobs.some((x) => norm(x.company) + '|' + norm(x.role) + '|' + x.date === k)) return;
          j.id = Date.now() + fresh.length;
          j.status = ST.includes(j.status) ? j.status : 'Applied';
          fresh.push(j);
        });
        if (fresh.length) upd((s) => ({ ...s, jobs: [...fresh, ...s.jobs] }));
      } catch (e) {}
    };
    pull();
    const onVis = () => { if (document.visibilityState === 'visible') pull(); };
    const onFocus = () => pull();
    const iv = setInterval(() => { if (document.visibilityState === 'visible') pull(); }, 60000);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onFocus);
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('focus', onFocus); };
  }, []);
}

// Pulls upsell entries pushed by the other side and merges them without
// duplicates (uid, or a content key for older entries). Deletions do not
// propagate, same as jobs.
function useUpsPull(upd, Sref) {
  const ref = useRef({ lastPull: 0 });
  useEffect(() => {
    const cfg = loadSync(); if (!cfg.url || !cfg.key) return;
    const upKey = (u) => u.uid || (u.date + '|' + String(u.room || '').toLowerCase() + '|' + u.type + '|' + u.amt);
    const pull = async () => {
      const now = Date.now(); if (now - ref.current.lastPull < 15000) return; ref.current.lastPull = now;
      try {
        const list = await pullUps(cfg, 'web');
        const fresh = [];
        list.forEach((o) => {
          const u = scrubUp(o); if (!u) return;
          if (Sref.current.ups.some((x) => upKey(x) === upKey(u))) return;
          u.id = Date.now() + fresh.length;
          fresh.push(u);
        });
        if (fresh.length) upd((s) => ({ ...s, ups: [...fresh, ...s.ups] }));
      } catch (e) {}
    };
    pull();
    const onVis = () => { if (document.visibilityState === 'visible') pull(); };
    const onFocus = () => pull();
    const iv = setInterval(() => { if (document.visibilityState === 'visible') pull(); }, 60000);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onFocus);
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('focus', onFocus); };
  }, []);
}

// Pulls shift-notebook entries pushed by the app and merges them without
// duplicates. Deletions do not propagate, same as upsells and jobs.
function useNotesPull(upd, Sref) {
  const ref = useRef({ lastPull: 0 });
  useEffect(() => {
    const cfg = loadSync(); if (!cfg.url || !cfg.key) return;
    const contentKey = (n) => n.date + '|' + String(n.room || '').toLowerCase() + '|' + String(n.text || '').slice(0, 80);
    const sameNote = (a, b) => (a.uid && b.uid && a.uid === b.uid) || contentKey(a) === contentKey(b);
    const pull = async () => {
      const now = Date.now(); if (now - ref.current.lastPull < 15000) return; ref.current.lastPull = now;
      try {
        const list = await pullNotes(cfg, 'web');
        const fresh = [];
        list.forEach((o) => {
          const n = scrubNote(o); if (!n) return;
          if (Sref.current.book.some((x) => sameNote(x, n))) return;
          if (fresh.some((x) => sameNote(x, n))) return;
          n.id = Date.now() + fresh.length;
          fresh.push(n);
        });
        if (fresh.length) upd((s) => ({ ...s, book: [...fresh, ...s.book] }));
      } catch (e) {}
    };
    pull();
    const onVis = () => { if (document.visibilityState === 'visible') pull(); };
    const onFocus = () => pull();
    const iv = setInterval(() => { if (document.visibilityState === 'visible') pull(); }, 60000);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onFocus);
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('focus', onFocus); };
  }, []);
}

import { ShoghliAI, scrub as aiScrub } from './shoghliai';
import { LookHotspot, ExitHotspot } from './look';
import './sync2';
// Hub 3.0.0: the Personal / Team workspace switch. Team mode swaps the whole
// Hub tab for the team workspace (teamview.tsx); personal data is untouched.

// Hub 3.3.0 prototype design: light/dark + compact/comfortable toggles.
// 3.3.1: mounted in .shg-top (always visible), NOT .shg-tb — theme.css
// hides .shg-tb with display:none!important except modern look + wide +
// .ov-lux pages, which made the toggles invisible in the live demo.
// Preference only, stored on this device; body data attributes drive
// design330.css. No guest data involved.
function DesignToggles() {
  const [theme, setTheme] = useState(() => { try { return localStorage.getItem('hub.design.theme') || 'dark'; } catch (e) { return 'dark'; } });
  const [density, setDensity] = useState(() => { try { return localStorage.getItem('hub.design.density') || 'comfortable'; } catch (e) { return 'comfortable'; } });
  useEffect(() => { document.body.dataset.hubTheme = theme; try { localStorage.setItem('hub.design.theme', theme); } catch (e) {} }, [theme]);
  useEffect(() => { document.body.dataset.hubDensity = density; try { localStorage.setItem('hub.design.density', density); } catch (e) {} }, [density]);
  return <>
    <button type="button" className="hub-design-btn" aria-pressed={theme === 'light'} aria-label="Toggle light mode" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>{theme === 'light' ? 'Dark' : 'Light'}</button>
    <button type="button" className="hub-design-btn" aria-pressed={density === 'compact'} aria-label="Toggle compact density" onClick={() => setDensity(density === 'compact' ? 'comfortable' : 'compact')}>{density === 'compact' ? 'Comfortable' : 'Compact'}</button>
  </>;
}

function TeamSwitcher() {
  const mode = useTeamMode();
  const t = useTeam();
  const teamName = isDemo() ? 'Demo Team' : (t.hotel ? t.hotel.name : 'Team');
  const toTeam = () => {
    setTeamMode('team');
    if (!isDemo() && !wsId()) window.dispatchEvent(new CustomEvent('hub-nav', { detail: { tab: 4, anchor: 'g-team' } }));
  };
  return <div className="tm-switch" role="group" aria-label="Workspace">
    <button type="button" className={mode === 'personal' ? 'on' : ''} aria-pressed={mode === 'personal'} onClick={() => setTeamMode('personal')}>Personal</button>
    <button type="button" className={mode === 'team' ? 'on' : ''} aria-pressed={mode === 'team'} onClick={toTeam}>{teamName}</button>
  </div>;
}
function HubTab({ children }) {
  const mode = useTeamMode();
  if (mode === 'team') return <div className="shg-hub" dir="ltr">{(isDemo() || wsId()) ? <TeamGate /> : <section className="d-sec"><div className="d-card"><h3>No team workspace yet</h3><p className="st-m">Create your hotel's workspace, or join one with its code, in Settings → Team workspace.</p><div className="st-btns"><button className="pri" onClick={() => window.dispatchEvent(new CustomEvent('hub-nav', { detail: { tab: 4, anchor: 'g-team' } }))}>Open Settings → Team</button><button onClick={() => setTeamMode('personal')}>Back to personal</button></div></div></section>}</div>;
  return <div className="shg-hub" dir="ltr">{children}</div>;
}
function UpdateBanner() {
  const [up, setUp] = useState(!!(window as any).__hubUpdate);
  useEffect(() => { const f = () => setUp(true); window.addEventListener('hub-update', f); return () => window.removeEventListener('hub-update', f); }, []);
  if (!up) return null;
  return <button type="button" className="hub-upd" onClick={() => { try { const r = (window as any).__hubUpdate && (window as any).__hubUpdate.reg; if (r && r.waiting) r.waiting.postMessage('skip'); } catch (e) {} setTimeout(() => window.location.reload(), 700); }}>Update ready, tap to reload</button>;
}
export function Shell() {
  const { S, upd, saved } = useShellState();
  const Sref = useRef(S); useEffect(() => { Sref.current = S; });
  useEffect(() => { upd((s) => (s.tab ? { ...s, tab: 0 } : s)); }, []); // always open on Hub
  const jtimer = useRef(null);
  const jobsPush = () => { clearTimeout(jtimer.current); jtimer.current = setTimeout(() => { pushJobs(loadSync(), 'web', Sref.current.jobs).catch(() => {}); }, 1500); };
  useEffect(() => { const f = () => upd((s) => (s.tab ? { ...s, tab: 0 } : s)); window.addEventListener('hub-reslist', f); return () => window.removeEventListener('hub-reslist', f); }, []);
  useEffect(() => { const f = (e) => { const d = e.detail || {}; upd((s) => ({ ...s, tab: d.tab, sub: d.sub === undefined ? s.sub : d.sub })); setTimeout(() => { const el = d.anchor && document.getElementById(d.anchor); if (el) el.scrollIntoView({ block: 'start' }); else window.scrollTo({ top: 0 }); }, 120); }; window.addEventListener('hub-nav', f); return () => window.removeEventListener('hub-nav', f); }, []);
  useJobsPull(upd, Sref);
  const utimer = useRef(null);
  const upsPush = () => { clearTimeout(utimer.current); utimer.current = setTimeout(() => { pushUps(loadSync(), 'web', Sref.current.ups).catch(() => {}); }, 1500); };
  useUpsPull(upd, Sref);
  const ntimer = useRef(null);
  const notesPush = () => { clearTimeout(ntimer.current); ntimer.current = setTimeout(() => { pushNotes(loadSync(), 'web', Sref.current.book).catch(() => {}); }, 1500); };
  useNotesPull(upd, Sref);
  const [, hb] = useState(0); useEffect(() => { const f = () => hb((n) => n + 1); window.addEventListener('hub-page', f); return () => window.removeEventListener('hub-page', f); }, []);
  const ovs = overviewStats();
  const XBADGE = { arrivals: ovs.arr || 0, departures: typeof ovs.dep === 'number' ? ovs.dep : 0, inhouse: ovs.inhRes || 0, pages: 0 };
  const hm = (at) => (at ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(at)) : '');
  const XTIP = {
    arrivals: (ovs.arr || 0) + ' still to arrive' + (ovs.arrSrc ? ' · OPERA ' + hm(ovs.arrSrc) : lists.arrivals ? ' · list read ' + hm(lists.arrivals.at) : ''),
    departures: (typeof ovs.dep === 'number' ? ovs.dep : 0) + ' departures pending' + (ovs.depSrc ? ' · OPERA ' + hm(ovs.depSrc) : lists.departures ? ' · list read ' + hm(lists.departures.at) : ''),
    inhouse: (ovs.inhRes || 0) + ' guests in house' + (ovs.inhSrc ? ' · OPERA ' + hm(ovs.inhSrc) : lists.inhouse ? ' · list read ' + hm(lists.inhouse.at) : '') };
  const pane = (c) => <FileCard><div className="shg-sh" dir="ltr">{c}<p className="m" style={{ textAlign: 'center' }}>Reports, jobs and upsells sync between your phone and this page with no guest names. Everything else stays on this device.</p></div></FileCard>;
  return <div className="shg-wrap">
    <div className="shg-top"><div className="lg"><svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="22" fill="#0a1730" stroke="#d6a84a" strokeWidth="2.5" /><path d="M16 31a8 8 0 0 1 16 0M24 19v-3M21 16h6" fill="none" stroke="#d6a84a" strokeWidth="2.4" strokeLinecap="round" /><path d="M13 35h22" stroke="#f1d58b" strokeWidth="2.4" strokeLinecap="round" /></svg></div><div><b>{TABS[S.tab] === 'Hub' ? 'Front Desk Hub' : LABELS[S.tab]}</b><small>{TABS[S.tab] === 'Hub' ? 'PLAN · OPERATE · DELIGHT' : SUBT[S.tab]}</small></div><span className="hub-design-toggles"><DesignToggles /></span></div>
    <div className="shg-prof"><span className="shg-ava"><svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4" /><path d="M4 21v-1a8 8 0 0 1 16 0v1" /></svg></span><div><b>Front Office</b><small>Desk shift</small></div></div>
    <div className="shg-tb"><button type="button" aria-label="Full screen" onClick={() => { try { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen(); } catch (e) {} }}><svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg></button><button type="button" aria-label="To do" onClick={() => openView('todo')}><svg viewBox="0 0 24 24"><path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7M10 20a2 2 0 0 0 4 0" /></svg>{ovs.todoTot - ovs.todoDone > 0 ? <em>{ovs.todoTot - ovs.todoDone}</em> : null}</button><button type="button" aria-label="Notes" onClick={() => upd((s) => ({ ...s, tab: 2 }))}><svg viewBox="0 0 24 24"><path d="M6 3h12v18l-6-4-6 4z" /></svg></button><span className="shg-tb-u"><span className="shg-ava"><svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4" /><path d="M4 21v-1a8 8 0 0 1 16 0v1" /></svg></span>admin</span></div>
    <nav className="shg-bar" aria-label="Shoghli sections">{TABS.map((t, i) => <button key={t} type="button" style={{ order: NAVORD[i] }} aria-pressed={S.tab === i} onClick={() => upd((s) => ({ ...s, tab: i }))}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[i]} /></svg><span>{LABELS[i]}</span>{i === 0 ? <AlertsBadge /> : null}{i === 0 ? <svg className="shg-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg> : null}</button>)}</nav>
    {saved.message ? <Caption>{saved.message}</Caption> : null}
    <DemoBanner />
    <UpdateBanner />
    {S.tab === 0 ? <><TeamSwitcher /><HubTab><AlertsBanner /><OperaPanel /><HubApp /></HubTab></> : null}
    {S.tab === 1 ? pane(<ShiftPane S={S} upd={upd} />) : null}
    {S.tab === 2 ? pane(<NotebookPane S={S} upd={upd} onSync={() => { upsPush(); notesPush(); }} />) : null}
    {S.tab === 3 ? pane(<JobsPane S={S} upd={upd} onSync={jobsPush} />) : null}
    {S.tab === 4 ? <div dir="ltr"><SettingsPane /></div> : null}
    {S.tab === 5 ? pane(<ScanPane />) : null}
    <LookHotspot />
    <ExitHotspot />
    <ShoghliAI S={S} cfg={{ kinds: KINDS, upsell: UT, tasks: TASKS, tabs: TABS }} api={{
      note: (k, t) => upd((s) => ({ ...s, notes: [...s.notes, { id: Date.now(), kind: k, text: t, done: false }] })),
      upsell: (i, r, n) => { const tn = Date.now(); upd((s) => ({ ...s, ups: [{ id: tn, uid: 'web-' + tn, date: today(), room: r, type: i, amt: n }, ...s.ups] })); upsPush(); },
      counter: (k, d) => upd((s) => ({ ...s, counts: { ...s.counts, [k]: Math.max(0, s.counts[k] + d) } })),
      check: (i, on) => upd((s) => ({ ...s, checks: on ? (s.checks.includes(i) ? s.checks : [...s.checks, i]) : s.checks.filter((x) => x !== i) })),
      book: (r, t) => { const tn = Date.now(); upd((s) => ({ ...s, book: [{ id: tn, uid: 'web-' + tn, date: today(), room: r, text: t }, ...s.book] })); notesPush(); },
      job: (c, r, n) => { upd((s) => ({ ...s, jobs: [{ id: Date.now(), company: c, role: r, status: 'Applied', date: today(), note: n }, ...s.jobs] })); jobsPush(); },
      open: (i) => upd((s) => ({ ...s, tab: i })) }} />
  </div>;
}
