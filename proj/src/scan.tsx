// @ts-nocheck
// OPERA Scan tab: verification and review layer on the existing OPERA feed.
// Modeled on the checks in https://github.com/ahmed0088/Depature-Tool (MIT, see docs/NOTICE-scan.txt):
// header/property + business date, row count equals OPERA total, duplicates, partial marking,
// review before apply with Undo, one-button progress.
// Nothing here stores guest names. The scan log keeps counts and room numbers only.
// Held reads live in memory only. No OPERA password is handled anywhere in this file.
import React, { useEffect, useState } from 'react';
import { auth, onUser, scanGet, scanSendCode } from './fb';
import { dispatchOperaScan, OPERA_OWNER_EMAIL, OPERA_OWNER_UID } from './opera-dispatch';
import { lists, sfAsk, sfLoad, sfStop, loadDash, dubaiDay, saveList, persistNames, scanHook, enqueueApproved } from './opera';
import { OperaReportProcessor } from './opera-report';

const CFG = 'hub.scan.cfg.v1', LOG = 'hub.scan.log.v1';
type Cfg = { property: string; mode: 'off' | 'problems' | 'all' };
const loadCfg = (): Cfg => { try { const o = JSON.parse(localStorage.getItem(CFG) || '{}'); return { property: String(o.property == null ? 'HC474' : o.property).toUpperCase().slice(0, 12), mode: ['off', 'problems', 'all'].includes(o.mode) ? o.mode : 'off' }; } catch (e) { return { property: 'HC474', mode: 'off' }; } };
const saveCfg = (c: Cfg) => { try { localStorage.setItem(CFG, JSON.stringify(c)); } catch (e) {} bump(); };
const loadLog = (): any[] => { try { const a = JSON.parse(localStorage.getItem(LOG) || '[]'); return Array.isArray(a) ? a.slice(0, 30) : []; } catch (e) { return []; } };
const pushLog = (e: any) => { try { localStorage.setItem(LOG, JSON.stringify([e, ...loadLog()].slice(0, 30))); } catch (x) {} bump(); };
const bump = () => window.dispatchEvent(new Event('hub-scan'));
// OPERA's business date as the dashboard last reported it (its header
// date, e.g. "Monday, 07 Dec, 2026"). Between midnight and the night
// audit this lags the Dubai calendar day, and OPERA's lists are dated
// by it — the business-date check judges against it, not the calendar.
const dashBiz = (): string => { try { const d = loadDash(); return d ? (toDay(d.day) || toDay(d.date) || '') : ''; } catch (e) { return ''; } };
const NAMES: any = { arrivals: 'Arrivals', departures: 'Departures', inhouse: 'In House' };
const hm = (t: number) => (t ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit' }).format(new Date(t)) : '');
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export function toDay(s: any): string {
  const t = String(s || '').trim(); let m;
  if ((m = t.match(/(\d{4})-(\d{2})-(\d{2})/))) return m[1] + '-' + m[2] + '-' + m[3];
  if ((m = t.match(/(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/))) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return y + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0'); }
  if ((m = t.match(/(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -,]*(\d{4})/))) { const i = MON.indexOf(m[2].toLowerCase()); if (i >= 0) return m[3] + '-' + String(i + 1).padStart(2, '0') + '-' + m[1].padStart(2, '0'); }
  return '';
}
const ukey = (r: any) => { const c = String(r.conf || '').replace(/\D/g, ''); return c ? 'c' + c : r.room ? 'r' + r.room : ''; };

export type Check = { id: string; label: string; state: 'pass' | 'fail' | 'na'; note: string };
export type Verdict = { lt: string; checks: Check[]; verdict: 'Complete' | 'Partial' | 'Check'; read: number; total: number; dupes: string[]; day: string };
// Pure verification of one list: { rows, totalResults, read, todayGuess, bizDate } as received from the feed.
export function verify(lt: string, p: { rows: any[]; totalResults?: number; read?: any; at?: number; todayGuess?: string; bizDate?: string }, cfg: Cfg, now = Date.now()): Verdict {
  const rows = p.rows || []; const today = dubaiDay(now); const checks: Check[] = [];
  // 1 header: property code
  const props = Array.from(new Set(rows.map((r) => String(r.property || '').toUpperCase().trim()).filter(Boolean)));
  if (!cfg.property) checks.push({ id: 'prop', label: 'Hotel code', state: 'na', note: props.length ? 'Feed shows ' + props.join(', ') + '. Set your hotel code above to enforce it.' : 'Set your hotel code above. The feed sent no property column.' });
  else if (!props.length) checks.push({ id: 'prop', label: 'Hotel code', state: 'na', note: 'The feed sent no property column, so the code ' + cfg.property + ' could not be confirmed.' });
  else if (props.length === 1 && props[0] === cfg.property) checks.push({ id: 'prop', label: 'Hotel code', state: 'pass', note: props[0] });
  else checks.push({ id: 'prop', label: 'Hotel code', state: 'fail', note: 'Expected ' + cfg.property + ', feed shows ' + props.join(', ') });
  // 2 business date: judge against OPERA's business date, not the raw
  // calendar. Priority: the read's own todayGuess, then the dashboard's
  // business date (bizDate), then the Dubai calendar day. Between
  // midnight and the night audit OPERA still works on yesterday and its
  // lists carry that date — comparing them to the calendar flagged
  // every list 'Check' in that window (live: 08 Dec 01:42, OPERA header
  // still "Monday, 07 Dec, 2026", arrivals dated 07-12).
  const biz = toDay(p.todayGuess) || toDay(p.bizDate) || today;
  const bizNote = biz === today ? '(today, Dubai)' : '(OPERA business date — night audit pending)';
  const key = lt === 'arrivals' ? 'arrival' : lt === 'departures' ? 'departure' : '';
  let day = today;
  if (key) { const ds = rows.map((r) => toDay(r[key])).filter(Boolean); if (!ds.length) checks.push({ id: 'date', label: 'Business date', state: 'na', note: 'No ' + key + ' dates in the read.' }); else { const cnt: any = {}; ds.forEach((d) => { cnt[d] = (cnt[d] || 0) + 1; }); const top = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0]; day = top; checks.push(top === biz ? { id: 'date', label: 'Business date', state: 'pass', note: top + ' ' + bizNote } : { id: 'date', label: 'Business date', state: 'fail', note: 'List is for ' + top + ', expected ' + biz + ' ' + bizNote }); } }
  else if (p.at) { const rd = dubaiDay(p.at); checks.push(rd === biz || rd === today ? { id: 'date', label: 'Business date', state: 'pass', note: 'Read on ' + rd + ' ' + (rd === biz ? bizNote : '(today, Dubai)') } : { id: 'date', label: 'Business date', state: 'fail', note: 'Read on ' + rd + ', expected ' + biz + ' ' + bizNote }); }
  // 3 row count equals OPERA total
  const read = p.read && typeof p.read.n === 'number' ? p.read.n : rows.length;
  const total = p.read && typeof p.read.m === 'number' && p.read.m ? p.read.m : Number(p.totalResults) || 0;
  const complete = p.read && p.read.complete === false ? false : total ? read >= total : null;
  checks.push(total ? (complete ? { id: 'count', label: 'Row count', state: 'pass', note: read + ' of ' + total + ' rows, equals the OPERA total' } : { id: 'count', label: 'Row count', state: 'fail', note: read + ' of ' + total + ' rows. Scroll the list or raise Show in OPERA.' }) : { id: 'count', label: 'Row count', state: 'na', note: 'OPERA total not sent with this read.' });
  // 4 filters: the feed does not report filter state yet (placeholder)
  checks.push({ id: 'filter', label: 'No filters on', state: 'na', note: 'Not checked yet: the feed does not send OPERA filter state. A filtered list shows up as a short row count above.' });
  // 5 duplicates
  const seen: any = {}; const dupes: string[] = []; rows.forEach((r) => { const k = ukey(r); if (!k) return; if (seen[k]) dupes.push(String(r.room || r.conf)); seen[k] = 1; });
  checks.push(dupes.length ? { id: 'dup', label: 'Unique confirmations', state: 'fail', note: dupes.length + ' repeated: rooms ' + Array.from(new Set(dupes)).slice(0, 8).join(', ') } : { id: 'dup', label: 'Unique confirmations', state: 'pass', note: 'No repeated confirmation numbers' });
  const failed = checks.some((c) => c.state === 'fail');
  const verdict = checks.find((c) => c.id === 'count' && c.state === 'fail') && !checks.some((c) => c.state === 'fail' && c.id !== 'count') ? 'Partial' : failed ? 'Check' : 'Complete';
  return { lt, checks, verdict, read, total, dupes, day };
}

// ---- review before apply (memory only, names never stored) ----
type Held = { item: any; v: Verdict; at: number };
const held: Record<string, Held> = {}; const undoSnap: Record<string, any> = {};
export const heldCount = () => Object.keys(held).length;
scanHook.fn = (item: any) => {
  if (item.__approved || item.listType === 'unknown') return false;
  const cfg = loadCfg(); if (cfg.mode === 'off') return false;
  const v = verify(item.listType, { rows: item.rows, totalResults: item.totalResults, read: item.read, at: Date.now(), todayGuess: item.todayGuess, bizDate: dashBiz() }, cfg);
  if (cfg.mode === 'problems' && v.verdict === 'Complete') { pushLog(entry(item.listType, v, 'auto-applied')); return false; }
  held[item.listType] = { item, v, at: Date.now() }; pushLog(entry(item.listType, v, 'held for review')); bump(); return true;
};
const entry = (lt: string, v: Verdict, action: string) => ({ at: Date.now(), list: lt, read: v.read, total: v.total, verdict: v.verdict, fails: v.checks.filter((c) => c.state === 'fail').map((c) => c.id), action });
function apply(lt: string) {
  const h = held[lt]; if (!h) return;
  const L = lists[lt]; undoSnap[lt] = L ? { rows: L.baseRows || L.rows, total: L.rawTotal, rates: L.rates, read: L.read, at: L.at } : { none: true };
  delete held[lt]; pushLog(entry(lt, h.v, 'applied')); enqueueApproved(h.item);
}
function discard(lt: string) { const h = held[lt]; if (!h) return; delete held[lt]; pushLog(entry(lt, h.v, 'discarded')); }
function undo(lt: string) {
  const s = undoSnap[lt]; if (!s) return; delete undoSnap[lt];
  if (s.none) { delete lists[lt]; persistNames(); window.dispatchEvent(new Event('hub-page')); }
  else { const it = { __approved: true, refresh: true, rates: s.rates, listType: lt, todayGuess: '', rows: s.rows, rowsRead: s.rows.length, totalResults: s.total, read: s.read }; delete (lists[lt] || {}).read; enqueueApproved(it); }
  pushLog({ at: Date.now(), list: lt, read: 0, total: 0, verdict: '-', fails: [], action: 'undone' });
}

const ICON = { pass: '\u2714', fail: '\u2716', na: '\u2022' };
function CheckRows({ v }: { v: Verdict }) {
  return <div className="hub-scan-check-list">{v.checks.map((c) => <div className="hub-scan-check-row" data-state={c.state} key={c.id}><b aria-hidden="true">{ICON[c.state]}</b><div><b>{c.label}</b><div className="hub-scan-check-note">{c.note}</div></div></div>)}</div>;
}
function Badge({ v }: { v: string }) { const c = v === 'Complete' ? '#1a7f37' : v === 'Partial' ? '#b26a00' : '#b3261e'; return <span style={{ background: c, color: '#fff', borderRadius: 999, padding: '2px 10px', fontSize: 12, fontWeight: 700 }}>{v}</span>; }

const NOANS = 'No answer from OPERA. Make sure the feed is running in the OPERA tab (click the Hub bookmarklet there), then try Read current session again.';
export function scanDataIsNewer(data: any, startedAt: number): boolean {
  return !startedAt || (Number.isFinite(Number(data?.at)) && Number(data.at) > startedAt);
}
function CloudCard() {
  const [user, setUser] = useState<any>(() => auth.currentUser);
  const [st, setSt] = useState<any>(null); const [res, setRes] = useState<any>(null); const [code, setCode] = useState(''); const [msg, setMsg] = useState('');
  const [dispatching, setDispatching] = useState(false);
  const [dispatchStartedAt, setDispatchStartedAt] = useState(0);
  useEffect(() => onUser(setUser), []);
  const accountReady = !!user && user.uid === OPERA_OWNER_UID;
  useEffect(() => {
    let on = true;
    if (!accountReady) { setSt(null); setRes(null); return () => { on = false; }; }
    const refresh = async () => { const nextSt = await scanGet('status'); const nextRes = await scanGet('result'); if (on) { setSt(nextSt); setRes(nextRes); } };
    refresh(); const t = setInterval(refresh, 4000);
    return () => { on = false; clearInterval(t); };
  }, [accountReady, user?.uid]);
  const statusIsNewer = scanDataIsNewer(st, dispatchStartedAt);
  const resultIsNewer = scanDataIsNewer(res, dispatchStartedAt);
  const needCode = statusIsNewer && st && st.state === 'need-code' && st.expiresAt > Date.now();
  const needApproval = statusIsNewer && st && st.state === 'need-approval' && st.expiresAt > Date.now();
  const approvalExpired = statusIsNewer && st && st.state === 'need-approval' && st.expiresAt <= Date.now();
  const matchNumber = st && /^\d{2}$/.test(String(st.number || '')) ? String(st.number) : '';
  const send = async () => { const ok = await scanSendCode(code.trim()); setMsg(ok ? 'Code sent. It is used once and deleted.' : 'Could not send the code. Check the six digits and that you are signed in.'); if (ok) setCode(''); };
  const dispatch = async () => {
    if (dispatching) return;
    const startedAt = Date.now();
    setDispatchStartedAt(startedAt); setDispatching(true); setMsg('Sending dispatch request…');
    const outcome = await dispatchOperaScan(auth.currentUser);
    if (outcome.kind === 'not-signed-in' || outcome.kind === 'wrong-account' || outcome.kind === 'duplicate' || (outcome.kind === 'failed' && outcome.status && outcome.status < 500)) setDispatchStartedAt(dispatchStartedAt);
    if (outcome.kind === 'accepted') setMsg('Dispatch accepted. The cloud workflow was requested; this is not a scan result yet. Waiting for a newer status/result.');
    else if (outcome.kind === 'not-signed-in') setMsg('You are not signed in. Sign in to the Hub account ' + OPERA_OWNER_EMAIL + ' before dispatching.');
    else if (outcome.kind === 'wrong-account') setMsg('This Hub session is ' + (outcome.email || 'signed in with another account') + '. Sign out and sign in to ' + OPERA_OWNER_EMAIL + ' to match the Cloud Scan status/result.');
    else if (outcome.kind === 'duplicate') setMsg('A dispatch is already pending or was requested recently. Wait for its status instead of sending again.');
    else if (outcome.kind === 'timeout' || outcome.status >= 500 || outcome.code === 'network') setMsg('Dispatch outcome is uncertain. Check the workflow and status; wait at least 21 minutes before trying again.');
    else setMsg(outcome.status === 401 || outcome.status === 403 ? 'Dispatch was rejected because this signed-in account is not authorized. Sign in to ' + OPERA_OWNER_EMAIL + '.' : 'Dispatch failed' + (outcome.status ? ' (' + outcome.status + ')' : '') + '. Check your connection and try again.');
    setDispatching(false);
  };
  const resultLists = res && res.lists ? Object.entries(res.lists).filter(([k]) => k === 'arrivals') : [];
  const names: any = { arrivals: 'Arrivals' };
  const statusLabel = !st ? 'Ready' : needCode ? 'Code needed' : needApproval ? 'Approve sign-in' : approvalExpired ? 'Approval expired' : st.state === 'working' ? 'Scanning' : st.state === 'expired' ? 'Timed out' : st.state === 'done' ? 'Complete' : st.state === 'partial' ? 'Partial' : st.state === 'failed' ? 'Failed' : String(st.state);
  const statusTone = needCode || needApproval ? 'attention' : st?.state === 'working' ? 'working' : st?.state === 'done' || st?.state === 'partial' ? 'complete' : st?.state === 'failed' || st?.state === 'expired' ? 'stopped' : 'ready';
  const waitingForUpdate = !!dispatchStartedAt && !statusIsNewer;
  const statusDetail = waitingForUpdate ? 'Waiting for a status newer than the request. Previous sign-in prompts are hidden.' : !st ? 'No cloud run has been requested yet.'
    : needCode ? 'Waiting for your six-digit sign-in code. Enter it below.'
    : needApproval ? 'Waiting for Microsoft Authenticator number matching.'
    : approvalExpired ? 'The Authenticator request expired. Start a new dispatch if needed.'
    : st.state === 'working' ? 'Sign-in is complete; the counts-only arrivals scan is running.'
    : st.state === 'expired' ? 'The sign-in code expired. Start a new dispatch if needed.'
    : st.state === 'done' ? 'The latest workflow finished.'
    : st.state === 'partial' ? 'The latest workflow returned a partial result.'
    : st.state === 'failed' ? 'The latest workflow failed. Check its status.'
    : 'Workflow status: ' + String(st.state) + '.';
  const openWorkflow = () => window.open('https://github.com/moataz-nader-hub/front-desk-hub/actions/workflows/opera-cloud-scan.yml', '_blank', 'noopener,noreferrer');
  return <section className="d-card hub-cloudscan" aria-labelledby="cloud-scan-title">
    <div className="hub-cloudscan-heading">
      <div><p className="hub-scan-eyebrow">CLOUD · DISPATCH + MANUAL FALLBACK</p><div className="hub-card-top hub-cloudscan-title"><h3 id="cloud-scan-title">Cloud Scan</h3><span className="hub-tag">Read-only · counts only</span></div>
        <p className="st-m">Request the fixed read-only workflow from this Hub. Guest names, room numbers, OPERA inputs and GitHub credentials are never sent by this button.</p></div>
      <span className={'hub-scan-state hub-scan-state--' + (waitingForUpdate ? 'working' : statusTone)}><i />{waitingForUpdate ? 'Waiting for update' : statusLabel}</span>
    </div>
    {!accountReady ? <p className="hub-scan-callout hub-meta" role="alert">{!user ? 'You are not signed in. Sign in to ' + OPERA_OWNER_EMAIL + ' to use Cloud Scan.' : 'This Hub session is ' + (user.email || 'using another Firebase account') + '. Sign out and sign in to ' + OPERA_OWNER_EMAIL + ' so status, result and code match the Cloud Scan account.'}</p> : null}
    <div className="hub-cloudscan-grid">
      <article className="hub-cloud-step">
        <div className="hub-cloud-step-index">01</div>
        <div className="hub-card-top"><span className="hub-card-name">1. Request a cloud run</span><span className="hub-tag">Direct dispatch</span></div>
        <p className="hub-meta">The button sends only a Firebase ID token in Authorization. The request has no body, OPERA URL, account, or GitHub secret.</p>
        <div className="st-btns"><button type="button" className="pri" disabled={!accountReady || dispatching} onClick={dispatch}>{dispatching ? 'Sending…' : 'Request Cloud Scan'}</button><button type="button" onClick={openWorkflow}>Open workflow manually</button></div>
        {msg ? <p className="hub-meta" role="status" aria-live="polite">{msg}</p> : null}
      </article>
      <article className="hub-cloud-step">
        <div className="hub-cloud-step-index">02</div>
        <div className="hub-card-top"><span className="hub-card-name">2. Complete sign-in</span><span className="hub-tag">{waitingForUpdate ? 'Waiting for update' : statusLabel}</span></div>
        <p className="hub-meta">{statusDetail}</p>
        {needApproval ? (matchNumber ? <div className="hub-scan-callout" aria-live="polite"><div className="hub-card-top"><span className="hub-card-name">Authenticator match number</span><span className="hub-scan-match-number">{matchNumber}</span></div><p className="hub-meta">Enter this number in Microsoft Authenticator only for the OPERA sign-in you started. Do not approve an unexpected request.</p></div> : <p className="hub-scan-callout hub-meta" role="status">An Authenticator request is pending, but its match number is unavailable. Do not approve a different request.</p>) : null}
        {needCode ? <div className="hub-scan-code-entry"><p className="hub-meta">If OPERA asks for a one-time code instead, enter it here. It is used once and then cleared.</p><div className="st-btns"><input aria-label="Six-digit sign-in code" autoComplete="one-time-code" inputMode="numeric" maxLength={6} value={code} placeholder="6-digit code" onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /><button type="button" className="pri" disabled={code.length !== 6} onClick={send}>Send code</button></div></div> : null}
      </article>
      <article className="hub-cloud-step">
        <div className="hub-cloud-step-index">03</div>
        <div className="hub-card-top"><span className="hub-card-name">3. Review counts</span><span className="hub-tag">Private result</span></div>
        {resultLists.length ? <><p className="hub-meta">{resultIsNewer ? 'Most recent result' : 'Previous result — before this request'}{res.at ? ' · ' + hm(res.at) + ' Dubai' : ''} · {res.state === 'done' ? 'Complete' : res.state === 'partial' ? 'Partial' : res.state === 'failed' ? 'Failed' : String(res.state || 'Available')}</p>{resultLists.map(([k, l]: any) => <div className="hub-cloud-result" key={k}>
          <div className="hub-card-top"><span className="hub-card-name">{names[k]}</span><span className="hub-tag">{l.read || 0} of {l.total || 0} rows</span></div>
          <div className="hub-cloud-counts"><div><b>{l.read || 0}</b><span>Read</span></div><div><b>{l.total || 0}</b><span>Total</span></div><div><b>{l.withRoom || 0}</b><span>With room</span></div><div><b>{l.noRoom || 0}</b><span>Without room</span></div></div>
        </div>)}</> : <p className="hub-meta">After an accepted dispatch and workflow completion, arrivals counts and room-presence totals will appear here.</p>}
        {dispatchStartedAt ? <p className="hub-meta">Times indicate when data was updated; they do not identify a specific GitHub run.</p> : null}
      </article>
    </div>
  </section>;
}
export function ScanPane() {
  const [, rr] = useState(0); useEffect(() => { const f = () => rr((n) => n + 1); window.addEventListener('hub-scan', f); window.addEventListener('hub-page', f); const t = setInterval(f, 1000); return () => { window.removeEventListener('hub-scan', f); window.removeEventListener('hub-page', f); clearInterval(t); }; }, []);
  const cfg = loadCfg(); const sf = sfLoad(); const log = loadLog();
  const active = !!sf && (sf.state === 'requested' || sf.state === 'running' || sf.state === 'sent-relay');
  // The persisted state has no timer of its own: a relay request nobody
  // answers would sit on 'sent-relay' forever (the button stayed on
  // "Scanning..." with the waiting text). Past 4 minutes with no reply
  // the scan is treated as unanswered — same threshold the Shift card
  // uses — and the pane says what to do and frees the Scan button.
  const noReply = !!sf && sf.state === 'sent-relay' && Date.now() - (sf.since || sf.at || 0) > 240000;
  const elapsed = sf ? Math.max(0, Math.round((Date.now() - (sf.since || sf.at || Date.now())) / 1000)) : 0;
  const wait = elapsed < 60 ? elapsed + 's' : Math.floor(elapsed / 60) + 'm ' + String(elapsed % 60).padStart(2, '0') + 's';
  const stTxt = !sf ? 'Idle. Nothing requested yet.'
    : sf.state === 'requested' ? 'Asked the OPERA tab to read... waiting ' + wait
    : sf.state === 'sent-relay' ? (noReply ? NOANS : 'Sent through the relay, waiting for the feed... waiting ' + wait)
    : sf.state === 'running' ? 'Reading OPERA' + (sf.done != null ? ' (' + sf.done + (sf.of ? ' of ' + sf.of : '') + ')' : '...') + ' waiting ' + wait
    : sf.state === 'finished' ? 'Finished at ' + hm(sf.at) + ' Dubai'
    : sf.state === 'no-bridge' ? NOANS + (sf.msg ? ' (Relay: ' + sf.msg + ')' : '')
    : sf.state === 'bridge' ? 'Feed connected' + (sf.v ? ' (v ' + sf.v + ')' : '') + '.'
    : 'Stopped: ' + (sf.reason || '');
  const liveLabel = !sf ? 'Standby' : noReply ? 'No response' : active ? (sf.state === 'requested' ? 'Request sent' : 'Reading') : sf.state === 'bridge' ? 'Feed connected' : sf.state === 'finished' ? 'Last read complete' : sf.state === 'no-bridge' ? 'Feed offline' : sf.state === 'stopped' ? 'Stopped' : 'Ready';
  const liveTone = active && !noReply ? 'working' : sf?.state === 'bridge' ? 'connected' : noReply || sf?.state === 'no-bridge' ? 'attention' : 'ready';
  const reviewMode = cfg.mode === 'off' ? 'Apply directly' : cfg.mode === 'problems' ? 'Hold issues' : 'Hold every read';
  const kinds = ['arrivals', 'departures', 'inhouse'];
  return <div dir="ltr" className="hub-scan-v2">
    <section className="hub-scan-intro">
      <div><p className="hub-scan-eyebrow">FRONT OFFICE · OPERA CLOUD</p><h2>OPERA Workspace</h2><p>Live-session reads, direct Cloud Scan, and the local arrivals report flow in one place.</p></div>
      <div className="hub-scan-scope"><span className="hub-scan-scope-pill"><i />READ-ONLY</span><span>OPERA records are never edited.</span></div>
    </section>
    <section className="hub-scan-source-group" aria-labelledby="hub-scan-source-title">
      <div className="hub-scan-source-heading"><div><p className="hub-scan-eyebrow">SCAN OPTIONS</p><h3 id="hub-scan-source-title">Choose a read-only scan path</h3><p>Read the current signed-in OPERA tab, or request the counts-only cloud workflow. These are distinct paths; neither edits OPERA records.</p></div></div>
    <section className="d-card hub-scan-live" aria-labelledby="hub-scan-live-title">
      <div className="hub-scan-live-head"><div><p className="hub-scan-eyebrow">LIVE SESSION · OPEN OPERA TAB</p><h3 id="hub-scan-live-title">Read the open OPERA session</h3><p className="st-m">The feed reads Arrivals, Departures and In House from your open OPERA tab, then checks the lists below. Nothing is typed into OPERA.</p></div><span className={'hub-scan-state hub-scan-state--' + liveTone}><i />{liveLabel}</span></div>
      <div className="hub-scan-facts"><div><span>Hotel code</span><b>{cfg.property || 'Not set'}</b></div><div><span>Review mode</span><b>{reviewMode}</b></div><div><span>Lists</span><b>Arrivals · Departures · In House</b></div></div>
      <div className="hub-scan-steps"><div><span>01</span><b>Open OPERA</b><small>Keep the signed-in tab available.</small></div><div><span>02</span><b>Read lists</b><small>Three lists, no record edits.</small></div><div><span>03</span><b>Review checks</b><small>Property, date, totals and duplicates.</small></div></div>
      <div className="hub-scan-live-bottom"><p className="hub-scan-progress"><i className={'hub-scan-dot hub-scan-dot--' + liveTone} /><b>Progress</b><span>{stTxt}</span></p><div className="hub-scan-actions"><button className="pri" disabled={active && !noReply} onClick={() => sfAsk('refresh')}>{active && !noReply ? 'Reading…' : 'Read current session'}</button>{active ? <button onClick={() => sfStop()}>Stop scan</button> : null}</div></div>
      <p className="hub-scan-footnote">Held reads stay in memory until you apply or discard them. Scan receipts keep counts only.</p>
    </section>
      <CloudCard />
    </section>
    <section className="d-card hub-scan-settings">
      <div className="hub-scan-section-head"><div><p className="hub-scan-eyebrow">SETUP</p><h3>Hotel & review rules</h3></div><span className="hub-tag">Saved on this device</span></div>
      <div className="hub-scan-setting-grid"><label>Hotel code <small>As it appears in OPERA</small><input value={cfg.property} placeholder="Hotel code, default HC474" onChange={(e) => saveCfg({ ...cfg, property: e.target.value.toUpperCase() })} /></label>
        <div className="hub-scan-review"><b>Review before apply</b><div className="st-btns">{[['off', 'Off (apply directly)'], ['problems', 'Hold problems only'], ['all', 'Hold every read']].map(([k, l]) => <button key={k} className={cfg.mode === k ? 'pri' : ''} aria-pressed={cfg.mode === k} onClick={() => saveCfg({ ...cfg, mode: k as any })}>{cfg.mode === k ? '\u2714 ' : ''}{l}</button>)}</div><p className="st-m">Held reads stay in memory until you press Apply or Discard. After Apply you can Undo the previous list.</p></div>
      </div>
    </section>
    <div className="hub-scan-results" aria-label="OPERA list checks">{kinds.map((lt) => { const L = lists[lt]; const h = held[lt]; const v = h ? h.v : L ? verify(lt, { rows: L.baseRows || L.rows || [], totalResults: L.rawTotal, read: L.read, at: L.at, todayGuess: L.todayGuess || '', bizDate: dashBiz() }, cfg) : null;
      return <section key={lt} className="d-card hub-scan-result-card"><div className="hub-scan-result-head"><div><p className="hub-scan-eyebrow">LIST CHECK</p><h3>{NAMES[lt]}</h3></div>{v ? <Badge v={v.verdict} /> : <span className="hub-scan-muted">No read yet</span>}</div>
        {v ? <><p className="hub-scan-result-meta">{h ? 'Held for review · ' + hm(h.at) + ' Dubai · not applied' : 'Applied list · ' + hm(L.at) + ' Dubai'} · {v.read}{v.total ? ' of ' + v.total : ''} rows</p><div className="hub-scan-checks"><CheckRows v={v} /></div>
          {h ? <div className="st-btns"><button className="pri" onClick={() => apply(lt)}>Apply{v.verdict !== 'Complete' ? ' anyway (marked ' + v.verdict.toLowerCase() + ')' : ''}</button><button onClick={() => discard(lt)}>Discard</button></div> : null}
          {!h && undoSnap[lt] ? <div className="st-btns"><button onClick={() => undo(lt)}>Undo last apply</button></div> : null}</> : <p className="st-m">Read the current session with OPERA open.</p>}
      </section>; })}</div>
    <section className="d-card hub-scan-receipts"><div className="hub-scan-section-head"><div><p className="hub-scan-eyebrow">LOCAL HISTORY</p><h3>Scan receipts</h3></div><span className="hub-tag">Counts only · this device</span></div>
      {log.length ? <div className="hub-scan-receipt-list">{log.map((e, i) => <div key={i} className="hub-scan-receipt-row"><b>{hm(e.at)} Dubai</b><span>{NAMES[e.list] || e.list}</span><span>{e.total ? e.read + ' of ' + e.total : e.read ? e.read + ' rows' : ''}</span><span>{e.verdict}</span><small>{e.action}{e.fails && e.fails.length ? ' · ' + e.fails.join(', ') : ''}</small></div>)}</div> : <p className="st-m">No scans yet.</p>}
    </section>
    <OperaReportProcessor />
  </div>;
}
