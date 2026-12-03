import React, { useEffect, useState } from 'react';
import { auth, signOut, pushAll, pullAll, syncState, onSync } from './fb';
import { loadSync, saveSync } from './sync';

const VERSION = '2.0.0';
const P = 'hub.state.';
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
  const st = syncState.status;
  return <div className="st-wrap">
    <section className="st-card"><h3>Account</h3>
      {u ? <><div className="st-row"><span>Signed in as</span><b>{u.email}</b></div>
        <div className="st-row"><span>Cloud sync</span><b className={'st-pill ' + st}>{st === 'syncing' ? 'Syncing...' : st === 'ok' ? 'Synced' : st === 'error' ? 'Error' : 'Ready'}</b></div>
        <div className="st-btns"><button onClick={syncNow}>Sync now</button><button className="warn" onClick={async () => { await pushAll(); await signOut(); }}>Sign out</button></div></>
        : <><p className="st-m">You are using this device only. Data stays on this phone.</p><div className="st-btns"><button onClick={() => { localStorage.removeItem('hub.guest'); location.reload(); }}>Sign in or create account</button></div></>}
    </section>
    <section className="st-card"><h3>App</h3>
      <div className="st-row"><span>Install</span><b>{standalone ? 'Installed' : prompt ? 'Available' : 'Use Chrome menu'}</b></div>
      {!standalone && prompt ? <div className="st-btns"><button className="pri" onClick={async () => { prompt.prompt(); await prompt.userChoice; setPrompt(null); }}>Install app</button></div> : null}
      {!standalone && !prompt ? <p className="st-m">Chrome menu (three dots), then Install app or Add to Home screen.</p> : null}
      <div className="st-row"><span>Version</span><b>{VERSION}</b></div>
    </section>
    <section className="st-card"><h3>Data</h3>
      <div className="st-btns"><button onClick={exportData}>Export backup</button><label className="st-file">Import backup<input type="file" accept="application/json" onChange={(e) => e.target.files && e.target.files[0] && importData(e.target.files[0])} /></label></div>
      <p className="st-m">Your data syncs to your own private cloud space when signed in. Only your account can read it.</p>
    </section>
    <section className="st-card"><h3>Phone relay (advanced)</h3>
      <p className="st-m">Paste the relay key to sync reports, jobs and upsells with your other devices. Stays on this device only.</p>
      <input className="st-in" type="password" value={relay} onChange={(e) => setRelay(e.target.value)} placeholder="Relay key" />
      <div className="st-btns"><button onClick={() => { saveSync({ ...loadSync(), key: relay.trim() }); say('Saved'); }}>Save key</button></div>
    </section>
    {note ? <div className="st-toast">{note}</div> : null}
  </div>;
}
