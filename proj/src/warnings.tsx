import React, { useEffect, useState } from 'react';
import { lists } from './opera';
import { HOTELS, getHotel, setHotel, ruleText, hotelFee } from './hotelfee';
import { billLine } from './billing';
import { creditFor, creditFlags } from './credit';

// Checked in today, payment check. Runs on this device from the lists already loaded.
// Rule (Moataz): required = (rate x 1.225 + fee per night, set by hotel) x nights. A negative balance at or above required is paid enough;
// negative but short is underpaid; zero or positive is not paid. Not a verdict: company accounts and points redemptions look unpaid.
const WK = 'hub.warn.dismiss.v1'; const WDAYS = 3;
const rn = (v: any) => String(v || '').replace(/^0+(?=\d)/, '');
const dg = (v: any) => String(v || '').replace(/\D/g, '');
const money = (v: any) => { const n = parseFloat(String(v == null ? '' : v).replace(/[^0-9.]/g, '')); return isNaN(n) ? NaN : n; };
const loadD = (): Record<string, number> => { try { const o = JSON.parse(localStorage.getItem(WK) || '{}'); const now = Date.now(); const r: Record<string, number> = {}; Object.keys(o).forEach((k) => { if (now - o[k] < WDAYS * 86400000) r[k] = o[k]; }); return r; } catch (e) { return {}; } };
const saveD = (o: Record<string, number>) => { try { if (Object.keys(o).length) localStorage.setItem(WK, JSON.stringify(o)); else localStorage.removeItem(WK); } catch (e) {} };
export type Warn = { key: string; room: string; label: string; state: 'full' | 'short' | 'unpaid' | 'unknown' | 'company'; text: string };
export function computeWarnings(): { items: Warn[]; total: number; inhouseLoaded: boolean } {
  const A = lists.arrivals, H = lists.inhouse; const done = (A && A.ciRows) || [];
  const hb = (H && !H.fromArr ? H.baseRows || [] : []) as any[]; const byC = new Map<string, any>(), byR = new Map<string, any>();
  hb.forEach((r) => { if (dg(r.conf)) byC.set(dg(r.conf), r); if (r.room) byR.set(rn(r.room), r); });
  const items: Warn[] = done.map((a: any) => {
    const h = (dg(a.conf) && byC.get(dg(a.conf))) || (a.room && byR.get(rn(a.room))) || null;
    const bal = h && typeof h.balanceNum === 'number' ? h.balanceNum : typeof a.balanceNum === 'number' ? a.balanceNum : NaN;
    const rate = money(a.rateAmt || a.rate || (h && h.rate)); const ng = parseInt(String(a.nights || (h && h.nights) || ''), 10);
    const req = rate > 0 && ng > 0 ? (rate * 1.225 + hotelFee()) * ng : NaN;
    const key = (rn(a.room) || 'x') + '|' + (dg(a.conf) || '-'); const room = a.room ? 'Room ' + rn(a.room) : 'No room';
    const co = String(a.company || (h && h.company) || '');
    const cf = a.room ? creditFor(a.room).flatMap((x) => creditFlags(x).filter((f) => f.k !== 'split').map((f) => f.t)) : [];
    const w = (state: Warn['state'], text: string): Warn => ({ key, room: rn(a.room), label: room, state, text: text + (a.room && billLine(a.room, a.conf) ? ' ' + billLine(a.room, a.conf) : '') + (cf.length ? ' Credit Limit report: ' + cf.join('; ') + '.' : '') });
    const pay = String(a.payment || (h && h.payment) || '').trim(); const pt = pay ? ' Payment column: ' + pay + '.' : '';
    if (isNaN(bal)) return w('unknown', 'Unknown, not unpaid: no balance was read' + (H ? '' : ' (In house list not loaded)') + '.' + pt);
    if (/^C-/i.test(co) || /company|corporate/i.test(co)) return w('company', 'Company account, balance ' + bal.toFixed(2) + '. Check the billing instruction.' + pt);
    if (bal >= 0) return w('unpaid', 'No payment posted, balance ' + bal.toFixed(2) + (isNaN(req) ? '' : ', required ' + req.toFixed(2)) + '.' + pt);
    const paid = -bal; if (isNaN(req)) return w('unknown', 'Paid ' + paid.toFixed(2) + ', required unknown (rate or nights missing).' + pt);
    if (paid + 0.5 >= req) return w('full', 'Collected in full: paid ' + paid.toFixed(2) + ' of ' + req.toFixed(2));
    return w('short', 'Short by ' + (req - paid).toFixed(2) + ': paid ' + paid.toFixed(2) + ' of ' + req.toFixed(2));
  });
  return { items, total: done.length, inhouseLoaded: !!(H && !H.fromArr) };
}
export function clearWarnDismiss() { try { localStorage.removeItem(WK); } catch (e) {} }
export function WarningsCard() {
  const [, bump] = useState(0); const [open, setOpen] = useState(false);
  useEffect(() => { const f = () => bump((n) => n + 1); window.addEventListener('hub-page', f); return () => window.removeEventListener('hub-page', f); }, []);
  const { items, total, inhouseLoaded } = computeWarnings(); if (!total) return null;
  const dis = loadD(); const act = items.filter((i) => i.state !== 'full' && !dis[i.key]); const full = items.filter((i) => i.state === 'full').length; const hidden = items.filter((i) => i.state !== 'full' && dis[i.key]).length;
  const n = (s: string) => items.filter((i) => i.state === s && !dis[i.key]).length;
  const dismiss = (k: string) => { const o = loadD(); o[k] = Date.now(); saveD(o); bump((x) => x + 1); };
  return <div className="hub-warn" role="region" aria-label="Warnings">
    <div className="hub-warn-h"><b>Warnings: checked in, payment</b><span>{act.length} to check</span></div>
    <p className="st-m">Checked in already {total}. Collected in full {full}. Short {n('short')}. No payment posted {n('unpaid')}. Company {n('company')}. Unknown {n('unknown')}.{hidden ? ' Dismissed ' + hidden + '.' : ''}{inhouseLoaded ? '' : ' Load the In house list in OPERA to read balances.'}</p>
    {act.slice(0, open ? 200 : 5).map((i) => <div className={'hub-warn-r w-' + i.state} key={i.key}><div><b>{i.label}</b><small>{i.text}</small></div><button type="button" className="op-x" onClick={() => dismiss(i.key)}>Dismiss</button></div>)}
    {act.length > 5 ? <button type="button" className="op-x" onClick={() => setOpen(!open)}>{open ? 'Show fewer' : 'Show all ' + act.length}</button> : null}
    {!act.length ? <p className="st-m">Nothing to check.</p> : null}
    <p className="st-m">Rule: {ruleText()}. Hotel: <select value={getHotel()} onChange={(e) => { setHotel(e.target.value); bump((x) => x + 1); window.dispatchEvent(new Event('hub-page')); }} aria-label="Hotel">{Object.keys(HOTELS).map((h) => <option key={h} value={h}>{h} ({HOTELS[h]} AED/night)</option>)}</select>. A pointer, not a verdict: company accounts and points redemptions can look unpaid. Dismissals stay on this device for 3 days.</p>
  </div>;
}
