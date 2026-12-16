import test from 'node:test';
import assert from 'node:assert/strict';
import { credentialRejectionCategory, safeSignInFailureCategory, SignInDiagnosticError, signIn } from './opera-signin.mjs';

function fixture({ display = '42', body = 'Approve sign-in request. Enter the number shown in Microsoft Authenticator.', denied = false, usernameInput = false, passwordInput = false, approveOnWait = true, onWait = () => {} } = {}) {
  let approved = false;
  const statuses = [];
  const element = (text) => ({
    count: async () => text == null ? 0 : 1,
    nth: () => ({
      isVisible: async () => text != null,
      innerText: async () => String(text ?? ''),
      click: async () => {},
      fill: async () => {},
    }),
    innerText: async () => String(text ?? ''),
  });
  const page = {
    url: () => approved && !denied ? 'https://hotel.oraclecloud.com/ACCOREN/operacloud/faces/OperaCloud' : 'https://login.microsoftonline.com/example',
    locator: (selector) => {
      if (selector === 'body') return { innerText: async () => approved ? (denied ? 'Your sign-in request was denied.' : '') : body };
      if (selector.includes('idRichContext_DisplaySign')) return element(approved ? null : display);
      if (selector === '[id*="pt1:"], a[id*="ode_pg_sdbr_"]') return element(approved && !denied ? 'menu' : null);
      if (selector === 'input[name=loginfmt]') return element(usernameInput ? 'email' : null);
      if (selector === 'input[name=passwd]') return element(passwordInput ? 'password' : null);
      return element(null);
    },
    waitForTimeout: async (ms) => { onWait(ms); if (ms === 1500 && approveOnWait) approved = true; },
  };
  return { page, statuses };
}

test('safe sign-in diagnostics preserve only the three named categories', () => {
  for (const category of ['MFA_APPROVAL_TIMEOUT', 'CREDENTIALS_REJECTED', 'UNSUPPORTED_SIGNIN_PROMPT']) {
    assert.equal(safeSignInFailureCategory(new SignInDiagnosticError(category)), category);
  }
  assert.equal(safeSignInFailureCategory(new SignInDiagnosticError('private details')), 'UNKNOWN');
  assert.equal(safeSignInFailureCategory(new Error('MFA_APPROVAL_TIMEOUT user@example.com')), 'UNKNOWN');
  assert.equal(safeSignInFailureCategory({ category: 'CREDENTIALS_REJECTED' }), 'UNKNOWN');
});

test('credential rejection requires a known fixed marker', () => {
  assert.equal(credentialRejectionCategory('Your account or password is incorrect.'), 'CREDENTIALS_REJECTED');
  assert.equal(credentialRejectionCategory("That Microsoft account doesn't exist."), 'CREDENTIALS_REJECTED');
  assert.equal(credentialRejectionCategory('Invalid username or password for user@example.com'), 'UNKNOWN');
  assert.equal(credentialRejectionCategory(null), 'UNKNOWN');
});

test('relays the Authenticator match number, waits for approval, then clears it', async () => {
  const { page, statuses } = fixture();
  const ok = await signIn(page, 'user', 'pass', async () => '000000', async (n) => statuses.push(n));
  assert.equal(ok, true);
  assert.deepEqual(statuses, ['42', null]);
});

test('parses a displayed number from the prompt text if the dedicated element is absent', async () => {
  const { page, statuses } = fixture({ display: null, body: 'Approve sign-in request. Enter the number shown in Microsoft Authenticator: 57' });
  const ok = await signIn(page, 'user', 'pass', async () => '000000', async (n) => statuses.push(n));
  assert.equal(ok, true);
  assert.deepEqual(statuses, ['57', null]);
});

test('fails closed if the prompt has no readable number', async () => {
  const { page, statuses } = fixture({ display: null });
  await assert.rejects(signIn(page, 'user', 'pass', async () => '000000', async (n) => statuses.push(n)), /number could not be read/);
  assert.deepEqual(statuses, []);
});

test('does not proceed when Microsoft denies the Authenticator request', async () => {
  const { page, statuses } = fixture({ denied: true });
  await assert.rejects(signIn(page, 'user', 'pass', async () => '000000', async (n) => statuses.push(n)), /request was denied/);
  assert.deepEqual(statuses, ['42']);
});

test('reports the Authenticator approval timeout as MFA_APPROVAL_TIMEOUT', async () => {
  let now = 0;
  const { page } = fixture({ approveOnWait: false, onWait: (ms) => { now += ms; } });
  await assert.rejects(signIn(page, 'user', 'pass', async () => '000000', async () => {}, () => now), (e) => {
    assert.equal(safeSignInFailureCategory(e), 'MFA_APPROVAL_TIMEOUT');
    return true;
  });
});

test('categorizes an explicit credential-rejection marker without exposing page text', async () => {
  const { page } = fixture({ display: null, body: 'Your account or password is incorrect.', passwordInput: true });
  await assert.rejects(signIn(page, 'user', 'pass', async () => '000000', async () => {}), (e) => {
    assert.equal(safeSignInFailureCategory(e), 'CREDENTIALS_REJECTED');
    assert.equal(e.message, 'OPERA sign-in failed');
    return true;
  });
});

test('categorizes an unrecognized sign-in page as unsupported and suppresses its text', async () => {
  const { page } = fixture({ display: null, body: 'Unexpected page content.' });
  await assert.rejects(signIn(page, 'user', 'pass', async () => '000000', async () => {}), (e) => {
    assert.equal(safeSignInFailureCategory(e), 'UNSUPPORTED_SIGNIN_PROMPT');
    assert.equal(e.message, 'OPERA sign-in failed');
    return true;
  });
});
