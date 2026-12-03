// @ts-nocheck
import React, { useEffect, useState } from 'react';
import { lists } from './opera';
// Which OPERA reports are loaded today, which expected ones are missing, and files the Hub could not recognise.
// Stores only the report kind, a time and a count label (no report content, no names). On this device, 3 days, cleared by "Clear saved names".
const RK = 'hub.reports.v1';
const today = () => new Date().toLocaleDateString('en-CA');
const rd = () => { try { const o = JSON.parse(localStorage.getItem(RK) || '{}'); const now = Date.now(); const k: any = {}; Object.keys(o.k || {}).forEach((x) => { if (now - o.k[x].t < 3 * 86400000) k[x] = o.k[x]; }); return { k, u: (o.u || []).filter((x: any) => now - x.t < 3 * 86400000) }; } catch (e) { return { k: {}, u: [] }; } };
const wr = (o: any) => { try { localStorage.setItem(RK, JSON.stringify(o)); } catch (e) {} window.dispatchEvent(new Event('hub-page')); };
export const clearReports = () => { try { localStorage.removeItem(RK); } catch (e) {} };
const NAMES: any = { inhouse: 'In House (Guests INH - By Room)', arrivals_detail: 'Arrivals Detailed (res_detail)', arrivals: 'Arrivals', departures: 'Departures', credit: 'Credit Limit (gi_authlimit)', actlog: 'User Activity Log (check-ins)', vicas: 'VICAS in-house', ratecheck: 'Rate Check', journal: 'Journal', traces: 'Reservation Traces', roomchat: 'Chat room notes (optional)', billing: 'Billing screens (payments posted)', immigration: 'Immigration', checklog: 'Check-in log (Excel)', td: 'Transaction report', rooms: 'Rooms file' };
const EXPECT = ['inhouse', 'arrivals_detail', 'departures', 'credit', 'actlog'];
export function kindOf(r: any) {
  const t = r && r.type; if (!t) return '';
  if (t === 'arrivals') return /Arrivals?:?\s*Detailed|res_detail/i.test(r.text || '') ? 'arrivals_detail' : 'arrivals';
  return ({ operaih: 'inhouse', checkin: 'checklog', portal: 'td', journal: 'journal' } as any)[t] || t;
}
export function recordReport(r: any) { const k = kindOf(r); if (!k) return; const o = rd(); o.k[k] = { t: Date.now(), day: today(), label: String(r.label || '').slice(0, 120) }; wr(o); }
export function recordUnknown(name: string) { const o = rd(); o.u = [{ t: Date.now(), name: String(name || '').slice(0, 60) }, ...o.u.filter((x: any) => x.name !== name)].slice(0, 6); wr(o); }
export function reportStatus() {
  const { k, u } = rd(); const day = today();
  const live: any = { inhouse: !!(lists.inhouse && !lists.inhouse.fromArr && (lists.inhouse.baseRows || lists.inhouse.rows || []).length), departures: !!(lists.departures && (lists.departures.rows || []).length), arrivals: !!(lists.arrivals && ((lists.arrivals.rows || []).length || (lists.arrivals.ciRows || []).length)) };
  const has = (key: string) => (k[key] && k[key].day === day) || live[key] || (key === 'arrivals_detail' && k.arrivals && k.arrivals.day === day);
  return { missing: EXPECT.filter((x) => !has(x)).map((x) => NAMES[x]), loaded: EXPECT.filter((x) => has(x)).map((x) => NAMES[x]), unknown: u.map((x: any) => x.name) };
}
export function ReportsChecklist() {
  const [, bump] = useState(0);
  useEffect(() => { const f = () => bump((n) => n + 1); window.addEventListener('hub-page', f); return () => window.removeEventListener('hub-page', f); }, []);
  const { k, u } = rd(); const day = today();
  const live: any = { inhouse: !!(lists.inhouse && !lists.inhouse.fromArr && (lists.inhouse.baseRows || lists.inhouse.rows || []).length), departures: !!(lists.departures && (lists.departures.rows || []).length), arrivals: !!(lists.arrivals && ((lists.arrivals.rows || []).length || (lists.arrivals.ciRows || []).length)) };
  const has = (key: string) => (k[key] && k[key].day === day) ? k[key].label || 'loaded' : (live[key] ? 'from the OPERA list (extension)' : (key === 'arrivals_detail' && k.arrivals && k.arrivals.day === day ? 'plain Arrivals loaded, the Detailed one adds company, source, rate' : ''));
  const missing = EXPECT.filter((x) => !has(x));
  const loaded = Object.keys(k).filter((x) => k[x].day === day && !EXPECT.includes(x));
  if (!Object.keys(k).length && !u.length && !live.inhouse && !live.departures && !live.arrivals) return <div className="hub-warn" role="region" aria-label="Reports today"><div className="hub-warn-h"><b>Reports today</b><span>none yet</span></div><p className="st-m">Drop any OPERA report PDF in the box below. The Hub reads it on this device and shows what is still missing: {EXPECT.map((x) => NAMES[x]).join(', ')}.</p></div>;
  return <div className="hub-warn" role="region" aria-label="Reports today">
    <div className="hub-warn-h"><b>Reports today</b><span>{EXPECT.length - missing.length} of {EXPECT.length}</span></div>
    {EXPECT.map((x) => { const h = has(x); return <div className={'hub-warn-r ' + (h ? 'w-full' : 'w-short')} key={x}><div><b>{h ? 'Loaded' : 'Missing'}: {NAMES[x]}</b>{h ? <small>{h}</small> : null}</div></div>; })}
    {loaded.length ? <p className="st-m">Also loaded: {loaded.map((x) => NAMES[x] || x).join(', ')}.</p> : null}
    {u.length ? <div className="hub-warn-r w-unpaid"><div><b>Not recognised</b><small>{u.map((x: any) => x.name).join(', ')}. The Hub could not tell what report this is, so nothing was read from it.</small></div></div> : null}
    <p className="st-m">Only the report kind and counts are remembered, on this device, for 3 days.</p>
  </div>;
}
export const reportsForSync = () => rd().k;
export function mergeReports(k: any): number { if (!k || typeof k !== 'object') return 0; const o = rd(); let c = 0; Object.keys(k).slice(0, 20).forEach((x) => { const v = k[x]; if (!v || typeof v.t !== 'number') return; if (o.k[x] && o.k[x].t >= v.t) return; o.k[x] = { t: v.t, day: String(v.day || '').slice(0, 12), label: String(v.label || '').slice(0, 120) }; c++; }); if (c) wr(o); return c; }
