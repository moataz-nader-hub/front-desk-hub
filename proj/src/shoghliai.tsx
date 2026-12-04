import { hotelFee, getHotel } from './hotelfee';
import React, { useRef, useState } from 'react';
import { lists, openAsk } from './opera';
import { answer } from './chatai';
import { teach, addRule, removeRule, clearRules } from './teach';
import { noteStore } from './roomnotes';
import { store as creditStore, creditFlags } from './credit';
import { billStore } from './billing';
import { evStore } from './cievents';
import { reportStatus } from './reports';

// Shoghli AI. Sends a room-level summary plus the (scrubbed) question to Google Gemini with the
// user's own free key, which is typed in and never saved. Every write action needs one tap.
// Without a key, or when Gemini fails, the offline rule-based assistant answers.
const GM = 'gemini-3.5-flash-lite';
export const gkey = { v: '' };
const rm = (v: any) => String(v || '').replace(/^0+(?=\d)/, '');
const nameTokens = () => { const s = new Set<string>(); ['arrivals', 'inhouse', 'departures'].forEach((k) => { const L = lists[k]; if (!L) return; (L.baseRows || L.rows || []).concat(L.ciRows || []).forEach((r: any) => String(r.name || r.nameRaw || '').toLowerCase().split(/[^a-z\u0600-\u06ff]+/).filter((w) => w.length >= 2).forEach((w) => s.add(w))); }); return s; };
export function scrub(t: string): string {
  let o = String(t || '').replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]').replace(/\+?\d[\d\s().-]{7,}\d/g, '[number]').replace(/\b\d{5,}\b/g, '[number]');
  const nt = nameTokens(); if (nt.size) o = o.replace(/[A-Za-z\u0600-\u06ff]{2,}/g, (w) => (nt.has(w.toLowerCase()) && (w.length >= 3 || /^[A-Z]/.test(w)) ? '[name]' : w));
  return o.slice(0, 600);
}
const pick = (r: any, ci?: boolean) => { const o: any = {}; if (r.room) o.room = rm(r.room); if (r.roomType) o.type = String(r.roomType).slice(0, 12); if (typeof r.balanceNum === 'number') o.balance = r.balanceNum; if (typeof r.creditLimitNum === 'number') o.limit = r.creditLimitNum; if (r.overLimit === true) o.overLimit = true; if (r.rate) o.rate = String(r.rate).slice(0, 12); if (r.nights) o.nights = String(r.nights).slice(0, 4); if (r.etd) o.etd = String(r.etd).slice(0, 8); if (r.eta) o.eta = String(r.eta).slice(0, 8); if (ci !== undefined) o.checkedIn = ci; return o; };
export function roomContext(): any {
  const c: any = {}; const A = lists.arrivals, H = lists.inhouse, D = lists.departures;
  if (A) { c.arrivalsTotal = (A.rows || []).length + (A.ciRows || []).length; c.stillArriving = (A.rows || []).length; c.checkedInAlready = (A.ciRows || []).length; c.arrivals = (A.rows || []).map((r: any) => pick(r, false)).concat((A.ciRows || []).map((r: any) => pick(r, true))).slice(0, 150); }
  if (H) { c.inHouseTotal = H.rawTotal || (H.baseRows || []).length; c.inHouse = (H.baseRows || H.rows || []).map((r: any) => pick(r)).slice(0, 150); }
  if (D) { c.departuresTotal = D.rawTotal || (D.baseRows || []).length; c.departures = (D.baseRows || D.rows || []).map((r: any) => pick(r)).slice(0, 150); }
  const ks = Object.keys(noteStore.rooms); if (ks.length) c.chatNotes = ks.slice(0, 120).map((r) => ({ room: r, tags: noteStore.rooms[r][0].tags, note: scrub(noteStore.rooms[r][0].text).slice(0, 80) }));
  if (creditStore.rows.length) c.creditReport = creditStore.rows.map((r: any) => ({ r, f: creditFlags(r) })).filter((x: any) => x.f.length).slice(0, 120).map((x: any) => ({ room: x.r.room, flags: x.f.map((y: any) => y.k), pay: x.r.pay, balance: x.r.balance }));
  const bs: any[] = Object.values(billStore.rows); if (bs.length) c.billing = bs.slice(0, 120).map((b: any) => ({ room: b.room, paymentsPosted: b.paid, balance: b.balance, partialRead: b.partial }));
  const ev: any[] = Object.values(evStore.rows); if (ev.length) c.checkInEvents = ev.slice(0, 120).map((e: any) => ({ room: e.room, confirmed: e.confirmed, purpose: e.purpose }));
  const rs = reportStatus(); c.reports = { loaded: rs.loaded, missing: rs.missing };
  return c;
}
export function buildPrompt(q: string, cfg: any, S: any): string {
  return 'You are Shoghli AI, an assistant for a hotel night front-desk agent. Answer briefly in plain English. Use only the data below. If something is not in the data, say so. Never ask for or invent guest names, emails or phone numbers; rooms are the only identifier. The payment rule is: required = (rate x 1.225 + ' + hotelFee() + ' AED) x nights (' + getHotel() + '); a negative balance at or above required means paid enough. '
  + 'Reply with ONLY a JSON object: {"reply": string, "actions": []}. Allowed actions (max 3, only when the user clearly asks to do something): '
  + '{"type":"handover_note","kind":one of ' + JSON.stringify(cfg.kinds) + ',"text":string}, {"type":"upsell","kind":one of ' + JSON.stringify(cfg.upsell) + ',"room":string,"amount":number}, {"type":"counter","key":"checkin"|"checkout"|"upsell","delta":1 or -1}, {"type":"checklist","item":one of ' + JSON.stringify(cfg.tasks) + ',"done":boolean}, {"type":"notebook_note","room":string,"text":string}, {"type":"job","company":string,"role":string,"note":string}, {"type":"open","tab":one of ' + JSON.stringify(cfg.tabs) + '}.\n'
  + (teach.rules.length ? 'Rules taught by the user (apply them, they override your guesses): ' + JSON.stringify(teach.rules.slice(0, 25).map((r: any) => scrub(r.text))) + '\n' : '')
  + 'Shift counters now: ' + JSON.stringify(S.counts) + '\nRoom data (no names): ' + JSON.stringify(roomContext()) + '\nQuestion: ' + q;
}
const gtext = (j: any) => { const out: string[] = []; const w = (o: any) => { if (!o) return; if (Array.isArray(o)) { o.forEach(w); return; } if (typeof o === 'object') { if (typeof o.text === 'string') out.push(o.text); Object.keys(o).forEach((k) => { if (k !== 'text' && typeof o[k] === 'object') w(o[k]); }); } }; if (j && typeof j.output_text === 'string') return j.output_text; ['outputs', 'steps', 'candidates', 'output'].forEach((k) => { if (j && j[k]) w(j[k]); }); return out.length ? out[out.length - 1] : ''; };
const post = (u: string, key: string, body: string) => fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body }).then((r) => r.text().then((t) => ({ st: r.status, t }))).catch(() => ({ st: 0, t: '' }));
// Free-tier Gemini may be reviewed by people and must not get confidential data. Real data on this
// device (lists, notes, credit, billing, check-in events, taught rules) blocks every remote send.
export function realDataLoaded(): boolean {
  try {
    if (Object.keys(lists).some((k) => { const L = lists[k]; return L && ((L.rows || []).length || (L.baseRows || []).length || (L.ciRows || []).length); })) return true;
    return Object.keys(noteStore.rooms).length > 0 || creditStore.rows.length > 0 || Object.keys(billStore.rows).length > 0 || Object.keys(evStore.rows).length > 0 || teach.rules.length > 0;
  } catch (e) { return true; }
}
const BLOCK = 'Gemini is blocked while real data is on this device (Google free-tier terms allow human review and say not to send confidential data). Answered offline here, nothing was sent.';
export async function callGemini(key: string, prompt: string): Promise<{ text?: string; err?: string }> {
  if (realDataLoaded()) return { err: 'blocked' };
  const f1 = await post('https://generativelanguage.googleapis.com/v1beta/interactions', key, JSON.stringify({ model: GM, input: prompt }));
  let j: any = null; try { j = JSON.parse(f1.t); } catch (e) {}
  const x = f1.st === 200 && j ? String(gtext(j)).trim() : ''; if (x) return { text: x };
  let st = f1.st;
  if (st === 200 || st === 404 || (st === 400 && !/API key/i.test(f1.t || ''))) { const f2 = await post('https://generativelanguage.googleapis.com/v1beta/models/' + GM + ':generateContent', key, JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })); let j2: any = null; try { j2 = JSON.parse(f2.t); } catch (e) {} const y = f2.st === 200 && j2 ? String(gtext(j2)).trim() : ''; if (y) return { text: y }; st = f2.st; }
  return { err: st === 0 ? 'No internet or the connection dropped' : st === 400 || st === 403 ? 'The key was not accepted (' + st + ')' : st === 429 ? 'Free limit reached, try later' : 'Gemini error ' + st };
}
export function parseReply(t: string): { reply: string; actions: any[] } {
  let s = t.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim(); const a = s.indexOf('{'), b = s.lastIndexOf('}');
  try { const j = JSON.parse(a >= 0 && b > a ? s.slice(a, b + 1) : s); return { reply: String(j.reply || '').slice(0, 2000), actions: Array.isArray(j.actions) ? j.actions.slice(0, 3) : [] }; } catch (e) { return { reply: t.slice(0, 2000), actions: [] }; }
}
// Validate an action from the model; returns {label, run} or null. Nothing runs without a tap.
export function checkAction(a: any, cfg: any, api: any): { label: string; run: () => void } | null {
  if (!a || typeof a !== 'object') return null; const str = (v: any, n: number) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
  const clean = (v: any, n: number) => scrub(str(v, n));
  if (a.type === 'handover_note') { const k = cfg.kinds.includes(a.kind) ? a.kind : cfg.kinds[0]; const t = clean(a.text, 300); if (!t) return null; return { label: 'Add handover note (' + k + '): ' + t, run: () => api.note(k, t) }; }
  if (a.type === 'upsell') { const i = cfg.upsell.indexOf(a.kind); const n = Number(a.amount); if (i < 0 || !(n >= 0) || !isFinite(n)) return null; const r = str(a.room, 8).replace(/\D/g, ''); return { label: 'Log upsell: ' + cfg.upsell[i] + ', room ' + (r || '-') + ', AED ' + n, run: () => api.upsell(i, r, n) }; }
  if (a.type === 'counter') { if (!['checkin', 'checkout', 'upsell'].includes(a.key)) return null; const d = a.delta === -1 ? -1 : 1; return { label: (d > 0 ? 'Add 1 to ' : 'Subtract 1 from ') + a.key + ' counter', run: () => api.counter(a.key, d) }; }
  if (a.type === 'checklist') { const i = cfg.tasks.indexOf(a.item); if (i < 0) return null; const dn = a.done !== false; return { label: (dn ? 'Tick: ' : 'Untick: ') + cfg.tasks[i], run: () => api.check(i, dn) }; }
  if (a.type === 'notebook_note') { const t = clean(a.text, 400); if (!t) return null; const r = str(a.room, 8).replace(/\D/g, ''); return { label: 'Save notebook note (room ' + (r || '-') + '): ' + t, run: () => api.book(r, t) }; }
  if (a.type === 'job') { const c = str(a.company, 60); if (!c) return null; const r = str(a.role, 60), n = str(a.note, 120); return { label: 'Add job application: ' + c + (r ? ', ' + r : ''), run: () => api.job(c, r, n) }; }
  if (a.type === 'open') { const i = cfg.tabs.indexOf(a.tab); if (i < 0) return null; return { label: 'Open ' + cfg.tabs[i], run: () => api.open(i) }; }
  return null;
}

export function ShoghliAI({ S, cfg, api }: { S: any; cfg: any; api: any }) {
  const [open, setOpen] = useState(false); const [key, setKey] = useState(gkey.v); const [q, setQ] = useState(''); const [busy, setBusy] = useState(false);
  const GREET = 'Hi, I am Shoghli AI. Ask about reports, arrivals, departures, shift tasks and upselling.';
  const [msgs, setMsgs] = useState<any[]>([{ who: 'bot', text: GREET }]);
  const idn = useRef(0);
  const prompt = q.trim() ? buildPrompt(scrub(q), cfg, S) : '';
  const push = (m: any) => setMsgs((o) => o.concat([{ ...m, id: ++idn.current }]));
  const [, bumpT] = useState(0); const lastQ = useRef('');
  React.useEffect(() => { const f = () => bumpT((n) => n + 1); window.addEventListener('hub-teach', f); return () => window.removeEventListener('hub-teach', f); }, []);
  const send = async (txt?: string) => {
    const raw = (txt || q).trim(); if (!raw || busy) return; const sq = scrub(raw); setQ(''); push({ who: 'me', text: sq });
    const tm = sq.match(/^(?:teach|remember|rule)\s*[:\-]\s*(.+)$/is);
    if (tm) { const rt = tm[1].trim().slice(0, 220); push({ who: 'bot', text: 'I will remember this and apply it next time (stored on this device only, no names):\n"' + rt + '"', acts: [{ label: 'Remember: ' + rt, run: () => addRule(rt), st: 'ask' }], tag: 'Tap to confirm. Nothing is saved until you do.' }); return; }
    lastQ.current = sq;
    if (!key.trim()) { push({ who: 'bot', ask: sq, text: answer(sq), tag: 'Offline mode (no key): answered on this device, nothing sent. Actions need Gemini.' }); return; }
    if (realDataLoaded()) { push({ who: 'bot', ask: sq, text: answer(sq), tag: BLOCK }); return; }
    setBusy(true); const p = buildPrompt(sq, cfg, S); const r = await callGemini(key.trim(), p); setBusy(false);
    if (!r.text) { push({ who: 'bot', ask: sq, text: answer(sq), tag: (r.err || 'Gemini failed') + '. Answered offline on this device instead.' }); return; }
    const pr = parseReply(r.text); const acts = pr.actions.map((a) => checkAction(a, cfg, api)).filter(Boolean) as any[];
    push({ who: 'bot', ask: sq, text: pr.reply || 'Done.', acts: acts.map((a) => ({ label: a.label, run: a.run, st: 'ask' })), tag: 'Sent to Google: ' + p.length + ' characters, no names.' });
  };
  const doAct = (mid: number, i: number) => setMsgs((o) => o.map((m) => (m.id === mid ? { ...m, acts: m.acts.map((a: any, j: number) => { if (j === i && a.st === 'ask') { try { a.run(); } catch (e) {} return { ...a, st: 'done' }; } return a; }) } : m)));
  return <>
    <button type="button" className="sai-fab sai-ask" aria-label="Ask assistant" onClick={() => openAsk()}>Ask<small>assistant</small></button>
    <button type="button" className="sai-fab" aria-label="Open Shoghli AI" onClick={() => setOpen(!open)}>{open ? '×' : 'AI'}</button>
    {open ? <div className="sai-panel" role="dialog" aria-label="Shoghli AI">
      <div className="sai-h"><div><b>Shoghli AI</b><small className="sai-st">{key.trim() && !realDataLoaded() ? 'Gemini connected (demo data only)' : key.trim() ? 'Offline (Gemini blocked: real data)' : 'Offline assistant'}</small></div><button type="button" className="sai-clear" onClick={() => setMsgs([{ who: 'bot', text: GREET }])} disabled={busy}>New chat</button></div>
      <div className="sai-quick">{['Today arrivals', 'In-house rooms', 'Who has not paid', 'What is missing', 'Luggage rooms', 'Teach a rule'].map((v) => <button type="button" key={v} onClick={() => (v === 'Teach a rule' ? setQ('teach: ') : send(v))} disabled={busy}>{v}</button>)}</div>
      <div className="sai-log" role="log">{msgs.map((m, k) => <div key={k} className={'sai-m ' + m.who}>{m.text}{m.who === 'bot' && m.ask ? <button type="button" className="sai-fix" onClick={() => setQ('teach: When asked "' + m.ask.slice(0, 60) + '" the right answer is: ')}>Wrong? Teach me</button> : null}{m.tag ? <small className="sai-tag">{m.tag}</small> : null}{m.acts && m.acts.length ? <div className="sai-acts">{m.acts.map((a: any, i: number) => <button key={i} type="button" disabled={a.st === 'done'} onClick={() => doAct(m.id, i)}>{a.st === 'done' ? 'Done: ' : 'Confirm: '}{a.label}</button>)}</div> : null}</div>)}{busy ? <div className="sai-m bot">Thinking...</div> : null}</div>
      <details className="sai-share"><summary>What I learned ({teach.rules.length})</summary>{teach.rules.length ? teach.rules.map((r: any) => <p key={r.id} className="sai-rule">{r.text} <button type="button" onClick={() => removeRule(r.id)}>Delete</button></p>) : <p>Nothing yet. Type "teach: Company X always pays by voucher" or tap "Wrong? Teach me" under an answer. This is a rule memory on this device, not model training. No guest names please.</p>}{teach.rules.length ? <button type="button" className="sai-clear" onClick={() => clearRules()}>Forget all</button> : null}</details>
      <details className="sai-share"><summary>What is shared with Google</summary><p>{realDataLoaded() ? 'Nothing is sent. Real data is on this device, so Gemini is blocked and the offline assistant answers. ' : ''}Gemini only works when no real data is on this device (demo data only), because the free tier can be reviewed by people. When it works, each question sends: room numbers, room type, balances, rates, nights, ETD/ETA, check-in flags and counts, plus your question with names, emails and phone numbers masked. Never guest names, emails, phones or confirmation numbers. Google may use free-tier data to improve its products.</p><pre>{realDataLoaded() ? 'Blocked: nothing will be sent.' : prompt ? prompt.slice(prompt.indexOf('Shift counters')) : 'Type a question to preview exactly what will be sent.'}</pre></details>
      <input className="sai-key" type="password" value={key} onChange={(e) => { setKey(e.target.value); gkey.v = e.target.value; }} placeholder="Gemini key (free, kept in memory only)" aria-label="Gemini key" autoComplete="off" />
      <form className="sai-in" onSubmit={(e) => { e.preventDefault(); send(); }}><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about rooms, shift or tasks..." aria-label="Message" autoComplete="off" /><button type="submit" disabled={busy || !q.trim()}>{busy ? '...' : 'Send'}</button></form>
      <small className="sai-foot">Review every suggested action before confirming it.</small>
    </div> : null}
  </>;
}
