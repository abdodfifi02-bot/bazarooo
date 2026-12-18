import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { bootstrapSuperAdmin, validateBootstrapEnv, type BootstrapEnv, type FetchLike } from './super-admin-bootstrap.ts';

const SERVICE = 'service-role-secret-AAAA-1111-2222-3333';
const ANON = 'anon-public-key-BBBB';
const env: BootstrapEnv = {
  SUPABASE_URL: 'https://proj.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: SERVICE,
  SUPABASE_ANON_KEY: ANON,
  SUPER_ADMIN_EMAIL: 'Owner@Example.com',
  APP_URL: 'https://app.example',
};

interface Call { url: string; init?: RequestInit }

function fakeFetch(handlers: Array<(url: string, init?: RequestInit) => Response | null>): { fetch: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({ url, init });
    for (const h of handlers) {
      const r = h(url, init);
      if (r) return r;
    }
    return new Response('not mocked', { status: 599 });
  };
  return { fetch: fetchImpl, calls };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const noSuperAdmin = (url: string) => (url.includes('/auth/v1/admin/users?') ? json({ users: [{ id: 'u1', app_metadata: { role: 'CUSTOMER' } }] }) : null);

describe('SUPER_ADMIN bootstrap: environment validation', () => {
  it('rejects missing or non-https Supabase URLs', () => {
    assert.equal(validateBootstrapEnv({ ...env, SUPABASE_URL: undefined }).ok, false);
    assert.equal(validateBootstrapEnv({ ...env, SUPABASE_URL: 'http://proj.supabase.co' }).ok, false);
    assert.equal(validateBootstrapEnv({ ...env, SUPABASE_URL: 'not a url' }).ok, false);
  });
  it('allows http only for localhost', () => {
    assert.equal(validateBootstrapEnv({ ...env, SUPABASE_URL: 'http://127.0.0.1:54321' }).ok, true);
  });
  it('rejects a missing or invalid email and a non-https APP_URL', () => {
    assert.equal(validateBootstrapEnv({ ...env, SUPER_ADMIN_EMAIL: 'nope' }).ok, false);
    assert.equal(validateBootstrapEnv({ ...env, APP_URL: 'http://app.example' }).ok, false);
  });
  it('normalizes the email to lowercase', () => {
    const r = validateBootstrapEnv(env);
    assert.equal(r.ok && r.config.SUPER_ADMIN_EMAIL, 'owner@example.com');
  });
});

describe('SUPER_ADMIN bootstrap: orchestration', () => {
  it('refuses when a SUPER_ADMIN already exists and makes no create or email call', async () => {
    const f = fakeFetch([(url) => (url.includes('/auth/v1/admin/users?') ? json({ users: [{ id: 'x', app_metadata: { role: 'SUPER_ADMIN' } }] }) : null)]);
    const r = await bootstrapSuperAdmin(env, f.fetch);
    assert.equal(r.ok, false);
    assert.match(r.message, /already exists/);
    assert.equal(f.calls.some((c) => c.init?.method === 'POST'), false);
  });

  it('creates the user with the role only in app_metadata and no password', async () => {
    const f = fakeFetch([
      noSuperAdmin,
      (url, init) => (url.endsWith('/auth/v1/admin/users') && init?.method === 'POST' ? json({ id: 'new-user-id' }) : null),
      (url) => (url.endsWith('/auth/v1/recover') ? json({}) : null),
    ]);
    const r = await bootstrapSuperAdmin(env, f.fetch);
    assert.equal(r.ok, true);
    assert.equal(r.userId, 'new-user-id');
    const create = f.calls.find((c) => c.url.endsWith('/auth/v1/admin/users') && c.init?.method === 'POST');
    assert.ok(create);
    const body = JSON.parse(String(create!.init!.body)) as Record<string, any>;
    assert.equal(body.app_metadata.role, 'SUPER_ADMIN');
    assert.deepEqual(body.user_metadata, {});
    assert.equal('password' in body, false, 'no password may be sent');
    assert.equal(body.email, 'owner@example.com');
  });

  it('sends the password setup link through recovery with the anon key and the app redirect', async () => {
    const f = fakeFetch([
      noSuperAdmin,
      (url, init) => (url.endsWith('/auth/v1/admin/users') && init?.method === 'POST' ? json({ id: 'u9' }) : null),
      (url) => (url.endsWith('/auth/v1/recover') ? json({}) : null),
    ]);
    await bootstrapSuperAdmin(env, f.fetch);
    const recover = f.calls.find((c) => c.url.endsWith('/auth/v1/recover'))!;
    const headers = recover.init!.headers as Record<string, string>;
    assert.equal(headers.apikey, ANON, 'recovery must use the anon key, not the service key');
    const body = JSON.parse(String(recover.init!.body)) as { redirect_to: string };
    assert.equal(body.redirect_to, 'https://app.example/auth/set-password');
  });

  it('stops without sending email when user creation fails', async () => {
    const f = fakeFetch([
      noSuperAdmin,
      (url, init) => (url.endsWith('/auth/v1/admin/users') && init?.method === 'POST' ? json({ msg: 'exists' }, 422) : null),
    ]);
    const r = await bootstrapSuperAdmin(env, f.fetch);
    assert.equal(r.ok, false);
    assert.equal(f.calls.some((c) => c.url.endsWith('/auth/v1/recover')), false);
  });

  it('reports the created user id when only the email step fails, so re-running is not attempted blindly', async () => {
    const f = fakeFetch([
      noSuperAdmin,
      (url, init) => (url.endsWith('/auth/v1/admin/users') && init?.method === 'POST' ? json({ id: 'half-done' }) : null),
      (url) => (url.endsWith('/auth/v1/recover') ? json({ msg: 'rate' }, 429) : null),
    ]);
    const r = await bootstrapSuperAdmin(env, f.fetch);
    assert.equal(r.ok, false);
    assert.equal(r.userId, 'half-done');
    assert.match(r.message, /do not re-run bootstrap/);
  });

  it('never echoes the service key, anon key, or any password-like value in its output', async () => {
    const f = fakeFetch([
      noSuperAdmin,
      (url, init) => (url.endsWith('/auth/v1/admin/users') && init?.method === 'POST' ? json({ id: 'u-safe' }) : null),
      (url) => (url.endsWith('/auth/v1/recover') ? json({}) : null),
    ]);
    const r = await bootstrapSuperAdmin(env, f.fetch);
    const out = JSON.stringify(r);
    assert.equal(out.includes(SERVICE), false);
    assert.equal(out.includes(ANON), false);
    assert.equal(/password\s*[:=]/i.test(out), false);
  });

  it('fails closed when the Auth listing errors', async () => {
    const f = fakeFetch([(url) => (url.includes('/auth/v1/admin/users?') ? json({}, 500) : null)]);
    const r = await bootstrapSuperAdmin(env, f.fetch);
    assert.equal(r.ok, false);
    assert.equal(f.calls.some((c) => c.init?.method === 'POST'), false);
  });
});
