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

function accept(data: any): boolean {
  if (!data || typeof data !== 'object' || typeof data.type !== 'string') return false;
  if (data.type === 'opera-dashboard') {
    const p = clean(data);
    if (!p || typeof p.projections !== 'object') return false;
    p.type = 'opera-dashboard';
    if (typeof p.capturedAt !== 'string' && typeof p.capturedAt !== 'number') p.capturedAt = Date.now();
    p.receivedAt = Date.now();
    try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) {}
    window.dispatchEvent(new Event(EVT));
    return true;
  } else if (data.type === 'text' && typeof data.text === 'string' && data.text.length < 400000) {
    injectText(data.text); return true;
  }
  return false;
}

// Reservation lists carry real names: held in memory only (never localStorage, never Firestore).
let pendingList: any = null;
export const takePendingList = () => { const p = pendingList; pendingList = null; return p; };
const sstr = (v: any, n = 80) => (typeof v === 'string' ? v.slice(0, n) : typeof v === 'number' ? String(v) : '');
function acceptList(p: any): boolean {
  if (!p || p.type !== 'opera-reslist' || !Array.isArray(p.rows)) return false;
  const lt = ['arrivals', 'departures', 'inhouse'].includes(p.listType) ? p.listType : 'unknown';
  const rows = p.rows.slice(0, 600).filter((r: any) => r && typeof r === 'object').map((r: any) => ({
    conf: sstr(r.conf, 20), name: sstr(r.name), room: sstr(r.room, 8), roomStatus: sstr(r.roomStatus, 20), adults: Number(r.adults) || 0, children: Number(r.children) || 0,
    rate: sstr(r.rate, 20), etd: sstr(r.etd, 8), nights: r.nights, source: sstr(r.source, 20), rateCode: sstr(r.rateCode, 20), resType: sstr(r.resType, 20), company: sstr(r.company), arrival: sstr(r.arrival, 20), departure: sstr(r.departure, 20),
  }));
  pendingList = { listType: lt, todayGuess: sstr(p.todayGuess, 20), rows, rowsRead: Number(p.rowsRead) || rows.length, totalResults: Number(p.totalResults) || 0 };
  window.dispatchEvent(new Event('hub-reslist'));
  return true;
}

// Generic captured page (tables may hold guest names): memory only, cleared on close or reload.
let pagePending: any = null;
const lstr = (v: any, n = 200) => (typeof v === 'string' ? v.slice(0, n) : typeof v === 'number' ? String(v) : '');
function acceptPage(p: any): boolean {
  if (!p || p.type !== 'opera-page') return false;
  const tables = (Array.isArray(p.tables) ? p.tables : []).slice(0, 8).map((t: any) => ({
    headers: (Array.isArray(t && t.headers) ? t.headers : []).slice(0, 60).map((h: any) => lstr(h, 80)),
    leadingExtraCols: Number(t && t.leadingExtraCols) || 0,
    rows: (Array.isArray(t && t.rows) ? t.rows : []).slice(0, 500).map((r: any) => (Array.isArray(r) ? r : []).slice(0, 60).map((c: any) => lstr(c))),
  }));
  const kv = (a: any) => (Array.isArray(a) ? a : []).slice(0, 200).map((x: any) => ({ label: lstr(x && x.label, 120), value: lstr(x && x.value, 300) }));
  pagePending = { title: lstr(p.title, 200), breadcrumb: lstr(p.breadcrumb, 200), url: lstr(p.url, 200), tables, tiles: kv(p.tiles), fields: kv(p.fields), totalResults: Number(p.totalResults) || 0, truncated: !!p.truncated, warnings: (Array.isArray(p.warnings) ? p.warnings : []).slice(0, 20).map((w: any) => lstr(w, 200)), at: Date.now() };
  window.dispatchEvent(new Event('hub-page'));
  return true;
}

let started = false;
export function startOperaReceiver() {
  if (started) return; started = true;
  window.addEventListener('message', (e: MessageEvent) => {
    if (e.origin !== OPERA_ORIGIN) return; // ignore everything else
    const d: any = e.data;
    if (d && d.source === 'opera-bm' && d.payload && d.payload.type === 'opera-dashboard') {
      if (accept(d.payload)) { try { (e.source as any).postMessage({ ack: true }, e.origin); } catch (x) {} }
    } else if (d && d.source === 'opera-bm' && d.payload && d.payload.type === 'opera-page') {
      if (acceptPage(d.payload)) { try { (e.source as any).postMessage({ ack: true }, e.origin); } catch (x) {} }
    } else if (d && d.source === 'opera-bm' && d.payload && d.payload.type === 'opera-reslist') {
      if (acceptList(d.payload)) { try { (e.source as any).postMessage({ ack: true }, e.origin); } catch (x) {} }
    } else if (d && d.type === 'text') accept(d);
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
  const cap = typeof d.capturedAt === 'number' ? d.capturedAt : d.capturedAt ? Date.parse(d.capturedAt) : d.receivedAt;
  const age = isFinite(cap) ? Date.now() - cap : Infinity;
  const stale = age > 3 * 3600000;
  const ago = !isFinite(age) ? 'unknown time' : age < 60000 ? 'just now' : age < 3600000 ? Math.round(age / 60000) + ' min ago' : age < 86400000 ? Math.round(age / 3600000) + ' h ago' : Math.round(age / 86400000) + ' d ago';
  const p = d.projections || {}; const occ = p.occupiedTonight || {}; const a = d.arrivals || {}; const h = d.inHouse || {}; const v = d.vip || {}; const dp = d.departures || {}; const q = d.queue || {};
  const has = (x: any) => typeof x === 'number';
  const tiles: [string, any, string][] = [
    ['Occupancy', p.percentOccupied, pc(p.percentOccupied)], ['Rooms tonight', occ.rooms, nf(occ.rooms)], ['Persons', occ.persons, nf(occ.persons)], ['VIP tonight', occ.vip, nf(occ.vip)],
    ['Arrived / total', a.total, nf(a.arrived) + '/' + nf(a.total)], ['Still expected', a.expected, nf(a.expected)], ['In house rooms', h.rooms, nf(h.rooms)], ['Adults / children', h.adults, nf(h.adults) + ' / ' + nf(h.children)],
    ['ADR', p.adr, nf(p.adr)], ['RevPAR', p.revpar, nf(p.revpar)], ['Room revenue', p.roomRevenue, nf(p.roomRevenue)], ['Min available', p.minAvailableRooms, nf(p.minAvailableRooms)],
  ];
  const miss = tiles.some((x) => !has(x[1]));
  const grp = (o: any) => o && typeof o === 'object' ? Object.keys(o).filter((k) => has(o[k])).map((k) => label(k) + ' ' + nf(o[k])).join(' · ') : '-';
  return <section className="op-card">
    <div className="op-h"><b>Today dashboard</b>{stale ? <span className="op-badge stale">Stale</span> : <span className="op-badge ok">Fresh</span>}</div>
    <p className="st-m">{d.property ? d.property + ' · ' : ''}{d.date ? d.date + ' · ' : ''}Captured {ago}</p>
    <div className="op-grid">{tiles.map(([k, raw, txt]) => <div key={k} className="op-t"><small>{k}</small>{has(raw) ? <b>{txt}</b> : <b className="op-na">-</b>}</div>)}</div>
    {miss ? <p className="st-m">Some tiles are empty. On OPERA, scroll the dashboard so every tile loads, then press the button again.</p> : null}
    {Array.isArray(d.warnings) && d.warnings.length ? <p className="st-m">Notes from capture: {d.warnings.length}</p> : null}
    {stale ? <p className="st-m">This is older than 3 hours. Press the OPERA button again for fresh numbers.</p> : null}
    <button className="op-more" onClick={() => setOpen(!open)}>{open ? 'Hide all figures' : 'Show all figures'}</button>
    {open ? <div>
      <h4>Projections</h4><Flat o={p} />
      {['individuals', 'blocks', 'occupiedTonight'].map((k) => p[k] && typeof p[k] === 'object' ? <div key={k} className="st-row"><span>{label(k)}</span><b>{grp(p[k])}</b></div> : null)}
      {Array.isArray(d.vacantByStatus) && d.vacantByStatus.length ? <><h4>Vacant by status</h4>{d.vacantByStatus.map((n: any, i: number) => <div key={i} className="st-row"><span>Status {i + 1}</span><b>{nf(n)}</b></div>)}</> : null}
      {Array.isArray(d.byRoomType) && d.byRoomType.length ? <><h4>By room type{d.byRoomTypePartial ? ' (partial)' : ''}</h4>{d.byRoomType.map((r: any, i: number) => <div key={i} className="st-row"><span>{String(r.roomType || i + 1)}</span><b>{Array.isArray(r.counts) ? r.counts.map(nf).join(' · ') : '-'}</b></div>)}</> : null}
      <h4>Arrivals and in house</h4><Flat o={a} /><Flat o={h} />
      <h4>VIP</h4><Flat o={v} />
      <h4>Departures</h4><div className="st-row"><span>Expected</span><b>{grp(dp.expected)}</b></div><div className="st-row"><span>Checked out</span><b>{grp(dp.checkedOut)}</b></div>
      <h4>Queue</h4><Flat o={q} />
    </div> : null}
    <p className="st-m">Numbers only, kept on this device. Nothing is uploaded.</p>
  </section>;
}

export function OperaSettings() {
  const ref = React.useRef<HTMLAnchorElement>(null);
  const [msg, setMsg] = useState('');
  useEffect(() => { if (ref.current && BOOKMARKLET) ref.current.setAttribute('href', BOOKMARKLET); }, []);
  const copy = async () => {
    try { await navigator.clipboard.writeText(BOOKMARKLET); setMsg('Copied'); }
    catch (e) { const ta = document.createElement('textarea'); ta.value = BOOKMARKLET; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); setMsg('Copied'); } catch (x) { setMsg('Copy failed'); } ta.remove(); }
    setTimeout(() => setMsg(''), 2500);
  };
  return <section className="st-card"><h3>Send to Hub (OPERA button)</h3>
    <div className="st-btns"><button className="pri" onClick={copy}>{msg || 'Copy bookmarklet'}</button></div>
    <ol className="st-m op-steps">
      <li>On your PC in Microsoft Edge press Ctrl+Shift+O (Favorites), then Add favorite. Or press Ctrl+Shift+B to show the favorites bar, right-click it, and choose Add favorite.</li>
      <li>Name it "Send to Hub". Paste the copied code into the URL box. Save.</li>
      <li>In OPERA open the dashboard (or a reservation list) and scroll down once so every tile or row loads.</li>
      <li>Click the "Send to Hub" favorite. Allow pop-ups for OPERA the first time. The Hub opens with the data.</li>
    </ol>
    <p className="st-m">Chrome works the same way: Ctrl+Shift+O, Add new bookmark.</p>
    <p className="st-m">On a PC you can also drag this button to the bookmarks bar: <a ref={ref} className="op-bm" draggable onClick={(e) => e.preventDefault()}>Send to Hub</a></p>
    <p className="st-m">Only the OPERA page can send data here, and only numbers are kept on this device.</p>
  </section>;
}

const tsvEsc = (s: string) => String(s).replace(/[\t\r\n]+/g, ' ');
function TableView({ t, i }: { t: any; i: number }) {
  const [q, setQ] = useState(''); const [sc, setSc] = useState(-1); const [asc, setAsc] = useState(true); const [msg, setMsg] = useState('');
  const n = Math.max(t.headers.length, ...t.rows.map((r: string[]) => r.length), 0);
  const heads = Array.from({ length: n }, (_, k) => t.headers[k] || '');
  let rows: string[][] = t.rows.filter((r: string[]) => !q || r.join(' ').toLowerCase().includes(q.toLowerCase()));
  if (sc >= 0) rows = [...rows].sort((a, b) => { const x = a[sc] || '', y = b[sc] || ''; const nx = parseFloat(x.replace(/,/g, '')), ny = parseFloat(y.replace(/,/g, '')); const c = !isNaN(nx) && !isNaN(ny) ? nx - ny : x.localeCompare(y); return asc ? c : -c; });
  const copy = async () => {
    const tsv = [heads.map(tsvEsc).join('\t'), ...rows.map((r) => heads.map((_, k) => tsvEsc(r[k] || '')).join('\t'))].join('\n');
    try { await navigator.clipboard.writeText(tsv); setMsg('Copied'); } catch (e) { const ta = document.createElement('textarea'); ta.value = tsv; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); setMsg('Copied'); } catch (x) { setMsg('Copy failed'); } ta.remove(); }
    setTimeout(() => setMsg(''), 2000);
  };
  return <div className="op-tbl"><div className="op-h"><b>Table {i + 1}</b><span className="st-m">{rows.length} of {t.rows.length} rows</span></div>
    <div className="op-tools"><input placeholder="Search this table" value={q} onChange={(e) => setQ(e.target.value)} /><button onClick={copy}>{msg || 'Copy as TSV'}</button></div>
    <div className="op-scroll"><table><thead><tr>{heads.map((h, k) => <th key={k} onClick={() => { if (sc === k) setAsc(!asc); else { setSc(k); setAsc(true); } }}>{h || '#'}{sc === k ? (asc ? ' ▲' : ' ▼') : ''}</th>)}</tr></thead>
      <tbody>{rows.slice(0, 300).map((r, ri) => <tr key={ri}>{heads.map((_, k) => <td key={k}>{r[k] || ''}</td>)}</tr>)}</tbody></table></div>
    {rows.length > 300 ? <p className="st-m">Showing the first 300 rows. Use search, or Copy as TSV for all {rows.length}.</p> : null}</div>;
}
export function PageCard() {
  const [p, setP] = useState<any>(pagePending);
  useEffect(() => { const f = () => setP(pagePending ? { ...pagePending } : null); window.addEventListener('hub-page', f); return () => window.removeEventListener('hub-page', f); }, []);
  if (!p) return null;
  const close = () => { pagePending = null; setP(null); };
  return <section className="op-card op-page"><div className="op-h"><b>{p.title || 'Captured page'}</b><button className="op-x" onClick={close}>Close</button></div>
    {p.breadcrumb ? <p className="st-m">{p.breadcrumb}</p> : null}
    {p.warnings.map((w: string, i: number) => <p key={i} className="op-warn">{w}</p>)}
    {p.truncated ? <p className="op-warn">Not everything was captured. Scroll the OPERA page and send again.</p> : null}
    {p.tiles.length ? <div className="op-grid">{p.tiles.map((x: any, i: number) => <div key={i} className="op-t"><small>{x.label}</small><b>{x.value}</b></div>)}</div> : null}
    {p.fields.length ? <div className="op-flat">{p.fields.map((x: any, i: number) => <div key={i} className="st-row"><span>{x.label}</span><b>{x.value}</b></div>)}</div> : null}
    {p.tables.map((t: any, i: number) => <TableView key={i} t={t} i={i} />)}
    <p className="st-m">Kept in memory on this device only. It disappears when you close or reload.</p></section>;
}
