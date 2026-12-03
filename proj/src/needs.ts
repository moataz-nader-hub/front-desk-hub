// @ts-nocheck
// Real guest requests read from the Arrivals reservation notes. Runs only in the browser.
// Channel and system boilerplate is dropped. Payment, card and loyalty marketing lines are not shown.
const BOILER = /non-?\s*eligible stay|invite them to sign up|email missing in the booking|add it to enrich|premium wi-?fi access|net amounts|discount already deducted|for cancellation and no-?show|visit extranet|inform the guest if the upgrade|^genius booker$|^general$|^reservation$|^notes?:?$|reservation notes:?$/i;
const PAY = /do not charge|credit card|\bVCC\b|virtual card|collect payment|paid by|you may charge|please charge|amount:\s*[A-Z]{3}|\bprepaid\b|deposit|guarantee|payment|\bcharge\b|\bpay\b|invoice|commission/i;
const UPGRADE = /\b(platinum|gold|diamond|silver|limitless)\s+member\s+room\s+upgrade:?\s*eligible/i;
const spaceCamel = (t) => t.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\bNon Smoke\b/gi, 'Non smoking').replace(/(?<=\s)([A-Z])(?=[a-z])/g, (c) => c.toLowerCase()).replace(/:(?=\S)/g, ': ');

const TIER = /\b(silver|gold|platinum|diamond|limitless)\s+member\b/i;
const MEMBER = /(?<!non-)(?<!non )\bALL\s+member\b/i;
const POINTS = /\b([\d,]{3,})\s+(?:reward\s+)?points\b/i;
export function noteText(r) { return (r.notes || []).join(' ').replace(/\s+/g, ' ').trim(); }

export function findNeeds(recs) {
  const out = [];
  for (const r of recs) {
    const raw = noteText(r);
    if (!raw) continue;
    const parts = raw.replace(/^(\w+\s+)?Notes?:\s*/i, '').split(/\s+RESERVATION\s+|\*\*|(?<=[.!?])\s+/).map((x) => x.trim()).filter(Boolean);
    const items = [];
    const tm = raw.match(TIER); const pm = raw.match(POINTS);
    const tier = tm ? tm[1][0].toUpperCase() + tm[1].slice(1).toLowerCase() : (MEMBER.test(raw) && !/non-?\s*ALL member/i.test(raw.replace(/Premium Wi-?Fi[^.]*ALL member/i, 'ALL member')) ? 'ALL member' : (/Premium Wi-?Fi access guaranteed as an ALL member/i.test(raw) ? 'ALL member' : ''));
    const pts = pm ? `${pm[1]} points` : '';
    for (let p of parts) {
      p = p.replace(/^General\s+/i, '').trim();
      if (!p || BOILER.test(p)) continue;
      const up = p.match(UPGRADE);
      if (up) { items.push(`${up[1][0].toUpperCase()}${up[1].slice(1).toLowerCase()} member: eligible for a room upgrade`); continue; }
      const ag = p.match(/Additional Guest Name:\s*([^;]+);/i);
      if (ag) items.push(`Additional guest: ${ag[1].trim()}`);
      if (PAY.test(p)) continue;
      items.push(spaceCamel(p).replace(/\s+/g, ' ').trim());
    }
    const reqs = items.filter((i) => !/member: eligible for a room upgrade/.test(i));
    const upg = items.some((i) => /member: eligible for a room upgrade/.test(i));
    const text = [tier && (upg ? `${tier}, upgrade eligible` : tier), pts, ...reqs].filter(Boolean).join(' · ');
    if (!reqs.length && !upg && !pts && !tier) continue;
    out.push({ room: r.room || '', name: r.name || '', arr: r.arr, dep: r.dep, roomType: r.roomType, text });
  }
  return out;
}
