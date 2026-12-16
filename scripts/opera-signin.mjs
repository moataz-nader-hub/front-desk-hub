// Microsoft work sign-in with a one-time code or Authenticator number match supplied by the caller.
// A person must approve the number in Microsoft Authenticator; this code never approves prompts itself.
export async function signIn(page, user, pass, getCode, setNumberMatchStatus, now = Date.now) {
  const vis = async (sel) => { const l = page.locator(sel); for (let i = 0, n = Math.min(await l.count().catch(() => 0), 20); i < n; i++) if (await l.nth(i).isVisible().catch(() => false)) return l.nth(i); return null; };
  const press = async () => { const b = await vis('#idSIButton9, input[type=submit], button[type=submit]'); if (b) await b.click(); };
  const numberMatchChallenge = async () => {
    const display = await vis('#idRichContext_DisplaySign, [id*="DisplaySign"]');
    const body = await page.locator('body').innerText().catch(() => '');
    const prompt = /approve sign[\s-]?in request|enter[\s\S]{0,80}number[\s\S]{0,80}(?:authenticator|sign[\s-]?in)|(?:authenticator|phone app)[\s\S]{0,80}(?:number|match|approve)|number[\s\S]{0,80}(?:authenticator|sign[\s-]?in)|match[\s\S]{0,40}number/i.test(body);
    if (!display && !prompt) return null;
    let number = display ? (await display.innerText().catch(() => '')).match(/(?:^|\D)(\d{2})(?:\D|$)/)?.[1] : null;
    if (!number && prompt) {
      const promptAt = body.search(/approve sign[\s-]?in request|enter[\s\S]{0,80}number|(?:authenticator|phone app)[\s\S]{0,80}(?:number|match|approve)|match[\s\S]{0,40}number/i);
      const near = body.slice(Math.max(0, promptAt - 80), promptAt + 240);
      number = near.match(/(?:^|\D)(\d{2})(?:\D|$)/)?.[1] || null;
    }
    return { number };
  };
  const waitForNumberMatch = async (challenge) => {
    if (!challenge.number) throw new Error('Authenticator number-match prompt detected but its number could not be read');
    if (!setNumberMatchStatus) throw new Error('Authenticator number-match approval is unavailable');
    let number = challenge.number;
    await setNumberMatchStatus(number);
    const deadline = now() + 4 * 60 * 1000;
    while (now() < deadline) {
      await page.waitForTimeout(1500);
      const body = await page.locator('body').innerText().catch(() => '');
      if (/request was denied|denied the sign[\s-]?in request|you denied|you rejected the request/i.test(body)) throw new Error('Authenticator sign-in request was denied');
      const next = await numberMatchChallenge();
      if (!next) { await setNumberMatchStatus(null); return; }
      if (next.number && next.number !== number) { number = next.number; await setNumberMatchStatus(number); }
    }
    throw new SignInDiagnosticError('MFA_APPROVAL_TIMEOUT');
  };
  let sentCode = 0, last = '', authSubmitted = false;
  for (let step = 0; step < 80; step++) {
    await page.waitForTimeout(700);
    if (/oraclecloud\.com/i.test(page.url()) && !/login|signin|sso|idcs/i.test(page.url()) && await vis('[id*="pt1:"], a[id*="ode_pg_sdbr_"]')) return true;
    const userField = await vis('input[name=loginfmt]');
    const passwordField = await vis('input[name=passwd]');
    if (authSubmitted && (userField || passwordField)) {
      const body = await page.locator('body').innerText().catch(() => '');
      if (credentialRejectionCategory(body) === 'CREDENTIALS_REJECTED') throw new SignInDiagnosticError('CREDENTIALS_REJECTED');
    }
    let e = userField; if (e && last !== 'u' + page.url()) { last = 'u' + page.url(); await e.fill(user); authSubmitted = true; await press(); continue; }
    e = passwordField; if (e && last !== 'p' + page.url()) { last = 'p' + page.url(); await e.fill(pass); authSubmitted = true; await press(); continue; }
    e = await vis('input[name=otc]'); if (e) { if (++sentCode > 2) throw new Error('code not accepted'); await e.fill(await getCode()); await press(); await page.waitForTimeout(2500); continue; }
    const challenge = await numberMatchChallenge(); if (challenge) { await waitForNumberMatch(challenge); continue; }
    const alt = await vis('[data-value=PhoneAppOTP], a:text-matches("use a verification code","i"), a:text-matches("sign in another way|other ways","i")'); if (alt) { await alt.click(); continue; }
    const stay = await vis('#idBtn_Back'); if (stay) { await stay.click(); continue; }
    const sso = await vis('button:text-matches("^Sign in with Microsoft$","i"), a:text-matches("^Sign in with Microsoft$","i")'); if (sso) { await sso.click(); continue; }
  }
  throw new SignInDiagnosticError('UNSUPPORTED_SIGNIN_PROMPT');
}

const SIGNIN_DIAGNOSTIC_CATEGORIES = new Set(['MFA_APPROVAL_TIMEOUT', 'CREDENTIALS_REJECTED', 'UNSUPPORTED_SIGNIN_PROMPT', 'UNKNOWN']);
const CREDENTIAL_REJECTION_MARKERS = [
  'your account or password is incorrect',
  'your password is incorrect',
  "we couldn't find an account with that username",
  "that microsoft account doesn't exist",
];
export class SignInDiagnosticError extends Error {
  constructor(category) {
    super('OPERA sign-in failed');
    this.category = SIGNIN_DIAGNOSTIC_CATEGORIES.has(category) ? category : 'UNKNOWN';
  }
}
export function safeSignInFailureCategory(error) {
  return error instanceof SignInDiagnosticError && SIGNIN_DIAGNOSTIC_CATEGORIES.has(error.category) ? error.category : 'UNKNOWN';
}
export function credentialRejectionCategory(text) {
  if (typeof text !== 'string') return 'UNKNOWN';
  const normalized = text.toLowerCase();
  return CREDENTIAL_REJECTION_MARKERS.some((marker) => normalized.includes(marker)) ? 'CREDENTIALS_REJECTED' : 'UNKNOWN';
}
