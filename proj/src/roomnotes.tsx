// @ts-nocheck
import React, { useEffect, useState } from 'react';
// Room notes from a WhatsApp chat that the user exports/pastes (we never connect to WhatsApp).
// Sender phone numbers/names are dropped at parse time. On this device only, 3 days, cleared by "Clear saved names".
const NK = 'hub.roomnotes.v1';
export const noteStore: any = { rooms: {}, at: 0, count: 0 };
const L1 = /^\u200e?\[(\d{1,2}):(\d\d)(?::\d\d)?,?\s+(\d{1,2})\/(\d{1,2})\/(\d{2,4})\]\s+([^:]{1,60}?):\s?(.*)$/;
const L2 = /^\u200e?(\d{1,2})\/(\d{1,2})\/(\d{2,4}),?\s+(\d{1,2}):(\d\d)(?::\d\d)?\s*(?:[ap]m)?\s+-\s+([^:]{1,60}?):\s?(.*)$/i;
export function isChatExport(text: string) { let n = 0; for (const l of text.split('\n').slice(0, 60)) if (L1.test(l.trim()) || L2.test(l.trim())) n++; return n >= 3; }
const TAGS: [string, RegExp][] = [['Luggage', /luggage|baggage|bags?\b/i], ['No guest', /no guest|not in room|empty/i], ['DND on', /\bdnd\b(?!\s*off)/i], ['DND off', /dnd\s*off/i], ['Clean tomorrow', /(clean|service|housekeep).{0,20}(tom+[eo]r+[eo]w|tmrw)|(tom+[eo]r+[eo]w|tmrw).{0,20}(clean|service)/i], ['Package', /package|parcel|delivery/i], ['Check-out', /c\/?out|check.?out|departed|left\b/i], ['Late check-out', /late\s*(c\/?out|check.?out)/i], ['Maintenance', /maint|broken|leak|ac\b|not working|repair/i]];
export function parseRoomChat(text: string) {
  const rooms: any = {}; let n = 0; let cur: any = null;
  const push = () => { if (!cur) return; const m = cur.body.match(/^\s*(?:room\s*)?(\d{3,4})\b[\s,:.\-]*(.*)$/is); cur = null; };
  const msgs: any[] = [];
  for (const raw of text.split('\n')) {
    const l = raw.replace(/\r/g, '').trim(); if (!l) continue;
    let m = l.match(L1), t;
    if (m) { const y = +m[5] < 100 ? 2000 + +m[5] : +m[5]; t = new Date(y, +m[4] - 1, +m[3], +m[1], +m[2]).getTime(); cur = { t, body: m[7] }; msgs.push(cur); continue; }
    m = l.match(L2); if (m) { const y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; t = new Date(y, +m[2] - 1, +m[1], +m[4], +m[5]).getTime(); cur = { t, body: m[7] }; msgs.push(cur); continue; }
    if (cur) cur.body += ' ' + l;
  }
  for (const g of msgs) {
    const body = g.body.replace(/<attached:[^>]*>|<Media omitted>|image omitted/gi, '').trim(); if (!body) continue;
    const m = body.match(/^\s*(?:room\s*)?(\d{3,4})\b[\s,:.\-]*(.*)$/is); if (!m) continue;
    const room = String(+m[1]); if (+room < 100 || +room > 9999) continue;
    const text2 = m[2].replace(/\+?\d[\d\s-]{7,}\d/g, '[number]').replace(/\s+/g, ' ').trim().slice(0, 160); if (!text2) continue;
    const tags = TAGS.filter(([, re]) => re.test(text2)).map(([k]) => k);
    (rooms[room] = rooms[room] || []).push({ t: g.t, text: text2, tags }); n++;
  }
  Object.keys(rooms).forEach((r) => { rooms[r].sort((a: any, b: any) => b.t - a.t); rooms[r] = rooms[r].slice(0, 5); });
  return { rooms, count: n, roomCount: Object.keys(rooms).length, messages: msgs.length };
}
export function saveRoomNotes(res: any) { noteStore.rooms = res.rooms; noteStore.count = res.count; noteStore.at = Date.now(); try { localStorage.setItem(NK, JSON.stringify({ saved: noteStore.at, rooms: res.rooms, count: res.count })); } catch (e) {} window.dispatchEvent(new Event('hub-page')); }
export function clearRoomNotes() { noteStore.rooms = {}; noteStore.count = 0; try { localStorage.removeItem(NK); } catch (e) {} }
(function load() { try { const o = JSON.parse(localStorage.getItem(NK) || 'null'); if (!o) return; if (Date.now() - o.saved > 3 * 86400000) { localStorage.removeItem(NK); return; } noteStore.rooms = o.rooms || {}; noteStore.count = o.count || 0; noteStore.at = o.saved; } catch (e) {} })();
export const notesFor = (room: any) => noteStore.rooms[String(room || '').replace(/^0+(?=\d)/, '')] || [];
const when = (t: number) => { const d = new Date(t); return d.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); };
export function RoomNotesCard() {
  const [, bump] = useState(0); const [q, setQ] = useState(''); const [open, setOpen] = useState(false);
  useEffect(() => { const f = () => bump((n) => n + 1); window.addEventListener('hub-page', f); return () => window.removeEventListener('hub-page', f); }, []);
  const rooms = Object.keys(noteStore.rooms); if (!rooms.length) return null;
  const list = rooms.map((r) => ({ r, n: noteStore.rooms[r][0] })).filter((x) => !q || (x.r + ' ' + x.n.text + ' ' + x.n.tags.join(' ')).toLowerCase().includes(q.toLowerCase())).sort((a, b) => b.n.t - a.n.t);
  return <div className="hub-warn" role="region" aria-label="Room notes from chat">
    <div className="hub-warn-h"><b>Room notes from chat</b><span>{rooms.length} rooms</span></div>
    <p className="st-m">Latest note per room from the chat text you dropped or pasted. Sender numbers are not kept. On this device for 3 days.</p>
    <input className="hub-input" placeholder="Search room or note" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search room notes" />
    {list.slice(0, open ? 300 : 6).map((x) => <div className="hub-warn-r w-company" key={x.r}><div><b>Room {x.r}{x.n.tags.length ? ' · ' + x.n.tags.join(', ') : ''}</b><small>{x.n.text} · {when(x.n.t)}</small></div></div>)}
    {list.length > 6 ? <button type="button" className="op-x" onClick={() => setOpen(!open)}>{open ? 'Show fewer' : 'Show all ' + list.length}</button> : null}
  </div>;
}
export function mergeNotes(rooms: any): number { let c = 0; if (!rooms || typeof rooms !== 'object') return 0; Object.keys(rooms).slice(0, 300).forEach((k) => { if (!/^\d{3,4}$/.test(k) || !Array.isArray(rooms[k])) return; const cur = noteStore.rooms[k] || []; const have = new Set(cur.map((x: any) => x.t + '|' + x.text)); rooms[k].slice(0, 5).forEach((x: any) => { if (!x || typeof x.text !== 'string' || typeof x.t !== 'number') return; if (have.has(x.t + '|' + x.text)) return; cur.push({ t: x.t, text: x.text.slice(0, 160), tags: Array.isArray(x.tags) ? x.tags.slice(0, 6).map((g: any) => String(g).slice(0, 20)) : [] }); c++; }); cur.sort((a: any, b: any) => b.t - a.t); noteStore.rooms[k] = cur.slice(0, 5); }); if (c) { noteStore.at = Date.now(); noteStore.count = Object.values(noteStore.rooms).reduce((a: number, v: any) => a + v.length, 0); try { localStorage.setItem(NK, JSON.stringify({ saved: noteStore.at, rooms: noteStore.rooms, count: noteStore.count })); } catch (e) {} window.dispatchEvent(new Event('hub-page')); } return c; }
