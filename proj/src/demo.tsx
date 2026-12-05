// @ts-nocheck
// Demo mode: fake numbers and rooms only. The real data on this device is set aside, the Hub is filled with sample data,
// nothing is saved to the cloud or sent anywhere while it is on, and "Exit demo" puts the real data back.
import React from 'react';
const FLAG = 'hub.demo', BAK = 'hub.demo.bak', SEED = 'hub.demo.seeded';
const KEEP = [BAK, FLAG, 'hub.guest', 'hub.look.v1', 'hub.ask.v1'];
export const isDemo = (): boolean => { try { return localStorage.getItem(FLAG) === '1'; } catch (e) { return false; } };
const mine = (k: string) => !k.startsWith('firebase') && (k.startsWith('hub.') || k.startsWith('shg.'));
export function enterDemo() {
  try {
    if (isDemo()) return;
    const bak: any = {}; const rm: string[] = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (!mine(k) || KEEP.includes(k)) continue; bak[k] = localStorage.getItem(k); rm.push(k); }
    localStorage.setItem(BAK, JSON.stringify(bak));
    rm.forEach((k) => localStorage.removeItem(k));
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date());
    localStorage.setItem('hub.upsell.v1', JSON.stringify([
      { id: 'demo|1', day, room: '0301', item: 'Room upgrade', amt: 150, how: 'Fixed charge', note: '' },
      { id: 'demo|2', day, room: '0405', item: 'Late check-out', amt: 100, how: 'Fixed charge', note: '' }]));
    localStorage.setItem('hub.shiftov.v1', JSON.stringify({ day, rev: 48250, persons: 350, occRooms: 210, vac: 42, qn: 1, qw: '0:05', at: Date.now() - 600000 }));
    localStorage.setItem(FLAG, '1'); localStorage.removeItem(SEED);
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
    if (!isDemo() || localStorage.getItem(SEED)) return; localStorage.setItem(SEED, '1');
    const send = (payload: any) => window.postMessage({ source: 'opera-ext', payload: { ...payload, __demo: true } }, location.origin);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date());
    const at = (m: number) => new Date(Date.now() - m * 60000).toISOString();
    send({ type: 'opera-dashboard', v: 1, capturedAt: Date.now(), date: today, day: today,
      projections: { individuals: { rooms: 150, persons: 240, vip: 2 }, blocks: { rooms: 60, persons: 110, vip: 1 }, occupiedTonight: { rooms: 210, persons: 350, vip: 3 }, percentOccupied: 80, adr: 520, revpar: 416 },
      queue: { count: 1, avgWait: '00:05', avgWaitToCheckIn: '00:09' }, vacantByStatus: [30, 4, 2, 6],
      arrivals: { arrived: 12, expected: 8, total: 20 }, inHouse: { rooms: 210, adults: 330, children: 20 }, vip: { arrivals: 1, departures: 1, total: 3 },
      departures: { expected: { rooms: 7 }, checkedOut: { rooms: 11 } } });
    const row = (conf, room, extra) => ({ conf, name: 'Demo Guest ' + conf, room, ...extra });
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
      row('9101', '0210', { departed: true, statusHint: 'Checked Out' }), row('9102', '0214', { departed: true, statusHint: 'Checked Out' }),
      row('9103', '0320', {}), row('9104', '0415', { extended: true, statusHint: 'Extended' }), row('9105', '0518', {})] });
    send({ type: 'opera-reslist', v: 1, listType: 'inhouse', columns: [], rows: [
      row('9201', '0301', {}), row('9202', '0405', {}), row('9203', '0620', {}), row('9204', '0725', {})] });
    send({ type: 'opera-event', v: 1, event: 'check_in', confirmation: '9001', roomNumber: '0301', confirmed: true, purposeOfStay: 'Leisure', at: at(90), clickAt: at(90) });
    send({ type: 'opera-event', v: 1, event: 'check_in', confirmation: '9002', roomNumber: '0405', confirmed: true, purposeOfStay: 'Business', at: at(40), clickAt: at(40) });
    send({ type: 'opera-shift', v: 1, event: 'start', at: at(120), shift: { state: 'active', startedAt: at(120) }, counts: { dashboard: { 'occ.rooms': 210, 'occ.persons': 350, 'inHouse.rooms': 210 } } });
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
