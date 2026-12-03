// @ts-nocheck
// Tonight: late arrivals and occasions, read from the Arrivals report. Runs only in the browser.
import { noteText } from './needs';
const OCC = /\b(birthday|b-?day|anniversary|honeymoon|celebrat\w*|proposal|engagement|wedding|newly ?wed|baby|surprise|graduation)\b/i;
const LATE_NOTE = /\b(late arriv\w*|late check-?in|after midnight|arriv\w* (?:late|after midnight)|eta:?\s*\d{1,2}[:.]?\d{0,2}\s*(?:am|pm)?)/i;
export const isLateTime = (t) => { const m = /^(\d\d):(\d\d)$/.exec(t || ''); if (!m) return false; const h = +m[1]; return h >= 22 || h < 5; };
export function findTonight(recs) {
  const late = []; const occ = [];
  for (const r of recs) {
    const raw = noteText(r);
    const t = r.arrTime || '';
    const lm = raw.match(LATE_NOTE);
    const om = raw.match(OCC);
    if (isLateTime(t) || lm) late.push({ room: r.room || '', name: r.name || '', time: t, why: isLateTime(t) ? `arrives ${t}` : (t ? `arrives ${t}, note: ${lm[0]}` : `note: ${lm[0]}`) });
    if (om) { const k = raw.toLowerCase().indexOf(om[0].toLowerCase()); const s0 = Math.max(0, k - 25); let snip = raw.slice(s0, k + 45).replace(/\s+/g, ' ').trim(); if (s0 > 0) snip = snip.replace(/^\S*\s/, '').replace(/^RESERVATION\s+/i, ''); occ.push({ room: r.room || '', name: r.name || '', what: om[0].toLowerCase(), snip }); }
  }
  late.sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
  return { late, occ, withTime: recs.filter((r) => r.arrTime).length };
}
