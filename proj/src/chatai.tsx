import React, { useState } from 'react';
import { lists, inhouseKeys } from './opera';

// Rule-based, on-device assistant. No network calls, no AI service. It reads the lists already
// loaded on this device and answers from them. Nothing typed or answered leaves the browser.
const num = (v: any) => (typeof v === 'number' && isFinite(v) ? v : NaN);
const rm = (v: any) => String(v || '').replace(/^0+(?=\d)/, '');
const rowsOf = (k: string) => (lists[k] && (k === 'arrivals' ? (lists[k].rows || []).concat(lists[k].ciRows || []) : lists[k].baseRows || lists[k].rows)) || [];
const lab = (r: any) => (r.room ? 'Room ' + rm(r.room) : 'No room') + (r.name ? ' ' + r.name : '') + (r.conf ? ' (conf ' + r.conf + ')' : '');
const list = (a: any[], n = 25) => a.slice(0, n).map(lab).join('\n') + (a.length > n ? '\n... and ' + (a.length - n) + ' more' : '');
const need = (r: any) => { const rate = parseFloat(String(r.rate || '').replace(/[^0-9.]/g, '')); const ng = parseInt(String(r.nights || ''), 10); return rate > 0 && ng > 0 ? (rate * 1.225 + 10) * ng : NaN; };

export function answer(q: string): string {
  const t = q.toLowerCase(); const A = lists.arrivals, H = lists.inhouse, D = lists.departures;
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
    out += 'Payment check (rate x 1.225 + 10 AED, per night, from rate and nights): ' + chk.length + ' rooms with a credit and a readable rate. Short ' + short.length + (short.length ? ':\n' + short.slice(0, 20).map((x) => lab(x.r) + ' paid ' + (-num(x.r.balanceNum)).toFixed(2) + ' of ' + x.n.toFixed(2) + ', short ' + (x.n + num(x.r.balanceNum)).toFixed(2)).join('\n') : '.');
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
