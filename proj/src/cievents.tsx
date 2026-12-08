// @ts-nocheck
import React, { useEffect, useState } from 'react';
import { lists, guestMem, askPost, persistNames, bizDateNow } from './opera';
// Check-in events captured by the extension (click on Check in in OPERA). On this device only (localStorage, 3 days, cleared by "Clear saved names").
// Key = confirmation + date. confirmed:true replaces confirmed:false, never the other way round.
const EK = 'hub.cievents.v1'; const EDAYS = 3;
export const evStore: any = { rows: {} };
const SECRET = /(card|cvv|cvc|expir|password|passcode|\bpin\b|\bpan\b|auth(orization)? code)/i;
const s = (v: any, n: number) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim().slice(0, n));
const rn = (v: any) => String(v || '').replace(/^0+(?=\d)/, '');
function persist() { try { const k = Object.keys(evStore.rows); if (k.length) localStorage.setItem(EK, JSON.stringify({ saved: Date.now(), rows: evStore.rows })); else localStorage.removeItem(EK); } catch (e) {} }
export function clearCiEvents() { evStore.rows = {}; try { localStorage.removeItem(EK); } catch (e) {} }
(function load() { try { const o = JSON.parse(localStorage.getItem(EK) || 'null'); if (!o) return; const now = Date.now(); const r: any = {}; Object.keys(o.rows || {}).forEach((k) => { if (now - (o.rows[k].got || 0) < EDAYS * 86400000) r[k] = o.rows[k]; }); evStore.rows = r; } catch (e) {} })();
const dg = (v: any) => String(v || '').replace(/\D/g, '');
// Momo's rule (2026-12-06): any room he checks in appears in the guest sheet.
// A confirmed check-in upserts the sheet's guest entry; list rows and captured
// reservations fill the rest of the columns in sheetRows().
export function sheetUpsert(conf: any, room: any, purpose: any) {
  try { const cf = dg(conf); if (!cf) return; const g: any = guestMem.get(cf) || { confirmation: cf };
    if (room && !g.room) g.room = rn(room); if (purpose && !g.purposeOfStay) g.purposeOfStay = s(purpose, 40);
    ['arrivals', 'inhouse'].forEach((k) => { const L: any = lists[k]; if (!L) return; const row = ((L.baseRows || L.rows || []) as any[]).concat(L.ciRows || []).find((x: any) => dg(x.conf) === cf); if (!row) return;
      if (!g.guestName && row.name) g.guestName = s(row.name, 80); if (!g.nights && row.nights) g.nights = String(row.nights); if (!g.nationality && (row.nat || row.country)) g.nationality = s(row.nat || row.country, 60); if (!g.email && row.email) g.email = s(row.email, 120); if (!g.purposeOfStay && row.purposeOfStay) g.purposeOfStay = s(row.purposeOfStay, 40); });
    guestMem.set(cf, g); persistNames(); } catch (e) {}
}
export function acceptCheckin(p: any): boolean {
  if (!p || p.type !== 'opera-event' || p.event !== 'check_in') return false;
  const at = s(p.at, 30) || new Date().toISOString(); const conf = s(p.confirmation, 20).replace(/\D/g, ''); const confirmed = p.confirmed === true;
  // v5.8 bare clicks carry neither confirmation nor room (the walk-in
  // create-and-check-in screens). Key each one by its own click time so two
  // bare clicks on one day never merge into a single event.
  const roomN0 = rn(s(p.roomNumber, 8));
  const key = conf ? conf + '|' + at.slice(0, 10) : roomN0 ? 'room' + roomN0 + '|' + at.slice(0, 10) : 'bare|' + (s(p.clickAt, 30) || at);
  if (/^9\d{3}$/.test(rn(s(p.roomNumber, 8)))) return true;
  const via = s(p.via, 10) === 'click' ? 'click' : s(p.via, 10) === 'watch' ? 'watch' : '';
  const old = evStore.rows[key];
  if (old && old.confirmed && !confirmed) {
    // A plain re-report never downgrades a confirmed event - but his own
    // click on an already-confirmed guest still marks the check-in as his.
    if (via === 'click' && old.via !== 'click') { old.via = 'click'; if (!old.clickAt) old.clickAt = s(p.clickAt, 30) || at; sheetUpsert(conf, p.roomNumber, p.purposeOfStay); persist(); window.dispatchEvent(new Event('hub-page')); }
    return true;
  }
  const res = p.reservation && typeof p.reservation === 'object' ? p.reservation : {}; const det: any[] = [];
  Object.keys(res).slice(0, 40).forEach((k) => { const v = res[k]; if (v == null || typeof v === 'object' || SECRET.test(k)) return; const t = s(v, 80); if (t) det.push([s(k, 30), t]); });
  // OPERA business-date stamp (Hub 3.1.5): set once, when the event is
  // first stored, from the business date in force at the click moment
  // (bizDateNow: the feed's todayGuess, then the dashboard's business
  // date, then the Dubai day of the click). It is never recomputed on
  // later reports, so the row cannot drift when the night audit rolls
  // the business day. Events stored before the stamp existed keep no
  // stamp; the sheet falls back to the click's Dubai day for those.
  const biz = (old && old.biz) || (!old ? bizDateNow(p.todayGuess, Date.parse(String(p.clickAt || at)) || Date.now()) : '');
  evStore.rows[key] = { key, confirmed: confirmed || !!(old && old.confirmed), conf: conf || (old ? old.conf : ''), room: rn(s(p.roomNumber, 8)) || (old ? old.room : ''), bare: !conf && !roomN0 ? true : !!(old && old.bare), at, clickAt: s(p.clickAt, 30) || (old ? old.clickAt : ''), via: via === 'click' || (old && old.via === 'click') ? 'click' : via || (old ? old.via : ''), biz, purpose: s(p.purposeOfStay, 40) || (old ? old.purpose : null), purposeSource: s(p.purposeSource, 30), status: s(p.statusText, 40), det: det.length ? det : (old ? old.det : []), got: Date.now() };
  if (confirmed || (old && old.confirmed)) sheetUpsert(conf, p.roomNumber, p.purposeOfStay);
  persist(); window.dispatchEvent(new Event('hub-page')); return true;
}
// Hub-side confirmation (2.6.8): a captured reservation whose own status is
// checked-in confirms any stored click for the same confirmation - even when
// the bookmarklet's pending-click state was lost to a page reload between
// his click and the confirmation read. Also heals the event's room/purpose.
export function confirmCiByConf(confIn: any, roomIn?: any, purposeIn?: any): boolean {
  const cf = s(confIn, 20).replace(/\D/g, ''); if (!cf) return false;
  let changed = false; let hasClick = false;
  Object.values(evStore.rows).forEach((e: any) => { if (!e || String(e.conf || '').replace(/\D/g, '') !== cf) return; if (e.via === 'click') hasClick = true; if (!e.confirmed) { e.confirmed = true; changed = true; } const rm = rn(s(roomIn, 8)); if (rm && !e.room) { e.room = rm; changed = true; } if (purposeIn && !e.purpose) { e.purpose = s(purposeIn, 40); changed = true; } });
  // Bare-click adoption (2.6.12): a walk-in click the feed could not read
  // (no confirmation on the create/check-in screens) waits in the store with
  // no conf. When a checked-in reservation is captured and no click event
  // carries its confirmation, the OLDEST bare click from the last hour is
  // that check-in: give it the confirmation and room and confirm it, so the
  // guest lands in his sheet like any other click of his.
  if (!hasClick) {
    const now = Date.now();
    const cand = Object.values(evStore.rows).filter((e: any) => e && e.bare && !e.conf && e.via === 'click').map((e: any) => ({ e, t: Date.parse(e.clickAt || e.at || '') })).filter((x: any) => !isNaN(x.t) && now - x.t >= 0 && now - x.t < 60 * 60000).sort((a: any, b: any) => a.t - b.t)[0];
    if (cand) {
      const b: any = cand.e; delete evStore.rows[b.key];
      const nk = cf + '|' + String(b.at || '').slice(0, 10); const ex: any = evStore.rows[nk];
      evStore.rows[nk] = { ...(ex || {}), ...b, key: nk, conf: cf, room: rn(s(roomIn, 8)) || b.room || (ex ? ex.room : ''), purpose: b.purpose || (purposeIn ? s(purposeIn, 40) : (ex ? ex.purpose : null)), biz: b.biz || (ex ? ex.biz : '') || '', confirmed: true, bare: false };
      changed = true;
    }
  }
  if (changed) { sheetUpsert(cf, roomIn, purposeIn); persist(); window.dispatchEvent(new Event('hub-page')); }
  return changed;
}
const purposeFallback = (e: any) => { try { const g: any = e.conf && guestMem.get(e.conf); if (g && g.purposeOfStay) return g.purposeOfStay + ' (from list)'; const rows = ['inhouse', 'arrivals'].flatMap((k) => { const L = lists[k]; return L ? (L.baseRows || L.rows || []).concat(L.ciRows || []) : []; }); const r: any = rows.find((x: any) => (e.conf && String(x.conf || '').replace(/\D/g, '') === e.conf) || (e.room && rn(x.room) === e.room)); return r && r.purposeOfStay ? r.purposeOfStay + ' (from list)' : ''; } catch (x) { return ''; } };
const hm = (iso: string) => { const d = new Date(iso); return isNaN(+d) ? '' : d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); };
export function CheckedInToday() {
  const [, bump] = useState(0); const [open, setOpen] = useState(false);
  useEffect(() => { const f = () => bump((n) => n + 1); window.addEventListener('hub-page', f); return () => window.removeEventListener('hub-page', f); }, []);
  const day = new Date().toISOString().slice(0, 10); const ev: any[] = Object.values(evStore.rows).filter((r: any) => r.at.slice(0, 10) === day || Date.now() - r.got < 20 * 3600000).sort((a: any, b: any) => (b.at > a.at ? 1 : -1));
  const A = lists.arrivals; const fb: any[] = ((A && A.ciRows) || []).filter((x: any) => !ev.some((e) => (e.conf && String(x.conf || '').replace(/\D/g, '') === e.conf) || (e.room && rn(x.room) === e.room)));
  if (!ev.length && !fb.length) return null;
  const ok = ev.filter((e) => e.confirmed).length;
  // A click captured on the OPERA search page may carry no room (the page has
  // no overview to read). Resolve it by confirmation from the lists or the
  // on-device guest memory before declaring 'No room read'.
  const roomOfEv = (e: any) => { if (/^\d{3,4}$/.test(String(e.room || ''))) return String(e.room); const cf = String(e.conf || '').replace(/\D/g, ''); if (!cf) return ''; const g: any = guestMem.get(cf); if (g && /^\d{3,4}$/.test(String(g.room || ''))) return String(g.room); for (const lt of ['inhouse', 'arrivals', 'departures', 'search']) { const L: any = lists[lt]; const rows = L ? [...(L.baseRows || []), ...(L.rows || []), ...(L.ciRows || [])] : []; const r = rows.find((x: any) => String(x.conf || '').replace(/\D/g, '') === cf && /^\d{3,4}$/.test(String(x.room || ''))); if (r) return String(r.room); } return ''; };
  return <div className="hub-warn" role="region" aria-label="Checked in today">
    <div className="hub-warn-h"><b>{ev.length ? 'Your check-ins today' : 'In house arrivals today (anyone)'}</b><span>{ev.length || fb.length}</span></div>
    <p className="st-m">{ev.length ? ok + ' confirmed on screen' + (ev.length - ok ? '; ' + (ev.length - ok) + ' clicked but not confirmed — please verify. ' : '. ') : ''}{fb.length ? 'In house arrivals today, checked in by anyone (not only you): ' + fb.length + '. ' : ''}Names and details stay on this device for 3 days.</p>
    {ev.map((e) => <div className={'hub-warn-r ' + (e.confirmed ? 'w-full' : 'w-short')} key={e.key}><div>
      <b>{roomOfEv(e) ? 'Room ' + rn(roomOfEv(e)) : 'No room read'} · {e.confirmed ? 'checked in' : 'clicked, not confirmed — verify'}</b>
      <small>{[e.conf && 'conf ' + e.conf, hm(e.clickAt || e.at), 'purpose: ' + (e.purpose || purposeFallback(e) || 'not read')].filter(Boolean).join(' · ')}</small>
      {open && e.det.length ? <small>{e.det.map((d) => d[0] + ': ' + d[1]).join(' · ')}</small> : null}</div></div>)}
    {fb.slice(0, open ? 100 : 5).map((x: any, i: number) => <div className="hub-warn-r w-company" key={'f' + i}><div><b>{x.room ? 'Room ' + rn(x.room) : 'No room'} · in house, any staff</b><small>{[x.name, x.conf && 'conf ' + x.conf, 'from In House list, not necessarily yours'].filter(Boolean).join(' · ')}</small></div></div>)}
    {ev.length ? <div className="st-btns"><button type="button" className="d-ko" onClick={async () => { const rs = [...new Set(ev.map((e: any) => roomOfEv(e)).filter((r: any) => /^\d{3,4}$/.test(String(r)) && !/^9\d{3}$/.test(String(r).padStart(4, '0'))))].map((r: any) => String(r).padStart(4, '0')).sort(); if (!rs.length) { try { alert('No room numbers were read for these clicks yet. Open one of the reservations in OPERA so the feed can read its room, then try again.'); } catch (e) { } return; } const m = await askPost('My check-ins today, rooms only (' + rs.length + '): ' + rs.join(' ')); try { alert(m || 'Sent.'); } catch (e) { } }}>Send my check-in rooms to the assistant</button></div> : null}
    {ev.some((e) => e.det.length) || fb.length > 5 ? <button type="button" className="op-x" onClick={() => setOpen(!open)}>{open ? 'Show less' : 'Show details'}</button> : null}
  </div>;
}
// Device sync: room facts only. det (reservation details) never leaves the device.
export const ciForSync = () => Object.values(evStore.rows).map((r: any) => ({ key: 'r' + r.room + '|' + String(r.at || '').slice(0, 10), confirmed: r.confirmed, conf: r.conf, room: r.room, at: r.at, clickAt: r.clickAt, via: r.via || '', biz: r.biz || '', purpose: r.purpose, purposeSource: r.purposeSource, status: r.status, got: r.got }));
export function mergeCi(rows: any[]): number { let c = 0; const now = Date.now(); (rows || []).slice(0, 300).forEach((r: any) => { if (!r || typeof r.key !== 'string' || now - (r.got || 0) > EDAYS * 86400000) return; const rr = s(r.room, 8), dy = s(r.at, 30).slice(0, 10); const o = evStore.rows[r.key] || (rr ? Object.values(evStore.rows).find((x: any) => x.room === rr && String(x.at).slice(0, 10) === dy) : null) as any; if (o) { if (!o.confirmed && r.confirmed) { o.confirmed = true; c++; } if (r.via === 'click' && o.via !== 'click') { o.via = 'click'; if (!o.clickAt) o.clickAt = s(r.clickAt, 30); c++; } return; } evStore.rows[r.key] = { key: s(r.key, 60), confirmed: r.confirmed === true, conf: s(r.conf, 20), room: s(r.room, 8), at: s(r.at, 30), clickAt: s(r.clickAt, 30), via: s(r.via, 10) === 'click' ? 'click' : s(r.via, 10) === 'watch' ? 'watch' : '', biz: /^\d{4}-\d{2}-\d{2}$/.test(s(r.biz, 12)) ? s(r.biz, 12) : '', purpose: r.purpose ? s(r.purpose, 40) : null, purposeSource: s(r.purposeSource, 30), status: s(r.status, 40), det: [], got: r.got || now }; if (r.confirmed === true) sheetUpsert(r.conf, r.room, r.purpose); c++; }); if (c) { persist(); window.dispatchEvent(new Event('hub-page')); } return c; }
