// OPERA dashboard receiver. Numbers only, kept on this device (localStorage), no network calls, nothing goes to Firestore.
import React, { useEffect, useState } from 'react';
import { BOOKMARKLET } from './opera-bookmarklet';

const OPERA_ORIGIN = 'https://accorce2.oraclehospitality.eu-frankfurt-1.ocs.oraclecloud.com';
const KEY = 'hub.opera.v1';
const EVT = 'hub-opera';

// Keep only numbers, booleans and short labels. Names and long text are dropped.
function clean(v: any, d = 0): any {
  if (typeof v === 'number') return isFinite(v) ? v : undefined;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string') return v.length <= 40 ? v : undefined;
  if (d > 3) return undefined;
  if (Array.isArray(v)) return v.slice(0, 60).map((x) => clean(x, d + 1)).filter((x) => x !== undefined);
  if (v && typeof v === 'object') { const o: any = {}; Object.keys(v).slice(0, 60).forEach((k) => { const c = clean(v[k], d + 1); if (c !== undefined) o[String(k).slice(0, 40)] = c; }); return o; }
  return undefined;
}
export const loadDash = (): any => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } };

function injectText(text: string) {
  // Existing paste path: fill the "Paste reports" box and press Read.
  const ta: any = document.getElementById('hub-many');
  if (!ta) { try { sessionStorage.setItem('hub.pendingText', text); } catch (e) {} return; }
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  set.call(ta, text); ta.dispatchEvent(new Event('input', { bubbles: true }));
  setTimeout(() => { const b = [...document.querySelectorAll('button')].find((x) => /Read pasted reports/.test(x.textContent || '')); b && (b as any).click(); }, 60);
}

function accept(data: any) {
  if (!data || typeof data !== 'object' || typeof data.type !== 'string') return;
  if (data.type === 'opera-dashboard') {
    const p = clean(data);
    if (!p || typeof p.projections !== 'object') return;
    p.type = 'opera-dashboard';
    if (typeof p.capturedAt !== 'string' && typeof p.capturedAt !== 'number') p.capturedAt = Date.now();
    p.receivedAt = Date.now();
    try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) {}
    window.dispatchEvent(new Event(EVT));
  } else if (data.type === 'text' && typeof data.text === 'string' && data.text.length < 400000) {
    injectText(data.text);
  }
}

let started = false;
export function startOperaReceiver() {
  if (started) return; started = true;
  window.addEventListener('message', (e: MessageEvent) => {
    if (e.origin !== OPERA_ORIGIN) return; // ignore everything else
    accept(e.data);
  });
  // Fallback: payload in the URL fragment, already moved out of the address bar by host.js
  try {
    const raw = (window as any).__dHash as string | undefined;
    if (raw) { delete (window as any).__dHash; accept(JSON.parse(decodeURIComponent(escape(atob(raw.replace(/-/g, '+').replace(/_/g, '/')))))); }
  } catch (e) {}
  // Handshake: tell the opener (bookmarklet page) we are ready.
  try { if (window.opener && window.opener !== window) window.opener.postMessage({ ready: true }, OPERA_ORIGIN); } catch (e) {}
}

const nf = (n: any) => (typeof n === 'number' ? (Math.abs(n) >= 1000 ? Math.round(n).toLocaleString('en-US') : String(Math.round(n * 100) / 100)) : n === undefined || n === null ? '-' : String(n));
const pc = (n: any) => (typeof n === 'number' ? nf(n) + '%' : '-');
const label = (k: string) => k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
function Flat({ o }: { o: any }) { return <div className="op-flat">{Object.keys(o || {}).map((k) => typeof o[k] === 'object' ? null : <div key={k} className="st-row"><span>{label(k)}</span><b>{nf(o[k])}</b></div>)}</div>; }

export function DashCard() {
  const [d, setD] = useState<any>(loadDash);
  const [open, setOpen] = useState(false);
  useEffect(() => { const f = () => setD(loadDash()); window.addEventListener(EVT, f); const t = setInterval(f, 60000); return () => { window.removeEventListener(EVT, f); clearInterval(t); }; }, []);
  if (!d) return <section className="op-card"><div className="op-h"><b>Today dashboard</b></div><p className="st-m">No OPERA data yet. Use the OPERA button on your OPERA dashboard (Settings, OPERA button).</p></section>;
  const cap = typeof d.capturedAt === 'number' ? d.capturedAt : Date.parse(d.capturedAt);
  const age = isFinite(cap) ? Date.now() - cap : Infinity;
  const stale = age > 2 * 3600000;
  const ago = !isFinite(age) ? 'unknown time' : age < 60000 ? 'just now' : age < 3600000 ? Math.round(age / 60000) + ' min ago' : age < 86400000 ? Math.round(age / 3600000) + ' h ago' : Math.round(age / 86400000) + ' d ago';
  const p = d.projections || {}; const occ = p.occupiedTonight || {}; const a = d.arrivals || {}; const h = d.inHouse || {};
  const tiles: [string, string][] = [
    ['Occupancy', pc(p.percentOccupied)], ['Rooms tonight', nf(occ.rooms)], ['Persons', nf(occ.persons)], ['VIP', nf(occ.vip)],
    ['Arrivals', a.total !== undefined ? nf(a.done) + '/' + nf(a.total) : '-'], ['Expected', nf(a.expected)], ['In house rooms', nf(h.rooms)], ['Adults / children', nf(h.adults) + ' / ' + nf(h.children)],
    ['ADR', nf(p.adr)], ['RevPAR', nf(p.revpar)], ['Room revenue', nf(p.roomRevenue)], ['Min available', nf(p.minAvailable)],
  ];
  return <section className="op-card">
    <div className="op-h"><b>Today dashboard</b>{stale ? <span className="op-badge stale">Stale</span> : <span className="op-badge ok">Fresh</span>}</div>
    <p className="st-m">{d.property ? d.property + ' · ' : ''}{d.date ? d.date + ' · ' : ''}Captured {ago}</p>
    <div className="op-grid">{tiles.map(([k, v]) => <div key={k} className="op-t"><small>{k}</small><b>{v}</b></div>)}</div>
    {stale ? <p className="st-m">This is older than 2 hours. Press the OPERA button again for fresh numbers.</p> : null}
    <button className="op-more" onClick={() => setOpen(!open)}>{open ? 'Hide all figures' : 'Show all figures'}</button>
    {open ? <div>
      <h4>Projections</h4><Flat o={p} />{p.occupiedTonight ? <Flat o={p.occupiedTonight} /> : null}
      {d.vacant ? <><h4>Vacant</h4><Flat o={d.vacant} /></> : null}
      {Array.isArray(d.byRoomType) && d.byRoomType.length ? <><h4>By room type</h4>{d.byRoomType.map((r: any, i: number) => <div key={i} className="st-row"><span>{String(r.roomType || r.type || r.code || r.name || i + 1)}</span><b>{Object.keys(r).filter((k) => typeof r[k] === 'number').slice(0, 4).map((k) => label(k) + ' ' + nf(r[k])).join(' · ')}</b></div>)}</> : null}
      <h4>Arrivals and in house</h4><Flat o={a} /><Flat o={h} />
    </div> : null}
    <p className="st-m">Numbers only, kept on this device. Nothing is uploaded.</p>
  </section>;
}

export function OperaSettings() {
  const ref = React.useRef<HTMLAnchorElement>(null);
  useEffect(() => { if (ref.current && BOOKMARKLET) ref.current.setAttribute('href', BOOKMARKLET); }, []);
  const origin = location.origin + location.pathname;
  return <section className="st-card"><h3>OPERA button</h3>
    {BOOKMARKLET ? <a ref={ref} className="op-bm" draggable onClick={(e) => e.preventDefault()}>Send to Hub</a> : <p className="st-m">The button code is not installed yet. It will appear here once added.</p>}
    <ol className="st-m op-steps">
      <li>Show the bookmarks bar in Chrome on your computer (Ctrl+Shift+B).</li>
      <li>Drag the "Send to Hub" button above onto the bookmarks bar.</li>
      <li>Open your OPERA dashboard, then click "Send to Hub". The Hub opens and shows Today dashboard.</li>
    </ol>
    <p className="st-m">Hub address used by the button: {origin}. Only the OPERA dashboard page can send data here, and only numbers are kept.</p>
  </section>;
}
