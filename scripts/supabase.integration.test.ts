import assert from 'node:assert/strict';
import test from 'node:test';
import { listPublicProducts, listPublicStores } from '../src/server/supabaseRepository.ts';

const enabled = process.env.BAZAROOO_RUN_SUPABASE_INTEGRATION === 'true'
  && Boolean(process.env.SUPABASE_URL?.trim())
  && Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());

test('Supabase integration: public catalog reads use the configured BAZAROOO project', { skip: !enabled }, async () => {
  const products = await listPublicProducts({ limit: 5, offset: 0 });
  const stores = await listPublicStores({ limit: 5, offset: 0 });

  assert.ok(Array.isArray(products.products));
  assert.equal(typeof products.total, 'number');
  assert.equal(typeof products.hasMore, 'boolean');
  assert.ok(Array.isArray(stores.stores));
  assert.equal(typeof stores.total, 'number');
  assert.equal(typeof stores.hasMore, 'boolean');
});
