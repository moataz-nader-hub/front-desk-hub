// @ts-nocheck
// Shoghli AI "teach memory". No model training: rules typed by the user are saved on this device and applied
// next time (offline answers, and added to the Gemini prompt when a key is typed in). No guest names (masked at save).
const TK = 'hub.teach.v1'; const MAX = 40;
export const teach: any = { rules: [] };
const save = () => { try { if (teach.rules.length) localStorage.setItem(TK, JSON.stringify(teach.rules)); else localStorage.removeItem(TK); } catch (e) {} };
(function load() { try { const o = JSON.parse(localStorage.getItem(TK) || '[]'); if (Array.isArray(o)) teach.rules = o.filter((r: any) => r && typeof r.text === 'string').slice(0, MAX); } catch (e) {} })();
export function addRule(text: string) { const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 220); if (!t) return false; if (teach.rules.some((r: any) => r.text.toLowerCase() === t.toLowerCase())) return true; teach.rules = [{ id: Date.now().toString(36), text: t, at: Date.now() }, ...teach.rules].slice(0, MAX); save(); window.dispatchEvent(new Event('hub-teach')); return true; }
export function removeRule(id: string) { teach.rules = teach.rules.filter((r: any) => r.id !== id); save(); window.dispatchEvent(new Event('hub-teach')); }
export function clearRules() { teach.rules = []; save(); window.dispatchEvent(new Event('hub-teach')); }
const STOP = new Set('the and for are was with that this from have has what when who how which any all not can does room rooms guest guests always never pay pays paid please about them they their will would should could than then there here into only also just over under'.split(' '));
const words = (s: string) => String(s || '').toLowerCase().split(/[^a-z0-9\u0600-\u06ff]+/).filter((w) => w.length >= 3 && !STOP.has(w));
export function rulesFor(q: string, n = 3) { const qw = new Set(words(q)); if (!qw.size) return []; return teach.rules.map((r: any) => ({ r, s: words(r.text).filter((w) => qw.has(w)).length })).filter((x: any) => x.s > 0).sort((a: any, b: any) => b.s - a.s).slice(0, n).map((x: any) => x.r); }
// Rules that mention a row's company or rate code (so "Company X pays by voucher" can mark that row).
export function ruleForRow(r: any) { const co = String(r.company || '').toLowerCase().replace(/^[a-z]-\s*/, '').trim(); const rc = String(r.rateCode || (typeof r.rate === 'string' && /^[A-Za-z][A-Za-z0-9]{2,}$/.test(r.rate) ? r.rate : '') || '').toLowerCase();
  return teach.rules.find((x: any) => { const t = x.text.toLowerCase(); return (co.length >= 4 && t.includes(co)) || (rc.length >= 4 && new RegExp('\\b' + rc + '\\b').test(t)); }) || null; }
export function mergeRules(list: any[]): number { let c = 0; (list || []).slice(0, MAX).forEach((r: any) => { if (!r || typeof r.text !== 'string') return; const t = r.text.replace(/\s+/g, ' ').trim().slice(0, 220); if (!t || teach.rules.some((x: any) => x.text.toLowerCase() === t.toLowerCase())) return; teach.rules = [...teach.rules, { id: String(r.id || Date.now().toString(36)).slice(0, 16), text: t, at: r.at || Date.now() }].slice(0, MAX); c++; }); if (c) { save(); window.dispatchEvent(new Event('hub-teach')); } return c; }
