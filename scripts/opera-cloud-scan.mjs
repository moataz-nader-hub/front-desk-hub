// Cloud OPERA scan (read-only). Inert unless every secret below is set in the repo's Actions secrets.
// Passwords, keys and guest names are never written in this repo, in logs, or in artifacts.
// Output is an allowlist: counts only (no names, no room numbers). Anything else is dropped before it leaves this file.
// A one-time code is typed in the Hub if requested; Authenticator match numbers are shown there for manual approval. No stored TOTP secret.
import { pathToFileURL } from 'node:url';
import { safeSignInFailureCategory } from './opera-signin.mjs';

const REQUIRED = ['OPERA_URL', 'OPERA_USER', 'OPERA_PASS', 'HUB_EMAIL', 'HUB_PASS'];
const CODE_WAIT_MS = 4 * 60 * 1000; // how long a one-time code or Authenticator approval request remains valid

// Allowlist: only these shapes can leave the job.
export function safeResult(r) {
  const n = (v) => (Number.isInteger(v) && v >= 0 && v < 5000 ? v : 0);
  const rooms = (a) => (Array.isArray(a) ? a.map(String).filter((s) => /^\d{4}$/.test(s)).slice(0, 600) : []);
  const out = { v: 1, at: Date.now(), property: String(r.property || '').replace(/[^A-Z0-9]/gi, '').slice(0, 12).toUpperCase(), businessDate: /^\d{4}-\d{2}-\d{2}$/.test(r.businessDate || '') ? r.businessDate : '', state: ['done', 'partial', 'failed'].includes(r.state) ? r.state : 'failed', lists: {} };
  for (const k of ['arrivals', 'departures', 'inhouse']) { const l = (r.lists || {})[k]; if (l) out.lists[k] = { total: n(l.total), read: n(l.read), withRoom: n(l.withRoom), noRoom: n(l.total) >= n(l.withRoom) ? n(l.total) - n(l.withRoom) : 0 }; }
  return out;
}

// Hub relay: private docs under users/{uid}/cloudscan/{status,code,result} in the user's Firebase project. No names are sent.
// Codes are deleted after use and the temporary match number is cleared after approval; neither is printed.
let HUB = null;
const HUB_AUTH_ERROR_CODES = new Set([
  'API_KEY_INVALID', 'API_KEY_SERVICE_BLOCKED', 'CONFIGURATION_NOT_FOUND',
  'INVALID_EMAIL', 'INVALID_LOGIN_CREDENTIALS', 'MISSING_EMAIL', 'MISSING_PASSWORD',
  'OPERATION_NOT_ALLOWED', 'PASSWORD_LOGIN_DISABLED', 'PROJECT_NOT_FOUND',
]);
const UNKNOWN_HUB_AUTH_ERROR_CODE = 'UNKNOWN';
export function safeFirebaseAuthErrorCode(body) {
  let payload = body;
  if (typeof body === 'string') {
    try { payload = JSON.parse(body); } catch { payload = null; }
  }
  const code = payload?.error?.message;
  return typeof code === 'string' && HUB_AUTH_ERROR_CODES.has(code) ? code : UNKNOWN_HUB_AUTH_ERROR_CODE;
}
export class HubSignInError extends Error {
  constructor(status, code = UNKNOWN_HUB_AUTH_ERROR_CODE) {
    super('Hub sign-in failed');
    this.status = Number.isInteger(status) && status >= 100 && status <= 599 ? status : null;
    this.code = HUB_AUTH_ERROR_CODES.has(code) ? code : UNKNOWN_HUB_AUTH_ERROR_CODE;
  }
}
export function hubAuthKey(config, serverKey = process.env.HUB_SERVER_API_KEY) {
  return serverKey || /apiKey:\s*'([^']+)'/.exec(config)?.[1];
}
async function hub() {
  if (HUB) return HUB;
  const fs = await import('node:fs'); const cfg = fs.readFileSync(new URL('../proj/src/firebase-config.ts', import.meta.url), 'utf8');
  const key = hubAuthKey(cfg), proj = /projectId:\s*'([^']+)'/.exec(cfg)?.[1];
  const response = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + key, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: process.env.HUB_EMAIL, password: process.env.HUB_PASS, returnSecureToken: true }) });
  if (!response.ok) {
    let body = null;
    try { body = await response.json(); } catch {}
    throw new HubSignInError(response.status, safeFirebaseAuthErrorCode(body));
  }
  const a = await response.json();
  if (!a.idToken) throw new HubSignInError();
  const base = `https://firestore.googleapis.com/v1/projects/${proj}/databases/(default)/documents/users/${a.localId}/cloudscan/`;
  const h = { authorization: 'Bearer ' + a.idToken, 'content-type': 'application/json' };
  HUB = {
    put: async (name, obj) => { const r = await fetch(base + name, { method: 'PATCH', headers: h, body: JSON.stringify({ fields: { j: { stringValue: JSON.stringify(obj) } } }) }); if (!r.ok) throw new Error('Hub write failed ' + r.status); },
    get: async (name) => { const r = await fetch(base + name, { headers: h }); if (!r.ok) return null; const d = await r.json(); try { return JSON.parse(d.fields.j.stringValue); } catch { return null; } },
    del: async (name) => { await fetch(base + name, { method: 'DELETE', headers: h }); },
  };
  return HUB;
}

// The Hub carries MFA prompts. Verify its authentication before opening OPERA;
// expose only a known-safe HTTP status, never an arbitrary error or response body.
export async function checkHubSignIn(connect = hub) {
  try { await connect(); return null; }
  catch (e) {
    const status = e instanceof HubSignInError ? e.status : null;
    const code = e instanceof HubSignInError ? e.code : UNKNOWN_HUB_AUTH_ERROR_CODE;
    return 'Cloud scan stopped: Hub sign-in failed' + (status ? ' (HTTP ' + status + ', Firebase code ' + code + ')' : ' (Firebase code ' + code + ')') + '.';
  }
}
export function scanFailureMessage(stage, error) {
  if (stage === 'sign-in') return 'Scan failed during sign-in (' + safeSignInFailureCategory(error) + '). Details are withheld to protect report data.';
  return 'Scan failed during ' + stage + '. Details are withheld to protect report data.';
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
async function numberMatchStatus(number) {
  const H = await hub();
  if (number == null) { await H.put('status', { state: 'working', at: Date.now() }); return; }
  if (!/^\d{2}$/.test(String(number))) throw new Error('invalid Authenticator match number');
  const at = Date.now();
  await H.put('status', { state: 'need-approval', number: String(number), at, expiresAt: at + CODE_WAIT_MS });
}
async function hubPublish(result) { const H = await hub(); await H.put('result', result); await H.put('status', { state: result.state, at: Date.now() }); await H.del('code'); }

async function main() {
  const missing = REQUIRED.filter((k) => !process.env[k]);
  if (missing.length) { console.log('Cloud scan is inactive: ' + missing.length + ' required secret(s) not set. Nothing was run.'); return; }
  // The link is typed per run, so check it before any credential is typed into a page: https, and a known OPERA/Accor/Microsoft sign-in host.
  let u; try { u = new URL(process.env.OPERA_URL); } catch { u = null; }
  if (!u || u.protocol !== 'https:' || !/(^|\.)(oraclecloud\.com|oraclehospitality\.[a-z.]+|accor\.com)$/i.test(u.hostname)) { console.log('Scan stopped: the link is not an https OPERA Cloud address. Nothing was run.'); return; }
  const hubError = await checkHubSignIn();
  if (hubError) { console.log(hubError); process.exitCode = 1; return; }
  const { chromium } = await import('playwright-core');
  const launchOptions = { executablePath: process.env.CHROME_PATH, headless: true };
  if (process.platform === 'linux') launchOptions.args = ['--no-sandbox'];
  const b = await chromium.launch(launchOptions);
  let result = { property: '', state: 'failed', lists: {} };
  let stage = 'open-page';
  try {
    const page = await (await b.newContext({ viewport: { width: 1400, height: 900 } })).newPage(); page.setDefaultTimeout(20000);
    await page.goto(process.env.OPERA_URL, { waitUntil: 'domcontentloaded' });
    stage = 'sign-in';
    const { signIn } = await import('./opera-signin.mjs');
    await signIn(page, process.env.OPERA_USER, process.env.OPERA_PASS, codeFromHub, numberMatchStatus);
    stage = 'read-arrivals';
    const { readLists } = await import('./opera-read.mjs');
    result = { ...result, ...(await readLists(page)) };
  } catch (e) { console.log(scanFailureMessage(stage, e)); }
  finally { await b.close(); if (HUB) await HUB.del('code').catch(() => {}); }
  const safe = safeResult(result);
  try { await hubPublish(safe); }
  catch { console.log('Cloud scan failed while publishing its result to the Hub.'); process.exitCode = 1; return; }
  console.log('Scan ' + safe.state + '. ' + Object.entries(safe.lists).map(([k, l]) => k + ' ' + l.read + '/' + l.total).join(', '));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => { console.log('Scan stopped.'); process.exit(1); });
