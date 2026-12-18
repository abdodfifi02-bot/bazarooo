import type {
  Category,
  Country,
  Product,
  ProductReview,
  ProductVideo,
  Story,
  Store,
  Subscription,
} from '../shared/types.ts';
import { calculateDiscountedPrice, isProductPubliclyAvailable, isStoreSubscriptionActive, paginateArray } from '../shared/rules.ts';

type SupabaseRow = Record<string, unknown>;

type CatalogQuery = {
  q?: string;
  category?: string;
  storeId?: string;
  country?: string;
  currency?: string;
  discountOnly?: boolean;
  inStockOnly?: boolean;
  sort?: string;
  limit?: number;
  offset?: number;
  userId?: string | null;
};

export class SupabaseRepositoryError extends Error {
  readonly status: number;

  constructor(message: string, status = 503) {
    super(message);
    this.name = 'SupabaseRepositoryError';
    this.status = status;
  }
}

function supabaseConfig() {
  const rawUrl = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!rawUrl || !serviceKey) {
    throw new SupabaseRepositoryError('Supabase server persistence is not configured', 503);
  }
  const url = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}.supabase.co`;
  return { url, serviceKey };
}

export function isSupabasePersistenceEnabled(): boolean {
  return (process.env.BAZAROOO_PERSISTENCE || '').trim().toLowerCase() === 'supabase';
}

export function isAtomicCommerceEnabled(): boolean {
  return isSupabasePersistenceEnabled()
    && (process.env.BAZAROOO_ATOMIC_COMMERCE || '').trim().toLowerCase() === 'true';
}

async function callRpc<T>(functionName: string, body: Record<string, unknown>): Promise<T> {
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(`${url}/rest/v1/rpc/${encodeURIComponent(functionName)}`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 240);
    throw new SupabaseRepositoryError(`Supabase RPC failed for ${functionName}: HTTP ${response.status} ${detail}`, response.status >= 500 ? 503 : response.status);
  }
  return await response.json() as T;
}

export async function createOrderAtomic(input: {
  orderId: string;
  itemId: string;
  customerId: string | null;
  productId: string;
  quantity: number;
  customerName: string;
  customerPhone: string;
  shippingCountry: string;
  shippingCity: string;
  shippingAddress: string;
  couponCode?: string | null;
}) {
  return callRpc<{ order: Record<string, unknown> }>('bazarooo_create_order_atomic', {
    p_order_id: input.orderId,
    p_item_id: input.itemId,
    p_customer_id: input.customerId,
    p_product_id: input.productId,
    p_quantity: input.quantity,
    p_customer_name: input.customerName,
    p_customer_phone: input.customerPhone,
    p_shipping_country: input.shippingCountry,
    p_shipping_city: input.shippingCity,
    p_shipping_address: input.shippingAddress,
    p_coupon_code: input.couponCode || null,
  });
}

export async function transitionOrderAtomic(orderId: string, nextStatus: string) {
  return callRpc<{ order: Record<string, unknown> }>('bazarooo_transition_order_atomic', {
    p_order_id: orderId,
    p_next_status: nextStatus,
  });
}

async function selectRows<T>(table: string, params: Record<string, string> = {}): Promise<T[]> {
  const { url, serviceKey } = supabaseConfig();
  const query = new URLSearchParams({ select: '*', ...params });
  const response = await fetch(`${url}/rest/v1/${encodeURIComponent(table)}?${query.toString()}`, {
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      Accept: 'application/json',
    },
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 240);
    throw new SupabaseRepositoryError(`Supabase query failed for ${table}: HTTP ${response.status} ${detail}`, response.status >= 500 ? 503 : response.status);
  }
  const payload: unknown = await response.json();
  if (!Array.isArray(payload)) {
    throw new SupabaseRepositoryError(`Supabase returned an invalid response for ${table}`);
  }
  return payload as T[];
}

function includesQuery(value: unknown, q: string): boolean {
  if (!q) return true;
  return String(value ?? '').toLocaleLowerCase().includes(q.toLocaleLowerCase());
}

function normalizeLimit(value: number | undefined): number | undefined {
  if (value === undefined || !Number.isFinite(value)) return undefined;
  return Math.min(100, Math.max(1, Math.trunc(value)));
}

export async function listPublicProducts(query: CatalogQuery) {
  const [products, stores, categories, countries, subscriptions, videos, reviews, favorites] = await Promise.all([
    selectRows<Product>('products', { is_demo: 'eq.false' }),
    selectRows<Store>('stores', { is_active: 'eq.true' }),
    selectRows<Category>('categories', { is_active: 'eq.true', order: 'sort_order.asc' }),
    selectRows<Country>('countries', { is_active: 'eq.true', marketplace_enabled: 'eq.true' }),
    selectRows<Subscription>('subscriptions'),
    selectRows<ProductVideo>('product_videos', { is_active: 'eq.true' }),
    selectRows<ProductReview>('product_reviews'),
    query.userId
      ? selectRows<SupabaseRow>('product_favorites', { user_id: `eq.${query.userId}` })
      : Promise.resolve<SupabaseRow[]>([]),
  ]);

  const storeMap = new Map(stores.map((store) => [store.id, store]));
  const categoryMap = new Map(categories.map((category) => [category.id, category]));
  const countryMap = new Map(countries.map((country) => [country.code.toUpperCase(), country]));
  const favoriteIds = new Set(favorites.map((row) => String(row.product_id)));
  const activeStoreIds = new Set(
    stores
      .filter((store) => isStoreSubscriptionActive(store, subscriptions))
      .map((store) => store.id),
  );
  const q = query.q?.trim() || '';

  let items = products.filter((product) => {
    const store = storeMap.get(product.store_id);
    if (!store || !activeStoreIds.has(store.id)) return false;
    if (!isProductPubliclyAvailable(product)) return false;
    const country = countryMap.get(store.country_code.toUpperCase());
    if (country && (!country.is_active || !country.marketplace_enabled)) return false;
    if (query.storeId && product.store_id !== query.storeId) return false;
    if (query.category && product.category_id !== query.category) return false;
    if (query.country && store.country_code.toUpperCase() !== query.country.toUpperCase()) return false;
    if (query.currency && (product.currency_code || store.currency_code) !== query.currency) return false;
    if (query.discountOnly && !(Number(product.discount_percent) > 0)) return false;
    if (query.inStockOnly && !(Number(product.stock) > 0)) return false;
    if (q && ![product.title_ar, product.title_fr, product.title_en, product.description_ar, product.description_fr, product.description_en].some((value) => includesQuery(value, q))) return false;
    return true;
  });

  if (query.sort === 'price_asc') {
    items.sort((a, b) => calculateDiscountedPrice(a.price_mad, a.discount_percent) - calculateDiscountedPrice(b.price_mad, b.discount_percent));
  } else if (query.sort === 'price_desc') {
    items.sort((a, b) => calculateDiscountedPrice(b.price_mad, b.discount_percent) - calculateDiscountedPrice(a.price_mad, a.discount_percent));
  } else if (query.sort === 'popular') {
    items.sort((a, b) => b.favorites_count + b.views_count - (a.favorites_count + a.views_count));
  } else {
    items.sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  const enriched = items.map((product) => {
    const store = storeMap.get(product.store_id) || null;
    const productReviews = reviews.filter((review) => review.product_id === product.id);
    const rating = productReviews.length
      ? productReviews.reduce((sum, review) => sum + Number(review.rating || 0), 0) / productReviews.length
      : 0;
    const video = videos.find((candidate) => candidate.product_id === product.id) || null;
    const resolvedCurrency = product.currency_code || store?.currency_code || 'MAD';
    return {
      ...product,
      rating_avg: rating,
      rating_count: productReviews.length,
      currency_code: resolvedCurrency,
      final_price_mad: calculateDiscountedPrice(product.price_mad, product.discount_percent),
      store,
      category: product.category_id ? categoryMap.get(product.category_id) || null : null,
      has_video: Boolean(video),
      video_id: video?.id || null,
      is_favorited: favoriteIds.has(product.id),
    };
  });

  const paged = paginateArray(enriched, normalizeLimit(query.limit), Math.max(0, Math.trunc(query.offset || 0)));
  return {
    products: paged.items,
    total: paged.total,
    hasMore: paged.hasMore,
    limit: paged.limit,
    offset: paged.offset,
  };
}

type StoresQuery = {
  q?: string;
  category?: string;
  country?: string;
  currency?: string;
  limit?: number;
  offset?: number;
  userId?: string | null;
};

export async function listPublicStores(query: StoresQuery) {
  const [stores, countries, subscriptions, products, videos, stories, follows] = await Promise.all([
    selectRows<Store>('stores', { is_active: 'eq.true', is_demo: 'eq.false' }),
    selectRows<Country>('countries', { is_active: 'eq.true', marketplace_enabled: 'eq.true' }),
    selectRows<Subscription>('subscriptions'),
    selectRows<Product>('products', { is_active: 'eq.true', is_demo: 'eq.false' }),
    selectRows<ProductVideo>('product_videos', { is_active: 'eq.true', is_demo: 'eq.false' }),
    selectRows<Story>('stories', { is_active: 'eq.true', is_demo: 'eq.false' }),
    query.userId
      ? selectRows<SupabaseRow>('store_follows', { user_id: `eq.${query.userId}` })
      : Promise.resolve<SupabaseRow[]>([]),
  ]);

  const countryMap = new Map(countries.map((country) => [country.code.toUpperCase(), country]));
  const followedIds = new Set(follows.map((row) => String(row.store_id)));
  const q = query.q?.trim().toLocaleLowerCase() || '';
  const category = query.category?.trim() || '';
  const now = Date.now();
  const activeStoreIds = new Set(
    stores
      .filter((store) => isStoreSubscriptionActive(store, subscriptions))
      .filter((store) => {
        const country = countryMap.get(store.country_code.toUpperCase());
        return !country || (country.is_active && country.marketplace_enabled);
      })
      .filter((store) => !query.userId || store.owner_id !== query.userId)
      .filter((store) => !query.country || store.country_code.toUpperCase() === query.country!.toUpperCase())
      .filter((store) => !query.currency || store.currency_code === query.currency)
      .filter((store) => !q || [store.name, store.username, store.description].some((value) => includesQuery(value, q)))
      .filter((store) => {
        if (!category || category === 'all') return true;
        return store.category_id === category || products.some((product) => product.store_id === store.id && product.category_id === category);
      })
      .map((store) => store.id),
  );

  const enriched = stores
    .filter((store) => activeStoreIds.has(store.id))
    .sort((a, b) => {
      if (Boolean(b.is_official) !== Boolean(a.is_official)) return b.is_official ? 1 : -1;
      return a.name.localeCompare(b.name);
    })
    .map((store) => ({
      ...store,
      country: countryMap.get(store.country_code.toUpperCase()) || null,
      products_count: products.filter((product) => product.store_id === store.id && isProductPubliclyAvailable(product)).length,
      videos_count: videos.filter((video) => {
        if (video.store_id !== store.id) return false;
        if (!video.product_id) return true;
        return products.some((product) => product.id === video.product_id && isProductPubliclyAvailable(product));
      }).length,
      active_stories_count: stories.filter((story) => story.store_id === store.id && isStoryActiveRow(story, now)).length,
      following: followedIds.has(store.id),
    }));

  const paged = paginateArray(enriched, normalizeLimit(query.limit), Math.max(0, Math.trunc(query.offset || 0)));
  return {
    stores: paged.items,
    total: paged.total,
    hasMore: paged.hasMore,
    limit: paged.limit,
    offset: paged.offset,
  };
}

function isStoryActiveRow(story: Pick<Story, 'is_active' | 'is_suspended' | 'expires_at'>, nowMs: number): boolean {
  if (!story.is_active || story.is_suspended) return false;
  const expiry = Date.parse(story.expires_at);
  return Number.isFinite(expiry) && expiry > nowMs;
}
