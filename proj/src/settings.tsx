import { DemoCard } from './demo';
import { LookSettings } from './look';
import { DeviceSync } from './sync2';
import React, { useEffect, useMemo, useState } from 'react';
import { useLocalState } from '@instinct/files';
import { useHubStore } from './store';
import { SyncPanel, DEFAULT_SYNC_URL, DEFAULT_SYNC_KEY } from './sync';
import { auth, signOut, pushAll, pullAll, syncState, onSync, cloudBlock, probeAdmin, adminProfiles, adminLogs, adminSet, adminRemove, ROLES } from './fb';
import { loadSync, saveSync } from './sync';
import { OperaSettings, clearOperaData, clearFileRecs, clearDay, daySnapDays, dubaiDay, askRevoke } from './opera';
import { GuestMemoryViewer } from './gmemview';
import { TeamSettings } from './teamview';
import { clearReports } from './reports';

const VERSION = String((window as any).__HUB_VERSION__ || '');
const P = 'hub.state.';

const clrHm = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit' }).format(new Date());
function ClearData() {
  const [arm, setArm] = useState(''); const [done, setDone] = useState(''); const [dayPick, setDayPick] = useState(() => dubaiDay(Date.now()));
  const dayOpts = [dubaiDay(Date.now()), dubaiDay(Date.now() - 864e5), dubaiDay(Date.now() - 2 * 864e5)];
  const go = (k: string, fn: () => void, label: string) => { if (arm !== k) { setArm(k); return; } fn(); setArm(''); setDone(label + ' - cleared ' + clrHm()); };
  const wipeAll = () => { try { const keep: any = {}; ['hub.guest'].forEach((k) => { const v = localStorage.getItem(k); if (v != null) keep[k] = v; }); const rm: string[] = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (!(k in keep) && !k.startsWith('firebase')) rm.push(k); } rm.forEach((k) => localStorage.removeItem(k)); Object.keys(keep).forEach((k) => localStorage.setItem(k, keep[k])); } catch (e) {} location.reload(); };
  const Row = ({ k, fn, label, desc }: any) => <div style={{ margin: '0 0 14px' }} key={k}>
    <div className="st-btns"><button type="button" className={arm === k ? 'clr-arm' : ''} onClick={() => go(k, fn, label)}>{arm === k ? 'Tap again to erase' : label}</button></div>
    <p className="st-m">{desc}</p></div>;
  return <div className="hub-panel" id="g-clear"><h3>Clear data on this device</h3>
    <Row k="opera" label="Clear OPERA data - all days" desc="Erases the arrivals, departures and in-house lists, dashboard figures, queue and revenue reads, chat reads, captured pages, check-in events, credit and billing reads, saved names, report memory, trend, per-day counts, saved day snapshots, shift summary, shift notes and alert dismissals, for every saved day. Keeps your upsell sheet and settings." fn={() => clearOperaData()} />
    <div style={{ margin: '0 0 14px' }}>
      <div className="st-btns"><select className="op-in" value={dayPick} onChange={(e) => { setDayPick(e.target.value); setArm(''); }} style={{ maxWidth: 150 }}>{dayOpts.map((d, i) => <option key={d} value={d}>{i === 0 ? 'Today' : i === 1 ? 'Yesterday' : d}{daySnapDays().includes(d) ? '' : ''}</option>)}</select><button type="button" className={arm === 'day' ? 'clr-arm' : ''} onClick={() => go('day', () => clearDay(dayPick), 'Day ' + dayPick)}>{arm === 'day' ? 'Tap again to erase' : 'Clear one day'}</button></div>
      <p className="st-m">Erases one day only: its dashboard read, shift summary, saved lists, notes and alert dismissals for that day. Other days stay.</p></div>
    <Row k="reps" label="Clear saved reports" desc="Erases only the remembered report kinds and counts and the imported report files." fn={() => { clearReports(); clearFileRecs(); }} />
    <Row k="alerts" label="Bring back dismissed alerts" desc="Erases the smart-alert dismissals, so warnings you dismissed show again." fn={() => { try { localStorage.removeItem('hub.alerts.dismissed.v1'); window.dispatchEvent(new Event('hub-page')); } catch (e) {} }} />
    <Row k="all" label="Clear everything" desc="Erases all of the above plus your notes, handover record, upsell sheet, shift record, look choice and sync pairing on this device. The page reloads afterwards. You stay signed in." fn={wipeAll} />
    {done ? <p className="st-m"><b>{done}</b></p> : null}
  </div>;
}

// The reports sync panel lives in Settings (moved out of the Hub page in 2.6.0).
function ReportsSync() {
  const { st, persist } = useHubStore();
  const [raw, setRaw] = useLocalState('shg.sync.v1', '');
  const cfg = useMemo(() => { try { return { url: DEFAULT_SYNC_URL, key: DEFAULT_SYNC_KEY, ...(JSON.parse(raw || '{}')) }; } catch (e) { return { url: DEFAULT_SYNC_URL, key: DEFAULT_SYNC_KEY }; } }, [raw]);
  return <SyncPanel origin="web" st={st} applyStore={persist} cfg={cfg} setCfg={(c: any) => setRaw(JSON.stringify(c))} />;
}
export function SettingsPane() {
  const [, tick] = useState(0);
  useEffect(() => onSync(() => tick((n) => n + 1)), []);
  const u = auth.currentUser;
  const [relay, setRelay] = useState(() => loadSync().key || '');
  const [note, setNote] = useState('');
  const [prompt, setPrompt] = useState<any>((window as any).__bip || null);
  useEffect(() => { const f = (e: any) => { e.preventDefault(); (window as any).__bip = e; setPrompt(e); }; window.addEventListener('beforeinstallprompt', f); return () => window.removeEventListener('beforeinstallprompt', f); }, []);
  const standalone = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;
  const say = (m: string) => { setNote(m); setTimeout(() => setNote(''), 3000); };
  const exportData = () => {
    const o: any = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (k.startsWith(P)) o[k.slice(P.length)] = localStorage.getItem(k); }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(o)], { type: 'application/json' })); a.download = 'front-desk-hub-backup.json'; a.click(); say('Backup downloaded');
  };
  const importData = (f: File) => { const r = new FileReader(); r.onload = () => { try { const o = JSON.parse(String(r.result)); Object.keys(o).forEach((k) => localStorage.setItem(P + k, o[k])); say('Imported. Reloading...'); setTimeout(() => location.reload(), 700); } catch (e) { say('Not a valid backup file'); } }; r.readAsText(f); };
  const syncNow = async () => { const ch = await pullAll(); if (ch) location.reload(); else say('Up to date'); };
  const [isAdm, setIsAdm] = useState(false); const [adm, setAdm] = useState(!!(window as any).__admDemo);
  useEffect(() => { if (u) probeAdmin().then(setIsAdm); }, [u && u.uid]);
  const st = syncState.status;
  if (adm) return <AdminPanel back={() => setAdm(false)} me={u && u.uid} />;
  return <div className="st-wrap"><p className="hub-ver">Front Desk Hub v{String((window as any).__HUB_VERSION__ || '-')}</p><LookSettings /><DeviceSync /><ReportsSync />
    <section className="st-card"><h3>Sync and your data</h3>
      <p className="st-m">Sync is on. Only room-level facts ever leave this device: room numbers, statuses, dates and counts. Guest names, emails and phone numbers stay on this device and are never sent.</p>
      <p className="st-m">• Device sync and cloud sync are encrypted with your sync passphrase before anything is sent. If no passphrase is set, nothing is sent — there is no unencrypted fallback.</p>
      <p className="st-m">• The assistant relay receives the same name-free room facts only: reports, jobs, upsells, and notebook notes with any names masked.</p>
      <p className="st-m">• AI incident notes are sent to Google Gemini only when you confirm that note at send time, with names masked first.</p>
    </section><GuestMemoryViewer /><DemoCard /><TeamSettings /><ClearData />
    <section className="st-card"><h3>Account</h3>
      {u ? <><div className="st-row"><span>Signed in as</span><b>{u.email}</b></div>
        <div className="st-row"><span>Cloud sync</span><b className={'st-pill ' + st}>{st === 'syncing' ? 'Syncing...' : st === 'ok' ? 'Synced' : st === 'error' ? 'Error' : 'Ready'}</b></div>
        {cloudBlock.msg ? <p className="st-m"><b>{cloudBlock.msg}</b></p> : null}
        <div className="st-btns"><button onClick={syncNow}>Sync now</button><button className="warn" onClick={async () => { await pushAll(); await signOut(); }}>Sign out</button></div></>
        : <><p className="st-m">You are using this device only. Data stays on this phone.</p><div className="st-btns"><button onClick={() => { localStorage.removeItem('hub.guest'); location.reload(); }}>Sign in or create account</button></div></>}
    </section>
    {isAdm ? <section className="st-card"><h3>Admin</h3><p className="st-m">You are an admin. Manage users, roles and see activity.</p><div className="st-btns"><button className="pri" onClick={() => setAdm(true)}>Open admin panel</button></div></section> : null}
    <section className="st-card"><h3>App</h3>
      <div className="st-row"><span>Install</span><b>{standalone ? 'Installed' : prompt ? 'Available' : 'Use Chrome menu'}</b></div>
      <div className="st-row"><span>Hub version</span><b>{String((window as any).__HUB_VERSION__ || '-')}</b></div>
      {!standalone && prompt ? <div className="st-btns"><button className="pri" onClick={async () => { prompt.prompt(); await prompt.userChoice; setPrompt(null); }}>Install app</button></div> : null}
      {!standalone && !prompt ? <p className="st-m">Chrome menu (three dots), then Install app or Add to Home screen.</p> : null}
      <div className="st-row"><span>Version</span><b>{VERSION}</b></div>
    </section>
    <OperaSettings />
    <section className="st-card"><h3>Data</h3>
      <div className="st-btns"><button onClick={exportData}>Export backup</button><label className="st-file">Import backup<input type="file" accept="application/json" onChange={(e) => e.target.files && e.target.files[0] && importData(e.target.files[0])} /></label></div>
      <p className="st-m">Your data syncs to your own private cloud space when signed in. Only your account can read it.</p>
    </section>
    <section className="st-card"><h3>Assistant link</h3>
      <p className="st-m">This device links to the assistant by itself. There is no key to type or see. If this device is lost or someone else should no longer use it, reset the link here: this device is revoked at the relay and pairs again fresh on next use.</p>
      <div className="st-btns"><button className="warn" onClick={async () => { await askRevoke(); say('Link reset. This device pairs again by itself when needed.'); }}>Reset link / revoke this device</button></div>
    </section>
    <section className="st-card"><h3>Phone relay (advanced)</h3>
      <p className="st-m">Paste the relay key to sync reports, jobs and upsells with your other devices. Stays on this device only.</p>
      <input className="st-in" type="password" value={relay} onChange={(e) => setRelay(e.target.value)} placeholder="Relay key" />
      <div className="st-btns"><button onClick={() => { saveSync({ ...loadSync(), key: relay.trim() }); say('Saved'); }}>Save key</button></div>
    </section>
    {note ? <div className="st-toast">{note}</div> : null}
  </div>;
}

const ago = (t: number) => { if (!t) return 'never'; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
function AdminPanel({ back, me }: { back: () => void; me: string }) {
  const [tab, setTab] = useState<'users' | 'stats' | 'log'>('users');
  const [users, setUsers] = useState<any[]>([]); const [logs, setLogs] = useState<any[]>([]); const [err, setErr] = useState(''); const [q, setQ] = useState('');
  const load = async () => { try { setUsers(await adminProfiles()); setLogs(await adminLogs()); setErr(''); } catch (e) { setErr('Could not load. Check your connection.'); } };
  useEffect(() => { load(); }, []);
  const set = async (uid: string, patch: any) => { try { await adminSet(uid, patch); setUsers((a) => a.map((x) => (x.uid === uid ? { ...x, ...patch } : x))); } catch (e) { setErr('Change was refused.'); } };
  const remove = async (uid: string) => { try { await adminRemove(uid); setUsers((a) => a.filter((x) => x.uid !== uid)); } catch (e) { setErr('Change was refused.'); } };
  const [sure, setSure] = useState('');
  const pending = users.filter((x) => x.approved === false && !x.disabled);
  const day = Date.now() - 86400000, week = Date.now() - 7 * 86400000;
  const list = users.filter((x) => !q || (x.email + ' ' + x.name).toLowerCase().includes(q.toLowerCase())).sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));
  return <div className="st-wrap"><LookSettings />
    <div className="st-btns"><button onClick={back}>Back</button><button onClick={load}>Refresh</button></div>
    <div className="st-tabs">{(['users', 'stats', 'log'] as const).map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t === 'users' ? 'Users' : t === 'stats' ? 'Stats' : 'Activity'}</button>)}</div>
    {err ? <div className="lg-err">{err}</div> : null}
    {tab === 'users' ? <><input className="st-in" placeholder="Search email or name" value={q} onChange={(e) => setQ(e.target.value)} />
      {pending.length ? <section className="st-card"><h3>Waiting for approval ({pending.length})</h3>{pending.map((x) => <div key={x.uid} className="st-row" style={{ flexWrap: 'wrap', gap: 8 }}><span><b>{String(x.email || '').replace('@users.front-desk-hub.app', ' (username)') || x.uid}</b><br /><small>{ago(x.createdAt)}</small></span><span className="st-btns"><button className="pri" onClick={() => set(x.uid, { approved: true, disabled: false })}>Approve</button><button className="warn" onClick={() => set(x.uid, { approved: false, disabled: true })}>Reject</button></span></div>)}</section> : <p className="st-m">No one is waiting for approval.</p>}
      {list.map((x) => <section key={x.uid} className="st-card"><div className="st-row"><b>{String(x.email || x.uid).replace('@users.front-desk-hub.app', ' (username)')}</b><span>{ago(x.lastSeen)}</span></div>
        <div className="st-row"><span>Role</span><select className="st-sel" value={x.role || 'staff'} onChange={(e) => set(x.uid, { role: e.target.value })}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select></div>
        <div className="st-row"><span>Status</span><b className={x.disabled || x.approved === false ? 'st-pill error' : 'st-pill ok'}>{x.disabled ? (x.approved === false ? 'Rejected' : 'Disabled') : x.approved === false ? 'Waiting' : 'Approved'}</b></div>
        {x.uid !== me ? <div className="st-btns"><button className={x.disabled ? 'pri' : 'warn'} onClick={() => set(x.uid, x.disabled ? { disabled: false, approved: true } : { disabled: true })}>{x.disabled ? 'Enable account' : 'Disable account'}</button><button className="warn" onClick={() => { if (sure === x.uid) { remove(x.uid); setSure(''); } else setSure(x.uid); }}>{sure === x.uid ? 'Tap again to remove' : 'Remove'}</button></div> : <p className="st-m">This is you.</p>}</section>)}
      {!list.length ? <p className="st-m">No users yet.</p> : null}</> : null}
    {tab === 'stats' ? <section className="st-card"><h3>App stats</h3>
      <div className="st-row"><span>Total users</span><b>{users.length}</b></div>
      <div className="st-row"><span>Active, last 24 h</span><b>{users.filter((x) => x.lastSeen > day).length}</b></div>
      <div className="st-row"><span>Active, last 7 days</span><b>{users.filter((x) => x.lastSeen > week).length}</b></div>
      <div className="st-row"><span>Disabled</span><b>{users.filter((x) => x.disabled).length}</b></div>
      <div className="st-row"><span>Waiting for approval</span><b>{users.filter((x) => x.approved === false && !x.disabled).length}</b></div>
      <div className="st-row"><span>New, last 7 days</span><b>{users.filter((x) => x.createdAt > week).length}</b></div>
      <div className="st-row"><span>Sign-ins today (log)</span><b>{logs.filter((x) => x.ts > day && x.action === 'sign-in').length}</b></div>
      <p className="st-m">Guest data and notes are private to each account and are not visible here.</p></section> : null}
    {tab === 'log' ? <section className="st-card"><h3>Recent activity</h3>{logs.map((x) => <div key={x.id} className="st-row"><span>{x.email}</span><b>{x.action} · {ago(x.ts)}</b></div>)}{!logs.length ? <p className="st-m">Nothing logged yet.</p> : null}</section> : null}
  </div>;
}
