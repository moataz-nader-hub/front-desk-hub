import test from 'node:test';
import assert from 'node:assert/strict';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createWorker, OperaLaunchGuardCore, LAUNCH_COOLDOWN_MS } from '../src/worker-core.js';

const PROJECT = 'front-desk-hub-9cbfa';
const OWNER = 'motaznader28@gmail.com';
const OWNER_UID = 'xt8h1izNJuSTURcIwzxABw2EJfh2';
const ORIGIN = 'https://moataz-nader-hub.github.io';
const ISSUER = `https://securetoken.google.com/${PROJECT}`;
const NOW = Math.floor(Date.now() / 1000);
const { publicKey, privateKey } = await generateKeyPair('RS256', { modulusLength: 2048 });
const publicJwk = await exportJWK(publicKey);
publicJwk.kid = 'offline-test-key';
publicJwk.alg = 'RS256';
publicJwk.use = 'sig';
const jwks = createLocalJWKSet({ keys: [publicJwk] });

async function makeToken({ email = OWNER, email_verified = true, aud = PROJECT, iss = ISSUER, sub = OWNER_UID, auth_time = NOW, iat = NOW, exp = NOW + 3600 } = {}) {
  return new SignJWT({ email, email_verified, auth_time })
    .setProtectedHeader({ alg: 'RS256', kid: publicJwk.kid })
    .setIssuer(iss)
    .setAudience(aud)
    .setSubject(sub)
    .setIssuedAt(iat)
    .setExpirationTime(exp)
    .sign(privateKey);
}

function env(overrides = {}) {
  return {
    HUB_ORIGIN: ORIGIN,
    FIREBASE_PROJECT_ID: PROJECT,
    HUB_OWNER_EMAIL: OWNER,
    HUB_OWNER_UID: OWNER_UID,
    GITHUB_ACTIONS_TOKEN: 'test-only-not-a-real-token',
    ...overrides,
  };
}

function request(path = '/api/opera/dispatch', { method = 'POST', token, origin = ORIGIN, body } = {}) {
  const headers = new Headers({ origin });
  if (token) headers.set('authorization', `Bearer ${token}`);
  return new Request(`https://worker.test${path}`, { method, headers, ...(body === undefined ? {} : { body }) });
}

async function readJson(response) { return response.json(); }

test('health is read-only and does not call GitHub', async () => {
  let calls = 0;
  const worker = createWorker({ jwks, fetcher: async () => { calls++; throw new Error('unexpected'); } });
  const response = await worker.fetch(request('/health', { method: 'GET' }), env());
  assert.equal(response.status, 200);
  assert.deepEqual(await readJson(response), { ok: true });
  assert.equal(calls, 0);
});

test('rejects unapproved origin before token verification or dispatch', async () => {
  let calls = 0;
  const worker = createWorker({ jwks, fetcher: async () => { calls++; throw new Error('unexpected'); } });
  const response = await worker.fetch(request('/api/opera/dispatch', { origin: 'https://attacker.example' }), env());
  assert.equal(response.status, 403);
  assert.equal(calls, 0);
});

test('answers only the exact Hub preflight with narrow CORS headers', async () => {
  const worker = createWorker({ jwks, fetcher: async () => { throw new Error('unexpected'); } });
  const response = await worker.fetch(request('/api/opera/dispatch', { method: 'OPTIONS' }), env());
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('access-control-allow-origin'), ORIGIN);
  assert.equal(response.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
  assert.equal(response.headers.get('access-control-allow-headers'), 'Authorization');
});

test('rejects missing bearer token without dispatch', async () => {
  let calls = 0;
  const worker = createWorker({ jwks, fetcher: async () => { calls++; throw new Error('unexpected'); } });
  const response = await worker.fetch(request(), env());
  assert.equal(response.status, 401);
  assert.equal((await readJson(response)).error, 'unauthorized');
  assert.equal(calls, 0);
});

test('accepts an empty POST body represented by Content-Length zero, then rejects it for missing auth', async () => {
  let calls = 0;
  const worker = createWorker({ jwks, fetcher: async () => { calls++; throw new Error('unexpected'); } });
  const emptyPost = new Request('https://worker.test/api/opera/dispatch', {
    method: 'POST', headers: { origin: ORIGIN, 'content-length': '0' },
  });
  const response = await worker.fetch(emptyPost, env());
  assert.equal(response.status, 401);
  assert.equal((await readJson(response)).error, 'unauthorized');
  assert.equal(calls, 0);
});

test('rejects a different authenticated Hub email', async () => {
  let calls = 0;
  const worker = createWorker({ jwks, fetcher: async () => { calls++; throw new Error('unexpected'); } });
  const token = await makeToken({ email: 'staff@example.com' });
  const response = await worker.fetch(request(undefined, { token }), env());
  assert.equal(response.status, 403);
  assert.equal((await readJson(response)).error, 'forbidden');
  assert.equal(calls, 0);
});

test('accepts the exact owner UID even when Firebase email_verified is false', async () => {
  let calls = 0;
  const worker = createWorker({ jwks, replayGuard: { claim: async () => true }, fetcher: async () => { calls++; return new Response(null, { status: 204 }); } });
  const token = await makeToken({ email_verified: false });
  const response = await worker.fetch(request(undefined, { token }), env());
  assert.equal(response.status, 202);
  assert.equal(calls, 1);
});

test('rejects wrong Firebase audience or issuer', async () => {
  const worker = createWorker({ jwks, fetcher: async () => { throw new Error('unexpected'); } });
  const wrongAudience = await makeToken({ aud: 'other-project' });
  const responseAudience = await worker.fetch(request(undefined, { token: wrongAudience }), env());
  assert.equal(responseAudience.status, 401);
  const wrongIssuer = await makeToken({ iss: 'https://securetoken.google.com/other-project' });
  const responseIssuer = await worker.fetch(request(undefined, { token: wrongIssuer }), env());
  assert.equal(responseIssuer.status, 401);
});

test('valid owner token dispatches exactly the fixed workflow, branch, OPERA URL, and second account', async () => {
  const token = await makeToken();
  const requests = [];
  const worker = createWorker({ jwks, replayGuard: { claim: async () => true }, fetcher: async (url, init) => {
    requests.push({ url, init });
    return new Response(null, { status: 204 });
  } });
  const response = await worker.fetch(request(undefined, { token }), env());
  assert.equal(response.status, 202);
  assert.deepEqual(await readJson(response), { ok: true, state: 'dispatched' });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://api.github.com/repos/moataz-nader-hub/front-desk-hub/actions/workflows/opera-cloud-scan.yml/dispatches');
  assert.equal(requests[0].init.method, 'POST');
  assert.equal(requests[0].init.redirect, 'manual');
  assert.equal(requests[0].init.headers.authorization, 'Bearer test-only-not-a-real-token');
  assert.equal(requests[0].init.headers['x-github-api-version'], '2022-11-28');
  assert.deepEqual(JSON.parse(requests[0].init.body), {
    ref: 'main',
    inputs: {
      opera_url: 'https://accorce2.oraclehospitality.eu-frankfurt-1.ocs.oraclecloud.com/ACCOREN/operacloud/faces/opera-cloud-index/OperaCloud',
      account: 'second',
    },
  });
  assert.equal((await readJson(new Response(JSON.stringify({ status: response.status })))).status, 202);
});

test('sanitizes GitHub non-success responses and never forwards upstream body', async () => {
  const token = await makeToken();
  const worker = createWorker({ jwks, replayGuard: { claim: async () => true }, fetcher: async () => new Response('sensitive upstream detail', { status: 403 }) });
  const response = await worker.fetch(request(undefined, { token }), env());
  assert.equal(response.status, 503);
  assert.deepEqual(await readJson(response), { error: 'dispatch_unavailable' });
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('requires a configured server-side GitHub secret and a body-free dispatch request', async () => {
  const token = await makeToken();
  const worker = createWorker({ jwks, fetcher: async () => new Response(null, { status: 204 }) });
  const missingSecret = await worker.fetch(request(undefined, { token }), env({ GITHUB_ACTIONS_TOKEN: '' }));
  assert.equal(missingSecret.status, 503);
  const withBody = await worker.fetch(request(undefined, { token, body: '{"account":"first"}' }), env());
  assert.equal(withBody.status, 400);
  assert.deepEqual(await readJson(withBody), { error: 'body_not_allowed' });
});


test('rejects a validly signed token with the wrong Firebase UID', async () => {
  const worker = createWorker({ jwks, fetcher: async () => { throw new Error('unexpected'); } });
  const token = await makeToken({ sub: 'another-uid' });
  const response = await worker.fetch(request(undefined, { token }), env());
  assert.equal(response.status, 403);
  assert.deepEqual(await readJson(response), { error: 'forbidden' });
});

test('rejects tokens with missing or inconsistent temporal claims', async () => {
  const worker = createWorker({ jwks, fetcher: async () => { throw new Error('unexpected'); } });
  const futureIssued = await makeToken({ iat: NOW + 60, exp: NOW + 3660 });
  assert.equal((await worker.fetch(request(undefined, { token: futureIssued }), env())).status, 401);
  const authAfterIssue = await makeToken({ auth_time: NOW + 30 });
  assert.equal((await worker.fetch(request(undefined, { token: authAfterIssue }), env())).status, 401);
  const expired = await makeToken({ iat: NOW - 7200, exp: NOW - 3600 });
  assert.equal((await worker.fetch(request(undefined, { token: expired }), env())).status, 401);
});

test('rejects a preflight that asks for a method or header outside the narrow contract', async () => {
  const worker = createWorker({ jwks, fetcher: async () => { throw new Error('unexpected'); } });
  const badMethod = new Request('https://worker.test/api/opera/dispatch', {
    method: 'OPTIONS', headers: { origin: ORIGIN, 'access-control-request-method': 'GET' },
  });
  assert.equal((await worker.fetch(badMethod, env())).status, 403);
  const badHeader = new Request('https://worker.test/api/opera/dispatch', {
    method: 'OPTIONS', headers: { origin: ORIGIN, 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization, x-test' },
  });
  assert.equal((await worker.fetch(badHeader, env())).status, 403);
});

test('uses an injected atomic replay guard and does not dispatch a duplicate token', async () => {
  let calls = 0;
  let claims = 0;
  const replayGuard = {
    async claim() {
      claims += 1;
      return claims === 1;
    },
  };
  const worker = createWorker({ replayGuard, jwks, fetcher: async () => { calls++; return new Response(null, { status: 204 }); } });
  const token = await makeToken();
  assert.equal((await worker.fetch(request(undefined, { token }), env())).status, 202);
  const duplicate = await worker.fetch(request(undefined, { token }), env());
  assert.equal(duplicate.status, 409);
  assert.deepEqual(await readJson(duplicate), { error: 'cooldown' });
  assert.equal(calls, 1);
});

test('fails closed when replay storage is unavailable', async () => {
  const worker = createWorker({ replayGuard: { claim: async () => { throw new Error('storage down'); } }, jwks, fetcher: async () => { throw new Error('unexpected'); } });
  const response = await worker.fetch(request(undefined, { token: await makeToken() }), env());
  assert.equal(response.status, 503);
  assert.deepEqual(await readJson(response), { error: 'service_unavailable' });
});

test('fails closed when the production Durable Object binding is unavailable', async () => {
  const worker = createWorker({ jwks, fetcher: async () => { throw new Error('must not dispatch'); } });
  const response = await worker.fetch(request(undefined, { token: await makeToken() }), env({ OPERA_LAUNCH_GUARD: undefined }));
  assert.equal(response.status, 503);
  assert.deepEqual(await readJson(response), { error: 'service_unavailable' });
});

test('atomic concurrent guard admits exactly one caller', async () => {
  let claimed = false;
  let calls = 0;
  const guard = {
    async claim() {
      if (claimed) return false;
      await Promise.resolve();
      if (claimed) return false;
      claimed = true;
      return true;
    },
  };
  const worker = createWorker({ jwks, replayGuard: guard, fetcher: async () => { calls++; return new Response(null, { status: 204 }); } });
  const token = await makeToken();
  const responses = await Promise.all(Array.from({ length: 8 }, () => worker.fetch(request(undefined, { token }), env())));
  assert.equal(responses.filter((response) => response.status === 202).length, 1);
  assert.equal(responses.filter((response) => response.status === 409).length, 7);
  assert.equal(calls, 1);
});

test('an upstream 429 consumes the cooldown and is not released', async () => {
  let claims = 0;
  const guard = { claim: async () => ++claims === 1 };
  const worker = createWorker({ jwks, replayGuard: guard, fetcher: async () => new Response('rate limited', { status: 429 }) });
  const token = await makeToken();
  assert.equal((await worker.fetch(request(undefined, { token }), env())).status, 503);
  assert.equal((await worker.fetch(request(undefined, { token }), env())).status, 409);
  assert.equal(claims, 2);
});

test('an upstream 409 consumes the cooldown and is not released', async () => {
  let claims = 0;
  const guard = { claim: async () => ++claims === 1 };
  const worker = createWorker({ jwks, replayGuard: guard, fetcher: async () => new Response('conflict', { status: 409 }) });
  const token = await makeToken();
  assert.equal((await worker.fetch(request(undefined, { token }), env())).status, 503);
  assert.equal((await worker.fetch(request(undefined, { token }), env())).status, 409);
  assert.equal(claims, 2);
});

test('OperaLaunchGuard performs one global SQLite claim under concurrent calls', async () => {
  let claimedAt = null;
  const storage = {
    sql: {
      exec(sql, now, expiry) {
        if (!/ON CONFLICT\(id\)/.test(sql)) return { toArray: () => [] };
        assert.match(sql, /ON CONFLICT\(id\)/);
        assert.match(sql, /RETURNING claimed_at/);
        if (claimedAt === null || claimedAt <= expiry) {
          claimedAt = now;
          return { toArray: () => [{ claimed_at: now }] };
        }
        return { toArray: () => [] };
      },
    },
  };
  const guard = new OperaLaunchGuardCore({ storage });
  const responses = await Promise.all(Array.from({ length: 6 }, () => guard.fetch(new Request('https://guard/claim', { method: 'POST' }))));
  const bodies = await Promise.all(responses.map((response) => response.json()));
  assert.equal(bodies.filter((body) => body.claimed).length, 1);
  assert.equal(bodies.filter((body) => !body.claimed).length, 5);
  assert.equal(LAUNCH_COOLDOWN_MS, 21 * 60 * 1000);
});

test('rejects a correctly signed Firebase token issued more than five minutes ago', async () => {
  const worker = createWorker({ jwks, replayGuard: { claim: async () => { throw new Error('must not claim'); } }, fetcher: async () => { throw new Error('must not dispatch'); } });
  const oldToken = await makeToken({ iat: NOW - 6 * 60, auth_time: NOW - 6 * 60, exp: NOW + 3600 });
  const response = await worker.fetch(request(undefined, { token: oldToken }), env());
  assert.equal(response.status, 401);
  assert.deepEqual(await readJson(response), { error: 'unauthorized' });
});

test('does not require auth_time to be recent and does not treat it as revocation', async () => {
  const worker = createWorker({ jwks, replayGuard: { claim: async () => true }, fetcher: async () => new Response(null, { status: 204 }) });
  const refreshedToken = await makeToken({ iat: NOW, auth_time: NOW - 86400, exp: NOW + 3600 });
  const response = await worker.fetch(request(undefined, { token: refreshedToken }), env());
  assert.equal(response.status, 202);
});
