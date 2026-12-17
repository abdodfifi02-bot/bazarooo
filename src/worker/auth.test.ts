import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Hono } from 'hono';
import { createWorkerApp } from '../../worker/app.ts';
import { bearerToken, requireRole, resolveUser, type AuthVariables, type FetchLike } from '../../worker/auth.ts';

const ENV = {
  SUPABASE_URL: 'https://proj.supabase.co',
  SUPABASE_ANON_KEY: 'anon-key-public',
  SUPABASE_SERVICE_ROLE_KEY: 'service-key-secret-value',
};
const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.test-token-payload';
const UID = '00000000-0000-0000-0000-0000000000aa';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

interface Scenario {
  authStatus?: number;
  authUser?: Record<string, unknown>;
  profileStatus?: number;
  profileRows?: unknown[];
  throwOn?: 'auth' | 'profile';
}

/** Fake Supabase: records every call so tests can assert keys and paths. */
function fakeSupabase(s: Scenario) {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const fetchImpl: FetchLike = async (url, init) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({ url, headers });
    if (url.includes('/auth/v1/user')) {
      if (s.throwOn === 'auth') throw new Error('network down');
      return json(s.authUser ?? { id: UID, email: 'a@t.io', user_metadata: { role: 'ADMIN' } }, s.authStatus ?? 200);
    }
    if (url.includes('/rest/v1/profiles')) {
      if (s.throwOn === 'profile') throw new Error('db down');
      return json(s.profileRows ?? [{ id: UID, email: 'a@t.io', role: 'CUSTOMER', roles: ['CUSTOMER'], is_suspended: false }], s.profileStatus ?? 200);
    }
    return json({ error: 'unexpected' }, 599);
  };
  return { fetchImpl, calls };
}

describe('bearer token parsing', () => {
  it('accepts a well-formed Bearer header and rejects malformed ones', () => {
    assert.equal(bearerToken(`Bearer ${TOKEN}`), TOKEN);
    assert.equal(bearerToken('bearer abcdefgh'), 'abcdefgh');
    assert.equal(bearerToken(undefined), null);
    assert.equal(bearerToken('Basic dXNlcjpwYXNz'), null);
    assert.equal(bearerToken('Bearer short'), null);
    assert.equal(bearerToken('Bearer has spaces inside'), null);
  });
});

describe('resolveUser', () => {
  it('verifies the token with Supabase Auth using the anon key and reads the role from profiles with the service key', async () => {
    const f = fakeSupabase({});
    const r = await resolveUser(ENV, TOKEN, f.fetchImpl);
    assert.equal(r.status, 'ok');
    assert.equal(f.calls[0].url, 'https://proj.supabase.co/auth/v1/user');
    assert.equal(f.calls[0].headers.apikey, 'anon-key-public');
    assert.equal(f.calls[1].headers.apikey, 'service-key-secret-value');
    assert.match(f.calls[1].url, /rest\/v1\/profiles\?id=eq\./);
  });

  it('ignores user_metadata role claims: the database role wins', async () => {
    // Auth says user_metadata.role = ADMIN; the profile row says CUSTOMER.
    const r = await resolveUser(ENV, TOKEN, fakeSupabase({}).fetchImpl);
    assert.equal(r.status === 'ok' && r.user.role, 'CUSTOMER');
  });

  it('returns invalid for a rejected token and never queries profiles', async () => {
    const f = fakeSupabase({ authStatus: 401 });
    assert.deepEqual(await resolveUser(ENV, TOKEN, f.fetchImpl), { status: 'invalid' });
    assert.equal(f.calls.length, 1);
  });

  it('returns invalid when the account has no profile row (never grants by default)', async () => {
    assert.deepEqual(await resolveUser(ENV, TOKEN, fakeSupabase({ profileRows: [] }).fetchImpl), { status: 'invalid' });
  });

  it('returns suspended for suspended accounts', async () => {
    const r = await resolveUser(ENV, TOKEN, fakeSupabase({ profileRows: [{ role: 'SELLER', roles: ['SELLER'], is_suspended: true }] }).fetchImpl);
    assert.deepEqual(r, { status: 'suspended' });
  });

  it('fails closed as unavailable when Auth or the database errors, instead of granting access', async () => {
    assert.deepEqual(await resolveUser(ENV, TOKEN, fakeSupabase({ throwOn: 'auth' }).fetchImpl), { status: 'unavailable' });
    assert.deepEqual(await resolveUser(ENV, TOKEN, fakeSupabase({ profileStatus: 500 }).fetchImpl), { status: 'unavailable' });
    assert.deepEqual(await resolveUser(ENV, TOKEN, fakeSupabase({ throwOn: 'profile' }).fetchImpl), { status: 'unavailable' });
  });

  it('is unavailable when server configuration is missing', async () => {
    assert.deepEqual(await resolveUser({}, TOKEN, fakeSupabase({}).fetchImpl), { status: 'unavailable' });
  });

  it('rejects unknown role strings in the database rather than trusting them', async () => {
    const r = await resolveUser(ENV, TOKEN, fakeSupabase({ profileRows: [{ role: 'GOD_MODE', roles: [], is_suspended: false }] }).fetchImpl);
    assert.deepEqual(r, { status: 'invalid' });
  });
});

describe('GET /api/me', () => {
  it('401 without a token, without touching the network', async () => {
    const f = fakeSupabase({});
    const app = createWorkerApp({ fetchImpl: f.fetchImpl });
    const res = await app.request('/api/me', {}, ENV);
    assert.equal(res.status, 401);
    assert.equal(f.calls.length, 0);
  });

  it('401 for an invalid token', async () => {
    const app = createWorkerApp({ fetchImpl: fakeSupabase({ authStatus: 401 }).fetchImpl });
    const res = await app.request('/api/me', { headers: { Authorization: `Bearer ${TOKEN}` } }, ENV);
    assert.equal(res.status, 401);
  });

  it('403 for a suspended account', async () => {
    const app = createWorkerApp({ fetchImpl: fakeSupabase({ profileRows: [{ role: 'CUSTOMER', roles: [], is_suspended: true }] }).fetchImpl });
    const res = await app.request('/api/me', { headers: { Authorization: `Bearer ${TOKEN}` } }, ENV);
    assert.equal(res.status, 403);
  });

  it('503 when the identity service is unavailable', async () => {
    const app = createWorkerApp({ fetchImpl: fakeSupabase({ throwOn: 'auth' }).fetchImpl });
    const res = await app.request('/api/me', { headers: { Authorization: `Bearer ${TOKEN}` } }, ENV);
    assert.equal(res.status, 503);
  });

  it('200 with the database role, and never echoes keys or the token', async () => {
    const app = createWorkerApp({ fetchImpl: fakeSupabase({}).fetchImpl });
    const res = await app.request('/api/me', { headers: { Authorization: `Bearer ${TOKEN}` } }, ENV);
    assert.equal(res.status, 200);
    const raw = await res.text();
    const body = JSON.parse(raw) as { id: string; role: string };
    assert.equal(body.id, UID);
    assert.equal(body.role, 'CUSTOMER');
    assert.equal(raw.includes('service-key-secret-value'), false);
    assert.equal(raw.includes(TOKEN), false);
  });
});

describe('requireRole', () => {
  function roleApp(allowed: Parameters<typeof requireRole>) {
    const app = new Hono<{ Variables: AuthVariables }>();
    app.use('*', async (c, next) => {
      const role = c.req.header('x-test-role') as AuthVariables['user']['role'];
      const roles = (c.req.header('x-test-roles') ?? role).split(',') as AuthVariables['user']['roles'];
      c.set('user', { id: 'u', email: null, role, roles });
      return next();
    });
    app.get('/admin', requireRole(...(allowed as Parameters<typeof requireRole>)), (c) => c.text('ok'));
    return app;
  }

  it('admits the listed role and SUPER_ADMIN for ADMIN checks', async () => {
    const app = roleApp(['ADMIN'] as Parameters<typeof requireRole>);
    assert.equal((await app.request('/admin', { headers: { 'x-test-role': 'ADMIN' } })).status, 200);
    assert.equal((await app.request('/admin', { headers: { 'x-test-role': 'SUPER_ADMIN' } })).status, 200);
  });

  it('forbids customers and sellers from ADMIN routes', async () => {
    const app = roleApp(['ADMIN'] as Parameters<typeof requireRole>);
    assert.equal((await app.request('/admin', { headers: { 'x-test-role': 'CUSTOMER' } })).status, 403);
    assert.equal((await app.request('/admin', { headers: { 'x-test-role': 'SELLER' } })).status, 403);
  });

  it('matches a secondary role held in roles[]', async () => {
    const app = roleApp(['SELLER'] as Parameters<typeof requireRole>);
    assert.equal((await app.request('/admin', { headers: { 'x-test-role': 'CUSTOMER', 'x-test-roles': 'CUSTOMER,SELLER' } })).status, 200);
  });
});

