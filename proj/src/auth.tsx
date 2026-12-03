import React, { useEffect, useState } from 'react';
import { myProfile, onUser, google, emailIn, emailUp, reset, nice, finishRedirect, pullAll, ensureProfile, logAct, signOut } from './fb';

const GLogo = () => <svg viewBox="0 0 48 48" width="20" height="20"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" /><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z" /><path fill="#FBBC05" d="M10.5 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.3.8-4.7l-7.9-6.1C.9 16.4 0 20.1 0 24s.9 7.6 2.6 10.8l7.9-6.1z" /><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" /></svg>;

export function AuthGate({ children }: { children: any }) {
  const [user, setUser] = useState<any>(undefined);
  const [gate, setGate] = useState<'ok' | 'wait' | 'off'>('ok');
  const [guest, setGuest] = useState(() => localStorage.getItem('hub.guest') === '1');
  useEffect(() => { finishRedirect(); return onUser(async (u) => { setUser(u); if (u) { let st: 'ok' | 'wait' | 'off' = 'ok'; try { const pr = await ensureProfile(u); (window as any).__profile = pr; if (pr.disabled) st = 'off'; else if (pr.approved === false) st = 'wait'; else if (!sessionStorage.getItem('hub.logged')) { sessionStorage.setItem('hub.logged', '1'); logAct('sign-in'); } } catch (e) { st = 'wait'; } setGate(st); if (st !== 'ok') return; const ch = await pullAll(); if (ch && !(window as any).__opGot && !sessionStorage.getItem('hub.reloaded')) { sessionStorage.setItem('hub.reloaded', '1'); location.reload(); } } else setGate('ok'); }); }, []);
  useEffect(() => { if (!user || gate !== 'wait') return; const t = setInterval(async () => { try { const pr = await myProfile(user.uid); if (pr && pr.approved !== false && !pr.disabled) location.reload(); else if (pr && pr.disabled) setGate('off'); } catch (e) {} }, 15000); return () => clearInterval(t); }, [user && user.uid, gate]);
  if (user === undefined && !guest) return <div className="lg-wrap"><div className="lg-spin" /></div>;
  if (user && gate !== 'ok') return <Waiting off={gate === 'off'} email={user.email || ''} />;
  if (user || guest) return children;
  return <Login onGuest={() => { localStorage.setItem('hub.guest', '1'); setGuest(true); }} />;
}

const UDOM = '@users.front-desk-hub.app';
const toEmail = (v: string) => { const t = v.trim(); return t.includes('@') ? t : t.toLowerCase() + UDOM; };
const okUser = (v: string) => /^[a-zA-Z0-9._-]{3,30}$/.test(v.trim());
const MINPW = 8;
function Waiting({ off, email }: { off: boolean; email: string }) {
  const uname = email.endsWith('@users.front-desk-hub.app') ? email.split('@')[0] : email;
  return <div className="lg-wrap"><div className="lg-card" style={{ textAlign: 'center' }}>
    <div className="lg-logo"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg></div>
    <h1>{off ? 'Access not granted' : 'Waiting for approval'}</h1>
    <p className="lg-sub">{off ? 'The admin has not approved this account, or access was removed. Ask the admin if you think this is a mistake.' : 'Your account was created. The admin must approve it before you can use the Hub. This page checks automatically.'}</p>
    <p className="lg-sub"><b>{uname}</b></p>
    {!off ? <button className="lg-cta" type="button" onClick={() => location.reload()}>Check again</button> : null}
    <button className="lg-guest" type="button" onClick={() => signOut()}>Sign out</button>
  </div></div>;
}
function Login({ onGuest }: { onGuest: () => void }) {
  const [mode, setMode] = useState<'in' | 'up' | 'reset'>('in');
  const [email, setEmail] = useState(''); const [pw, setPw] = useState(''); const [pw2, setPw2] = useState(''); const [show, setShow] = useState(false); const [stay, setStay] = useState(true);
  const [msg, setMsg] = useState(''); const [ok, setOk] = useState(''); const [busy, setBusy] = useState(false);
  const run = async (f: () => Promise<any>) => { setBusy(true); setMsg(''); setOk(''); try { await f(); } catch (e) { setMsg(nice(e)); } setBusy(false); };
  const isUser = !!email.trim() && !email.includes('@');
  const submit = (e: any) => { e.preventDefault(); if (!email.trim()) { setMsg('Enter your username or email.'); return; }
    if (isUser && !okUser(email)) { setMsg('Username: 3 to 30 letters, numbers, dot, dash or underscore. No spaces.'); return; }
    if (mode === 'reset') { if (isUser) { setMsg('Password reset by email only works for accounts made with an email. For a username account, ask the admin.'); return; } return run(async () => { await reset(email.trim()); setOk('Reset link sent. Check your inbox.'); }); }
    if (!pw) { setMsg('Enter your password.'); return; }
    if (mode === 'up') { if (pw.length < MINPW) { setMsg('Use at least ' + MINPW + ' characters.'); return; } if (pw !== pw2) { setMsg('The two passwords do not match.'); return; } }
    return run(() => (mode === 'in' ? emailIn(toEmail(email), pw, stay) : emailUp(toEmail(email), pw))); };
  return <div className="lg-wrap"><div className="lg-card">
    <div className="lg-logo"><svg viewBox="0 0 24 24"><rect x="3" y="7" width="18" height="13" rx="3" /><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18" /></svg></div>
    <h1>{mode === 'up' ? 'Create account' : mode === 'reset' ? 'Reset password' : 'Welcome back'}</h1>
    <p className="lg-sub">{mode === 'up' ? 'Your desk data will sync across your devices.' : mode === 'reset' ? 'We will email you a reset link.' : 'Sign in to Front Desk Hub'}</p>
    {mode !== 'reset' ? <><button className="lg-g" type="button" disabled={busy} onClick={() => run(google)}><GLogo />Continue with Google</button><div className="lg-or"><span>or</span></div></> : null}
    <form onSubmit={submit}>
      <label>Username or email<input type="text" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="username or you@example.com" /></label>
      {mode !== 'reset' ? <label>Password<input type={show ? 'text' : 'password'} autoComplete={mode === 'up' ? 'new-password' : 'current-password'} value={pw} onChange={(e) => setPw(e.target.value)} placeholder={mode === 'up' ? 'At least ' + MINPW + ' characters' : 'Your password'} /></label> : null}
      {mode === 'up' ? <label>Repeat password<input type={show ? 'text' : 'password'} autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} placeholder="Same password again" /></label> : null}
      {mode !== 'reset' ? <label className="lg-chk"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />Show password</label> : null}
      {mode === 'up' && isUser ? <p className="lg-sub">Username accounts cannot reset the password by email. Write it down, or sign up with an email instead.</p> : null}
      {mode === 'in' ? <div className="lg-row"><label className="lg-chk"><input type="checkbox" checked={stay} onChange={(e) => setStay(e.target.checked)} />Stay signed in</label><button type="button" className="lg-link" onClick={() => { setMode('reset'); setMsg(''); }}>Forgot password?</button></div> : null}
      {msg ? <div className="lg-err" role="alert">{msg}</div> : null}{ok ? <div className="lg-ok">{ok}</div> : null}
      <button className="lg-cta" type="submit" disabled={busy}>{busy ? 'Please wait...' : mode === 'up' ? 'Create account' : mode === 'reset' ? 'Send reset link' : 'Sign in'}</button>
    </form>
    <div className="lg-foot">{mode === 'in' ? <>No account? <button className="lg-link" onClick={() => { setMode('up'); setMsg(''); }}>Sign up</button></> : <>Back to <button className="lg-link" onClick={() => { setMode('in'); setMsg(''); setOk(''); }}>Sign in</button></>}</div>
    <button className="lg-guest" type="button" onClick={onGuest}>Use on this device only, no account</button>
  </div></div>;
}
