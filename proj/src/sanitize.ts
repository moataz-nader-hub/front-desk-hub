// @ts-nocheck
// Phase 7 safeguard 1: ONE shared sanitizer for everything that leaves the
// device. Every sync/AI boundary (device sync, assistant relay, cloud sync,
// ask-assistant) runs its payload through here, so no guest name or direct
// guest identifier (email, phone, passport, nationality, address...) can
// travel, even if a future payload builder adds one by mistake.
// Local on-device storage and display are NOT touched by this module: names
// stay on the device, they just never leave it.
// This module imports nothing on purpose, so any file can use it without
// creating an import cycle.

// Keys that identify a guest directly. Values under these keys are dropped
// at the sync boundary, at any depth. Operational fields (room, status,
// dates, counts, rate, balance, confirmation reference) are kept: the sync
// design keys records by room/confirmation and carries no names.
const GUEST_KEY_RE = /(^|_)(name|guestname|fullname|guest|email|e-mail|phone|mobile|telephone|passport|nationality|country|countrycode|address|dob|birth|cardnum|cardno|cardnumber|cvv|cvc|pan|expiry|expir|authcode|approvalcode)(_|$)/i;
const GUEST_KEYS = new Set(['name', 'nameraw', 'guestname', 'fullname', 'guest', 'title', 'email', 'phone', 'mobile', 'tel', 'passport', 'nationality', 'country', 'countrycode', 'address', 'dob', 'birthdate', 'cardnum', 'cardnumber', 'cvv', 'cvc', 'pan', 'expiry', 'expir', 'authcode', 'approvalcode', 'membername', 'contact']);
const isGuestKey = (k) => GUEST_KEYS.has(String(k).toLowerCase()) || GUEST_KEY_RE.test(String(k));

// Deep-strip guest-identifying keys from any payload shape (objects, arrays,
// nested objects). Returns a new value; the input is not modified.
export function stripGuestIds(v, depth) {
  const d = depth || 0; if (d > 8 || v == null) return v;
  if (Array.isArray(v)) return v.map((x) => stripGuestIds(x, d + 1));
  if (typeof v === 'object') {
    const o = {};
    Object.keys(v).forEach((k) => { if (!isGuestKey(k)) o[k] = stripGuestIds(v[k], d + 1); });
    return o;
  }
  return v;
}

// Name tokens of guests known on THIS device, read from the persisted
// on-device name store (hub.names.v1, written by opera.tsx persistNames).
// Used only to mask free text before it leaves; the store itself never leaves.
export function deviceNameTokens() {
  const set = new Set();
  const add = (v) => { String(v == null ? '' : v).split(/[\s,.\-/]+/).forEach((w) => { if (w.length >= 3) set.add(w.toLowerCase()); }); };
  try {
    if (typeof localStorage === 'undefined') return set;
    const o = JSON.parse(localStorage.getItem('hub.names.v1') || 'null'); if (!o) return set;
    Object.keys(o.lists || {}).forEach((k) => { const L = o.lists[k]; (L && (L.baseRows || L.rows || []).concat(L.ciRows || [])).forEach((r) => { add(r && r.name); add(r && r.nameRaw); add(r && r.guestName); }); });
    (o.guests || []).forEach((e) => { if (Array.isArray(e) && e[1]) { add(e[1].guestName); add(e[1].name); } });
  } catch (e) {}
  return set;
}

const escRe = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Mask free text before it leaves the device: emails, phone/long numbers,
// and the names of guests known on this device become placeholders.
export function maskFreeText(t, extraTokens) {
  let s = String(t == null ? '' : t).replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]').replace(/\+?\d[\d\s().-]{6,}\d/g, '[number]');
  const set = extraTokens && extraTokens.size ? extraTokens : deviceNameTokens();
  if (set.size) { try { const re = new RegExp('(^|[^\\p{L}])(' + Array.from(set).sort((a, b) => b.length - a.length).slice(0, 400).map(escRe).join('|') + ')(?=$|[^\\p{L}])', 'giu'); s = s.replace(re, '$1[name]'); } catch (e) {} }
  return s;
}

// Free-text carrying keys whose string values get masked (user-typed text).
const TEXT_KEY_RE = /^(text|note|notes|label|title|chat|message|body|desc|description)$/i;
function maskTextValues(v, toks, depth) {
  const d = depth || 0; if (d > 8 || v == null) return v;
  if (Array.isArray(v)) return v.map((x) => maskTextValues(x, toks, d + 1));
  if (typeof v === 'object') { const o = {}; Object.keys(v).forEach((k) => { const x = v[k]; o[k] = typeof x === 'string' && TEXT_KEY_RE.test(k) ? maskFreeText(x, toks) : maskTextValues(x, toks, d + 1); }); return o; }
  return v;
}

// The one entry point for sync boundaries: strip guest-identifying keys at
// any depth, and (unless opts.maskText === false) mask user-typed free text
// under text-like keys. Cloud round-trip state uses maskText:false so the
// user's own notes come back unchanged; key stripping still applies.
export function sanitizeForSync(payload, opts) {
  const stripped = stripGuestIds(payload);
  if (opts && opts.maskText === false) return stripped;
  return maskTextValues(stripped, (opts && opts.tokens) || deviceNameTokens());
}
