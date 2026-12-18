import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mapLegacyProfile, runLegacyImport, type FetchLike } from './legacy-profile-import.ts';

const SERVICE = 'service-role-secret-LEGACY-TEST-9999';
const HASH = 'scrypt$salt$deadbeefcafe0123456789abcdef';
const NOW = '2026-12-06T12:00:00.000Z';

const source = JSON.stringify({
  profiles: [
    { id: 'legacy-1', email: 'Owner@Legacy.io ', full_name: 'Owner', role: 'SELLER', roles: ['SELLER'], preferred_lang: 'fr', created_at: '2024-01-01T00:00:00Z' },
    { id: 'legacy-2', email: 'admin-old@legacy.io', role: 'ADMIN', roles: ['ADMIN'], is_admin: true },
    { id: 'legacy-3', email: 'taken@legacy.io', role: 'CUSTOMER' },
    { id: 'legacy-4', email: 'dup@legacy.io', role: 'CUSTOMER' },
    { id: 'legacy-5', email: 'dup@legacy.io', role: 'CUSTOMER' },
    { id: 'legacy-6', email: 'not-an-email', role: 'CUSTOMER' },
    { id: 'existing-id', email: 'fresh@legacy.io', role: 'CUSTOMER' },
  ],
  credentials: [{ user_id: 'legacy-1', password_hash: HASH }],
});

/** Fake Supabase. Records every request and answers lookups from a seeded "database". */
function fakeSupabase(seed: { ids: string[]; emails: Record<string, string> }) {
  const calls: Array<{ url: string; method: string; body: string }> = [];
  const fetchImpl: FetchLike = async (url, init) => {
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? init.body : '';
    calls.push({ url, method, body });
    if (method === 'GET' && url.includes('/rest/v1/profiles?select=id,email')) {
      const found = Object.entries(seed.emails).map(([email, id]) => ({ id, email }));
      return new Response(JSON.stringify(found), { status: 200 });
    }
    if (method === 'GET' && url.includes('/rest/v1/profiles?select=id&')) {
      const found = seed.ids.map((id) => ({ id }));
      return new Response(JSON.stringify(found), { status: 200 });
    }
    if (method === 'POST' && url.includes('/rest/v1/profiles')) {
      const rows = JSON.parse(body) as unknown[];
      return new Response(JSON.stringify(rows), { status: 201 });
    }
    if (method === 'POST' && url.includes('/rest/v1/admin_audit_logs')) return new Response('', { status: 201 });
    return new Response('unexpected', { status: 599 });
  };
  return { fetchImpl, calls };
}

const opts = (apply: boolean, f: ReturnType<typeof fakeSupabase>) => ({
  supabaseUrl: 'https://proj.supabase.co',
  serviceKey: SERVICE,
  apply,
  fetchImpl: f.fetchImpl,
  now: NOW,
});

describe('legacy row mapping', () => {
  it('normalizes email, preserves the id, and maps language', () => {
    const m = mapLegacyProfile({ id: 'legacy-1', email: 'Owner@Legacy.io ', role: 'SELLER', preferred_lang: 'fr' }, NOW);
    assert.equal(m.row?.id, 'legacy-1');
    assert.equal(m.row?.email, 'owner@legacy.io');
    assert.equal(m.row?.preferred_lang, 'fr');
    assert.equal(m.row?.email_verified, false);
  });

  it('never imports privileged roles or admin flags; flags the row for review', () => {
    const m = mapLegacyProfile({ id: 'a', email: 'x@y.io', role: 'ADMIN', roles: ['ADMIN', 'SELLER'], is_admin: true }, NOW);
    assert.equal(m.row?.role, 'CUSTOMER');
    assert.equal(m.row?.roles.includes('ADMIN'), false);
    assert.equal(m.row?.roles.includes('SUPER_ADMIN'), false);
    assert.ok(m.review, 'privileged legacy role must be listed for manual review');
    assert.equal('is_admin' in (m.row as object), false);
  });

  it('skips rows with a missing id or an invalid email', () => {
    assert.equal(mapLegacyProfile({ email: 'a@b.io' }, NOW).skip, 'missing id');
    assert.equal(mapLegacyProfile({ id: 'x', email: 'bad' }, NOW).skip, 'missing or invalid email');
  });
});

describe('legacy import', () => {
  it('dry run writes nothing and reports what would happen', async () => {
    const f = fakeSupabase({ ids: ['existing-id'], emails: { 'taken@legacy.io': 'someone-else' } });
    const r = await runLegacyImport(source, opts(false, f));
    assert.equal(r.dryRun, true);
    assert.equal(r.inserted, 0);
    assert.equal(f.calls.some((c) => c.method === 'POST'), false, 'dry run must not write');
    assert.equal(r.toInsert, 2, 'legacy-1 and legacy-2 would be inserted');
  });

  it('never sends credentials or any password hash to the database', async () => {
    const f = fakeSupabase({ ids: [], emails: {} });
    await runLegacyImport(source, opts(true, f));
    const everything = f.calls.map((c) => c.url + c.body).join('\n');
    assert.equal(everything.includes(HASH), false, 'password hash must never be transmitted');
    assert.equal(everything.toLowerCase().includes('password'), false, 'no password field may be transmitted');
    assert.equal(everything.includes(SERVICE), false, 'the service key must never appear in a body');
  });

  it('preserves existing ids and never overwrites them', async () => {
    const f = fakeSupabase({ ids: ['legacy-1'], emails: {} });
    const r = await runLegacyImport(source, opts(true, f));
    const inserted = JSON.parse(f.calls.find((c) => c.method === 'POST' && c.url.includes('/profiles'))!.body) as Array<{ id: string }>;
    assert.equal(inserted.some((row) => row.id === 'legacy-1'), false, 'an id that already exists must not be re-sent');
    assert.ok(r.skipped.some((s) => s.id === 'legacy-1' && s.reason.includes('never overwritten')));
  });

  it('refuses an email already held by a different profile (manual reconciliation)', async () => {
    const f = fakeSupabase({ ids: [], emails: { 'owner@legacy.io': 'auth-created-other-id' } });
    const r = await runLegacyImport(source, opts(true, f));
    assert.ok(r.skipped.some((s) => s.id === 'legacy-1' && s.reason.includes('manual reconciliation')));
  });

  it('skips duplicate emails inside the source and invalid rows', async () => {
    const f = fakeSupabase({ ids: [], emails: {} });
    const r = await runLegacyImport(source, opts(false, f));
    assert.ok(r.skipped.some((s) => s.id === 'legacy-4' && s.reason === 'duplicate email in source'));
    assert.ok(r.skipped.some((s) => s.id === 'legacy-5' && s.reason === 'duplicate email in source'));
    assert.ok(r.skipped.some((s) => s.id === 'legacy-6'));
  });

  it('lists privileged legacy accounts for manual SUPER_ADMIN assignment, not auto-granted', async () => {
    const f = fakeSupabase({ ids: [], emails: {} });
    const r = await runLegacyImport(source, opts(false, f));
    assert.ok(r.manualReview.some((m) => m.id === 'legacy-2'));
  });

  it('applies with ignore-duplicates and writes exactly one audit row with the source hash only', async () => {
    const f = fakeSupabase({ ids: [], emails: {} });
    const r = await runLegacyImport(source, opts(true, f));
    const profilePost = f.calls.find((c) => c.method === 'POST' && c.url.includes('/rest/v1/profiles'))!;
    assert.match(profilePost.url, /on_conflict=id/);
    const audits = f.calls.filter((c) => c.url.includes('/admin_audit_logs'));
    assert.equal(audits.length, 1);
    const audit = JSON.parse(audits[0].body) as { action: string; details: { source_sha256: string }; admin_id: string };
    assert.equal(audit.action, 'legacy_import.apply');
    assert.equal(audit.admin_id, 'system:legacy-import');
    assert.equal(audit.details.source_sha256, r.sourceSha256);
    assert.equal(audits[0].body.includes(HASH), false);
    assert.ok(r.auditId);
  });
});
