import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { createWorkerApp } from '../../worker/app.ts';

const ENV = {
  SUPABASE_URL: 'https://proj.supabase.co',
  SUPABASE_ANON_KEY: 'anon-key',
  SUPABASE_SERVICE_ROLE_KEY: 'service-key',
  SESSION_SECRET: 'session-secret',
};

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

describe('Worker auth routes', () => {
  it('registers a public customer through Supabase Auth and creates a database profile', async () => {
    const calls: string[] = [];
    globalThis.fetch = (async (input, init) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('/auth/v1/signup')) {
        return response({ user: { id: 'user-1', email: 'test@example.com' }, access_token: 'access-token' });
      }
      if (url.includes('/rest/v1/profiles')) return response([{ id: 'user-1', email: 'test@example.com', role: 'CUSTOMER', roles: ['CUSTOMER'] }]);
      if (url.includes('/rest/v1/affiliate_profiles')) return response([]);
      if (url.includes('/rest/v1/stores')) return response([]);
      return response({ error: 'unexpected' }, 500);
    }) as typeof fetch;

    const app = createWorkerApp();
    const result = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'Test@Example.com', password: 'password123', full_name: 'Staging Customer' }),
    }, ENV);

    assert.equal(result.status, 201);
    const body = await result.json() as { user: { role: string }; token: string };
    assert.equal(body.user.role, 'CUSTOMER');
    assert.equal(body.token, 'access-token');
    assert.ok(calls.some((url) => url.includes('/auth/v1/signup')));
    assert.ok(calls.some((url) => url.includes('/rest/v1/profiles')));
  });

  it('rejects restricted roles before calling Supabase', async () => {
    let called = false;
    globalThis.fetch = (async () => { called = true; return response({}); }) as typeof fetch;
    const app = createWorkerApp();
    const result = await app.request('/api/auth/register', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'admin@example.com', password: 'password123', full_name: 'Bad Admin', role: 'SUPER_ADMIN' }),
    }, ENV);
    assert.equal(result.status, 403);
    assert.equal(called, false);
  });

  it('returns a pending-confirmation response when Supabase creates no session yet', async () => {
    globalThis.fetch = (async (input) => {
      const url = String(input);
      if (url.includes('/auth/v1/signup')) return new Response('', { status: 200 });
      return response({ error: 'unexpected' }, 500);
    }) as typeof fetch;
    const app = createWorkerApp();
    const result = await app.request('/api/auth/register', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'confirm@example.org', password: 'password123', full_name: 'Confirm User' }),
    }, ENV);
    assert.equal(result.status, 202);
    assert.deepEqual(await result.json(), {
      ok: true,
      requires_email_confirmation: true,
      message: 'Account created. Check your email to confirm your address before signing in.',
    });
  });

  it('maps Supabase login success to the existing frontend response contract', async () => {
    globalThis.fetch = (async (input) => {
      const url = String(input);
      if (url.includes('/auth/v1/token')) return response({ access_token: 'login-token', user: { id: 'user-2', email: 'seller@example.com' } });
      if (url.includes('/rest/v1/profiles?')) return response([{ id: 'user-2', email: 'seller@example.com', role: 'SELLER', roles: ['SELLER'], is_suspended: false }]);
      if (url.includes('/rest/v1/affiliate_profiles')) return response([]);
      if (url.includes('/rest/v1/stores')) return response([{ id: 'store-2', owner_id: 'user-2' }]);
      return response({}, 500);
    }) as typeof fetch;
    const app = createWorkerApp();
    const result = await app.request('/api/auth/login', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'seller@example.com', password: 'password123' }),
    }, ENV);
    assert.equal(result.status, 200);
    const body = await result.json() as { user: { role: string }; myStore: { id: string }; token: string };
    assert.equal(body.user.role, 'SELLER');
    assert.equal(body.myStore.id, 'store-2');
    assert.equal(body.token, 'login-token');
  });

  it('does not reveal whether an email exists during password recovery', async () => {
    globalThis.fetch = (async () => response({})) as typeof fetch;
    const app = createWorkerApp();
    const result = await app.request('/api/auth/forgot-password', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'unknown@example.com' }),
    }, ENV);
    assert.equal(result.status, 200);
    assert.equal((await result.json() as { ok: boolean }).ok, true);
  });
});
