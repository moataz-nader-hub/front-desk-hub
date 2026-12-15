// @ts-nocheck
// OPERA Scan tab: verification and review layer on the existing OPERA feed.
// Modeled on the checks in https://github.com/ahmed0088/Depature-Tool (MIT, see docs/NOTICE-scan.txt):
// header/property + business date, row count equals OPERA total, duplicates, partial marking,
// review before apply with Undo, one-button progress.
// Nothing here stores guest names. The scan log keeps counts and room numbers only.
// Held reads live in memory only. No OPERA password is handled anywhere in this file.
import React, { useEffect, useState } from 'react';
import { scanGet, scanSendCode } from './fb';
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
const COL = { pass: '#1a7f37', fail: '#b3261e', na: '#6b7280' };
function CheckRows({ v }: { v: Verdict }) {
  return <div>{v.checks.map((c) => <div key={c.id} style={{ display: 'flex', gap: 8, padding: '5px 0', borderTop: '1px solid #e1e6f0', fontSize: 13 }}><b style={{ color: COL[c.state], width: 16 }}>{ICON[c.state]}</b><div><b>{c.label}</b><div style={{ color: '#5a6480' }}>{c.note}</div></div></div>)}</div>;
}
function Badge({ v }: { v: string }) { const c = v === 'Complete' ? '#1a7f37' : v === 'Partial' ? '#b26a00' : '#b3261e'; return <span style={{ background: c, color: '#fff', borderRadius: 999, padding: '2px 10px', fontSize: 12, fontWeight: 700 }}>{v}</span>; }

const NOANS = 'No answer from OPERA. Make sure the feed is running in the OPERA tab (click the Hub bookmarklet there), then Scan again.';
function CloudCard() {
  const [st, setSt] = useState<any>(null); const [res, setRes] = useState<any>(null); const [code, setCode] = useState(''); const [msg, setMsg] = useState('');
  useEffect(() => {
    let on = true;
    const refresh = async () => { const s = await scanGet('status'); const r = await scanGet('result'); if (on) { setSt(s); setRes(r); } };
    refresh(); const t = setInterval(refresh, 4000);
    return () => { on = false; clearInterval(t); };
  }, []);
  const needCode = st && st.state === 'need-code' && st.expiresAt > Date.now();
  const needApproval = st && st.state === 'need-approval' && st.expiresAt > Date.now();
  const approvalExpired = st && st.state === 'need-approval' && st.expiresAt <= Date.now();
  const matchNumber = st && /^\d{2}$/.test(String(st.number || '')) ? String(st.number) : '';
  const send = async () => { const ok = await scanSendCode(code.trim()); setMsg(ok ? 'Code sent. It is used once and deleted.' : 'Could not send the code. Check the six digits and that you are signed in.'); if (ok) setCode(''); };
  const resultLists = res && res.lists ? Object.entries(res.lists).filter(([k]) => k === 'arrivals') : [];
  const names: any = { arrivals: 'Arrivals' };
  const statusLabel = !st ? 'Ready' : needCode ? 'Code needed' : needApproval ? 'Approve sign-in' : approvalExpired ? 'Approval expired' : st.state === 'working' ? 'Scanning' : st.state === 'expired' ? 'Timed out' : st.state === 'done' ? 'Complete' : st.state === 'partial' ? 'Partial' : st.state === 'failed' ? 'Failed' : String(st.state);
  const statusDetail = !st ? 'No run yet. Start one in Step 1; any sign-in prompt will appear here.'
    : needCode ? 'Waiting for your six-digit sign-in code. Enter it below.'
    : needApproval ? 'Waiting for Microsoft Authenticator number matching.'
    : approvalExpired ? 'The Authenticator request expired. Start a new manual run if needed.'
    : st.state === 'working' ? 'Sign-in is complete; the counts-only arrivals scan is running.'
    : st.state === 'expired' ? 'The sign-in code expired. Start a new manual run if needed.'
    : st.state === 'done' ? 'The latest workflow finished.'
    : st.state === 'partial' ? 'The latest workflow returned a partial result.'
    : st.state === 'failed' ? 'The latest workflow failed. Check its status in GitHub Actions.'
    : 'Workflow status: ' + String(st.state) + '.';
  const openWorkflow = () => window.open('https://github.com/moataz-nader-hub/front-desk-hub/actions/workflows/opera-cloud-scan.yml', '_blank', 'noopener,noreferrer');
  return <section className="d-card" aria-labelledby="cloud-scan-title">
    <div className="hub-card-top" style={{ alignItems: 'center' }}><h3 id="cloud-scan-title" style={{ margin: 0 }}>Cloud Scan</h3><span className="hub-tag">Read-only · counts only</span></div>
    <p className="st-m">Use the three steps below. Guest names and room numbers are not shown or stored in the result.</p>
    <div className="hub-card">
      <div className="hub-card-top"><span className="hub-card-name">1. Start a manual run</span><span className="hub-tag">GitHub Actions</span></div>
      <div className="hub-meta">Open the workflow, choose the OPERA URL and saved login (first or second), then start it there. This Hub card never starts a run by itself.</div>
      <div className="st-btns"><button type="button" className="pri" onClick={openWorkflow}>Open manual workflow</button></div>
    </div>
    <div className="hub-card">
      <div className="hub-card-top"><span className="hub-card-name">2. Complete sign-in</span><span className="hub-tag">{statusLabel}</span></div>
      <div className="hub-meta">{statusDetail}</div>
      {needApproval ? (matchNumber ? <div aria-live="polite" style={{ border: '1px solid var(--ds-hairline)', borderRadius: 12, padding: 12, margin: '8px 0', background: 'var(--ds-raised)' }}><div className="hub-card-top"><span className="hub-card-name">Authenticator match number</span><span className="hub-tag" style={{ fontSize: 18, fontVariantNumeric: 'tabular-nums' }}>{matchNumber}</span></div><div className="hub-meta">Enter this number in Microsoft Authenticator only for the OPERA sign-in you started. Do not approve an unexpected request. The temporary number stays in this signed-in Hub.</div></div> : <p className="hub-meta">An Authenticator request is pending, but its match number is unavailable. Do not approve a different request.</p>) : null}
      {needCode ? <><p className="hub-meta">If OPERA asks for a one-time code instead, enter it here. It is used once and then cleared.</p><div className="st-btns"><input aria-label="Six-digit sign-in code" autoComplete="one-time-code" inputMode="numeric" maxLength={6} value={code} placeholder="6-digit code" onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} style={{ flex: '1 1 150px', minWidth: 0, minHeight: 44, border: '1px solid var(--ds-hairline)', borderRadius: 12, background: 'var(--ds-page)', color: 'var(--ds-ink)', padding: '0 12px', font: 'inherit' }} /><button type="button" className="pri" disabled={code.length !== 6} onClick={send}>Send code</button></div></> : null}
      {msg ? <p className="hub-meta" role="status">{msg}</p> : null}
    </div>
    <div className="hub-card">
      <div className="hub-card-top"><span className="hub-card-name">3. Review counts</span><span className="hub-tag">Private result</span></div>
      {resultLists.length ? <><div className="hub-meta">Most recent result{res.at ? ' · ' + hm(res.at) + ' Dubai' : ''} · {res.state === 'done' ? 'Complete' : res.state === 'partial' ? 'Partial' : res.state === 'failed' ? 'Failed' : String(res.state || 'Available')}</div>{resultLists.map(([k, l]: any) => <div className="hub-card" key={k}><div className="hub-card-top"><span className="hub-card-name">{names[k]}</span><span className="hub-tag">{l.read || 0} of {l.total || 0} rows</span></div><div className="hub-meta">With room: {l.withRoom || 0} · Without room: {l.noRoom || 0}</div></div>)}</> : <p className="hub-meta">After a manual run completes, arrivals counts and room-presence totals will appear here.</p>}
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
  const kinds = ['arrivals', 'departures', 'inhouse'];
  return <div dir="ltr" style={{ display: 'grid', gap: 12 }}>
    <section className="d-card"><h3>Scan OPERA</h3>
      <p className="st-m">One button. The feed reads Arrivals, Departures and In House from your open OPERA tab, then every list is checked below. Read-only: nothing is typed into OPERA.</p>
      <div className="st-btns"><button className="pri" disabled={active && !noReply} onClick={() => sfAsk('refresh')}>{active && !noReply ? 'Scanning...' : 'Scan now'}</button>{active ? <button onClick={() => sfStop()}>Stop scan</button> : null}</div>
      <p className="st-m"><b>Progress:</b> {stTxt}</p>
    </section>
    <section className="d-card"><h3>Settings</h3>
      <label style={{ display: 'block', fontSize: 13 }}>Hotel code (as OPERA shows it)<br /><input value={cfg.property} placeholder="Hotel code, default HC474" onChange={(e) => saveCfg({ ...cfg, property: e.target.value.toUpperCase() })} style={{ marginTop: 4, padding: 6, width: 180 }} /></label>
      <p style={{ margin: '10px 0 4px', fontSize: 13 }}>Review before apply</p>
      <div className="st-btns">{[['off', 'Off (apply directly)'], ['problems', 'Hold problems only'], ['all', 'Hold every read']].map(([k, l]) => <button key={k} className={cfg.mode === k ? 'pri' : ''} aria-pressed={cfg.mode === k} onClick={() => saveCfg({ ...cfg, mode: k as any })}>{cfg.mode === k ? '\u2714 ' : ''}{l}</button>)}</div>
      <p className="st-m">Held reads wait in memory only until you press Apply or Discard. After Apply you can Undo and the previous list comes back.</p>
    </section>
    {kinds.map((lt) => { const L = lists[lt]; const h = held[lt]; const v = h ? h.v : L ? verify(lt, { rows: L.baseRows || L.rows || [], totalResults: L.rawTotal, read: L.read, at: L.at, todayGuess: L.todayGuess || '', bizDate: dashBiz() }, cfg) : null;
      return <section key={lt} className="d-card"><div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><h3 style={{ margin: 0 }}>{NAMES[lt]}</h3>{v ? <Badge v={v.verdict} /> : <span className="st-m">No read yet</span>}</div>
        {v ? <><p className="st-m">{h ? 'Held for review, read ' + hm(h.at) + ' Dubai. Not applied.' : 'Applied list, read ' + hm(L.at) + ' Dubai'} · {v.read}{v.total ? ' of ' + v.total : ''} rows</p><CheckRows v={v} />
          {h ? <div className="st-btns"><button className="pri" onClick={() => apply(lt)}>Apply{v.verdict !== 'Complete' ? ' anyway (marked ' + v.verdict.toLowerCase() + ')' : ''}</button><button onClick={() => discard(lt)}>Discard</button></div> : null}
          {!h && undoSnap[lt] ? <div className="st-btns"><button onClick={() => undo(lt)}>Undo last apply</button></div> : null}</> : <p className="st-m">Press Scan now with OPERA open.</p>}
      </section>; })}
    <section className="d-card"><h3>Scan receipts</h3><p className="st-m">Counts only, kept on this device. No names.</p>
      {log.length ? log.map((e, i) => <div key={i} style={{ fontSize: 13, borderTop: '1px solid #e1e6f0', padding: '4px 0' }}>{hm(e.at)} · {NAMES[e.list] || e.list} · {e.total ? e.read + ' of ' + e.total : e.read ? e.read + ' rows' : ''} · {e.verdict} · {e.action}{e.fails && e.fails.length ? ' (' + e.fails.join(', ') + ')' : ''}</div>) : <p className="st-m">No scans yet.</p>}
    </section>
    <OperaReportProcessor />
    <CloudCard />
  </div>;
}
