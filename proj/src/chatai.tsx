import { hotelFee, ruleText } from './hotelfee';
import React, { useState } from 'react';
import { lists, inhouseKeys } from './opera';
import { noteStore } from './roomnotes';
import { store as creditStore, creditFlags } from './credit';
import { billLine } from './billing';
import { evStore } from './cievents';
import { reportStatus } from './reports';
import { rulesFor, ruleForRow, teach } from './teach';

// Rule-based, on-device assistant. No network calls, no AI service. It reads the lists already
// loaded on this device and answers from them. Nothing typed or answered leaves the browser.
const num = (v: any) => (typeof v === 'number' && isFinite(v) ? v : NaN);
const rm = (v: any) => String(v || '').replace(/^0+(?=\d)/, '');
const rowsOf = (k: string) => (lists[k] && (k === 'arrivals' ? (lists[k].rows || []).concat(lists[k].ciRows || []) : lists[k].baseRows || lists[k].rows)) || [];
const lab = (r: any) => (r.room ? 'Room ' + rm(r.room) : 'No room') + (r.name ? ' ' + r.name : '') + (r.conf ? ' (conf ' + r.conf + ')' : '');
const list = (a: any[], n = 25) => a.slice(0, n).map(lab).join('\n') + (a.length > n ? '\n... and ' + (a.length - n) + ' more' : '');
const need = (r: any) => { const rate = parseFloat(String(r.rate || '').replace(/[^0-9.]/g, '')); const ng = parseInt(String(r.nights || ''), 10); return rate > 0 && ng > 0 ? (rate * 1.225 + hotelFee()) * ng : NaN; };

const tagRooms = (re: RegExp) => Object.keys(noteStore.rooms).filter((r) => noteStore.rooms[r][0] && (noteStore.rooms[r][0].tags.some((x: string) => re.test(x)) || re.test(noteStore.rooms[r][0].text)));
function dataAnswer(t: string): string {
  if (/what.?s missing|what is missing|missing report|which reports|reports? (loaded|missing)|not loaded/.test(t)) { const r = reportStatus(); return 'Loaded today: ' + (r.loaded.join('; ') || 'none') + '.\nMissing: ' + (r.missing.join('; ') || 'nothing') + '.' + (r.unknown.length ? '\nNot recognised: ' + r.unknown.join(', ') + '.' : ''); }
  const tg: [RegExp, RegExp, string][] = [[/luggage|baggage/, /luggage/i, 'luggage'], [/dnd|do not disturb/, /dnd/i, 'DND'], [/package|parcel/, /package/i, 'package'], [/no guest|empty room/, /no guest/i, 'no guest'], [/clean (tom|tmrw)|clean tomorrow/, /clean tomorrow/i, 'clean tomorrow']];
  for (const [q, re, name] of tg) if (q.test(t) && /room|which|who|chat|note|list|have|has/.test(t)) { if (!Object.keys(noteStore.rooms).length) return 'No chat notes loaded. Drop or paste the exported chat text first.'; const rs = tagRooms(re); return rs.length ? 'Rooms with ' + name + ' in the latest chat note (' + rs.length + '):\n' + rs.map((r) => 'Room ' + r + ': ' + noteStore.rooms[r][0].text).join('\n') : 'No room has ' + name + ' as its latest chat note.'; }
  if (/chat note|room note/.test(t)) { const ks = Object.keys(noteStore.rooms); return ks.length ? 'Chat notes for ' + ks.length + ' rooms:\n' + ks.slice(0, 25).map((r) => 'Room ' + r + ': ' + noteStore.rooms[r][0].text).join('\n') : 'No chat notes loaded.'; }
  if (/credit report|credit limit report|no.?post|exceed/.test(t)) { if (!creditStore.rows.length) return 'The Credit Limit report is not loaded (or older than 3 days).'; const f = creditStore.rows.map((r: any) => ({ r, f: creditFlags(r) })).filter((x: any) => x.f.some((y: any) => y.k !== 'split')); return 'Credit Limit report: ' + creditStore.rows.length + ' rooms, flagged ' + f.length + '.\n' + f.slice(0, 25).map((x: any) => 'Room ' + x.r.room + ': ' + x.f.filter((y: any) => y.k !== 'split').map((y: any) => y.t).join('; ')).join('\n') + '\nA pointer, not a verdict.'; }
  if (/checked in today|check.?ins? today|clicked|who checked in|check.?in events?/.test(t)) { const ev: any[] = Object.values(evStore.rows); if (!ev.length) return 'No check-in events captured by the extension yet.'; return 'Check-in events ' + ev.length + ' (confirmed ' + ev.filter((e) => e.confirmed).length + '):\n' + ev.slice(0, 25).map((e) => 'Room ' + (e.room || '?') + (e.confirmed ? ' checked in' : ' clicked, verify') + ', purpose: ' + (e.purpose || 'not read')).join('\n'); }
  if (/(who|which|rooms?).{0,30}(not|hasn.?t|haven.?t|didn.?t|no).{0,12}(paid|pay)|unpaid|not paid|hasn.?t paid/.test(t)) {
    const src = lists.inhouse ? 'inhouse' : lists.arrivals ? 'arrivals' : ''; if (!src) return 'No In house or Arrivals list is loaded, so I cannot tell who has not paid.';
    const rs = rowsOf(src); const out: string[] = []; let unk = 0;
    rs.forEach((r: any) => { const bl = billLine(r.room, r.conf); const b = num(r.balanceNum); const rule = ruleForRow(r); if (isNaN(b) && !bl) { unk++; return; } const n = need(r); const unpaid = bl ? /Payments posted 0\.00/.test(bl) || (!isNaN(b) && b >= 0) : b >= 0; const short = !unpaid && !isNaN(n) && !isNaN(b) && b < 0 && -b + 0.5 < n; if (unpaid || short) out.push('Room ' + rm(r.room) + ': ' + (unpaid ? 'no payment posted' : 'short, paid ' + (-b).toFixed(2) + ' of ' + n.toFixed(2)) + (bl && /Not all postings/.test(bl) ? ' (billing only partly read)' : '') + (rule ? ' | your rule: ' + rule.text : '')); });
    return 'From ' + src + ' (' + rs.length + ' rows): ' + out.length + ' to check, ' + unk + ' not read (unknown, not unpaid).\n' + out.slice(0, 30).join('\n') + '\nA pointer, not a verdict: company accounts, vouchers and points can look unpaid.'; }
  return '';
}
export function answer(q: string): string {
  const base = answerBase(q); const rs = rulesFor(q);
  return base + (rs.length ? '\n\nYour taught rules that match:\n' + rs.map((r: any) => '- ' + r.text).join('\n') : '');
}
function answerBase(q: string): string {
  const t = q.toLowerCase(); { const d = dataAnswer(t); if (d) return d; } const A = lists.arrivals, H = lists.inhouse, D = lists.departures;
  if (!A && !H && !D) return 'No reports are loaded on this device yet. Open Arrivals, In house or Departures in OPERA with the extension on, then ask again.';
  const g = (k: string) => (lists[k] ? lists[k].rawTotal || rowsOf(k).length : 0);
  if (/draft|reply|write|message|email|sorry|apolog/.test(t)) return draftReply(t);
  const ro = t.match(/\b(?:room\s*)?(\d{3,4})\b/);
  if (ro && !/conf/.test(t)) { const k = rm(ro[1]); const hit: string[] = []; ['arrivals', 'inhouse', 'departures'].forEach((l) => rowsOf(l).filter((r: any) => rm(r.room) === k).forEach((r: any) => hit.push(l + ': ' + lab(r) + (r.balance ? ', balance ' + r.balance : '') + (r.roomType ? ', ' + r.roomType : '') + (r.etd ? ', ETD ' + r.etd : '') + (r.company ? ', ' + r.company : '')))); return hit.length ? hit.join('\n') : 'Room ' + k + ' is not in the loaded lists.'; }
  if (/still arriv|not arrived|pending|yet to|haven.?t (checked|arrived)/.test(t)) { if (!A) return 'Arrivals is not loaded.'; return 'Still arriving ' + (A.rows || []).length + (A.sig && A.sig.unknown ? ' (' + A.sig.unknown + ' with no check-in signal, load In house to be sure)' : '') + '.\n' + list(A.rows || []); }
  if (/checked.?in|in house|inhouse|in-house/.test(t) && /arriv|today|how many|count|already/.test(t) || /checked.?in already/.test(t)) { if (!A) return 'Arrivals is not loaded, so I cannot tell which arrivals checked in.'; const c = A.ciRows || []; return 'Checked in already ' + c.length + ' of ' + (c.length + (A.rows || []).length) + ' arrivals' + (H ? '' : ' (In house is not loaded, so this uses extension status and marks only)') + '.\n' + list(c); }
  if (/balance|owe|unpaid|due|payment|paid/.test(t)) {
    const src = H ? 'inhouse' : A ? 'arrivals' : 'departures'; const rs = rowsOf(src);
    const pos = rs.filter((r: any) => num(r.balanceNum) > 0); const neg = rs.filter((r: any) => num(r.balanceNum) < 0);
    let out = 'From ' + src + ' (' + rs.length + ' rows): balance due ' + pos.length + ', credit ' + neg.length + ', zero ' + (rs.length - pos.length - neg.length) + '.\n';
    const chk = rs.map((r: any) => ({ r, n: need(r) })).filter((x) => !isNaN(x.n) && num(x.r.balanceNum) < 0);
    const short = chk.filter((x) => -num(x.r.balanceNum) + 0.5 < x.n);
    out += 'Payment check ' + ruleText() + ', from rate and nights: ' + chk.length + ' rooms with a credit and a readable rate. Short ' + short.length + (short.length ? ':\n' + short.slice(0, 20).map((x) => lab(x.r) + ' paid ' + (-num(x.r.balanceNum)).toFixed(2) + ' of ' + x.n.toFixed(2) + ', short ' + (x.n + num(x.r.balanceNum)).toFixed(2)).join('\n') : '.');
    return out + '\nThe check cannot tell company accounts or points redemptions apart. Treat it as a pointer, not a verdict.';
  }
  if (/over.?limit|credit limit/.test(t)) { const o = ['inhouse', 'arrivals'].flatMap((k) => rowsOf(k)).filter((r: any) => r.overLimit === true); return o.length ? 'Over limit ' + o.length + ':\n' + list(o) : 'No over-limit rows in the loaded lists.'; }
  if (/depart|check.?out/.test(t)) { if (!D) return 'Departures is not loaded.'; return 'Departures ' + g('departures') + '.\n' + list(rowsOf('departures')); }
  if (/in.?house/.test(t)) { if (!H) return 'In house is not loaded.'; return 'In house ' + g('inhouse') + '.\n' + list(rowsOf('inhouse')); }
  if (/arriv/.test(t)) return 'Arrivals ' + g('arrivals') + (A && A.sig ? ': still arriving ' + A.sig.still + ', checked in already ' + A.sig.ci : '') + '.';
  if (/company|corporate/.test(t)) { const c = rowsOf('arrivals').concat(rowsOf('inhouse')).filter((r: any) => r.company); return c.length ? 'Rows with a company ' + c.length + ':\n' + list(c) : 'No company rows in the loaded lists.'; }
  if (/summary|overview|status|what.?s up|today/.test(t)) return 'Arrivals ' + g('arrivals') + (A && A.sig ? ' (still ' + A.sig.still + ', checked in ' + A.sig.ci + ')' : '') + ', In house ' + g('inhouse') + ', Departures ' + g('departures') + '.';
  return 'I can answer from the loaded lists: "who is still arriving", "how many checked in", "room 214", "who has a balance", "payment check", "departures", "over limit", "company bookings", "summary". For a guest reply, say "draft a reply about late check-out" (or early check-in, noise, towels, wifi, breakfast, delayed arrival, apology).';
}

const DRAFTS: [RegExp, string][] = [
  [/late check.?out|checkout late|late departure/, 'Dear Guest, thank you for asking. A late check-out depends on availability on the day. I will check and confirm with you at the front desk by morning. Kind regards, Front Desk'],
  [/early check.?in|early arriv/, 'Dear Guest, thank you for your message. Standard check-in is from 3 PM. We will do our best to have your room ready earlier and will let you know as soon as it is. Kind regards, Front Desk'],
  [/noise|loud|quiet/, 'Dear Guest, we are sorry about the noise. I am sending someone to check now, and I can offer you a quieter room if you prefer. Kind regards, Front Desk'],
  [/towel|amenit|housekeeping|clean/, 'Dear Guest, thank you for letting us know. Housekeeping will bring this to your room within the next 15 minutes. Kind regards, Front Desk'],
  [/wifi|wi-fi|internet/, 'Dear Guest, the Wi-Fi details are on your key card holder. If it still does not connect, please call the front desk and we will help right away. Kind regards, Front Desk'],
  [/breakfast/, 'Dear Guest, breakfast is served daily in the restaurant. Please check your reservation for the opening hours or ask the front desk. Kind regards, Front Desk'],
  [/delay|late arriv|arriving late|flight/, 'Dear Guest, thank you for telling us. Your room will be held for you and the front desk is open 24 hours, so you can check in whenever you arrive. Kind regards, Front Desk'],
  [/sorry|apolog|complain|problem|issue/, 'Dear Guest, we are sorry for the trouble. Thank you for telling us. I am looking into it now and will update you shortly. Kind regards, Front Desk'],
];
function draftReply(t: string) { const d = DRAFTS.find(([r]) => r.test(t)); return d ? 'Draft (edit before sending, no names added):\n\n' + d[1] : 'I have drafts for: late check-out, early check-in, noise, towels or housekeeping, Wi-Fi, breakfast, delayed arrival, apology. Which one?'; }

export function AiChat() {
  const [msgs, setMsgs] = useState<{ who: string; text: string }[]>([{ who: 'bot', text: 'Ask me about the reports loaded on this device, or ask for a short guest reply. I work offline with simple rules. I am not a language model.' }]);
  const [q, setQ] = useState('');
  const ask = (s: string) => { const v = s.trim(); if (!v) return; setMsgs((m) => m.concat([{ who: 'me', text: v }, { who: 'bot', text: answer(v) }])); setQ(''); };
  const chips = ['Summary', 'Who is still arriving', 'How many checked in', 'Who has a balance', 'Payment check', 'Draft a reply about late check-out'];
  return <div className="ai-chat">
    <div className="ai-log" role="log">{msgs.map((m, i) => <div key={i} className={'ai-m ' + m.who}>{m.text}</div>)}</div>
    <div className="ai-chips">{chips.map((c) => <button key={c} type="button" className="op-x" onClick={() => ask(c)}>{c}</button>)}</div>
    <form className="ai-in" onSubmit={(e) => { e.preventDefault(); ask(q); }}><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about arrivals, rooms, balances..." aria-label="Ask" /><button type="submit">Send</button></form>
    <p className="st-m">Answers come from lists on this device only. Nothing is sent anywhere. Chat history is not saved and disappears when you leave this page.</p>
  </div>;
}
