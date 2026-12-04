import React, { useEffect, useState } from 'react';

// Discreet looks. Own generic styling and own icons. The Hub keeps working in every look; only colours,
// the header text, the page title and the tab icon change. Panic toggles to the chosen cover look.
export type Look = 'normal' | 'modern' | 'chat' | 'notes' | 'sheet';
const KEY = 'hub.look.v1';
const META: Record<Look, { title: string; head: string; color: string; icon: string }> = {
  normal: { title: 'Front Desk Hub', head: '', color: '#0b0f17', icon: '' },
  modern: { title: 'Front Desk Hub', head: '', color: '#14243A', icon: '' },
  chat: { title: 'Messages', head: 'Messages', color: '#2f7d6d', icon: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><circle cx='32' cy='32' r='30' fill='#2f7d6d'/><path d='M18 22h28a4 4 0 0 1 4 4v12a4 4 0 0 1-4 4H33l-8 7v-7h-7a4 4 0 0 1-4-4V26a4 4 0 0 1 4-4z' fill='#fff'/></svg>" },
  notes: { title: 'Notes', head: 'Notes', color: '#f5e6a8', icon: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><rect x='10' y='6' width='44' height='52' rx='5' fill='#f5e6a8'/><path d='M18 20h28M18 30h28M18 40h20' stroke='#9a8440' stroke-width='3' stroke-linecap='round'/></svg>" },
  sheet: { title: 'Sheet1', head: 'Sheet1', color: '#f3f3f3', icon: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><rect x='8' y='8' width='48' height='48' fill='#fff' stroke='#8a8a8a' stroke-width='3'/><path d='M8 24h48M8 40h48M24 8v48M40 8v48' stroke='#8a8a8a' stroke-width='2'/></svg>" },
};
type St = { look: Look; panic: Look; covered: boolean };
const MIG = 'hub.look.mig1';
const load = (): St => { try { const o = JSON.parse(localStorage.getItem(KEY) || '{}'); const ok = (v: any, d: Look) => (['normal', 'modern', 'chat', 'notes', 'sheet'].includes(v) ? v : d); let look = ok(o.look, 'modern');
  // One-time migration: the modern hotel look is the default now; anyone still
  // on the old Classic look from before moves over once, and can switch back in Settings.
  if (look === 'normal' && !localStorage.getItem(MIG)) { look = 'modern'; try { localStorage.setItem(MIG, '1'); localStorage.setItem(KEY, JSON.stringify({ ...o, look: 'modern' })); } catch (e) {} }
  return { look, panic: ok(o.panic === 'normal' ? 'notes' : o.panic, 'notes'), covered: o.covered === true }; } catch (e) { return { look: 'modern', panic: 'notes', covered: false }; } };
let st: St = load();
const subs = new Set<() => void>();
export const effective = (): Look => (st.covered ? st.panic : st.look);
function apply() {
  if (typeof document === 'undefined') return; const l = effective(), m = META[l];
  document.body.dataset.look = l; if (st.covered) document.body.dataset.covered = '1'; else delete document.body.dataset.covered;
  document.title = m.title; document.documentElement.style.setProperty('--look-head', JSON.stringify(m.head));
  let ic = document.querySelector('link[rel="icon"]') as HTMLLinkElement | null; if (!ic) { ic = document.createElement('link'); ic.rel = 'icon'; document.head.appendChild(ic); }
  if (!(ic as any).dataset.orig) (ic as any).dataset.orig = ic.getAttribute('href') || 'icon-192.png';
  ic.setAttribute('href', m.icon ? 'data:image/svg+xml,' + encodeURIComponent(m.icon) : (ic as any).dataset.orig);
  const tc = document.querySelector('meta[name="theme-color"]'); if (tc) tc.setAttribute('content', m.color);
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} apply(); subs.forEach((f) => f()); }
export const setLook = (l: Look) => { st = { ...st, look: l, covered: false }; save(); };
export const setPanicLook = (l: Look) => { st = { ...st, panic: l === 'normal' ? 'notes' : l }; save(); };
export const togglePanic = () => { st = { ...st, covered: !st.covered }; save(); };
export const getLook = () => st;
// Close now: hide everything at once, optionally wipe saved data, try to close the window, else go to a blank page.
const XKEY = 'hub.exit.clear.v1';
export const getExitClear = () => { try { return localStorage.getItem(XKEY) === '1'; } catch (e) { return false; } };
export const setExitClear = (v: boolean) => { try { if (v) localStorage.setItem(XKEY, '1'); else localStorage.removeItem(XKEY); } catch (e) {} };
let leaving = false;
export function closeNow() {
  if (leaving) return; leaving = true;
  try { document.documentElement.style.background = '#fff'; document.body.style.display = 'none'; document.title = ' '; } catch (e) {}
  try { if (getExitClear()) (window as any).__hubClear && (window as any).__hubClear(); } catch (e) {}
  try { window.close(); } catch (e) {}
  setTimeout(() => { try { window.location.replace('about:blank'); } catch (e) { window.location.href = 'about:blank'; } }, 60);
}
if (typeof window !== 'undefined') {
  try { const q = new URLSearchParams(window.location.search).get('look'); if (q && ['normal', 'modern', 'chat', 'notes', 'sheet'].includes(q)) { st = { ...st, look: q as Look, covered: false }; try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} const u = new URL(window.location.href); u.searchParams.delete('look'); window.history.replaceState(null, '', u.pathname + (u.search || '') + u.hash); } } catch (e) {}
  const boot = () => apply(); if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  let lastEsc = 0;
  window.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'X' || e.key === 'x')) { e.preventDefault(); togglePanic(); return; } if (e.shiftKey && (e.ctrlKey || e.altKey || e.metaKey) && (e.key === 'Q' || e.key === 'q')) { e.preventDefault(); closeNow(); return; } if (e.key === 'Escape') { const n = Date.now(); if (n - lastEsc < 500) { lastEsc = 0; togglePanic(); } else lastEsc = n; } });
}
const useLook = () => { const [, b] = useState(0); useEffect(() => { const f = () => b((n) => n + 1); subs.add(f); return () => { subs.delete(f); }; }, []); return st; };
// Invisible corner: tap it three times quickly to cover or uncover.
export function LookHotspot() {
  const [t] = useState<{ n: number; at: number }>({ n: 0, at: 0 });
  return <div className="look-hot" aria-hidden="true" onClick={() => { const n = Date.now(); t.n = n - t.at < 700 ? t.n + 1 : 1; t.at = n; if (t.n >= 3) { t.n = 0; togglePanic(); } }} />;
}
export function ExitHotspot() {
  const [t] = useState<{ n: number; at: number }>({ n: 0, at: 0 });
  return <div className="exit-hot" aria-hidden="true" onClick={() => { const n = Date.now(); t.n = n - t.at < 700 ? t.n + 1 : 1; t.at = n; if (t.n >= 3) { t.n = 0; closeNow(); } }} />;
}
export function LookSettings() {
  const [xc, setXc] = useState(getExitClear());
  const s = useLook(); const opts: [Look, string, string][] = [['normal', 'Classic dark', 'The earlier navy and gold look'], ['modern', 'Modern Hotel Dashboard', 'Navy and blue on a light page, side menu on wide screens (default)'], ['chat', 'Chat', 'Light green messages look'], ['notes', 'Notes', 'Plain paper notes look'], ['sheet', 'Sheet', 'Grey spreadsheet look']];
  return <div className="look-set">
    <h3>Look</h3>
    <p className="st-m">Changes colours, the header text, the page title and the tab icon. All features work in every look.</p>
    <div className="look-opts">{opts.map(([k, n, d]) => <button key={k} type="button" className={'look-opt' + (s.look === k ? ' on' : '')} aria-pressed={s.look === k} onClick={() => setLook(k)}><b>{n}</b><small>{d}</small></button>)}</div>
    <label htmlFor="look-panic">Panic look</label>
    <select id="look-panic" value={s.panic} onChange={(e) => setPanicLook(e.target.value as Look)}><option value="chat">Chat</option><option value="notes">Notes</option><option value="sheet">Sheet</option></select>
    <p className="st-m">Panic: press Ctrl+Shift+X (or Esc twice), or tap the top-right corner of the screen 3 times. Do the same again to switch back. The AI button is hidden while covered.</p>
    <button type="button" className="look-cover" onClick={() => togglePanic()}>{s.covered ? 'Uncover now' : 'Cover now'}</button>
    <h3>Close now</h3>
    <p className="st-m">Hides the Hub at once, tries to close the window and, if the browser refuses, opens a blank page. Press Ctrl+Shift+Q (or Alt+Shift+Q), or tap the top-left corner of the screen 3 times.</p>
    <label className="st-chk"><input type="checkbox" checked={xc} onChange={(e) => { setXc(e.target.checked); setExitClear(e.target.checked); }} /> Also clear saved data on close (names, notes, check-in events, credit report on this device)</label>
    <button type="button" className="look-cover" onClick={() => closeNow()}>Close now</button>
  </div>;
}
