import type { WorkerEnv } from './app.ts';

type Row = Record<string, unknown>;

export class CatalogError extends Error {
  constructor(public status = 503, message = 'Catalog service unavailable') {
    super(message);
  }
}

function config(env: WorkerEnv) {
  const base = (env.SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const key = (env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
  if (!base || !key) throw new CatalogError(503, 'Supabase persistence is not configured');
  return { base, key };
}

async function select(env: WorkerEnv, table: string, params: Record<string, string> = {}): Promise<Row[]> {
  const { base, key } = config(env);
  const query = new URLSearchParams({ select: '*', ...params });
  const response = await fetch(`${base}/rest/v1/${table}?${query.toString()}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 180);
    throw new CatalogError(response.status >= 500 ? 503 : response.status, `Supabase query failed for ${table}: ${detail}`);
  }
  const payload: unknown = await response.json();
  if (!Array.isArray(payload)) throw new CatalogError(503, `Invalid Supabase response for ${table}`);
  return payload as Row[];
}

function number(value: unknown, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function text(value: unknown) { return String(value ?? '').toLocaleLowerCase(); }

function paginate<T>(rows: T[], url: URL) {
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 20) || 20));
  const offset = Math.max(0, Number(url.searchParams.get('offset') || 0) || 0);
  const items = rows.slice(offset, offset + limit);
  return { items, total: rows.length, hasMore: offset + limit < rows.length, limit, offset };
}

export async function listProducts(env: WorkerEnv, url: URL) {
  const [products, stores, categories] = await Promise.all([
    select(env, 'products', { is_active: 'eq.true', is_demo: 'eq.false', order: 'created_at.desc' }),
    select(env, 'stores', { is_active: 'eq.true', is_demo: 'eq.false' }),
    select(env, 'categories', { is_active: 'eq.true', order: 'sort_order.asc' }),
  ]);
  const storeMap = new Map(stores.map((row) => [String(row.id), row]));
  const categoryMap = new Map(categories.map((row) => [String(row.id), row]));
  const q = text(url.searchParams.get('q'));
  const storeId = url.searchParams.get('storeId') || url.searchParams.get('store_id');
  const category = url.searchParams.get('category');
  const country = text(url.searchParams.get('country'));
  const discountOnly = url.searchParams.get('discountOnly') === 'true';
  const inStockOnly = url.searchParams.get('inStockOnly') === 'true';
  let rows: Row[] = products.filter((product) => {
    const store = storeMap.get(String(product.store_id));
    if (!store || (store.is_active === false)) return false;
    if (storeId && String(product.store_id) !== storeId) return false;
    if (category && String(product.category_id ?? '') !== category) return false;
    if (country && text(store.country_code) !== country) return false;
    if (discountOnly && number(product.discount_percent) <= 0) return false;
    if (inStockOnly && number(product.stock) <= 0) return false;
    if (q && ![product.title_ar, product.title_fr, product.title_en, product.description_ar, product.description_fr, product.description_en].some((value) => text(value).includes(q))) return false;
    return true;
  }).map((product) => {
    const store = storeMap.get(String(product.store_id)) ?? null;
    const price = number(product.price_mad);
    const discount = number(product.discount_percent);
    return {
      ...product,
      final_price_mad: Math.round(price * (1 - discount / 100) * 100) / 100,
      currency_code: product.currency_code || store?.currency_code || 'MAD',
      store,
      category: product.category_id ? categoryMap.get(String(product.category_id)) ?? null : null,
      rating_avg: number(product.rating_avg),
      rating_count: number(product.rating_count),
      is_favorited: false,
    };
  });
  const sort = url.searchParams.get('sort');
  if (sort === 'price_asc') rows.sort((a, b) => number(a.final_price_mad) - number(b.final_price_mad));
  if (sort === 'price_desc') rows.sort((a, b) => number(b.final_price_mad) - number(a.final_price_mad));
  if (sort === 'popular') rows.sort((a, b) => number(b.views_count) + number(b.favorites_count) - number(a.views_count) - number(a.favorites_count));
  const page = paginate(rows, url);
  return { products: page.items, total: page.total, hasMore: page.hasMore, limit: page.limit, offset: page.offset };
}

export async function listStores(env: WorkerEnv, url: URL) {
  const [stores, products, countries] = await Promise.all([
    select(env, 'stores', { is_active: 'eq.true', is_demo: 'eq.false', order: 'name.asc' }),
    select(env, 'products', { is_active: 'eq.true', is_demo: 'eq.false' }),
    select(env, 'countries', { is_active: 'eq.true', marketplace_enabled: 'eq.true' }),
  ]);
  const countryMap = new Map(countries.map((row) => [String(row.code).toUpperCase(), row]));
  const q = text(url.searchParams.get('q'));
  const country = text(url.searchParams.get('country'));
  const rows = stores.filter((store) => {
    if (q && ![store.name, store.username, store.description].some((value) => text(value).includes(q))) return false;
    if (country && text(store.country_code) !== country) return false;
    return true;
  }).map((store) => ({
    ...store,
    country: countryMap.get(String(store.country_code ?? '').toUpperCase()) ?? null,
    products_count: products.filter((product) => String(product.store_id) === String(store.id)).length,
    following: false,
  }));
  const page = paginate(rows, url);
  return { stores: page.items, total: page.total, hasMore: page.hasMore, limit: page.limit, offset: page.offset };
}

export async function getStore(env: WorkerEnv, value: string) {
  const rows = await select(env, 'stores', { is_active: 'eq.true', or: `(id.eq.${encodeURIComponent(value)},slug.eq.${encodeURIComponent(value)},username.eq.${encodeURIComponent(value)})`, limit: '1' });
  if (!rows[0]) throw new CatalogError(404, 'Store not found');
  return rows[0];
}

export async function bootstrap(env: WorkerEnv) {
  const [categories, countries, currencies] = await Promise.all([
    select(env, 'categories', { is_active: 'eq.true', order: 'sort_order.asc' }),
    select(env, 'countries', { is_active: 'eq.true', marketplace_enabled: 'eq.true', order: 'name_en.asc' }),
    select(env, 'currencies', { is_active: 'eq.true', order: 'code.asc' }),
  ]);
  return { categories, countries, currencies };
}
