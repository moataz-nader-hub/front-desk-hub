// @ts-nocheck
import { lists } from './opera';
import { hotelFee } from './hotelfee';
import { recordReport } from './reports';
// Billing screen read by the extension (opera-billing). On this device only (localStorage, 3 days).
// Kept: room, confirmation, totals, counts. NOT kept: posting descriptions, references, names, emails.
const BK = 'hub.billing.v1'; const BDAYS = 3;
export const billStore: any = { rows: {} };
const rn = (v: any) => String(v || '').replace(/^0+(?=\d)/, '');
const n = (v: any) => (typeof v === 'number' && isFinite(v) ? v : null);
function persist() { try { const k = Object.keys(billStore.rows); if (k.length) localStorage.setItem(BK, JSON.stringify({ rows: billStore.rows })); else localStorage.removeItem(BK); } catch (e) {} }
export function clearBilling() { billStore.rows = {}; try { localStorage.removeItem(BK); } catch (e) {} }
(function load() { try { const o = JSON.parse(localStorage.getItem(BK) || 'null'); if (!o) return; const now = Date.now(); const r: any = {}; Object.keys(o.rows || {}).forEach((k) => { if (now - (o.rows[k].got || 0) < BDAYS * 86400000) r[k] = o.rows[k]; }); billStore.rows = r; } catch (e) {} })();
export function acceptBilling(p: any): boolean {
  if (!p || p.type !== 'opera-billing') return false;
  const room = rn(String(p.roomNumber || '').slice(0, 8)); const conf = String(p.confirmation || '').replace(/\D/g, '').slice(0, 20);
  if (!room && !conf) return false;
  if (/^9\d{3}$/.test(room)) return false;
  const read = n(p.postingsRead), tot = n(p.postingsTotal);
  billStore.rows[conf || 'r' + room] = { room, conf, status: String(p.status || '').slice(0, 24), balance: n(p.balanceNum), paid: n(p.paymentsTotal), charges: n(p.chargesTotal), payCount: n(p.paymentCount) || 0, last: p.lastPayment && typeof p.lastPayment === 'object' ? { date: String(p.lastPayment.date || '').slice(0, 12), amount: n(p.lastPayment.amount) } : null, read, tot, partial: tot != null && read != null && read < tot, windows: Array.isArray(p.windows) ? p.windows.length : 0, got: Date.now() };
  persist(); recordReport({ type: 'billing', label: Object.keys(billStore.rows).length + ' billing screens read' }); window.dispatchEvent(new Event('hub-page')); return true;
}
export const billFor = (room: any, conf?: any) => { const c = String(conf || '').replace(/\D/g, ''); const r = rn(room); return (c && billStore.rows[c]) || Object.values(billStore.rows).find((x: any) => r && x.room === r) || null; };
const money = (v: any) => { const x = parseFloat(String(v == null ? '' : v).replace(/[^0-9.]/g, '')); return isNaN(x) ? NaN : x; };
// Rule (Moataz): required = (rate x 1.225 + hotel fee per night) x nights. Pointer, not a verdict.
export function billLine(room: any, conf?: any): string {
  const b: any = billFor(room, conf); if (!b) return '';
  const rows = ['inhouse', 'arrivals'].flatMap((k) => { const L = lists[k]; return L ? (L.baseRows || L.rows || []).concat(L.ciRows || []) : []; });
  const r: any = rows.find((x: any) => (b.conf && String(x.conf || '').replace(/\D/g, '') === b.conf) || (rn(x.room) === b.room && b.room));
  const rate = r ? money(r.rateAmt || r.rate) : NaN; const ng = r ? parseInt(String(r.nights || ''), 10) : NaN;
  const req = rate > 0 && ng > 0 ? (rate * 1.225 + hotelFee()) * ng : NaN;
  let t = b.paid == null ? 'Billing read: no payments figure' : 'Payments posted ' + b.paid.toFixed(2) + (isNaN(req) ? ', required unknown (rate or nights not read)' : ' of required ' + req.toFixed(2));
  if (b.balance != null) t += ', balance ' + b.balance.toFixed(2);
  if (b.partial) t += '. Not all postings read (' + b.read + ' of ' + b.tot + '): the real figure may be higher';
  return t + '. A pointer, not a verdict.';
}
export const billForSync = () => Object.values(billStore.rows);
export function mergeBill(rows: any[]): number { let c = 0; const now = Date.now(); (rows || []).slice(0, 400).forEach((r: any) => { if (!r || typeof r !== 'object' || now - (r.got || 0) > BDAYS * 86400000) return; const k = String(r.conf || '').replace(/\D/g, '').slice(0, 20) || 'r' + String(r.room || '').slice(0, 8); const o = billStore.rows[k]; if (o && (o.got || 0) >= (r.got || 0)) return; const num = (v: any) => (typeof v === 'number' && isFinite(v) ? v : null); billStore.rows[k] = { room: String(r.room || '').slice(0, 8), conf: String(r.conf || '').replace(/\D/g, '').slice(0, 20), status: String(r.status || '').slice(0, 24), balance: num(r.balance), paid: num(r.paid), charges: num(r.charges), payCount: num(r.payCount) || 0, last: r.last && typeof r.last === 'object' ? { date: String(r.last.date || '').slice(0, 12), amount: num(r.last.amount) } : null, read: num(r.read), tot: num(r.tot), partial: r.partial === true, windows: num(r.windows) || 0, got: r.got || now }; c++; }); if (c) { persist(); window.dispatchEvent(new Event('hub-page')); } return c; }
