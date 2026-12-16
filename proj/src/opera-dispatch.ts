// Browser-only client for the fixed OPERA dispatch relay.
// The relay accepts a body-free POST: no OPERA inputs or GitHub credentials belong here.
export const OPERA_DISPATCH_URL = 'https://front-desk-hub-opera-dispatch.shoghli-relay.workers.dev/api/opera/dispatch';
export const OPERA_OWNER_UID = 'xt8h1izNJuSTURcIwzxABw2EJfh2';
export const OPERA_OWNER_EMAIL = 'motaznader28@gmail.com';
export const OPERA_DISPATCH_TIMEOUT_MS = 15000;

export type DispatchOutcome =
  | { kind: 'accepted' }
  | { kind: 'wrong-account'; uid: string; email: string }
  | { kind: 'not-signed-in' }
  | { kind: 'duplicate' }
  | { kind: 'failed'; status?: number; code?: string }
  | { kind: 'timeout' };

export async function dispatchOperaScan(
  user: any,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = OPERA_DISPATCH_TIMEOUT_MS,
): Promise<DispatchOutcome> {
  if (!user) return { kind: 'not-signed-in' };
  if (user.uid !== OPERA_OWNER_UID) return { kind: 'wrong-account', uid: String(user.uid || ''), email: String(user.email || '') };
  if (typeof user.getIdToken !== 'function') return { kind: 'failed', code: 'missing_token_provider' };

  let token: string;
  try { token = await user.getIdToken(true); } catch { return { kind: 'failed', code: 'token_unavailable' }; }
  if (!token) return { kind: 'failed', code: 'token_unavailable' };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // Deliberately omit body and credentials. The only application credential is
    // the Firebase ID token in Authorization, as required by the Worker contract.
    const response = await fetchImpl(OPERA_DISPATCH_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    if (response.status === 202) return { kind: 'accepted' };
    if (response.status === 409) return { kind: 'duplicate' };
    let code = '';
    try { code = String((await response.json())?.error || ''); } catch { /* empty/error responses are valid */ }
    return { kind: 'failed', status: response.status, code: code || undefined };
  } catch (error: any) {
    return { kind: error?.name === 'AbortError' ? 'timeout' : 'failed', code: error?.name === 'AbortError' ? undefined : 'network' };
  } finally {
    clearTimeout(timer);
  }
}
