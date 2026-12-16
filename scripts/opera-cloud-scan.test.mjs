import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { checkHubSignIn, HubSignInError, hubAuthKey } from './opera-cloud-scan.mjs';

test('Hub uses a supplied server key before the browser key', () => {
  assert.equal(hubAuthKey("apiKey: 'browser-key'", 'server-key'), 'server-key');
});

test('Hub retains its existing browser-key fallback when no server key is supplied', () => {
  assert.equal(hubAuthKey("apiKey: 'browser-key'", ''), 'browser-key');
});

test('Hub preflight succeeds when authentication succeeds', async () => {
  assert.equal(await checkHubSignIn(async () => ({})), null);
});

test('Hub preflight reports only a safe HTTP status on authentication failure', async () => {
  const result = await checkHubSignIn(async () => { throw new HubSignInError(403); });
  assert.equal(result, 'Cloud scan stopped: Hub sign-in failed (HTTP 403).');
});

test('Hub preflight withholds arbitrary error details', async () => {
  const result = await checkHubSignIn(async () => { throw new Error('private account or network details'); });
  assert.equal(result, 'Cloud scan stopped: Hub sign-in failed.');
});

test('Hub preflight rejects non-HTTP status values', async () => {
  const result = await checkHubSignIn(async () => { throw new HubSignInError('private details'); });
  assert.equal(result, 'Cloud scan stopped: Hub sign-in failed.');
});

test('manual workflow passes the dedicated Hub server key', async () => {
  const workflow = await readFile(new URL('../.github/workflows/opera-cloud-scan.yml', import.meta.url), 'utf8');
  assert.match(workflow, /HUB_SERVER_API_KEY:\s*\$\{\{\s*secrets\.HUB_SERVER_API_KEY\s*\}\}/);
});

test('Hub authentication is checked before importing or launching the browser', async () => {
  const source = await readFile(new URL('./opera-cloud-scan.mjs', import.meta.url), 'utf8');
  const preflight = source.indexOf('const hubError = await checkHubSignIn();');
  const browserImport = source.indexOf("await import('playwright-core')");
  const browserLaunch = source.indexOf('await chromium.launch(');
  assert.ok(preflight >= 0 && preflight < browserImport && browserImport < browserLaunch);
  assert.match(source.slice(preflight, browserImport), /if \(hubError\).*return;/);
});
