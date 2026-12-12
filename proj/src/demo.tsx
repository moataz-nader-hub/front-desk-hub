// @ts-nocheck
// Demo mode: fake numbers and rooms only. The real data on this device is set aside, the Hub is filled with sample data,
// nothing is saved to the cloud or sent anywhere while it is on, and "Exit demo" puts the real data back.
import React from 'react';
const FLAG = 'hub.demo', BAK = 'hub.demo.bak', SEED = 'hub.demo.seeded', SEEDV = 'hub.demo.seedv';
// Demo seed version: bump this whenever the demo dataset below changes. A profile whose
// stored demo data carries an older version gets it wiped and reseeded on the next load
// (see seedDemo) — otherwise seed fixes in new releases never reach already-seeded profiles.
export const DEMO_SEED_V = '3.2.0';
const KEEP = [BAK, FLAG, SEEDV, 'hub.guest', 'hub.look.v1', 'hub.ask.v1'];
export const isDemo = (): boolean => { try { return localStorage.getItem(FLAG) === '1'; } catch (e) { return false; } };
const mine = (k: string) => !k.startsWith('firebase') && (k.startsWith('hub.') || k.startsWith('shg.'));
// The demo values written directly to stores (the lists/dashboard go through the receive
// path in seedDemo instead). Called by enterDemo and by the seed-version reseed in seedDemo.
function seedDirect(day: string) {
  localStorage.setItem('hub.upsell.v1', JSON.stringify([
    { id: 'demo|1', day, room: '0301', item: 'Room upgrade', amt: 150, how: 'Fixed charge', note: '' },
    { id: 'demo|2', day, room: '0405', item: 'Late check-out', amt: 100, how: 'Fixed charge', note: '' }]));
  // Demo reference dataset (hand-checked, Phase 0/1 of the fix plan): the lists seeded in
  // seedDemo below are the dataset, and every aggregate here and in the dashboard payload
  // must match them — Arrivals list 8 rows = 2 arrived + 5 still to come + 1 cancelled
  // (headline total 7: arrived + still to come, cancelled counted separately);
  // Departures list 5 rows = 2 checked out + 2 pending + 1 extended (headline total 4:
  // checked out + pending ONLY, extended is a separate labelled category, never in the
  // total); In-house list 4 rows = 4 rooms, 6 adults + 2 children = 8 persons;
  // vacant 42 = 30 inspected + 4 clean (Available 34) + 2 pickup + 6 dirty (Not ready 8).
  localStorage.setItem('hub.shiftov.v1', JSON.stringify({ day, rev: 48250, persons: 8, occRooms: 4, vac: 34, vacIns: 30, vacCln: 4, vacPick: 2, vacDty: 6, qn: 1, qw: '0:05', at: Date.now() - 600000 }));
  // Batch 3 demo: 14 sample trend days (today refreshes from demo figures
  // when the Trends page opens) and a small roster around today.
  try {
    const off = (n: number) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
    const trends = [];
    for (let i = 13; i >= 1; i--) { const w = Math.sin(i * 1.7) * 0.5 + 0.5; trends.push({ day: off(-i), arrivals: 18 + Math.round(w * 14), departures: 16 + Math.round((1 - w) * 12), inhouseRooms: 190 + Math.round(w * 45), persons: 300 + Math.round(w * 80), revenue: 42000 + Math.round(w * 18000), upsells: 2 + Math.round(w * 5), upsellAmt: 250 + Math.round(w * 650), noShows: i % 5 === 0 ? 2 : i % 3 === 0 ? 1 : 0, topNat: ['India', 'Egypt', 'Philippines'][i % 3], sample: true }); }
    localStorage.setItem('hub.trends.v1', JSON.stringify({ days: trends }));
    const roster = [
      { name: 'You', date: day, shift: 'Morning', start: '07:00', end: '15:00' },
      { name: 'Sara Khalil', date: day, shift: 'Evening', start: '15:00', end: '23:00' },
      { name: 'Omar Farouk', date: day, shift: 'Night', start: '23:00', end: '07:00' },
      { name: 'You', date: off(1), shift: 'Evening', start: '15:00', end: '23:00' },
      { name: 'Sara Khalil', date: off(1), shift: 'Morning', start: '07:00', end: '15:00' },
      { name: 'You', date: off(2), shift: 'Night', start: '23:00', end: '07:00' },
      { name: 'You', date: off(3), shift: 'Off', start: '', end: '' }];
    localStorage.setItem('hub.roster.v1', JSON.stringify({ entries: roster }));
  } catch (e) { }
  // One demo wake-up call later today, so the Wake-up page is not empty in demo.
  try { const wt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(Date.now() + 2 * 3600000)); localStorage.setItem('hub.wakeup.v1', JSON.stringify({ day, calls: [{ id: 'demo1', room: '0301', time: wt, note: 'Demo wake-up call', called: false, nag: 0 }] })); } catch (e) { }
}
export function enterDemo() {
  try {
    if (isDemo()) return;
    const bak: any = {}; const rm: string[] = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (!mine(k) || KEEP.includes(k)) continue; bak[k] = localStorage.getItem(k); rm.push(k); }
    localStorage.setItem(BAK, JSON.stringify(bak));
    rm.forEach((k) => localStorage.removeItem(k));
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date());
    seedDirect(day);
    localStorage.setItem(FLAG, '1'); localStorage.removeItem(SEED); localStorage.removeItem(SEEDV);
  } catch (e) { }
  location.reload();
}
export function exitDemo() {
  try {
    let bak: any = {}; try { bak = JSON.parse(localStorage.getItem(BAK) || '{}') || {}; } catch (e) { }
    const rm: string[] = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (mine(k) && !['hub.guest', 'hub.look.v1', 'hub.ask.v1'].includes(k)) rm.push(k); }
    rm.forEach((k) => localStorage.removeItem(k));
    Object.keys(bak).forEach((k) => { try { localStorage.setItem(k, bak[k]); } catch (e) { } });
  } catch (e) { }
  location.reload();
}
// Seed through the same receive path the extension uses. Marked __demo so real payloads are ignored while demo is on.
export function seedDemo() {
  try {
    if (!isDemo()) return;
    if (localStorage.getItem(SEED)) {
      if (localStorage.getItem(SEEDV) === DEMO_SEED_V) return;
      // This profile's demo data was written by an older seed and persisted (lists,
      // day snapshots, wake-up calls): the SEED flag alone would keep the stale dataset
      // forever. Wipe the demo dataset — the same keys enterDemo sets aside, with the
      // real data untouched in the demo backup — rebuild the direct stores, stamp the
      // new seed version and reload so every in-memory store rehydrates from the fresh
      // dataset; the receive-path seeding below then runs on the next load.
      const rm: string[] = [];
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (mine(k) && !KEEP.includes(k)) rm.push(k); }
      rm.forEach((k) => localStorage.removeItem(k));
      seedDirect(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date()));
      localStorage.setItem(SEEDV, DEMO_SEED_V); localStorage.removeItem(SEED);
      location.reload();
      return;
    }
    localStorage.setItem(SEEDV, DEMO_SEED_V); localStorage.setItem(SEED, '1');
    const send = (payload: any) => window.postMessage({ source: 'opera-ext', payload: { ...payload, __demo: true } }, location.origin);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date());
    const at = (m: number) => new Date(Date.now() - m * 60000).toISOString();
    send({ type: 'opera-dashboard', v: 1, capturedAt: Date.now(), date: today, day: today,
      projections: { individuals: { rooms: 2, persons: 5, vip: 1 }, blocks: { rooms: 2, persons: 3, vip: 0 }, occupiedTonight: { rooms: 4, persons: 8, vip: 1 }, percentOccupied: 80, adr: 520, revpar: 416 },
      queue: { count: 1, avgWait: '00:05', avgWaitToCheckIn: '00:09' }, vacantByStatus: [30, 4, 2, 6],
      arrivals: { arrived: 2, expected: 5, total: 7 }, inHouse: { rooms: 4, adults: 6, children: 2 }, vip: { arrivals: 1, departures: 1, total: 3 },
      departures: { expected: { rooms: 2 }, checkedOut: { rooms: 2 } } });
    const fmtD = (d: Date) => { const p = (n: number) => String(n).padStart(2, '0'); return p(d.getDate()) + '-' + p(d.getMonth() + 1) + '-' + d.getFullYear(); };
    const dNow = new Date(), dM2 = new Date(Date.now() - 2 * 86400000), dP2 = new Date(Date.now() + 2 * 86400000);
    const row = (conf, room, extra) => ({ conf, name: 'Demo Guest ' + conf, room, arrival: fmtD(dNow), departure: fmtD(dP2), nights: 2, adults: 2, children: 0, rate: 'AED236.73', rateCode: 'CORPRO', source: 'Corporate Promotion', ...extra });
    send({ type: 'opera-reslist', v: 1, listType: 'arrivals', todayGuess: today, columns: [], rowsRead: 8, totalResults: 8, rows: [
      row('9001', '0301', { arrTime: '12:00', checkedIn: true, statusHint: 'Checked In', statusSource: 'status', roomStatus: 'INSPECTED' }),
      row('9002', '0405', { arrTime: '13:30', checkedIn: true, statusHint: 'Checked In', statusSource: 'status', roomStatus: 'INSPECTED' }),
      row('9003', '0512', { arrTime: '15:00', roomStatus: 'CLEAN' }),
      row('9004', '0618', { arrTime: '15:30', roomStatus: 'DIRTY', vip: 'VIP2' }),
      row('9005', '0722', { arrTime: '16:00', roomStatus: 'INSPECTED' }),
      row('9006', '', { arrTime: '18:00' }),
      row('9007', '0811', { arrTime: '19:00', cancelled: true, statusHint: 'Cancelled', statusSource: 'status' }),
      row('9008', '', { arrTime: '21:00', flags: { walkIn: true } })] });
    send({ type: 'opera-reslist', v: 1, listType: 'departures', todayGuess: today, columns: [], rowsRead: 5, totalResults: 5, rows: [
      row('9101', '0210', { departed: true, statusHint: 'Checked Out', arrival: fmtD(dM2), departure: fmtD(dNow) }), row('9102', '0214', { departed: true, statusHint: 'Checked Out', arrival: fmtD(dM2), departure: fmtD(dNow) }),
      row('9103', '0512', { name: 'Demo Guest 9003', arrival: fmtD(dM2), departure: fmtD(dNow) }), row('9104', '0415', { extended: true, statusHint: 'Extended', arrival: fmtD(dM2), departure: fmtD(dP2) }), row('9105', '0518', { arrival: fmtD(dM2), departure: fmtD(dNow) })] });
    send({ type: 'opera-reslist', v: 1, listType: 'inhouse', columns: [], rows: [
      row('9201', '0301', { adults: 2, children: 0, arrival: fmtD(dM2), nights: 4, nat: 'India', country: 'United Arab Emirates', roomType: 'Classic King' }), row('9202', '0405', { adults: 2, children: 0, arrival: fmtD(dM2), nights: 4, nat: 'Egypt', country: 'Egypt', roomType: 'Classic Twin' }), row('9203', '0620', { adults: 1, children: 1, arrival: fmtD(dM2), nights: 4, nat: 'Philippines', country: 'United Arab Emirates', roomType: 'Family Room' }), row('9204', '0725', { adults: 1, children: 1, arrival: fmtD(dM2), nights: 4, nat: 'United Kingdom', country: 'United Kingdom', roomType: 'Superior King' })] });
    // Hub 3.1.5 business-day fixture: the 9001 click carries the feed's
    // todayGuess of YESTERDAY — the shape of a check-in pressed after
    // midnight while OPERA's business date had not rolled yet. Its Guest
    // sheet row is stamped with yesterday's business date and sits on
    // yesterday's sheet; the 9002 click (no guess) stamps today via the
    // seeded lists/dashboard. The Guest sheet opens on today (9002) and
    // the day chips flip to yesterday (9001).
    const yday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date(Date.now() - 86400000));
    send({ type: 'opera-event', v: 1, event: 'check_in', confirmation: '9001', roomNumber: '0301', confirmed: true, purposeOfStay: 'Leisure', at: at(90), clickAt: at(90), via: 'click', todayGuess: yday });
    send({ type: 'opera-event', v: 1, event: 'check_in', confirmation: '9002', roomNumber: '0405', confirmed: true, purposeOfStay: 'Business', at: at(40), clickAt: at(40), via: 'click' });
    // Hub 3.1.2 precedence fixture: Demo Guest 9001's reservation capture
    // says Nationality India (no Origin captured), while the on-device
    // Guest Memory seeded just below remembers a stale Egyptian. The
    // sheet must show the CAPTURED nationality (India) with Origin
    // derived from it (India) — never the memory value — and the capture
    // re-teaches Guest Memory, so Settings shows India there too.
    send({ type: 'opera-page', v: 1, pageKind: 'reservation', reservation: { confirmation: '9001', guestName: 'Demo Guest 9001', room: '0301', status: 'Checked In', nationality: 'India', countryCode: 'IN', email: 'demo9001@example.com', arrival: fmtD(dNow), departure: fmtD(dP2), nights: '2' } });
    try { localStorage.setItem('hub.gmem.v1', JSON.stringify({ 'demo guest 9001': { name: 'Demo Guest 9001', nat: 'Egyptian', origin: '', email: '', purpose: '', seen: 1, last: Date.now() } })); } catch (e) { }
    send({ type: 'opera-shift', v: 1, event: 'start', at: at(120), shift: { state: 'active', startedAt: at(120) }, counts: { dashboard: { 'occ.rooms': 4, 'occ.persons': 8, 'inHouse.rooms': 4 } } });
  } catch (e) { }
}
export function DemoBanner() {
  if (!isDemo()) return null;
  return <div className="demo-bar" role="status"><b>DEMO MODE</b><span>Fake numbers and rooms. Nothing here is saved to the cloud or sent. Your real data is set aside.</span><button type="button" onClick={exitDemo}>Exit demo</button></div>;
}
export function DemoCard() {
  const on = isDemo();
  return <div className="hub-panel" id="g-demo"><h3>Try the Hub with demo data</h3>
    <p className="st-m">Fills the Hub with fake numbers and fake rooms so you can try every screen. Your real data is set aside and comes back when you exit. Nothing is saved to the cloud or sent while demo is on.</p>
    <div className="st-btns"><button type="button" onClick={on ? exitDemo : enterDemo}>{on ? 'Exit demo and restore my data' : 'Start demo'}</button></div></div>;
}
