import test from 'node:test';
import assert from 'node:assert/strict';
import { signIn } from './opera-signin.mjs';

function fixture({ display = '42', body = 'Approve sign-in request. Enter the number shown in Microsoft Authenticator.', denied = false } = {}) {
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
      return element(null);
    },
    waitForTimeout: async (ms) => { if (ms === 1500) approved = true; },
  };
  return { page, statuses };
}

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
