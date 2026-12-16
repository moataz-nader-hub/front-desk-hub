import { createRemoteJWKSet, jwtVerify } from 'jose';

const FIREBASE_JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const FIREBASE_JWKS = createRemoteJWKSet(new URL(FIREBASE_JWKS_URL));
const DISPATCH_URL = 'https://api.github.com/repos/moataz-nader-hub/front-desk-hub/actions/workflows/opera-cloud-scan.yml/dispatches';
const GITHUB_API_VERSION = '2022-11-28';
const DISPATCH_INPUTS = Object.freeze({
  ref: 'main',
  inputs: Object.freeze({
    opera_url: 'https://accorce2.oraclehospitality.eu-frankfurt-1.ocs.oraclecloud.com/ACCOREN/operacloud/faces/opera-cloud-index/OperaCloud',
    account: 'second',
  }),
});
const DISPATCH_PATH = '/api/opera/dispatch';
const CLOCK_TOLERANCE_SECONDS = 5;
const MAX_TOKEN_AGE = '5m';
export const LAUNCH_COOLDOWN_MS = 21 * 60 * 1000;
const GUARD_NAME = 'global';

function json(body, status, origin = '') {
  const headers = new Headers({
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  if (origin) {
    headers.set('access-control-allow-origin', origin);
    headers.set('access-control-allow-methods', 'POST, OPTIONS');
    headers.set('access-control-allow-headers', 'Authorization');
    headers.set('access-control-max-age', '600');
    headers.set('vary', 'Origin');
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function corsPreflight(origin, request) {
  const requestedMethod = request.headers.get('access-control-request-method');
  const requestedHeaders = (request.headers.get('access-control-request-headers') || '')
    .split(',').map((value) => value.trim().toLowerCase()).filter(Boolean);
  if (requestedMethod && requestedMethod !== 'POST') return json({ error: 'cors_not_allowed' }, 403);
  if (requestedHeaders.some((header) => header !== 'authorization')) return json({ error: 'cors_not_allowed' }, 403);
  return new Response(null, {
    status: 204,
    headers: {
      'access-control-allow-origin': origin,
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'Authorization',
      'access-control-max-age': '600',
      'cache-control': 'no-store',
      vary: 'Origin',
    },
  });
}

function bearer(request) {
  const header = request.headers.get('authorization') || '';
  const match = /^Bearer ([A-Za-z0-9._~-]+)$/.exec(header);
  return match && match[1].length <= 8192 ? match[1] : null;
}

async function hasNonEmptyBody(request) {
  if (request.body === null) return false;
  const contentLength = request.headers.get('content-length');
  if (contentLength === '0') return false;
  if (contentLength !== null) return true;
  const reader = request.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return false;
      if (value && value.byteLength > 0) return true;
    }
  } finally {
    try { await reader.cancel(); } catch {}
  }
}

function numericDate(value) {
  return typeof value === 'number' && Number.isInteger(value) && Number.isSafeInteger(value);
}

async function verifyHubOwner(token, env, jwks) {
  const projectId = String(env.FIREBASE_PROJECT_ID || '').trim();
  const ownerEmail = String(env.HUB_OWNER_EMAIL || '').trim().toLowerCase();
  const ownerUid = String(env.HUB_OWNER_UID || '').trim();
  if (!projectId || !ownerEmail || !ownerUid) throw new Error('worker_config');

  const issuer = `https://securetoken.google.com/${projectId}`;
  const { payload } = await jwtVerify(token, jwks, {
    algorithms: ['RS256'],
    audience: projectId,
    issuer,
    maxTokenAge: MAX_TOKEN_AGE,
    clockTolerance: CLOCK_TOLERANCE_SECONDS,
  });
  const now = Math.floor(Date.now() / 1000);
  if (payload.sub !== ownerUid || payload.sub.length > 128) return false;
  if (!numericDate(payload.iat) || !numericDate(payload.exp) || !numericDate(payload.auth_time)) throw new Error('invalid_time_claim');
  if (payload.iat > now + CLOCK_TOLERANCE_SECONDS) throw new Error('invalid_time_claim');
  if (payload.auth_time > now + CLOCK_TOLERANCE_SECONDS) throw new Error('invalid_time_claim');
  if (payload.auth_time > payload.iat + CLOCK_TOLERANCE_SECONDS) throw new Error('invalid_time_claim');
  if (payload.exp <= now - CLOCK_TOLERANCE_SECONDS || payload.exp <= payload.iat) throw new Error('invalid_time_claim');
  // The unique Firebase UID is the identity anchor. Firebase email_verified is
  // intentionally not required because the intended Firebase token has this claim false.
  if (typeof payload.email !== 'string' || payload.email.trim().toLowerCase() !== ownerEmail) return false;
  return true;
}

function createProductionGuard(env) {
  const binding = env.OPERA_LAUNCH_GUARD;
  if (!binding || typeof binding.idFromName !== 'function' || typeof binding.get !== 'function') throw new Error('guard_unavailable');
  const stub = binding.get(binding.idFromName(GUARD_NAME));
  return {
    async claim() {
      const response = await stub.fetch('https://guard/claim', { method: 'POST' });
      if (!response.ok) throw new Error('guard_unavailable');
      const body = await response.json();
      if (body && body.claimed === true) return true;
      if (body && body.claimed === false) return false;
      throw new Error('guard_ambiguous');
    },
  };
}

export class OperaLaunchGuardCore {
  constructor(state) {
    this.state = state;
    state.storage.sql.exec(`CREATE TABLE IF NOT EXISTS launch_guard (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      claimed_at INTEGER NOT NULL
    )`);
  }

  async fetch(request) {
    if (request.method !== 'POST' || new URL(request.url).pathname !== '/claim') return new Response('Not found', { status: 404 });
    const now = Date.now();
    // One SQLite INSERT/UPSERT is the atomic global claim. There is deliberately
    // no release operation: success, 429, 409, timeout, and ambiguous failures
    // all consume the cooldown so retries cannot duplicate a launch.
    const rows = this.state.storage.sql.exec(
      `INSERT INTO launch_guard (id, claimed_at) VALUES (1, ?)
       ON CONFLICT(id) DO UPDATE SET claimed_at = excluded.claimed_at
       WHERE launch_guard.claimed_at <= ?
       RETURNING claimed_at`,
      now,
      now - LAUNCH_COOLDOWN_MS,
    ).toArray();
    return Response.json({ claimed: rows.length === 1 });
  }
}

export function createWorker({ jwks = FIREBASE_JWKS, fetcher = globalThis.fetch, replayGuard = null } = {}) {
  return {
    async fetch(request, env) {
      let configuredOrigin;
      try { configuredOrigin = new URL(String(env.HUB_ORIGIN || '')).origin; }
      catch { return json({ error: 'service_unavailable' }, 503); }
      const origin = request.headers.get('origin') || '';
      if (!origin || origin !== configuredOrigin) return json({ error: 'origin_not_allowed' }, 403);

      const url = new URL(request.url);
      if (request.method === 'OPTIONS' && url.pathname === DISPATCH_PATH) return corsPreflight(origin, request);
      if (request.method === 'GET' && url.pathname === '/health') return json({ ok: true }, 200, origin);
      if (url.pathname !== DISPATCH_PATH) return json({ error: 'not_found' }, 404, origin);
      if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, origin);
      if (await hasNonEmptyBody(request)) return json({ error: 'body_not_allowed' }, 400, origin);

      const token = bearer(request);
      if (!token) return json({ error: 'unauthorized' }, 401, origin);
      try {
        const allowed = await verifyHubOwner(token, env, jwks);
        if (!allowed) return json({ error: 'forbidden' }, 403, origin);
      } catch {
        return json({ error: 'unauthorized' }, 401, origin);
      }

      const githubToken = env.GITHUB_ACTIONS_TOKEN;
      if (typeof githubToken !== 'string' || !githubToken) return json({ error: 'service_unavailable' }, 503, origin);

      // replayGuard is a test-only injection seam. Production always requires
      // the shared SQLite Durable Object binding and fails closed if unavailable.
      const guard = replayGuard || (() => {
        try { return createProductionGuard(env); } catch { return null; }
      })();
      if (!guard) return json({ error: 'service_unavailable' }, 503, origin);
      let claimed = false;
      try { claimed = await guard.claim(); }
      catch { return json({ error: 'service_unavailable' }, 503, origin); }
      if (!claimed) return json({ error: 'cooldown' }, 409, origin);

      try {
        const response = await fetcher(DISPATCH_URL, {
          method: 'POST',
          redirect: 'manual',
          headers: {
            accept: 'application/vnd.github+json',
            authorization: `Bearer ${githubToken}`,
            'content-type': 'application/json',
            'user-agent': 'front-desk-hub-opera-dispatcher',
            'x-github-api-version': GITHUB_API_VERSION,
          },
          body: JSON.stringify(DISPATCH_INPUTS),
        });
        if (!response.ok) return json({ error: 'dispatch_unavailable' }, 503, origin);
        return json({ ok: true, state: 'dispatched' }, 202, origin);
      } catch {
        return json({ error: 'dispatch_unavailable' }, 503, origin);
      }
    },
  };
}
