import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createWorkerApp } from '../../worker/app.ts';

const app = createWorkerApp();

describe('Worker health endpoint', () => {
  it('returns ok with runtime metadata and no-store caching', async () => {
    const res = await app.request('/api/health', {}, {});
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(body.status, 'ok');
    assert.equal(body.service, 'bazarooo-api');
    assert.equal(body.runtime, 'cloudflare-workers');
    assert.equal(typeof body.time, 'string');
  });

  it('reports configuration as booleans when nothing is set', async () => {
    const res = await app.request('/api/health', {}, {});
    const body = (await res.json()) as { checks: Record<string, boolean> };
    for (const value of Object.values(body.checks)) {
      assert.equal(value, false);
    }
  });

  it('reports configured bindings without leaking their values', async () => {
    const secret = 'super-secret-value-do-not-leak-1234567890';
    const env = {
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: secret,
      SUPABASE_SERVICE_ROLE_KEY: secret,
      SESSION_SECRET: secret,
      PAYPAL_CLIENT_ID: 'paypal-id',
      PAYPAL_CLIENT_SECRET: secret,
    };
    const res = await app.request('/api/health', {}, env);
    const raw = await res.text();
    assert.equal(raw.includes(secret), false, 'response must not contain secret values');
    assert.equal(raw.includes('example.supabase.co'), false, 'response must not contain the Supabase URL');
    const body = JSON.parse(raw) as { checks: Record<string, boolean> };
    assert.equal(body.checks.supabase_url_configured, true);
    assert.equal(body.checks.supabase_service_key_configured, true);
    assert.equal(body.checks.paypal_configured, true);
  });

  it('treats whitespace-only values as not configured', async () => {
    const res = await app.request('/api/health', {}, { SUPABASE_URL: '   ' });
    const body = (await res.json()) as { checks: Record<string, boolean> };
    assert.equal(body.checks.supabase_url_configured, false);
  });
});

describe('Worker API routing', () => {
  it('returns the same JSON 404 shape as the Express API for unknown routes', async () => {
    const res = await app.request('/api/does-not-exist', {}, {});
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { error: 'API endpoint not found' });
  });

  it('does not serve non-API paths (the SPA is still served by the Express/Vite stack)', async () => {
    const res = await app.request('/', {}, {});
    assert.equal(res.status, 404);
  });
});
