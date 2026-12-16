import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { checkHubSignIn, HubSignInError, hubAuthKey, safeFirebaseAuthErrorCode, scanFailureMessage } from './opera-cloud-scan.mjs';
import { SignInDiagnosticError } from './opera-signin.mjs';

test('Firebase auth diagnostic preserves only allowlisted error identifiers', () => {
  assert.equal(safeFirebaseAuthErrorCode({ error: { message: 'INVALID_LOGIN_CREDENTIALS' } }), 'INVALID_LOGIN_CREDENTIALS');
  assert.equal(safeFirebaseAuthErrorCode('{"error":{"message":"API_KEY_SERVICE_BLOCKED"}}'), 'API_KEY_SERVICE_BLOCKED');
});

test('Firebase auth diagnostic reduces unknown and malformed error responses to UNKNOWN', () => {
  const privateText = 'user@example.com private-password api-key-token';
  for (const body of [
    { error: { message: privateText } },
    { error: { message: 'SOME_UNLISTED_CODE' } },
    { error: { message: 'EMAIL_NOT_FOUND' } },
    { error: { message: 'USER_DISABLED' } },
    'not-json',
    null,
  ]) {
    assert.equal(safeFirebaseAuthErrorCode(body), 'UNKNOWN');
  }
});

test('Hub uses a supplied server key before the browser key', () => {
  assert.equal(hubAuthKey("apiKey: 'browser-key'", 'server-key'), 'server-key');
});

test('Hub retains its existing browser-key fallback when no server key is supplied', () => {
  assert.equal(hubAuthKey("apiKey: 'browser-key'", ''), 'browser-key');
});

test('Hub preflight succeeds when authentication succeeds', async () => {
  assert.equal(await checkHubSignIn(async () => ({})), null);
});

test('Hub preflight reports HTTP status and an allowlisted Firebase error code', async () => {
  const code = safeFirebaseAuthErrorCode({ error: { message: 'INVALID_LOGIN_CREDENTIALS' } });
  const result = await checkHubSignIn(async () => { throw new HubSignInError(400, code); });
  assert.equal(result, 'Cloud scan stopped: Hub sign-in failed (HTTP 400, Firebase code INVALID_LOGIN_CREDENTIALS).');
});

test('Hub preflight withholds arbitrary error details', async () => {
  const privateText = 'private account or network details';
  const result = await checkHubSignIn(async () => { throw new Error(privateText); });
  assert.equal(result, 'Cloud scan stopped: Hub sign-in failed (Firebase code UNKNOWN).');
  assert.equal(result.includes(privateText), false);
});

test('Hub preflight rejects non-HTTP status values', async () => {
  const result = await checkHubSignIn(async () => { throw new HubSignInError('private details'); });
  assert.equal(result, 'Cloud scan stopped: Hub sign-in failed (Firebase code UNKNOWN).');
});

test('scan failure logs only safe sign-in categories and suppresses arbitrary exception text', () => {
  assert.equal(scanFailureMessage('sign-in', new SignInDiagnosticError('MFA_APPROVAL_TIMEOUT')), 'Scan failed during sign-in (MFA_APPROVAL_TIMEOUT). Details are withheld to protect report data.');
  const privateText = 'password, page body, and private report details';
  const result = scanFailureMessage('sign-in', new Error(privateText));
  assert.equal(result, 'Scan failed during sign-in (UNKNOWN). Details are withheld to protect report data.');
  assert.equal(result.includes(privateText), false);
  assert.equal(scanFailureMessage('read-arrivals', new Error(privateText)), 'Scan failed during read-arrivals. Details are withheld to protect report data.');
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

test('OPERA dispatch stays manual, owner-gated, and pinned to the repository default branch', async () => {
  const workflow = await readFile(new URL('../.github/workflows/opera-cloud-scan.yml', import.meta.url), 'utf8');
  assert.match(workflow, /on:\s*\n\s+workflow_dispatch:/);
  assert.doesNotMatch(workflow, /^\s{2}(?:pull_request|schedule):/m);
  assert.match(workflow, /github\.repository == 'moataz-nader-hub\/front-desk-hub'/);
  assert.match(workflow, /github\.actor == 'moataz-nader-hub'/);
  assert.match(workflow, /github\.ref == format\('refs\/heads\/\{0\}', github\.event\.repository\.default_branch\)/);
  assert.match(workflow, /runs-on:\s*\[self-hosted, windows, x64, opera-uae\]/);
});

test('Windows workflow locates Chrome and scan startup uses platform-safe file URLs', async () => {
  const workflow = await readFile(new URL('../.github/workflows/opera-cloud-scan.yml', import.meta.url), 'utf8');
  const source = await readFile(new URL('./opera-cloud-scan.mjs', import.meta.url), 'utf8');
  assert.match(workflow, /name: Locate installed Chrome/);
  assert.match(workflow, /CHROME_PATH=\$\(\$paths\[0\]\)/);
  assert.match(source, /pathToFileURL\(process\.argv\[1\]\)\.href/);
  assert.match(source, /process\.platform === 'linux'/);
});
