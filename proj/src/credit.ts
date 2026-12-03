// @ts-nocheck
// OPERA "Credit Limit" report (gi_authlimit). Parsed on this device only.
// Kept on this device (localStorage, 3 days): room, pay method, balance, variance, flags, rate code and amount, dates.
// NEVER kept: guest names, card digits (not even the last 4), approval codes. A pointer, not a verdict.
const CKEY = 'hub.credit.v1'; const CDAYS = 3;
const DT = '(\\d\\d)-(\\d\\d)-(\\d\\d)';
export const isCreditText = (t) => /Credit Limit/i.test(t.slice(0, 1500)) && /Approval\s+Amt/i.test(t.slice(0, 3000)) && /Pay\s*Mth/i.test(t.slice(0, 3000));
const num = (s) => parseFloat(String(s).replace(/,/g, ''));
const AMT = /(-\s*)?(\d[\d,]*\.\d\d)/g;
const ROW = new RegExp('^\\s*(\\d{3,4})\\s+(.+?)\\s+' + DT + '\\s+' + DT + '(.*)$');
export function parseCredit(text) {
  const rows = []; let cur = null;
  for (const raw of text.split('\n')) {
    const m = raw.match(ROW);
    if (m) {
      const tail = m[9]; const fl = tail.match(/\s([YN])\s+([YN])\s*$/);
      const amts = []; let t; AMT.lastIndex = 0; const body = fl ? tail.slice(0, fl.index) : tail;
      while ((t = AMT.exec(body))) amts.push((t[1] ? -1 : 1) * num(t[2]));
      const n = amts.length;
      cur = { room: String(+m[1]), name: m[2].trim(), arr: `${m[3]}-${m[4]}-${m[5]}`, dep: `${m[6]}-${m[7]}-${m[8]}`,
        limit: n >= 3 ? amts[n - 3] : null, balance: n >= 2 ? amts[n - 2] : n === 1 ? amts[0] : NaN, variance: n >= 2 ? amts[n - 1] : NaN,
        exceeded: fl ? fl[1] === 'Y' : false, noPost: fl ? fl[2] === 'Y' : false, code: '', rate: NaN, pay: '', card: false, windows: 1, unread: !fl || n < 2 };
      rows.push(cur); continue;
    }
    if (!cur) continue;
    if (/Page\s+\d+\s+of\s+\d+/i.test(raw) || /^\s*Filter\s/.test(raw)) { cur = null; continue; }
    const w = raw.match(/Window\s+(\d)/);
    if (w) {
      if (+w[1] > cur.windows) cur.windows = +w[1];
      if (w[1] === '1') {
        const a = raw.match(/^\s*([A-Z0-9]{2,12})\s+(\d[\d,]*\.\d\d)\s+Window/); if (a) { cur.code = a[1]; cur.rate = num(a[2]); }
        const p = raw.match(/Window\s+1\s+([A-Z]{2,3})\b(?!\s*:)/); if (p) cur.pay = p[1];
        if (/X{2,}\s*\d{4}/.test(raw)) cur.card = true;
      }
    } else if (!cur.code) { const a = raw.match(/^\s*([A-Z0-9]{2,12})\s+(\d[\d,]*\.\d\d)\s*$/); if (a) { cur.code = a[1]; cur.rate = num(a[2]); } }
  }
  const printedPages = (text.match(/Page\s+\d+\s+of\s+(\d+)/) || [])[1];
  const repDate = (text.slice(0, 600).match(/\b\d\d-\d\d-\d\d\b/) || [''])[0];
  return { rows, repDate, pages: printedPages ? +printedPages : 0 };
}
// Flags for one row. Variance is what OPERA prints: positive = room under its limit/paid ahead, negative = over.
export function creditFlags(r) {
  const f = [];
  if (r.exceeded) f.push({ k: 'over', t: 'Over its credit limit' + (isNaN(r.balance) ? '' : ', balance ' + r.balance.toFixed(2)) });
  if (r.noPost) f.push({ k: 'nopost', t: 'No Post is on: charges will not post to the room' });
  if (!r.pay && !r.card && !isNaN(r.balance) && r.balance > 0) f.push({ k: 'nopay', t: 'No payment method on the report, balance ' + r.balance.toFixed(2) });
  else if (/^(CA|CASH)$/i.test(r.pay) && !isNaN(r.balance) && r.balance > 0) f.push({ k: 'cash', t: 'Cash room with balance ' + r.balance.toFixed(2) + ' not yet paid' });
  if (r.pay && !/^(CA|CASH)$/i.test(r.pay) && !r.card) f.push({ k: 'nocard', t: 'Pay method ' + r.pay + ' but no card shown on the report' });
  if (r.windows > 1) f.push({ k: 'split', t: 'Split bill: ' + r.windows + ' windows' });
  return f;
}
export const store: any = { rows: [] };
const strip = (r) => ({ room: r.room, arr: r.arr, dep: r.dep, limit: r.limit, balance: r.balance, variance: r.variance, exceeded: r.exceeded, noPost: r.noPost, code: r.code, rate: r.rate, pay: r.pay, card: r.card, windows: r.windows });
const clean = (v) => (typeof v === 'number' && isNaN(v) ? null : v);
export function saveCredit(res) {
  store.rows = res.rows.map(strip); store.repDate = res.repDate; store.at = Date.now();
  try { localStorage.setItem(CKEY, JSON.stringify({ saved: store.at, repDate: res.repDate, rows: store.rows.map((r) => ({ ...r, balance: clean(r.balance), variance: clean(r.variance), rate: clean(r.rate) })) })); } catch (e) {}
  window.dispatchEvent(new Event('hub-page'));
}
export function clearCredit() { store.rows = []; store.repDate = ''; try { localStorage.removeItem(CKEY); } catch (e) {} }
(function load() { try { const o = JSON.parse(localStorage.getItem(CKEY) || 'null'); if (!o) return; if (Date.now() - o.saved > CDAYS * 86400000) { localStorage.removeItem(CKEY); return; } store.rows = (o.rows || []).map((r) => ({ ...r, balance: r.balance == null ? NaN : r.balance, variance: r.variance == null ? NaN : r.variance, rate: r.rate == null ? NaN : r.rate })); store.repDate = o.repDate; store.at = o.saved; } catch (e) {} })();
export const creditFor = (room) => store.rows.filter((r) => r.room === String(room || '').replace(/^0+(?=\d)/, ''));
export const creditForSync = () => ({ at: store.at || 0, repDate: store.repDate || '', rows: store.rows.map(strip) });
export function mergeCredit(rem: any): number { if (!rem || !Array.isArray(rem.rows) || !rem.rows.length || (rem.at || 0) <= (store.at || 0)) return 0; const rows = rem.rows.slice(0, 600).map((r: any) => strip({ ...r, room: String(r.room || '').slice(0, 8) })); saveCredit({ rows, repDate: String(rem.repDate || '').slice(0, 20) }); store.at = rem.at; try { const o = JSON.parse(localStorage.getItem(CKEY) || '{}'); o.saved = rem.at; localStorage.setItem(CKEY, JSON.stringify(o)); } catch (e) {} return rows.length; }
