// @ts-nocheck
// Room assistant: a rule-based, on-device helper. He types or dictates a room
// number, a reservation number, or a simple question in Arabic or English, and
// it answers from the loaded and saved reports. No key, no internet, no cost.
// It is NOT free-form AI and the UI says so honestly.
import React, { useRef, useState } from 'react';
import { lists, chatData } from './opera';
import { notesFor } from './roomnotes';
import { billLine } from './billing';
import { creditFor, creditFlags } from './credit';
import { Caption, CopyButton, FileButton, Group } from '@instinct/files';

const rk = (s) => String(s || '').replace(/^0+(?=\d)/, '');
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const toAsciiDigits = (s) => String(s || '').replace(/[٠-٩۰-۹]/g, (c) => String(AR_DIGITS.indexOf(c) >= 0 ? AR_DIGITS.indexOf(c) : '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)));
const digitsOf = (s) => toAsciiDigits(s).replace(/\D/g, '');

const rk0 = (v) => String(v || '').replace(/^0+(?=\d)/, '');
const hkOf = (room) => { const out = []; ['inhouse', 'arrivals', 'departures'].forEach((k) => { const L = lists[k]; if (!L) return; (L.baseRows || L.rows || []).concat(L.ciRows || []).forEach((r) => { if (r.roomStatus && rk0(r.room) === room && !out.includes(r.roomStatus)) out.push(r.roomStatus); }); }); return out; };
const coChat = (room) => { const c = chatData.cur; return (c && Array.isArray(c.checkoutRooms) && c.checkoutRooms.includes(room)) || remoteCo.rooms.includes(room) ? [1] : []; };
import { remoteCo } from './sync2';
const Row = ({ k, v }) => v === undefined || v === '' || v === null ? null : <div className="hub-meta"><b>{k}:</b> {String(v)}</div>;

function Rec({ r, kind }) {
  return <div className="hub-card"><div className="hub-card-top"><span className="hub-card-name">{r.name}{r.title ? ' ' + r.title : ''}</span><span className="hub-tag">{kind}</span></div>
    <div className="hub-meta">{[r.arr && 'In ' + r.arr + (r.arrTime ? ' ' + r.arrTime : ''), r.dep && 'out ' + r.dep + (r.depTime ? ' ' + r.depTime : ''), r.nts != null && r.nts !== '' && r.nts + ' nights', r.conf && 'conf ' + r.conf].filter(Boolean).join(' · ')}</div>
    <div className="hub-meta">{[r.roomType, r.rate && 'rate ' + r.rate, r.pay && 'pay ' + r.pay, r.status, [r.adl ? r.adl + ' adl' : '', r.chl ? r.chl + ' chl' : ''].filter(Boolean).join('+'), r.company, r.block].filter(Boolean).join(' · ')}</div>
    {(r.notes || []).length > 0 && <div className="hub-warn">{r.notes.join('. ')}</div>}</div>;
}

export function RoomAssistant({ A, D, traces, imm, actLog, checkin, payIn, td }) {
  const [q, setQ] = useState('');
  const [chat, setChat] = useState([]);
  const all = [...(A || []), ...(D || [])];
  const pays = Array.isArray(payIn) ? payIn : (payIn && payIn.rows) || [];

  const resolveRoom = (digits) => {
    if (!digits) return '';
    if (digits.length >= 4) {
      const confIs = (c) => digitsOf(c) === digits;
      const hit = all.find((r) => confIs(r.conf)) || (checkin ? checkin.rows : []).find((r) => confIs(r.conf)) || (actLog ? actLog.rows : []).find((r) => confIs(r.conf));
      if (hit) return rk(hit.room || hit.lastRoom);
    }
    if (digits.length >= 2 && digits.length <= 5) return rk(digits);
    return '';
  };

  const collect = (room) => {
    const inRoom = (r) => room && rk(r.room || r.lastRoom || r.own) === room;
    return {
      arr: (A || []).filter(inRoom), dep: (D || []).filter(inRoom),
      tr: (traces ? traces.rows : []).filter(inRoom),
      acts: (actLog ? actLog.rows : []).filter(inRoom),
      pays: pays.filter(inRoom),
      imms: (imm ? imm.guests : []).filter((g) => rk(g.own) === room || rk(g.room) === room),
      chks: (checkin ? checkin.rows : []).filter(inRoom),
      cr: creditFor(room), bill: billLine(room) ? [1] : [], cn: notesFor(room), hk: hkOf(room), co: coChat(room),
      fees: (td ? td.rooms : []).filter((e) => rk(e.room) === room),
    };
  };
  const hasAny = (c) => c.arr.length || c.dep.length || c.tr.length || c.acts.length || c.pays.length || c.imms.length || c.bill.length || c.cn.length || c.hk.length || c.co.length || c.cr.length || c.chks.length || c.fees.length;

  const fullSummary = (room, c) => {
    const L = [];
    c.arr.forEach((r) => L.push(`وصول: ${r.name}، من ${r.arr} لـ ${r.dep}${r.conf ? '، حجز ' + r.conf : ''}${r.rate ? '، سعر ' + r.rate : ''}${r.pay ? '، دفع ' + r.pay : ''}${r.status ? '، ' + r.status : ''}`));
    c.dep.forEach((r) => L.push(`مغادرة: ${r.name}، خروج ${r.dep}${r.depTime ? ' ' + r.depTime : ''}${r.rate ? '، سعر ' + r.rate : ''}${r.pay ? '، دفع ' + r.pay : ''}`));
    c.pays.forEach((p) => L.push(`دفع: ${[p.pay && 'طريقة الدفع ' + p.pay, p.rate && 'السعر ' + p.rate, p.bal != null && p.bal !== '' && 'الباقي ' + p.bal, p.auth && 'تصريح ' + p.auth].filter(Boolean).join('، ')}`));
    c.cr.forEach((x) => L.push(`تقرير الكريدت ليمت: ${[x.pay && 'دفع ' + x.pay, !isNaN(x.balance) && 'الرصيد ' + x.balance.toFixed(2), !isNaN(x.variance) && 'الفارق ' + x.variance.toFixed(2), x.code && 'كود ' + x.code, ...creditFlags(x).map((f) => f.t)].filter(Boolean).join('، ')}`));
    if (c.hk.length) L.push('حالة الغرفة (هاوس كيبينج): ' + c.hk.join(' / ') + ' (دي مش تشيك إن)');
    if (c.co.length) L.push('الشات: الغرفة دي اتعلّم عليها c/out');
    c.cn.slice(0, 3).forEach((x) => L.push('نوت من الشات: ' + x.text + (x.tags.length ? ' [' + x.tags.join(', ') + ']' : '')));
    if (billLine(room)) L.push('قراءة البيلنج: ' + billLine(room));
    c.imms.forEach((g) => L.push(`الجنسية (من الإيميجريشن): ${g.nat || 'مش مطبوعة'}`));
    c.acts.forEach((a) => L.push(`سجل تشيك إن: ${a.date || ''}${a.time ? ' ' + a.time : ''}${a.conf ? '، حجز ' + a.conf : ''}`));
    c.tr.forEach((t) => L.push(`ترايس${t.status ? ' (' + t.status + ')' : ''}: ${t.text}`));
    c.fees.forEach((e) => [...e.p, ...e.o].forEach((f) => L.push(`ترانزاكشن: ${f.fee}${f.code ? ' (' + f.code + ')' : ''}`)));
    c.chks.forEach((x) => L.push(`شيت تشيك إن: ${x.sheetIso}${x.purpose ? '، ' + x.purpose : ''}${x.source ? '، ' + x.source : ''}`));
    return L.join('\n');
  };

  const answer = (input) => {
    const t = ' ' + input.toLowerCase() + ' ';
    const digits = digitsOf(input);
    const room = resolveRoom(digits);
    const wants = {
      dep: /مغادر|خر|هيمشي|ماشي|بيسافر|سافر|depart|check.?out|leav/.test(t),
      pay: /دفع|فلوس|باقي|حساب|فاتورة|مدفوع|مستحق|pay|balanc|bill/.test(t),
      nat: /جنسية|national/.test(t),
      trace: /تريس|trace/.test(t),
      rate: /سعر|تسعير|rate|price|بكام/.test(t),
      arr: /وصول|بييج|arriv|check.?in|جاي|واصل/.test(t),
      who: /مين في|مين ساكن|مين نازل|مين ضيف|who.?s in|who is in/.test(t),
    };
    if (room) {
      const c = collect(room);
      if (!hasAny(c)) return { room, text: `مفيش حاجة عن غرفة ${room} في التقارير المحملة والمحفوظة. نزّل التقارير الأول.` };
      if (wants.dep) { const l = c.dep.map((r) => `${r.name}: خروج ${r.dep}${r.depTime ? ' ' + r.depTime : ''}`); return { room, text: l.length ? l.join('\n') : `مفيش مغادرة مسجلة لغرفة ${room}.` }; }
      if (wants.pay) { const l = c.pays.map((p) => [p.pay && 'طريقة الدفع ' + p.pay, p.rate && 'السعر ' + p.rate, p.bal != null && p.bal !== '' && 'الباقي ' + p.bal].filter(Boolean).join('، ')); const g = c.arr.length ? c.arr[0] : c.dep[0]; const l2 = !l.length && g && g.pay ? [`طريقة الدفع في الحجز: ${g.pay}${g.rate ? '، السعر ' + g.rate : ''}`] : []; return { room, text: (l.concat(l2, billLine(room) ? ['قراءة البيلنج: ' + billLine(room)] : [])).join('\n') || `مفيش بيانات دفع لغرفة ${room}. نزّل تقرير OPERA in-house.` }; }
      if (wants.nat) { const l = c.imms.map((g) => g.nat || 'مش مطبوعة'); return { room, text: l.length ? 'الجنسية: ' + l.join('، ') : `مفيش جنسية لغرفة ${room}. نزّل تقرير الإيميجريشن.` }; }
      if (wants.trace) { const l = c.tr.map((x) => x.text); return { room, text: l.length ? l.join('\n') : `مفيش ترايسز لغرفة ${room}.` }; }
      if (wants.rate) { const g = c.arr.length ? c.arr[0] : c.dep[0]; const p = c.pays[0]; const v = (p && p.rate) || (g && g.rate); return { room, text: v ? `سعر غرفة ${room}: ${v}` : `مفيش سعر مسجل لغرفة ${room}.` }; }
      if (wants.arr) { const l = c.arr.map((r) => `${r.name}: وصول ${r.arr}${r.arrTime ? ' ' + r.arrTime : ''}`); return { room, text: l.length ? l.join('\n') : `مفيش وصول مسجل لغرفة ${room}.` }; }
      return { room, text: fullSummary(room, c) };
    }
    // general questions without a room number
    if (/مين ماله|مالهوش غرف|بدون غرف|no room|without room|من غير غرف/.test(t)) {
      const noRoom = (A || []).filter((r) => !r.room);
      return { room: '', text: noRoom.length ? `الوصول اللي من غير غرفة (${noRoom.length}):\n` + noRoom.map((r) => `${r.name}${r.conf ? '، حجز ' + r.conf : ''}${r.arrTime ? '، بييجي ' + r.arrTime : ''}`).join('\n') : 'كل الوصول المعروض عنده غرفة.' };
    }
    if (/كام|عدد|how many/.test(t)) {
      if (/مغادر|depart/.test(t)) return { room: '', text: `عدد المغادرات: ${(D || []).length}.` };
      return { room: '', text: `الوصول: ${(A || []).length}، المغادرات: ${(D || []).length}.` };
    }
    if (/متأخر|late|بعد نص الليل|بعد الساعة/.test(t)) {
      const late = (A || []).filter((r) => { const d = digitsOf(r.arrTime); if (d.length < 3) return false; const hh = parseInt(d.length === 3 ? d[0] : d.slice(0, 2), 10); return hh >= 18 || hh < 4; });
      return { room: '', text: late.length ? `اللي بيوصلوا متأخر (${late.length}):
` + late.map((r) => `${r.name}${r.room ? '، غرفة ' + r.room : ''}${r.arrTime ? '، ' + r.arrTime : ''}`).join('\n') : 'مفيش وصول متأخر في التقارير.' };
    }
    if (/مين وصل|وصل كام|checked.?in|اتشيك/.test(t)) {
      const n = actLog ? actLog.rows.length : 0;
      return { room: '', text: n ? `اتشيك إن ${n} ضيوف لحد دلوقتي.` : 'مفيش تقرير تشيك إن محمل.' };
    }
    return { room: '', text: 'أنا مساعد بالقواعد مش ذكاء حر، فبفهم أسئلة بسيطة زي:\n- رقم غرفة أو رقم حجز لوحده (كل حاجة عن الغرفة)\n- مغادرة ٣٠٥\n- دفع ١١٠١\n- جنسية ٢٠٤\n- سعر ١٠٥\n- ترايسز ٣٠٥\n- مين مالهوش غرفة؟\n- مين بييجي متأخر؟\n- مين في ٣٠٥؟\n- كام وصول؟' };
  };

  const lastQ = useRef('');
  const timer = useRef(0);
  const send = (raw) => {
    const v = toAsciiDigits(String(raw !== undefined ? raw : q)).trim(); if (!v) return;
    if (v === lastQ.current) return;
    lastQ.current = v;
    const a = answer(v);
    setChat((old) => [...old, { who: 'you', text: v }, { who: 'hub', text: a.text, room: a.room }].slice(-20));
    setQ('');
  };
  const onType = (v) => {
    setQ(v);
    clearTimeout(timer.current);
    const d = digitsOf(v);
    if (toAsciiDigits(v).trim() === d && (d.length >= 3 && d.length <= 5 || d.length >= 7)) timer.current = setTimeout(() => send(v), 700);
  };
  const lastRoom = [...chat].reverse().find((m) => m.room)?.room || '';
  const card = lastRoom ? collect(lastRoom) : null;

  return <Group label="Room assistant">
    <Caption>اسأل عن غرفة برقمها أو برقم الحجز، مكتوب أو بالإملاء من المايك. المساعد ده شغال بقواعد على موبايلك بس: من غير مفتاح، من غير نت، ومن غير فلوس. بيفهم أسئلة بسيطة زي "مغادرة ٣٠٥" أو "دفع ١١٠١" أو "مين مالهوش غرفة؟". مش ذكاء اصطناعي حر.</Caption>
    <div className="hub-actions">{['مين مالهوش غرفة؟', 'مين بييجي متأخر؟', 'كام وصول؟'].map((c) => <FileButton key={c} variant="secondary" compact onClick={() => send(c)}>{c}</FileButton>)}</div>
    {chat.length > 0 && <div className="hub-card"><div style={{ display: 'flex', flexDirection: 'column', gap: 6, whiteSpace: 'pre-wrap' }}>{chat.map((m, i) => <div key={i} dir="auto" style={{ maxWidth: '88%', padding: '8px 12px', borderRadius: 14, fontSize: 15, lineHeight: 1.5, alignSelf: m.who === 'you' ? 'flex-end' : 'flex-start', background: m.who === 'you' ? '#4f46e5' : '#f1f1f4', color: m.who === 'you' ? '#fff' : '#1a1a2e' }}>{m.text}</div>)}</div>
      <div className="hub-actions"><CopyButton variant="secondary" compact label="Copy the last answer" text={[...chat].reverse().find((m) => m.who === 'hub').text} /><FileButton variant="ghost" compact onClick={() => { setChat([]); lastQ.current = ''; }}>امسح المحادثة</FileButton></div></div>}
    <div className="hub-actions" style={{ alignItems: 'stretch' }}>
      <input aria-label="Room, reservation number or question" placeholder="رقم غرفة، رقم حجز، أو سؤال بسيط…" value={q} onChange={(e) => onType(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { clearTimeout(timer.current); send(); } }} style={{ flex: 1, minHeight: 48 }} dir="auto" />
      <FileButton variant="primary" compact onClick={() => { clearTimeout(timer.current); send(); }}>اسأل</FileButton>
    </div>
    <Caption>اكتب الرقم وخلاص: لو كتبت أرقام بس، هيرد لوحده من غير ما تدوس اسأل.</Caption>
    {card && hasAny(card) ? <>
      <h3 className="hub-h3">غرفة {lastRoom}: الكارت الكامل</h3>
      {card.arr.map((r, i) => <Rec key={'a' + i} r={r} kind={'Arrival ' + (r.arr || '')} />)}
      {card.dep.map((r, i) => <Rec key={'d' + i} r={r} kind={'Departure ' + (r.dep || '')} />)}
      {card.pays.map((p, i) => <div className="hub-card" key={'p' + i}><div className="hub-card-top"><span className="hub-card-name">In-house / payment</span></div>
        <Row k="Payment" v={p.pay} /><Row k="Rate" v={p.rate} /><Row k="Balance" v={p.bal} /><Row k="Authorised" v={p.auth} /><Row k="Company" v={p.company} /></div>)}
      {card.fees.map((e, i) => <div className="hub-card" key={'f' + i}><div className="hub-card-top"><span className="hub-card-name">Transactions (TD)</span></div>
        {[...e.p, ...e.o].map((f, j) => <Row key={j} k={f.code || 'Fee'} v={f.fee} />)}</div>)}
      {card.acts.map((a, i) => <div className="hub-card" key={'l' + i}><div className="hub-card-top"><span className="hub-card-name">Checked in</span></div><Row k="When" v={(a.date || '') + (a.time ? ' ' + a.time : '')} /><Row k="Conf" v={a.conf} /></div>)}
      {card.imms.map((g, i) => <div className="hub-card" key={'i' + i}><div className="hub-card-top"><span className="hub-card-name">Immigration</span></div><Row k="Nationality" v={g.nat || 'not printed'} /><Row k="Dates" v={(g.arr || '') + ' → ' + (g.dep || '')} /></div>)}
      {card.tr.map((t, i) => <div className="hub-card" key={'t' + i}><div className="hub-card-top"><span className="hub-card-name">Trace {t.status ? '(' + t.status + ')' : ''}</span><span className="hub-tag">{t.dept || ''}</span></div><div className="hub-meta">{t.text}</div></div>)}
      {card.chks.map((c, i) => <div className="hub-card" key={'c' + i}><div className="hub-card-top"><span className="hub-card-name">Check-in sheet</span></div><Row k="Date" v={c.sheetIso} /><Row k="Purpose" v={c.purpose} /><Row k="Source" v={c.source} /></div>)}
    </> : null}
  </Group>;
}
