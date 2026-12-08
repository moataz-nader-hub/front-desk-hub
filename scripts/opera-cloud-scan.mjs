// Cloud OPERA scan (read-only). Inert unless every secret below is set in the repo's Actions secrets.
// No password, key or guest name is ever written in this repo, in logs, or in artifacts.
// Output is an allowlist: counts only (no names, no room numbers). Anything else is dropped before it leaves this file.
// Sign-in code: typed by him in the Hub each run, no stored TOTP secret. Approach modeled on https://github.com/ahmed0088/Depature-Tool (MIT, see docs/NOTICE-scan.txt); code here is original.

const REQUIRED = ['OPERA_URL', 'OPERA_USER', 'OPERA_PASS', 'HUB_EMAIL', 'HUB_PASS'];
const CODE_WAIT_MS = 4 * 60 * 1000; // how long the worker waits for the one-time code typed in the Hub

// Allowlist: only these shapes can leave the job.
export function safeResult(r) {
  const n = (v) => (Number.isInteger(v) && v >= 0 && v < 5000 ? v : 0);
  const rooms = (a) => (Array.isArray(a) ? a.map(String).filter((s) => /^\d{4}$/.test(s)).slice(0, 600) : []);
  const out = { v: 1, at: Date.now(), property: String(r.property || '').replace(/[^A-Z0-9]/gi, '').slice(0, 12).toUpperCase(), businessDate: /^\d{4}-\d{2}-\d{2}$/.test(r.businessDate || '') ? r.businessDate : '', state: ['done', 'partial', 'failed'].includes(r.state) ? r.state : 'failed', lists: {} };
  for (const k of ['arrivals', 'departures', 'inhouse']) { const l = (r.lists || {})[k]; if (l) out.lists[k] = { total: n(l.total), read: n(l.read), withRoom: n(l.withRoom), noRoom: n(l.total) >= n(l.withRoom) ? n(l.total) - n(l.withRoom) : 0 }; }
  return out;
}

// Hub relay: plain docs under users/{uid}/cloudscan/{status,code,result} in his own Firebase project. No names, no secrets except the
// one-time code, which is deleted right after it is read and is never printed.
let HUB = null;
async function hub() {
  if (HUB) return HUB;
  const fs = await import('node:fs'); const cfg = fs.readFileSync(new URL('../proj/src/firebase-config.ts', import.meta.url), 'utf8');
  const key = /apiKey:\s*'([^']+)'/.exec(cfg)?.[1], proj = /projectId:\s*'([^']+)'/.exec(cfg)?.[1];
  const a = await (await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + key, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: process.env.HUB_EMAIL, password: process.env.HUB_PASS, returnSecureToken: true }) })).json();
  if (!a.idToken) throw new Error('Hub sign-in failed');
  const base = `https://firestore.googleapis.com/v1/projects/${proj}/databases/(default)/documents/users/${a.localId}/cloudscan/`;
  const h = { authorization: 'Bearer ' + a.idToken, 'content-type': 'application/json' };
  HUB = {
    put: async (name, obj) => { const r = await fetch(base + name, { method: 'PATCH', headers: h, body: JSON.stringify({ fields: { j: { stringValue: JSON.stringify(obj) } } }) }); if (!r.ok) throw new Error('Hub write failed ' + r.status); },
    get: async (name) => { const r = await fetch(base + name, { headers: h }); if (!r.ok) return null; const d = await r.json(); try { return JSON.parse(d.fields.j.stringValue); } catch { return null; } },
    del: async (name) => { await fetch(base + name, { method: 'DELETE', headers: h }); },
  };
  return HUB;
}
// Waits for a six-digit code typed in the Hub after the worker asked for it. A code is accepted once, only if it was typed after the ask and is under 2 minutes old.
async function codeFromHub() {
  const H = await hub(); const asked = Date.now();
  await H.del('code'); await H.put('status', { state: 'need-code', at: asked, expiresAt: asked + CODE_WAIT_MS });
  while (Date.now() - asked < CODE_WAIT_MS) {
    await new Promise((r) => setTimeout(r, 3000));
    const c = await H.get('code');
    if (c && /^\d{6}$/.test(String(c.code || '')) && c.at >= asked && Date.now() - c.at < 120000) { await H.del('code'); await H.put('status', { state: 'working', at: Date.now() }); return String(c.code); }
  }
  await H.del('code'); await H.put('status', { state: 'expired', at: Date.now() });
  throw new Error('no code arrived in time');
}
async function hubPublish(result) { const H = await hub(); await H.put('result', result); await H.put('status', { state: result.state, at: Date.now() }); await H.del('code'); }

async function main() {
  const missing = REQUIRED.filter((k) => !process.env[k]);
  if (missing.length) { console.log('Cloud scan is inactive: ' + missing.length + ' required secret(s) not set. Nothing was run.'); return; }
  // The link is typed per run, so check it before any credential is typed into a page: https, and a known OPERA/Accor/Microsoft sign-in host.
  let u; try { u = new URL(process.env.OPERA_URL); } catch { u = null; }
  if (!u || u.protocol !== 'https:' || !/(^|\.)(oraclecloud\.com|oraclehospitality\.[a-z.]+|accor\.com)$/i.test(u.hostname)) { console.log('Scan stopped: the link is not an https OPERA Cloud address. Nothing was run.'); return; }
  const { chromium } = await import('playwright-core');
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ['--no-sandbox'] });
  let result = { property: '', state: 'failed', lists: {} };
  try {
    const page = await (await b.newContext({ viewport: { width: 1400, height: 900 } })).newPage(); page.setDefaultTimeout(20000);
    await page.goto(process.env.OPERA_URL, { waitUntil: 'domcontentloaded' });
    const { signIn } = await import('./opera-signin.mjs');
    await signIn(page, process.env.OPERA_USER, process.env.OPERA_PASS, codeFromHub);
    const { readLists } = await import('./opera-read.mjs');
    result = { ...result, ...(await readLists(page)) };
  } catch (e) { console.log('Scan failed at: ' + String(e?.message || e).replace(/[^\w .:,-]/g, '').slice(0, 120)); }
  finally { await b.close(); if (HUB) await HUB.del('code').catch(() => {}); }
  const safe = safeResult(result);
  await hubPublish(safe);
  console.log('Scan ' + safe.state + '. ' + Object.entries(safe.lists).map(([k, l]) => k + ' ' + l.read + '/' + l.total).join(', '));
}
if (process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href) main().catch((e) => { console.log('Scan stopped.'); process.exit(1); });
