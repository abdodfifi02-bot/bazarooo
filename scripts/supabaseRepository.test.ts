import assert from 'node:assert/strict';
import test from 'node:test';
import { createOrderAtomic, listPublicProducts, listPublicStores, SupabaseRepositoryError } from '../src/server/supabaseRepository.ts';

const originalFetch = globalThis.fetch;
const originalEnv = {
  url: process.env.SUPABASE_URL,
  key: process.env.SUPABASE_SERVICE_ROLE_KEY,
};

const product = (overrides: Record<string, unknown> = {}) => ({
  id: 'p-1', store_id: 's-1', category_id: 'c-1', title_ar: 'منتج', title_fr: 'Produit', title_en: 'Product',
  description_ar: 'وصف', description_fr: 'Description', description_en: 'Description', price_mad: 100,
  currency_code: 'MAD', discount_percent: 10, stock: 5, images: [], is_active: true, favorites_count: 2,
  views_count: 3, is_demo: false, created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z', ...overrides,
});

const store = (overrides: Record<string, unknown> = {}) => ({
  id: 's-1', owner_id: 'seller-1', name: 'Store', slug: 'store', username: 'store', description: '', country_code: 'MA',
  region: '', city: '', currency_code: 'MAD', whatsapp_phone: '', social_links: {}, logo_url: null, banner_url: null,
  is_verified: true, is_active: true, followers_count: 0, visits_count: 0, rating_avg: 0, rating_count: 0,
  is_demo: false, created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z', ...overrides,
});

const country = {
  id: 'country-ma', code: 'MA', name_ar: 'المغرب', name_fr: 'Maroc', name_en: 'Morocco', phone_prefix: '+212',
  default_currency: 'MAD', payment_methods: ['bank_transfer'], delivery_available: true, marketplace_enabled: true,
  is_active: true, sort_order: 1, updated_at: '2026-01-01T00:00:00.000Z',
};

function installFetch(rows: Record<string, unknown[]>, status = 200, body = '') {
  const calls: Array<{ url: string; headers: Headers }> = [];
  globalThis.fetch = (async (input, init) => {
    const url = String(input);
    calls.push({ url, headers: new Headers(init?.headers) });
    const table = decodeURIComponent(new URL(url).pathname.split('/').pop() || '');
    return new Response(status === 200 ? JSON.stringify(rows[table] || []) : body, {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  return calls;
}

function restore() {
  globalThis.fetch = originalFetch;
  if (originalEnv.url === undefined) delete process.env.SUPABASE_URL;
  else process.env.SUPABASE_URL = originalEnv.url;
  if (originalEnv.key === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  else process.env.SUPABASE_SERVICE_ROLE_KEY = originalEnv.key;
}

test.afterEach(restore);

test('listPublicProducts filters, enriches, and paginates Supabase rows', async () => {
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'unit-test-secret';
  const calls = installFetch({
    products: [product({ id: 'p-1', title_en: 'Red shoe', created_at: '2026-02-01T00:00:00.000Z' }), product({ id: 'p-2', title_en: 'Hidden shoe', is_active: false }), product({ id: 'p-3', title_en: 'No stock', stock: 0 })],
    stores: [store()],
    categories: [{ id: 'c-1', slug: 'shoes', name_ar: 'أحذية', name_fr: 'Chaussures', name_en: 'Shoes', sort_order: 1, is_active: true }],
    countries: [country], subscriptions: [],
    product_videos: [{ id: 'v-1', product_id: 'p-1', store_id: 's-1', creator_id: null, title_ar: '', title_fr: '', title_en: '', video_url: null, poster_url: '', is_active: true }],
    product_reviews: [{ id: 'r-1', product_id: 'p-1', store_id: 's-1', user_id: 'u-1', author_name: 'A', rating: 5, comment: '', is_demo: false, created_at: '2026-01-01T00:00:00.000Z' }],
  });
  const result = await listPublicProducts({ q: 'shoe', limit: 1, offset: 0, userId: 'u-1' });
  assert.equal(result.total, 1);
  assert.equal(result.products.length, 1);
  assert.equal(result.products[0].id, 'p-1');
  assert.equal(result.products[0].final_price_mad, 90);
  assert.equal(result.products[0].rating_avg, 5);
  assert.equal(result.products[0].has_video, true);
  assert.equal(result.products[0].is_favorited, false);
  assert.ok(calls.length >= 8);
  assert.ok(calls.every((call) => call.headers.get('authorization') === 'Bearer unit-test-secret'));
});

test('listPublicProducts returns a valid empty page when Supabase has no rows', async () => {
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'unit-test-secret';
  installFetch({});
  const result = await listPublicProducts({ limit: 20, offset: 0 });
  assert.deepEqual(result.products, []);
  assert.equal(result.total, 0);
  assert.equal(result.hasMore, false);
});

test('listPublicProducts fails with a repository error when a Supabase query fails', async () => {
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'unit-test-secret';
  installFetch({}, 500, 'database unavailable');
  await assert.rejects(() => listPublicProducts({}), (error: unknown) => error instanceof SupabaseRepositoryError && error.status === 503 && error.message.includes('database unavailable') && !error.message.includes('unit-test-secret'));
});

test('listPublicProducts fails closed when server credentials are absent', async () => {
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  await assert.rejects(() => listPublicProducts({}), (error: unknown) => error instanceof SupabaseRepositoryError && error.status === 503);
});

test('listPublicStores applies public visibility rules and enriches store rows', async () => {
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'unit-test-secret';
  installFetch({
    stores: [store({ id: 's-1' }), store({ id: 's-own', owner_id: 'viewer-1', name: 'Own store' })], countries: [country], subscriptions: [],
    products: [product({ id: 'p-1', store_id: 's-1' })],
    product_videos: [{ id: 'v-1', product_id: 'p-1', store_id: 's-1', is_active: true, is_demo: false }],
    stories: [{ id: 'story-1', store_id: 's-1', is_active: true, is_suspended: false, is_demo: false, expires_at: '2099-01-01T00:00:00.000Z' }],
    store_follows: [{ store_id: 's-1', user_id: 'viewer-1' }],
  });
  const result = await listPublicStores({ userId: 'viewer-1' });
  assert.equal(result.total, 1);
  assert.equal(result.stores[0].id, 's-1');
  assert.equal(result.stores[0].products_count, 1);
  assert.equal(result.stores[0].videos_count, 1);
  assert.equal(result.stores[0].active_stories_count, 1);
  assert.equal(result.stores[0].following, true);
});

test('createOrderAtomic calls the server-only RPC with a stable payload', async () => {
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'unit-test-secret';
  let request: { url: string; init: RequestInit | undefined } | undefined;
  globalThis.fetch = (async (input, init) => {
    request = { url: String(input), init };
    return new Response(JSON.stringify({ order: { id: 'order-1' } }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;

  const result = await createOrderAtomic({
    orderId: 'order-1', itemId: 'item-1', customerId: 'customer-1', productId: 'product-1', quantity: 2,
    customerName: 'Customer', customerPhone: '+212600000000', shippingCountry: 'MA', shippingCity: 'Rabat',
    shippingAddress: 'Address', couponCode: 'WELCOME',
  });

  assert.deepEqual(result.order, { id: 'order-1' });
  assert.equal(request?.url, 'https://example.supabase.co/rest/v1/rpc/bazarooo_create_order_atomic');
  assert.equal(new Headers(request?.init?.headers).get('authorization'), 'Bearer unit-test-secret');
  assert.deepEqual(JSON.parse(String(request?.init?.body)), {
    p_order_id: 'order-1', p_item_id: 'item-1', p_customer_id: 'customer-1', p_product_id: 'product-1',
    p_quantity: 2, p_customer_name: 'Customer', p_customer_phone: '+212600000000', p_shipping_country: 'MA',
    p_shipping_city: 'Rabat', p_shipping_address: 'Address', p_coupon_code: 'WELCOME',
  });
});
