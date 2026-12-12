// @ts-nocheck
// Team workspace UI (Hub 3.0.0, Team Stage 1). Rendered in place of the
// personal Hub boards while the workspace switch is on Team. Everything here
// reads and writes through team.ts only — personal stores are never touched.
import React, { useEffect, useRef, useState } from 'react';
import { isDemo } from './demo';
import { extensionMatches, dubaiDay } from './opera';
import { parseReport } from './parse';
import { auth, emailIn, emailUp, signOut, nice } from './fb';
import {
  useTeam, useTeamMode, teamMode, setTeamMode, wsId, pinIsSet, pinSet, pinCheck, teamLocked, teamSetLocked,
  teamTouch, teamIdleMs, LOCK_AFTER_MS, deviceLabel, hmOf, agoOf, TEAM_ROLES, canWrite, canManageAny,
  canManageMember, manageableRoles, TEAM_RULES, teamCreate, teamJoin, teamLeave, teamDeleteWorkspace,
  teamSetRole, teamRemoveMember, teamHeartbeat, teamLogOpen, teamMarkOpenSeen, teamAddWakeup, teamCallWakeup,
  teamRemoveWakeup, teamSetDeps, teamTick, teamAddNote, depRowKey, extTickKey,
} from './team';

const todayLbl = () => new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Dubai' });

// ------------------------------------------------------------- lock gate ---
export function TeamGate() {
  const t = useTeam();
  const [locked, setLockedState] = useState(teamLocked());
  const [pinReady, setPinReady] = useState(pinIsSet(wsId()));
  useEffect(() => { const f = () => { setLockedState(teamLocked()); setPinReady(pinIsSet(wsId())); }; window.addEventListener('hub-team', f); return () => window.removeEventListener('hub-team', f); }, []);
  // Auto-lock after 10 minutes without activity while the team space is open.
  useEffect(() => {
    const onAct = () => teamTouch();
    window.addEventListener('pointerdown', onAct); window.addEventListener('keydown', onAct);
    const iv = setInterval(() => { if (!teamLocked() && teamIdleMs() > LOCK_AFTER_MS) { teamSetLocked(true); setLockedState(true); } }, 20000);
    return () => { window.removeEventListener('pointerdown', onAct); window.removeEventListener('keydown', onAct); clearInterval(iv); };
  }, []);
  useEffect(() => { if (!locked && pinReady) { teamLogOpen(); const iv = setInterval(() => teamHeartbeat(), 60000); return () => clearInterval(iv); } }, [locked, pinReady, t.status]);
  if (!pinReady || locked) return <TeamLock hasPin={pinReady} onUnlock={() => { teamSetLocked(false); setLockedState(false); setPinReady(true); teamTouch(); }} />;
  return <TeamWorkspace />;
}

function TeamLock({ hasPin, onUnlock }: { hasPin: boolean; onUnlock: () => void }) {
  const [pin, setPin] = useState(''); const [pin2, setPin2] = useState(''); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const go = async () => {
    if (busy) return; setBusy(true); setMsg('');
    if (!hasPin) {
      if (!/^\d{4,8}$/.test(pin)) { setMsg('Use a PIN of 4 to 8 digits.'); setBusy(false); return; }
      if (pin !== pin2) { setMsg('The two PINs do not match.'); setBusy(false); return; }
      await pinSet(wsId(), pin); setBusy(false); onUnlock(); return;
    }
    if (await pinCheck(wsId(), pin)) { setBusy(false); onUnlock(); } else { setMsg('Wrong PIN. Try again.'); setBusy(false); }
  };
  return <section className="d-sec"><div className="d-card tm-lock">
    <h3>{hasPin ? 'Team workspace is locked' : 'Set your team PIN'}</h3>
    <p className="st-m">{hasPin ? 'Enter your PIN to open the team workspace on this device. The workspace locks itself after 10 minutes without activity.' : 'Choose a PIN for the team workspace on this device. You will enter it whenever the workspace has locked. Only a scrambled hash of the PIN is kept, on this device only.'}</p>
    <div className="d-filters">
      <input className="d-room-in" type="password" inputMode="numeric" autoComplete="off" placeholder={hasPin ? 'PIN' : 'New PIN'} aria-label="Team PIN" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))} onKeyDown={(e) => { if (e.key === 'Enter') go(); }} />
      {!hasPin ? <input className="d-room-in" type="password" inputMode="numeric" autoComplete="off" placeholder="PIN again" aria-label="Repeat PIN" value={pin2} onChange={(e) => setPin2(e.target.value.replace(/\D/g, '').slice(0, 8))} onKeyDown={(e) => { if (e.key === 'Enter') go(); }} /> : null}
      <button className="d-ko" onClick={go} disabled={busy || !pin}>{hasPin ? 'Unlock' : 'Set PIN and open'}</button>
    </div>
    {msg ? <p className="op-warn">{msg}</p> : null}
    <div className="st-btns"><button onClick={() => setTeamMode('personal')}>Use my personal Hub instead</button></div>
  </div></section>;
}

// ------------------------------------------------------------ workspace ----
function TeamWorkspace() {
  const t = useTeam();
  const [note, setNote] = useState('');
  const [wRoom, setWRoom] = useState(''); const [wTime, setWTime] = useState(''); const [wNote, setWNote] = useState('');
  const [depText, setDepText] = useState(''); const [msg, setMsg] = useState('');
  // Guest names for the departures board live ONLY on this device (Phase 7):
  // the device that loads the report keeps a local key->name map; the shared
  // list itself carries room/time/status and a hashed key, never names.
  const depNamesKey = 'hub.team.depnames.' + t.day;
  const [depNames, setDepNames] = useState(() => { try { return JSON.parse(localStorage.getItem('hub.team.depnames.' + dubaiDay(Date.now())) || '{}'); } catch (e) { return {}; } });
  const fileRef = useRef<HTMLInputElement>(null);
  const me = t.me; const role = me ? me.role : '';
  const writable = canWrite(role);
  const onNow = t.presence.filter((p) => Date.now() - (p.at || 0) < 3 * 60000);
  const say = (m: string) => { setMsg(m); if (m) setTimeout(() => setMsg(''), 4000); };
  const doAddWake = async () => { const r = wRoom.replace(/\D/g, '').slice(0, 5); if (!r || !/^\d{2}:\d{2}$/.test(wTime)) { say('Enter the room and the time.'); return; } const e = await teamAddWakeup(r, wTime, wNote.trim()); say(e || 'Wake-up call added — the whole team sees it now.'); if (!e) { setWRoom(''); setWNote(''); } };
  const loadDeps = async (text: string) => {
    const res = parseReport(text, 'D');
    const rows = (res.recs || []).filter((r: any) => r.room).map((r: any) => ({ room: String(r.room), conf: String(r.conf || ''), depTime: String(r.depTime || ''), status: String(r.status || '') }));
    const names: Record<string, string> = {}; (res.recs || []).filter((r: any) => r.room && r.name).forEach((r: any) => { names[depRowKey(r)] = String(r.name); });
    try { localStorage.setItem(depNamesKey, JSON.stringify(names)); } catch (e) {} setDepNames(names);
    if (!rows.length) { say('No departures were read from that. Paste the OPERA departures report text, or drop the report file.'); return; }
    const e = await teamSetDeps(rows); say(e || 'Departures list shared with the team (' + rows.length + ' rooms). Names stay on this device only.');
    if (!e) setDepText('');
  };
  const exts = (() => { try { return extensionMatches(); } catch (e) { return []; } })();
  const depKey = (r: any) => r.key || depRowKey(r);
  return <section className="d-sec">
    <div className="d-card">
      <div className="d-fh"><b>{t.hotel ? t.hotel.name : 'Team workspace'}</b><span className="d-badge">{isDemo() ? 'Demo preview' : 'Live'}</span></div>
      <p className="st-m">{todayLbl()} · You are <b>{me ? me.name : '…'}</b>{role ? ' · ' + role : ''}. Everything on this page is shared with the whole team, live.</p>
      <div className="tm-pres">{onNow.length ? onNow.map((p) => <span key={p.uid} className="tm-chip"><i className="tm-on" />{p.name} · {p.role}<small>{p.device}</small></span>) : <span className="st-m">Nobody else is on right now.</span>}
        {t.presence.filter((p) => Date.now() - (p.at || 0) >= 3 * 60000).map((p) => <span key={p.uid} className="tm-chip off"><i />{p.name} · {agoOf(p.at)}</span>)}</div>
      <div className="st-btns"><button onClick={() => { teamSetLocked(true); }}>Lock now</button><button onClick={() => setTeamMode('personal')}>Back to my personal Hub</button></div>
      {t.status === 'error' ? <p className="op-warn">{t.error}</p> : null}
      {msg ? <p className="st-m"><b>{msg}</b></p> : null}
    </div>

    <div className="d-card"><h3>Wake-up calls today · {t.wakeup.length}</h3>
      <p className="st-m">Shared with the whole team — add a call here and everyone on shift sees it at once.</p>
      {writable ? <div className="d-filters">
        <input className="d-room-in" inputMode="numeric" placeholder="Room" aria-label="Room" value={wRoom} onChange={(e) => setWRoom(e.target.value.replace(/\D/g, '').slice(0, 5))} />
        <input className="d-room-in" type="time" aria-label="Wake-up time" value={wTime} onChange={(e) => setWTime(e.target.value)} />
        <input className="d-room-in" placeholder="Note (optional, no guest names)" aria-label="Note" value={wNote} onChange={(e) => setWNote(e.target.value.slice(0, 120))} />
        <button className="d-ko" onClick={doAddWake} disabled={!wRoom || !wTime}>Add call</button>
      </div> : <p className="st-m">Your role is Read-only — you can watch, not change.</p>}
      {!t.wakeup.length ? <p className="st-m">No wake-up calls yet today.</p> : t.wakeup.map((c) => <div key={c.id} className="d-ko" style={c.called ? { opacity: 0.62 } : undefined}><span>{c.time} · Room {c.room}{c.note ? ' — ' + c.note : ''}<br /><small className="st-m">added by {c.byName || ''}{c.called ? ' · called by ' + (c.calledBy || '') : ''}</small></span>
        <span className="st-btns">{writable && !c.called ? <button className="pri" onClick={async () => say(await teamCallWakeup(c.id) || '')}>Called</button> : null}{writable ? <button className="op-x" onClick={async () => say(await teamRemoveWakeup(c.id) || '')}>Remove</button> : null}</span></div>)}
    </div>

    <div className="d-card"><h3>Departures today · {t.deps.length}</h3>
      {t.depsMeta ? <p className="st-m">List loaded by {t.depsMeta.by} · {hmOf(t.depsMeta.at)}. Ticks are shared: everyone sees who confirmed what, and when. Guest names stay on the device that loaded the report — the shared list carries room, time and status only, so load the report here to see names. Lists shared before this update may still hold names in that day's record until the day rolls off.</p> : <p className="st-m">No departures list yet. Drop today's OPERA departures report here, or paste it, and the whole team works from the same list.</p>}
      {writable ? <><div className="st-btns"><button onClick={() => fileRef.current && fileRef.current.click()}>Drop / choose the departures report</button></div>
        <input ref={fileRef} type="file" accept=".txt,.csv,.tsv,text/plain" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files && e.target.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => loadDeps(String(r.result || '')); r.readAsText(f); e.target.value = ''; }} />
        <textarea className="tm-ta" placeholder="…or paste the departures report text here" value={depText} onChange={(e) => setDepText(e.target.value)} />
        <div className="st-btns"><button className="pri" onClick={() => loadDeps(depText)} disabled={!depText.trim()}>Load this list for the team</button></div></> : null}
      {t.deps.map((r) => { const k = 'dep|' + depKey(r); const tick = t.ticks[k]; const st = tick ? tick.state : '';
        return <div key={k} className="d-ko" style={st ? { opacity: 0.75 } : undefined}><span>Room {r.room}{depNames[depKey(r)] ? ' · ' + depNames[depKey(r)] : ''}{r.depTime ? ' · ' + r.depTime : ''}<br /><small className="st-m">{st === 'out' ? 'Checked out — confirmed by ' + tick.byName + ' · ' + hmOf(tick.at) : st === 'chased' ? 'Chased by ' + tick.byName + ' · ' + hmOf(tick.at) : 'Not confirmed yet'}</small></span>
          {writable ? <span className="st-btns"><button className={st === 'out' ? 'pri' : ''} onClick={async () => say(await teamTick('dep', depKey(r), st === 'out' ? '' : 'out') || '')}>{st === 'out' ? 'Undo out' : 'Checked out'}</button><button className={st === 'chased' ? 'pri' : ''} onClick={async () => say(await teamTick('dep', depKey(r), st === 'chased' ? '' : 'chased') || '')}>{st === 'chased' ? 'Undo chase' : 'Chased'}</button></span> : null}</div>; })}
    </div>

    <div className="d-card"><h3>Extensions today · {exts.length}</h3>
      <p className="st-m">Matched on this device from today's lists, as in your personal Hub — but the checked ticks here are the team's: who checked it and when shows for everyone.</p>
      {!exts.length ? <p className="st-m">No extensions in today's lists on this device yet.</p> : exts.map((m) => { const tick = t.ticks['ext|' + extTickKey(m.key)]; const done = !!tick;
        return <div key={m.key} className="d-ko" style={done ? { opacity: 0.75 } : undefined}><span>{m.name || 'Guest'} · {m.oldRoom ? 'out of ' + m.oldRoom : 'leaving'}{m.newRoom ? ' → room ' + m.newRoom : ''} <span className="d-badge">{m.level}</span><br /><small className="st-m">{done ? 'Checked by ' + tick.byName + ' · ' + hmOf(tick.at) : 'Not checked yet'}</small></span>
          {writable ? <span className="st-btns"><button className={done ? 'pri' : ''} onClick={async () => say(await teamTick('ext', extTickKey(m.key), done ? '' : 'checked') || '')}>{done ? 'Undo check' : 'Mark checked'}</button></span> : null}</div>; })}
    </div>

    <div className="d-card"><h3>Handover notes</h3>
      {writable ? <><textarea className="tm-ta" placeholder="Write a note for the whole team (room numbers, no guest names needed)" value={note} onChange={(e) => setNote(e.target.value.slice(0, 500))} />
        <div className="st-btns"><button className="pri" onClick={async () => { const e = await teamAddNote(note); say(e || 'Note shared.'); if (!e) setNote(''); }} disabled={!note.trim()}>Add note</button></div></> : null}
      {!t.notes.length ? <p className="st-m">No notes yet today.</p> : t.notes.map((n) => <div key={n.id} className="d-ko"><span><b>{n.byName}</b> · {n.byRole} · {hmOf(n.at)}<br />{n.text}</span></div>)}
    </div>

    <div className="d-card"><h3>Activity</h3>
      {!t.activity.length ? <p className="st-m">Nothing yet.</p> : t.activity.slice(0, 30).map((a) => <div key={a.id} className="d-ko"><span>{a.text}<br /><small className="st-m">{agoOf(a.at)} · {hmOf(a.at)}</small></span></div>)}
    </div>
  </section>;
}

// -------------------------------------------------------------- settings ---
export function TeamSettings() {
  const t = useTeam();
  const mode = useTeamMode();
  const u = auth.currentUser;
  const [email, setEmail] = useState(''); const [pw, setPw] = useState(''); const [dname, setDname] = useState('');
  const [wsName, setWsName] = useState('Novotel Dubai Gold District'); const [code, setCode] = useState('');
  const [msg, setMsg] = useState(''); const [arm, setArm] = useState(''); const [showRules, setShowRules] = useState(false);
  const say = (m: string) => { setMsg(m); if (m) setTimeout(() => setMsg(''), 5000); };
  const fullRules = () => { return 'rules_version = \'2\';\nservice cloud.firestore {\n  match /databases/{database}/documents {\n    // … your existing rules stay as they are — add the block below\n    // inside match /databases/{database}/documents, before any catch-all …\n' + TEAM_RULES + '\n  }\n}\n'; };
  const copyRules = async () => { try { await navigator.clipboard.writeText(fullRules()); say('Rules copied. Paste them in the Firebase console (Firestore Database → Rules), inside the match /databases block, then Publish.'); } catch (e) { say('Copy failed — open the rules below and copy them by hand.'); setShowRules(true); } };
  const me = t.me; const myRole = me ? me.role : '';
  const mgr = canManageAny(myRole);
  const opensMine = t.opens.filter((o) => me && o.uid === me.uid);
  const opensShown = mgr ? t.opens : opensMine;
  return <section className="st-card" id="g-team"><h3>Team workspace</h3>
    <p className="st-m">A live space for the whole front-desk team, inside this same Hub: shared wake-up calls, departure and extension ticks, handover notes and an activity log — everyone sees changes as they happen. It is fully separate from your personal Hub: your personal data, personal sync and on-device guest memory never enter the team space, and team data never enters your personal side. Shared boards carry room numbers and status only — guest names and confirmation numbers are never written to the team cloud; names show only on a device that loaded the report itself. Day records shared before Hub 3.1.7 may still hold names until that day rolls off.</p>
    {isDemo() ? <>
      <p className="st-m"><b>Demo preview:</b> you are looking at a fake “Demo Team” with two colleagues, kept on this device only — nothing is sent anywhere. Exit demo and sign in to create or join the real workspace.</p>
      <div className="st-btns"><button className="pri" onClick={() => setTeamMode('team')}>Open the Demo Team</button>{mode === 'team' ? <button onClick={() => setTeamMode('personal')}>Back to personal</button> : null}</div>
    </> : <>
      {!u ? <>
        <p className="st-m">Sign in with the team account to use the workspace. This is the Hub's Firebase account — the admin approves new accounts first (Settings → Admin), then you join a workspace with its code.</p>
        <input className="st-in" type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <input className="st-in" type="password" placeholder="Password (8+ characters)" value={pw} onChange={(e) => setPw(e.target.value)} />
        <div className="st-btns"><button className="pri" onClick={async () => { try { await emailIn(email.trim(), pw, true); say('Signed in.'); } catch (e) { say(nice(e)); } }}>Sign in</button>
          <button onClick={async () => { try { await emailUp(email.trim(), pw); say('Account created. The admin approves it, then join with the code.'); } catch (e) { say(nice(e)); } }}>Create account</button></div>
      </> : !t.hotel ? <>
        <p className="st-m">Signed in as <b>{u.email}</b>. Create your hotel's workspace (you become its Owner) or join one with its code.</p>
        <input className="st-in" placeholder="Your display name (e.g. Momo)" value={dname} onChange={(e) => setDname(e.target.value)} />
        <input className="st-in" placeholder="Workspace name" value={wsName} onChange={(e) => setWsName(e.target.value)} />
        <div className="st-btns"><button className="pri" onClick={async () => say(await teamCreate(wsName, dname) || 'Workspace created — you are the Owner. Share the join code from the card below.')}>Create workspace</button></div>
        <input className="st-in" placeholder="Join code (e.g. K7QX2P)" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
        <div className="st-btns"><button onClick={async () => say(await teamJoin(code, dname) || 'Joined — welcome to the team.')}>Join with code</button><button className="warn" onClick={async () => { await signOut(); }}>Sign out</button></div>
        {t.status === 'error' ? <p className="op-warn">{t.error}</p> : null}
      </> : <>
        <div className="st-row"><span>Workspace</span><b>{t.hotel.name}</b></div>
        <div className="st-row"><span>Join code</span><b>{mgr || myRole === 'Owner' ? t.hotel.joinCode : 'Ask an Owner or Manager'}</b></div>
        <div className="st-row"><span>You</span><b>{me ? me.name + ' · ' + me.role : '…'}</b></div>
        <div className="st-btns"><button className="pri" onClick={() => setTeamMode(mode === 'team' ? 'personal' : 'team')}>{mode === 'team' ? 'Switch to personal' : 'Open team workspace'}</button>
          <button onClick={() => { teamSetLocked(true); if (mode !== 'team') setTeamMode('team'); say('Workspace locked.'); }}>Lock now</button></div>
        <h4 style={{ margin: '14px 0 6px' }}>Members ({t.members.length})</h4>
        {t.members.map((m) => <div key={m.uid} className="st-row" style={{ flexWrap: 'wrap', gap: 8 }}><span><b>{m.name || m.email}</b> · {m.role}{m.uid === (me && me.uid) ? ' · you' : ''}<br /><small>{m.email}</small></span>
          {canManageMember(myRole, m.role) && m.uid !== (me && me.uid) ? <span className="st-btns"><select className="st-sel" value={m.role} onChange={async (e) => say(await teamSetRole(m.uid, e.target.value) || 'Role updated.')}>{TEAM_ROLES.filter((r) => manageableRoles(myRole).includes(r) || r === m.role).map((r) => <option key={r} value={r}>{r}</option>)}</select>
            <button className="warn" onClick={async () => { if (arm === 'rm' + m.uid) { setArm(''); say(await teamRemoveMember(m.uid) || 'Member removed.'); } else setArm('rm' + m.uid); }}>{arm === 'rm' + m.uid ? 'Tap again to remove' : 'Remove'}</button></span> : null}</div>)}
        <h4 style={{ margin: '14px 0 6px' }}>Device-open log</h4>
        <p className="st-m">Every time the team workspace is opened, the device and time are logged under the member's account.{mgr ? ' Owners and Managers see the whole team\u2019s log.' : ' You see your own entries.'} Mark your own entries once you have seen them.</p>
        {opensShown.length ? opensShown.slice(0, 15).map((o) => <div key={o.id} className="st-row"><span>{o.name} · {o.device}<br /><small>{agoOf(o.at)} · {hmOf(o.at)}</small></span>{o.seen ? <b className="st-pill ok">Seen</b> : me && o.uid === me.uid ? <button onClick={() => teamMarkOpenSeen(o.id)}>This was me</button> : <b className="st-pill">New</b>}</div>) : <p className="st-m">No openings logged yet.</p>}
        <div className="st-btns" style={{ marginTop: 12 }}><button className="warn" onClick={async () => { if (arm === 'leave') { setArm(''); say(await teamLeave() || 'You left the workspace.'); } else setArm('leave'); }}>{arm === 'leave' ? 'Tap again to leave' : 'Leave workspace'}</button>
          {myRole === 'Owner' ? <button className="warn" onClick={async () => { if (arm === 'del') { setArm(''); say(await teamDeleteWorkspace() || 'Workspace deleted.'); } else setArm('del'); }}>{arm === 'del' ? 'Tap again to delete the workspace' : 'Delete workspace'}</button> : null}</div>
      </>}
      <h4 style={{ margin: '14px 0 6px' }}>Workspace protection</h4>
      <p className="st-m">The workspace locks itself after 10 minutes without activity; opening it again needs your PIN (set the first time you enter, kept only as a scrambled hash on this device). Use “Lock now” whenever you step away from a shared computer.</p>
      <div className="st-btns"><button onClick={() => { try { localStorage.removeItem('hub.team.pin.' + (wsId() || 'demo')); } catch (e) {} teamSetLocked(true); say('PIN cleared — you will set a new one next time you open the workspace.'); }}>Reset my PIN</button></div>
      <h4 style={{ margin: '14px 0 6px' }}>One-time Firebase setup (Owner)</h4>
      <p className="st-m">The app cannot change Firebase security rules by itself — rules are set in the Firebase console. Once, the Owner pastes the team rules there: Firebase console → your project → Firestore Database → Rules → paste the block inside the existing <code>match /databases/&#123;database&#125;/documents</code> block, before any catch-all → Publish. The same block is also saved in the app repository as part of firestore.rules. Until the rules are pasted, Firebase may refuse team reads and writes — the workspace says so when it happens.</p>
      <div className="st-btns"><button className="pri" onClick={copyRules}>Copy the team rules</button><button onClick={() => setShowRules(!showRules)}>{showRules ? 'Hide rules' : 'Show rules'}</button></div>
      {showRules ? <textarea className="tm-ta" readOnly rows={18} value={fullRules()} /> : null}
    </>}
    {msg ? <p className="st-m"><b>{msg}</b></p> : null}
  </section>;
}
