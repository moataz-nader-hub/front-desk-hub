import React, { useState } from 'react';
import { scrub, callGemini, gkey } from './shoghliai';

// Guest Reply Generator. Produces a real draft. With a Gemini key: the issue text is masked first
// (names from loaded lists, emails, phones, long numbers, room numbers) and Google sees only that.
// Without a key: on-device templates in the chosen tone and language. No promises of compensation, refunds or upgrades.
const TONES = ['Professional', 'Friendly', 'Apologetic', 'Formal'], LANGS = ['English', 'Arabic', 'Russian'];
type L = 'English' | 'Arabic' | 'Russian';
const maskRooms = (t: string) => t.replace(/\b(rooms?|rm)\s*#?\s*\d{3,4}\b/gi, (m) => m.replace(/\d{3,4}/, '[room]'));
export const maskIssue = (t: string) => maskRooms(scrub(t));
const CAT: [RegExp, string][] = [[/not ready|ready|clean|housekeep|dirty/i, 'ready'], [/noise|noisy|loud|quiet|party/i, 'noise'], [/late check.?out|checkout late|extend/i, 'late'], [/early check.?in|early arriv/i, 'early'], [/bill|charge|payment|invoice|refund|overcharg/i, 'bill'], [/ac\b|air.?con|broken|leak|tv\b|light|water|maintenance|not working|shower/i, 'fix'], [/wait|queue|slow|rude|staff|service/i, 'service']];
const T: Record<string, Record<L, string>> = {
  ready: { English: 'the room not being ready', Arabic: 'عدم جاهزية الغرفة', Russian: 'неготовность номера' },
  noise: { English: 'the noise', Arabic: 'الإزعاج', Russian: 'шум' },
  late: { English: 'your late check-out request', Arabic: 'طلب المغادرة المتأخرة', Russian: 'запрос о позднем выезде' },
  early: { English: 'your early check-in request', Arabic: 'طلب تسجيل الوصول المبكر', Russian: 'запрос о раннем заезде' },
  bill: { English: 'your bill', Arabic: 'الفاتورة', Russian: 'счет' },
  fix: { English: 'the problem in your room', Arabic: 'المشكلة في غرفتك', Russian: 'проблема в вашем номере' },
  service: { English: 'the service you received', Arabic: 'الخدمة التي تلقيتها', Russian: 'качество обслуживания' },
  gen: { English: 'your message', Arabic: 'رسالتك', Russian: 'ваше сообщение' },
};
const ACT: Record<string, Record<L, string>> = {
  ready: { English: 'I am checking with housekeeping now and will tell you as soon as the room is ready.', Arabic: 'أتابع الأمر مع قسم التدبير الفندقي الآن وسأبلغك فور جاهزية الغرفة.', Russian: 'Я уточняю у службы housekeeping и сообщу вам, как только номер будет готов.' },
  noise: { English: 'I am asking the team to look into it right away.', Arabic: 'أطلب من الفريق متابعة الأمر فوراً.', Russian: 'Я прошу команду сразу заняться этим вопросом.' },
  late: { English: 'A late check-out depends on availability on the day. I will check and confirm with you.', Arabic: 'المغادرة المتأخرة تعتمد على التوفر في ذلك اليوم. سأتحقق وأؤكد لك.', Russian: 'Поздний выезд зависит от наличия мест в этот день. Я проверю и подтвержу вам.' },
  early: { English: 'Early check-in depends on room availability. I will check and confirm with you.', Arabic: 'تسجيل الوصول المبكر يعتمد على توفر الغرف. سأتحقق وأؤكد لك.', Russian: 'Ранний заезд зависит от наличия номеров. Я проверю и подтвержу вам.' },
  bill: { English: 'I am reviewing the charges and will come back to you with the details.', Arabic: 'أراجع الرسوم الآن وسأعود إليك بالتفاصيل.', Russian: 'Я проверяю начисления и вернусь к вам с подробностями.' },
  fix: { English: 'I am informing the engineering team now and will update you.', Arabic: 'أبلغ فريق الصيانة الآن وسأوافيك بالمستجدات.', Russian: 'Я сейчас сообщаю инженерной службе и буду держать вас в курсе.' },
  service: { English: 'I will share your feedback with the team and look into it.', Arabic: 'سأنقل ملاحظاتك إلى الفريق وأتابع الأمر.', Russian: 'Я передам ваш отзыв команде и разберусь в ситуации.' },
  gen: { English: 'I am looking into it now and will update you shortly.', Arabic: 'أتابع الأمر الآن وسأوافيك قريباً.', Russian: 'Я занимаюсь этим вопросом и скоро сообщу вам.' },
};
const HI: Record<string, Record<L, string>> = {
  Professional: { English: 'Dear Guest,', Arabic: 'عزيزي الضيف،', Russian: 'Уважаемый гость,' },
  Friendly: { English: 'Hello,', Arabic: 'مرحباً،', Russian: 'Здравствуйте,' },
  Apologetic: { English: 'Dear Guest,', Arabic: 'عزيزي الضيف،', Russian: 'Уважаемый гость,' },
  Formal: { English: 'Dear Sir or Madam,', Arabic: 'حضرة الضيف الكريم،', Russian: 'Уважаемый гость,' },
};
const EMP: Record<string, Record<L, string>> = {
  Professional: { English: 'Thank you for telling us about', Arabic: 'شكراً لإبلاغنا بخصوص', Russian: 'Благодарим вас за сообщение по теме:' },
  Friendly: { English: 'Thanks for letting us know about', Arabic: 'شكراً لإخبارنا بخصوص', Russian: 'Спасибо, что сообщили. Тема:' },
  Apologetic: { English: 'We are very sorry for the inconvenience and thank you for telling us about', Arabic: 'نعتذر بشدة عن الإزعاج ونشكرك على إبلاغنا بخصوص', Russian: 'Приносим искренние извинения за неудобства и благодарим вас за сообщение по теме:' },
  Formal: { English: 'We acknowledge receipt of your message regarding', Arabic: 'نفيدكم باستلام رسالتكم بخصوص', Russian: 'Подтверждаем получение вашего сообщения по теме:' },
};
const BYE: Record<string, Record<L, string>> = {
  Professional: { English: 'Kind regards,\nFront Desk', Arabic: 'مع أطيب التحيات،\nالاستقبال', Russian: 'С уважением,\nСтойка регистрации' },
  Friendly: { English: 'Warm regards,\nFront Desk', Arabic: 'مع خالص التحية،\nالاستقبال', Russian: 'Всего доброго,\nСтойка регистрации' },
  Apologetic: { English: 'Sincerely,\nFront Desk', Arabic: 'مع خالص الاعتذار والتقدير،\nالاستقبال', Russian: 'С искренним уважением,\nСтойка регистрации' },
  Formal: { English: 'Yours faithfully,\nFront Desk', Arabic: 'وتفضلوا بقبول فائق الاحترام،\nالاستقبال', Russian: 'С уважением,\nСтойка регистрации' },
};
export function templateReply(issue: string, tone: string, lang: L): string {
  const c = (CAT.find(([r]) => r.test(issue)) || [0, 'gen'])[1] as string; const tn = TONES.includes(tone) ? tone : 'Professional';
  return [HI[tn][lang], EMP[tn][lang] + ' ' + T[c][lang] + '.', ACT[c][lang], BYE[tn][lang]].join('\n\n');
}
export function replyPrompt(masked: string, tone: string, lang: string): string {
  return 'You are an experienced hotel front office and guest relations agent in an Accor hotel.\nWrite a ' + tone.toLowerCase() + ' guest reply in ' + lang + '. Use simple, natural, polite hotel language. Acknowledge the concern, show empathy and give a helpful answer. Do NOT promise compensation, refunds, upgrades or any action that is not stated below. Keep it short and ready to send. Do not invent names, room numbers or times; keep placeholders such as [name] or [room] as they are. Output only the reply text.\n\nGuest situation:\n' + masked;
}
export function GuestReply() {
  const [issue, setIssue] = useState(''); const [reply, setReply] = useState(''); const [tone, setTone] = useState('Professional'); const [lang, setLang] = useState('English'); const [key, setKey] = useState(gkey.v);
  const [busy, setBusy] = useState(false); const [note, setNote] = useState(''); const [copied, setCopied] = useState(false); const [cf, setCf] = useState(false);
  const masked = maskIssue(issue); const prompt = issue.trim() ? replyPrompt(masked, tone, lang) : '';
  // Phase 7 safeguard 3: with a key, "Prepare Reply" only arms an explicit
  // per-send confirmation; genSend is the only path that calls Gemini.
  const gen = async () => {
    if (!issue.trim() || busy) return; setCopied(false);
    if (!key.trim()) { setReply(templateReply(issue, tone, lang as L)); setNote('Written on this device from a template. Nothing was sent anywhere.'); return; }
    setCf(true);
  };
  const genSend = async () => {
    setCf(false); setBusy(true); const r = await callGemini(key.trim(), prompt); setBusy(false);
    if (r.text) { setReply(r.text.trim()); setNote('Written with Gemini from the masked text shown below. Review it before sending.'); }
    else { setReply(templateReply(issue, tone, lang as L)); setNote((r.err || 'Gemini failed') + '. Used the on-device template instead.'); }
  };
  const copy = () => { if (reply) { try { navigator.clipboard && navigator.clipboard.writeText(reply); setCopied(true); } catch (e) {} } };
  return <section className="gr-panel">
    <h3>Guest Reply Generator</h3>
    <p className="st-m">Prepare a short guest reply. Without a key it uses on-device templates. With a Gemini key it sends only the masked text below.</p>
    <label htmlFor="gr-issue">Guest issue or request</label>
    <textarea id="gr-issue" value={issue} onChange={(e) => { setIssue(e.target.value); setCf(false); }} placeholder="Example: room was not ready at check-in, guest waited 30 minutes" rows={4} />
    <div className="gr-row"><div><label htmlFor="gr-tone">Tone</label><select id="gr-tone" value={tone} onChange={(e) => setTone(e.target.value)}>{TONES.map((x) => <option key={x}>{x}</option>)}</select></div>
      <div><label htmlFor="gr-lang">Language</label><select id="gr-lang" value={lang} onChange={(e) => setLang(e.target.value)}>{LANGS.map((x) => <option key={x}>{x}</option>)}</select></div></div>
    <label htmlFor="gr-key">Gemini key (optional, free, kept in memory only)</label>
    <input id="gr-key" type="password" autoComplete="off" value={key} onChange={(e) => { setKey(e.target.value); gkey.v = e.target.value; }} placeholder="AIza..." />
    <details className="gr-share"><summary>What is shared with Google</summary><p>Only when a key is entered: the text below. Names from loaded lists, emails, phone numbers, long numbers and room numbers are replaced with placeholders first. Google may use free-tier data to improve its products.</p><pre>{prompt || 'Type the issue to preview exactly what will be sent.'}</pre></details>
    {cf ? <div role="alertdialog" aria-label="Confirm sending to Google Gemini"><p className="st-m"><b>Send this text to Google Gemini?</b> The masked text in "What is shared with Google" above will leave this device and go to Google. Names, emails, phone numbers and room numbers are masked first. On the free tier Google may review it and use it to improve its products. Nothing is sent until you tap Send.</p><div className="gr-row"><button type="button" className="gr-go" onClick={genSend}>Send to Google Gemini</button><button type="button" onClick={() => setCf(false)}>Cancel</button></div></div>
    : <button type="button" className="gr-go" onClick={gen} disabled={!issue.trim() || busy}>{busy ? '...' : 'Prepare Reply'}</button>}
    {reply ? <div className="gr-result"><h4>Prepared response</h4><textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={9} dir="auto" aria-label="Prepared response" /><p className="st-m">{note}</p><button type="button" onClick={copy}>{copied ? 'Copied' : 'Copy Reply'}</button></div> : null}
  </section>;
}
