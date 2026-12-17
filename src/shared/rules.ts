import type {
  AutoListing,
  BankAccount,
  BillingInterval,
  Category,
  CategoryAttributeField,
  Country,
  Currency,
  Language,
  MaskedBankAccount,
  Order,
  Product,
  Profile,
  RealEstateListing,
  ShareAnalyticsSummary,
  ShareEvent,
  SharePlatform,
  Store,
  Story,
  Subscription,
  SubscriptionPlan,
  SubscriptionStatus,
} from './types';
import { isMerchantUser } from './rbac';

export function calculateDiscountedPrice(
  priceAmount: number,
  discountPercent: number
): number {
  const safePrice = Number.isFinite(priceAmount) && priceAmount > 0 ? priceAmount : 0;
  const safeDiscount =
    Number.isFinite(discountPercent) && discountPercent > 0
      ? Math.min(90, Math.max(0, discountPercent))
      : 0;
  return Math.round(safePrice * (1 - safeDiscount / 100) * 100) / 100;
}

export function calculateSubscriptionDates(
  startDate: Date,
  durationDays: number
): { startsAt: string; expiresAt: string } {
  const safeDays = Math.max(1, Math.floor(durationDays || 30));
  const startsAt = new Date(startDate.getTime());
  const expiresAt = new Date(startDate.getTime() + safeDays * 24 * 60 * 60 * 1000);
  return {
    startsAt: startsAt.toISOString(),
    expiresAt: expiresAt.toISOString(),
  };
}

export function computeSubscriptionAmountFromPlan(
  plan: Pick<SubscriptionPlan, 'price_mad' | 'is_active'>
): number {
  if (!plan.is_active) {
    throw new Error('Subscription plan is inactive');
  }
  if (!Number.isFinite(plan.price_mad) || plan.price_mad <= 0) {
    throw new Error('Invalid subscription plan price');
  }
  return Math.round(plan.price_mad * 100) / 100;
}

export function canSellerPublishProduct(
  plan: Pick<SubscriptionPlan, 'max_products'> | null,
  currentProductCount: number,
  subscriptionStatus: SubscriptionStatus | null
): { allowed: boolean; reason?: string } {
  if (subscriptionStatus !== 'Active' || !plan) {
    return { allowed: false, reason: 'SUBSCRIPTION_REQUIRED' };
  }
  if (currentProductCount >= plan.max_products) {
    return { allowed: false, reason: 'PRODUCT_LIMIT_REACHED' };
  }
  return { allowed: true };
}

export function canSellerPublishVideo(
  plan: Pick<SubscriptionPlan, 'allow_video'> | null,
  subscriptionStatus: SubscriptionStatus | null
): { allowed: boolean; reason?: string } {
  if (subscriptionStatus !== 'Active' || !plan) {
    return { allowed: false, reason: 'SUBSCRIPTION_REQUIRED' };
  }
  if (!plan.allow_video) {
    return { allowed: false, reason: 'PLAN_UPGRADE_REQUIRED' };
  }
  return { allowed: true };
}

export function validateBankTransferInput(input: {
  transferAmount: number;
  transferReference: string;
  transferDate: string;
  sendingBank: string;
  expectedPlanPrice: number;
}): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!Number.isFinite(input.transferAmount) || input.transferAmount <= 0) {
    errors.push('INVALID_AMOUNT');
  } else if (input.transferAmount < input.expectedPlanPrice) {
    errors.push('AMOUNT_BELOW_PLAN_PRICE');
  }
  if (!input.transferReference || input.transferReference.trim().length < 3) {
    errors.push('INVALID_REFERENCE');
  }
  if (!input.transferDate || !/^\d{4}-\d{2}-\d{2}$/.test(input.transferDate)) {
    errors.push('INVALID_DATE');
  }
  if (!input.sendingBank || input.sendingBank.trim().length < 2) {
    errors.push('INVALID_SENDING_BANK');
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Pure demo-isolation filter: preserves EVERY record where is_demo === false
 * and removes only records explicitly marked is_demo === true.
 */
export function filterDemoDeletion<T extends { is_demo: boolean }>(
  records: T[]
): { kept: T[]; deletedCount: number } {
  const kept = records.filter((r) => r.is_demo !== true);
  return {
    kept,
    deletedCount: records.length - kept.length,
  };
}

/**
 * Masks sensitive bank account strings (RIB / IBAN / Account Number) while preserving
 * only a minimal prefix (if IBAN-like) and the last 4 digits. Never leaks full account numbers.
 */
export function maskAccountNumber(rawValue: string): string {
  const cleaned = String(rawValue || '').replace(/\s+/g, '').trim();
  if (!cleaned) return '';
  if (cleaned.length <= 4) return '••••';
  const last4 = cleaned.slice(-4);
  const hasAlphaPrefix = /^[A-Z]{2}\d{2}/i.test(cleaned);
  if (hasAlphaPrefix && cleaned.length >= 8) {
    const prefix = cleaned.slice(0, 4).toUpperCase();
    return `${prefix} •••• •••• •••• ${last4}`;
  }
  return `•••• •••• •••• ${last4}`;
}

export function toMaskedBankAccount(bank: BankAccount): MaskedBankAccount {
  const maskedRib = maskAccountNumber(bank.rib);
  const maskedIban = maskAccountNumber(bank.iban);
  const primaryMasked = maskedIban
    ? `IBAN: ${maskedIban}`
    : maskedRib
      ? `RIB: ${maskedRib}`
      : '••••';

  return {
    id: bank.id,
    bank_code: bank.bank_code,
    bank_name: bank.bank_name,
    logo_url: bank.logo_url,
    account_holder: bank.account_holder,
    country_code: bank.country_code,
    currency_code: bank.currency_code,
    masked_rib: maskedRib,
    masked_iban: maskedIban,
    masked_account: primaryMasked,
    sort_order: bank.sort_order,
    is_active: bank.is_active,
    updated_at: bank.updated_at,
  };
}

const FALLBACK_SYMBOLS: Record<string, { ar: string; latin: string }> = {
  MAD: { ar: 'د.م.', latin: 'DH' },
  USD: { ar: '$', latin: '$' },
  EUR: { ar: '€', latin: '€' },
  GBP: { ar: '£', latin: '£' },
  SAR: { ar: 'ر.س.', latin: 'SAR' },
  AED: { ar: 'د.إ.', latin: 'AED' },
};

/**
 * Formats an amount in its assigned currency WITHOUT performing any invented currency conversion.
 */
export function formatMoney(
  amount: number,
  currencyCode = 'MAD',
  currencies?: Currency[],
  lang: Language = 'ar'
): string {
  const code = (currencyCode || 'MAD').toUpperCase();
  const match = currencies?.find((c) => c.code.toUpperCase() === code);
  const decimals = match?.decimal_places ?? 2;
  const num = Number(amount || 0);
  const hasFraction = Math.abs(num % 1) > 0.0001;
  const formatted = num.toLocaleString('en-US', {
    minimumFractionDigits: hasFraction ? Math.min(2, decimals) : 0,
    maximumFractionDigits: decimals,
  });

  if (match) {
    const sym = lang === 'ar' ? match.symbol : match.symbol_en || match.symbol;
    if (sym === '$' || sym === '€' || sym === '£') {
      return `${sym}${formatted}`;
    }
    return `${formatted} ${sym}`;
  }

  const fb = FALLBACK_SYMBOLS[code];
  if (fb) {
    const sym = lang === 'ar' ? fb.ar : fb.latin;
    if (sym === '$' || sym === '€' || sym === '£') {
      return `${sym}${formatted}`;
    }
    return `${formatted} ${sym}`;
  }
  return `${formatted} ${code}`;
}

export function formatCurrencyMad(amount: number, lang: Language = 'ar'): string {
  return formatMoney(amount, 'MAD', undefined, lang);
}

export function buildWhatsAppOrderUrl(
  phone: string,
  productName: string,
  priceAmount: number,
  storeName: string,
  affiliateCode?: string | null,
  currencyCode = 'MAD',
  countryPhonePrefix = '212'
): string {
  const raw = String(phone || '').trim();
  let normalizedPhone = raw.replace(/[^\d]/g, '');
  if (raw.startsWith('+')) {
    normalizedPhone = raw.slice(1).replace(/[^\d]/g, '');
  } else if (normalizedPhone.startsWith('00')) {
    normalizedPhone = normalizedPhone.slice(2);
  } else if (normalizedPhone.startsWith('0')) {
    const cleanPrefix = countryPhonePrefix.replace(/[^\d]/g, '') || '212';
    normalizedPhone = `${cleanPrefix}${normalizedPhone.slice(1)}`;
  }
  const affiliateLine = affiliateCode ? `\nRef: ${affiliateCode}` : '';
  const unitLabel = currencyCode === 'MAD' ? 'DH' : currencyCode;
  const message = `السلام عليكم ${storeName}، أريد الاستفسار عن المنتج: ${productName} (${priceAmount} ${unitLabel}) عبر BAZAROOO.${affiliateLine}`;
  return `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(message)}`;
}

export function isValidUploadFile(
  mimeType: string,
  sizeBytes: number,
  allowedMimes: string[],
  maxBytes = 10 * 1024 * 1024
): { valid: boolean; reason?: string } {
  if (!allowedMimes.includes(mimeType)) {
    return { valid: false, reason: 'UNSUPPORTED_FILE_TYPE' };
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0 || sizeBytes > maxBytes) {
    return { valid: false, reason: 'FILE_TOO_LARGE' };
  }
  return { valid: true };
}

export function buildShareLinks(params: {
  url: string;
  title: string;
  text?: string;
}): Record<'whatsapp' | 'facebook' | 'messenger' | 'telegram' | 'x', string> {
  const encodedUrl = encodeURIComponent(params.url);
  const fullText = params.text ? `${params.title} — ${params.text}` : params.title;
  const encodedWithUrl = encodeURIComponent(`${fullText}\n${params.url}`);
  const encodedText = encodeURIComponent(fullText);

  return {
    whatsapp: `https://wa.me/?text=${encodedWithUrl}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`,
    messenger: `https://www.facebook.com/dialog/send?link=${encodedUrl}&redirect_uri=${encodedUrl}`,
    telegram: `https://t.me/share/url?url=${encodedUrl}&text=${encodedText}`,
    x: `https://twitter.com/intent/tweet?text=${encodedText}&url=${encodedUrl}`,
  };
}

export function filterGlobalProducts<T extends Product>(
  products: T[],
  storesById: Map<string, Store>,
  filters: {
    q?: string;
    category?: string;
    storeId?: string;
    countryCode?: string;
    currencyCode?: string;
    discountOnly?: boolean;
    inStockOnly?: boolean;
  }
): T[] {
  const q = filters.q?.trim().toLowerCase() || '';
  return products.filter((p) => {
    const store = storesById.get(p.store_id);
    if (filters.countryCode && filters.countryCode !== 'all') {
      if (!store || store.country_code.toUpperCase() !== filters.countryCode.toUpperCase()) {
        return false;
      }
    }
    if (filters.currencyCode && filters.currencyCode !== 'all') {
      const prodCur = (p.currency_code || store?.currency_code || 'MAD').toUpperCase();
      if (prodCur !== filters.currencyCode.toUpperCase()) {
        return false;
      }
    }
    if (filters.category && filters.category !== 'all' && p.category_id !== filters.category) {
      return false;
    }
    if (filters.storeId && p.store_id !== filters.storeId) {
      return false;
    }
    if (filters.discountOnly && p.discount_percent <= 0) {
      return false;
    }
    if (filters.inStockOnly && p.stock <= 0) {
      return false;
    }
    if (q) {
      const hay = [
        p.title_ar,
        p.title_fr,
        p.title_en,
        p.description_ar,
        p.description_en,
        store?.name || '',
        store?.city || '',
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function filterGlobalStores<T extends Store>(
  stores: T[],
  filters: { q?: string; countryCode?: string; currencyCode?: string }
): T[] {
  const q = filters.q?.trim().toLowerCase() || '';
  return stores.filter((s) => {
    if (filters.countryCode && filters.countryCode !== 'all') {
      if (s.country_code.toUpperCase() !== filters.countryCode.toUpperCase()) return false;
    }
    if (filters.currencyCode && filters.currencyCode !== 'all') {
      if (s.currency_code.toUpperCase() !== filters.currencyCode.toUpperCase()) return false;
    }
    if (q) {
      const hay = `${s.name} ${s.username} ${s.city} ${s.region} ${s.description}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function computeShareAnalytics(events: ShareEvent[]): ShareAnalyticsSummary {
  const byPlatform: Record<SharePlatform, number> = {
    whatsapp: 0,
    facebook: 0,
    messenger: 0,
    instagram: 0,
    tiktok: 0,
    telegram: 0,
    x: 0,
    copy_link: 0,
    native: 0,
  };

  let productShares = 0;
  let storeShares = 0;
  let videoShares = 0;

  for (const ev of events) {
    if (ev.platform in byPlatform) {
      byPlatform[ev.platform] += 1;
    }
    if (ev.target_type === 'product' || ev.target_type === 'offer') productShares += 1;
    else if (ev.target_type === 'store') storeShares += 1;
    else if (ev.target_type === 'video') videoShares += 1;
  }

  return {
    totalShares: events.length,
    productShares,
    storeShares,
    videoShares,
    byPlatform,
  };
}

export function getCountryFlagEmoji(countryCode?: string | null): string {
  const clean = String(countryCode || '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(clean)) return '🌍';
  const base = 127397;
  return String.fromCodePoint(clean.charCodeAt(0) + base, clean.charCodeAt(1) + base);
}

export interface FilterableFeedVideo {
  title_ar: string;
  title_fr: string;
  title_en: string;
  following_store: boolean;
  following_creator?: boolean;
  product?: {
    title_ar: string;
    title_fr: string;
    title_en: string;
    description_ar?: string;
    description_fr?: string;
    description_en?: string;
  } | null;
  store?: {
    name: string;
    city?: string;
    country_code?: string;
  } | null;
}

export function filterFeedVideos<T extends FilterableFeedVideo>(
  videos: T[],
  options: { tab: 'for_you' | 'following'; query?: string }
): T[] {
  const q = options.query?.trim().toLowerCase() || '';
  return videos.filter((v) => {
    if (options.tab === 'following' && !v.following_store) {
      return false;
    }
    if (q) {
      const hay = [
        v.title_ar,
        v.title_fr,
        v.title_en,
        v.product?.title_ar || '',
        v.product?.title_fr || '',
        v.product?.title_en || '',
        v.product?.description_ar || '',
        v.product?.description_en || '',
        v.store?.name || '',
        v.store?.city || '',
        v.store?.country_code || '',
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export const RESERVED_STORE_SLUGS = new Set([
  'api',
  'admin',
  'affiliate',
  'affiliates',
  'auth',
  'feed',
  'home',
  'marketplace',
  'stores',
  'creators',
  'plans',
  'seller',
  'notifications',
  'profile',
  'product',
  'video',
  'creator',
  'store',
  'uploads',
  'assets',
  'sitemap',
  'robots',
  'www',
  'app',
  'mail',
  'ftp',
  'support',
  'help',
  'static',
  'media',
  'cdn',
  'bazarooo',
]);

export function normalizeStoreSlug(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[_\s]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function validateStoreSlug(raw: string): {
  valid: boolean;
  normalized: string;
  reason?: 'TOO_SHORT' | 'TOO_LONG' | 'INVALID_FORMAT' | 'RESERVED';
} {
  const normalized = normalizeStoreSlug(raw);
  if (normalized.length < 3) {
    return { valid: false, normalized, reason: 'TOO_SHORT' };
  }
  if (normalized.length > 40) {
    return { valid: false, normalized, reason: 'TOO_LONG' };
  }
  if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(normalized) || normalized.includes('--')) {
    return { valid: false, normalized, reason: 'INVALID_FORMAT' };
  }
  if (RESERVED_STORE_SLUGS.has(normalized)) {
    return { valid: false, normalized, reason: 'RESERVED' };
  }
  return { valid: true, normalized };
}

export function generateUniqueStoreSlug(
  baseInput: string,
  takenSlugs: Iterable<string>
): string {
  const taken = new Set(Array.from(takenSlugs).map((s) => String(s).toLowerCase()));
  let base = normalizeStoreSlug(baseInput);
  if (base.length < 3 || RESERVED_STORE_SLUGS.has(base)) {
    base = `store-${base || 'shop'}`.slice(0, 34).replace(/-+$/g, '');
    if (base.length < 3) base = 'bazarooo-shop';
  }
  base = base.slice(0, 34).replace(/-+$/g, '');
  if (!taken.has(base) && !RESERVED_STORE_SLUGS.has(base)) {
    return base;
  }
  let suffix = 2;
  while (suffix < 10000) {
    const candidate = `${base.slice(0, 33)}-${suffix}`;
    if (!taken.has(candidate) && !RESERVED_STORE_SLUGS.has(candidate)) {
      return candidate;
    }
    suffix += 1;
  }
  return `${base.slice(0, 28)}-${Date.now().toString(36)}`;
}

export function resolveStoreSlugLookup<T extends Pick<Store, 'id' | 'slug' | 'username' | 'previous_slugs'>>(
  stores: T[],
  rawKey: string
): {
  store: T | null;
  matchedVia: 'id' | 'slug' | 'username' | 'previous_slug' | null;
  redirectToSlug: string | null;
} {
  let decoded = rawKey;
  try {
    decoded = decodeURIComponent(rawKey);
  } catch {
    decoded = rawKey;
  }
  const key = decoded.trim().toLowerCase().replace(/^@+/, '');
  if (!key) {
    return { store: null, matchedVia: null, redirectToSlug: null };
  }

  const bySlug = stores.find((s) => s.slug.toLowerCase() === key);
  if (bySlug) {
    return { store: bySlug, matchedVia: 'slug', redirectToSlug: null };
  }

  const byPrev = stores.find((s) =>
    (s.previous_slugs || []).some((prev) => prev.toLowerCase() === key)
  );
  if (byPrev) {
    return { store: byPrev, matchedVia: 'previous_slug', redirectToSlug: byPrev.slug };
  }

  const byUsername = stores.find((s) => s.username.toLowerCase() === key);
  if (byUsername) {
    return {
      store: byUsername,
      matchedVia: 'username',
      redirectToSlug: byUsername.slug.toLowerCase() !== key ? byUsername.slug : null,
    };
  }

  const byId = stores.find((s) => s.id.toLowerCase() === key);
  if (byId) {
    return {
      store: byId,
      matchedVia: 'id',
      redirectToSlug: byId.slug || null,
    };
  }

  return { store: null, matchedVia: null, redirectToSlug: null };
}

export function buildCanonicalStoreUrl(origin: string, slug: string): string {
  const cleanOrigin = String(origin || '').replace(/\/$/, '');
  const cleanSlug = encodeURIComponent(normalizeStoreSlug(slug) || slug);
  return `${cleanOrigin}/store/${cleanSlug}`;
}

export function computeStoryExpiry(createdAt: Date, durationHours = 24): string {
  const hours = Number.isFinite(durationHours) && durationHours > 0 ? Math.min(168, durationHours) : 24;
  return new Date(createdAt.getTime() + hours * 60 * 60 * 1000).toISOString();
}

export function isStoryActive(
  story: Pick<Story, 'is_active' | 'is_suspended' | 'expires_at'>,
  nowMs = Date.now()
): boolean {
  if (!story.is_active || story.is_suspended) return false;
  const expMs = Date.parse(story.expires_at);
  if (!Number.isFinite(expMs)) return false;
  return expMs > nowMs;
}

export function paginateArray<T>(
  items: T[],
  limitInput?: number,
  offsetInput?: number
): { items: T[]; total: number; limit: number; offset: number; hasMore: boolean } {
  const total = items.length;
  const limit = Number.isFinite(limitInput) && (limitInput as number) > 0
    ? Math.min(100, Math.floor(limitInput as number))
    : total || 20;
  const offset = Number.isFinite(offsetInput) && (offsetInput as number) >= 0
    ? Math.floor(offsetInput as number)
    : 0;
  const sliced = items.slice(offset, offset + limit);
  return {
    items: sliced,
    total,
    limit,
    offset,
    hasMore: offset + sliced.length < total,
  };
}

/**
 * Normalizes Arabic and Latin store names for case-insensitive, diacritic-tolerant matching.
 */
export function normalizeSearchText(input: string): string {
  return String(input || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // Strip Arabic diacritics & tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Searches stores STRICTLY by `store.name` (supports full name, partial name,
 * uppercase/lowercase, Arabic and Latin). Does NOT match URL, username, ID, country, or category.
 * Filters strictly to active (`is_active === true`) stores.
 */
export function searchStoresByNameOnly<
  T extends Pick<Store, 'id' | 'name' | 'is_active' | 'is_verified' | 'followers_count'>
>(stores: T[], rawQuery: string): T[] {
  const q = normalizeSearchText(rawQuery);
  if (!q) return [];

  const matched: Array<{ store: T; score: number }> = [];
  for (const store of stores) {
    if (!store.is_active) continue;
    const normName = normalizeSearchText(store.name);
    if (!normName) continue;

    if (normName === q) {
      matched.push({ store, score: 3 });
    } else if (normName.startsWith(q)) {
      matched.push({ store, score: 2 });
    } else if (normName.includes(q)) {
      matched.push({ store, score: 1 });
    }
  }

  matched.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.store.is_verified !== b.store.is_verified) return a.store.is_verified ? -1 : 1;
    return (b.store.followers_count || 0) - (a.store.followers_count || 0);
  });

  return matched.map((m) => m.store);
}

/**
 * A product is publicly visible in Marketplace, Feeds, Storefronts, and Creator pages
 * ONLY if it is active AND has available stock (> 0).
 */
export function isProductPubliclyAvailable(
  product: Pick<Product, 'is_active' | 'stock'> | null | undefined
): boolean {
  if (!product) return false;
  return Boolean(product.is_active) && Number(product.stock) > 0;
}

export type ProductStockStatus = 'out_of_stock' | 'low_stock' | 'in_stock';

export function getProductStockStatus(
  stock: number,
  lowStockThreshold = 5
): ProductStockStatus {
  const safeStock = Number(stock || 0);
  const safeThreshold = Number.isFinite(lowStockThreshold) && lowStockThreshold > 0 ? Math.floor(lowStockThreshold) : 5;
  if (safeStock <= 0) return 'out_of_stock';
  if (safeStock <= safeThreshold) return 'low_stock';
  return 'in_stock';
}

/**
 * Checks whether an order status commits stock deduction.
 * Pending orders do not permanently consume stock until confirmed (or shipped/delivered).
 */
export function isStockCommittedOrderStatus(status: Order['status']): boolean {
  return status === 'confirmed' || status === 'shipped' || status === 'delivered';
}

/**
 * Computes idempotent stock delta using the order's `stock_deducted` lock flag
 * so stock is deducted ONCE on sale confirmation and restored ONCE if cancelled afterwards.
 */
export function computeOrderStockTransition(params: {
  nextStatus: Order['status'];
  stockDeducted: boolean;
  quantity: number;
}): { delta: number; nextStockDeducted: boolean } {
  const safeQty = Math.max(0, Math.floor(Number(params.quantity) || 0));
  if (safeQty === 0) {
    return { delta: 0, nextStockDeducted: params.stockDeducted };
  }
  const shouldBeDeducted = isStockCommittedOrderStatus(params.nextStatus);
  if (!params.stockDeducted && shouldBeDeducted) {
    return { delta: -safeQty, nextStockDeducted: true };
  }
  if (params.stockDeducted && params.nextStatus === 'cancelled') {
    return { delta: safeQty, nextStockDeducted: false };
  }
  return { delta: 0, nextStockDeducted: params.stockDeducted };
}

/**
 * Legacy status-diff helper kept for compatibility; prefers computeOrderStockTransition.
 */
export function computeOrderStatusInventoryDelta(
  prevStatus: Order['status'],
  nextStatus: Order['status'],
  quantity: number
): number {
  const safeQty = Math.max(0, Math.floor(Number(quantity) || 0));
  if (safeQty === 0 || prevStatus === nextStatus) return 0;
  const wasCommitted = isStockCommittedOrderStatus(prevStatus);
  const willCommit = isStockCommittedOrderStatus(nextStatus);
  if (!wasCommitted && willCommit) return -safeQty;
  if (wasCommitted && nextStatus === 'cancelled') return safeQty;
  return 0;
}

export interface CountrySalesSummary {
  country_code: string;
  orders_count: number;
  active_orders_count: number;
  revenue_by_currency: Record<string, number>;
  status_breakdown: Record<Order['status'], number>;
}

export function computeSellerSalesByCountry(
  orders: Array<Pick<Order, 'shipping_country' | 'currency_code' | 'total_mad' | 'status'>>,
  storeCountryFallback = 'MA'
): CountrySalesSummary[] {
  const map = new Map<string, CountrySalesSummary>();
  for (const ord of orders) {
    const code = (ord.shipping_country || storeCountryFallback || 'MA').trim().toUpperCase();
    let entry = map.get(code);
    if (!entry) {
      entry = {
        country_code: code,
        orders_count: 0,
        active_orders_count: 0,
        revenue_by_currency: {},
        status_breakdown: {
          pending: 0,
          confirmed: 0,
          shipped: 0,
          delivered: 0,
          cancelled: 0,
        },
      };
      map.set(code, entry);
    }
    entry.orders_count += 1;
    if (ord.status in entry.status_breakdown) {
      entry.status_breakdown[ord.status] += 1;
    }
    if (ord.status !== 'cancelled') {
      entry.active_orders_count += 1;
      const cur = (ord.currency_code || 'MAD').toUpperCase();
      entry.revenue_by_currency[cur] =
        Math.round(((entry.revenue_by_currency[cur] || 0) + Number(ord.total_mad || 0)) * 100) / 100;
    }
  }
  return Array.from(map.values()).sort((a, b) => b.orders_count - a.orders_count);
}

export interface AdminCountryAnalyticsRow {
  country_code: string;
  stores_count: number;
  active_sellers_count: number;
  orders_count: number;
  sales_by_currency: Record<string, number>;
}

export function computeAdminCountryAnalytics(
  countries: Array<Pick<Country, 'code'>>,
  stores: Array<Pick<Store, 'country_code' | 'is_active' | 'owner_id'>>,
  orders: Array<Pick<Order, 'shipping_country' | 'currency_code' | 'total_mad' | 'status'>>,
  profiles: Array<Pick<Profile, 'id' | 'role' | 'country_code' | 'is_suspended'>>
): AdminCountryAnalyticsRow[] {
  const map = new Map<string, AdminCountryAnalyticsRow>();
  const sellerSets = new Map<string, Set<string>>();

  const ensureRow = (rawCode: string): AdminCountryAnalyticsRow => {
    const code = (rawCode || 'MA').trim().toUpperCase();
    let row = map.get(code);
    if (!row) {
      row = {
        country_code: code,
        stores_count: 0,
        active_sellers_count: 0,
        orders_count: 0,
        sales_by_currency: {},
      };
      map.set(code, row);
      sellerSets.set(code, new Set());
    }
    return row;
  };

  for (const c of countries) ensureRow(c.code);

  for (const st of stores) {
    const row = ensureRow(st.country_code);
    row.stores_count += 1;
    if (st.is_active && st.owner_id) {
      sellerSets.get(row.country_code)?.add(st.owner_id);
    }
  }

  for (const p of profiles) {
    if (isMerchantUser(p) && !p.is_suspended) {
      const row = ensureRow(p.country_code);
      sellerSets.get(row.country_code)?.add(p.id);
    }
  }

  for (const ord of orders) {
    const row = ensureRow(ord.shipping_country);
    row.orders_count += 1;
    if (ord.status !== 'cancelled') {
      const cur = (ord.currency_code || 'MAD').toUpperCase();
      row.sales_by_currency[cur] =
        Math.round(((row.sales_by_currency[cur] || 0) + Number(ord.total_mad || 0)) * 100) / 100;
    }
  }

  for (const [code, row] of map.entries()) {
    row.active_sellers_count = sellerSets.get(code)?.size || 0;
  }

  return Array.from(map.values()).sort(
    (a, b) => b.orders_count - a.orders_count || b.stores_count - a.stores_count
  );
}

/**
 * Ensures the BAZAROOO Official store always ranks #1 in store listings.
 */
export function sortStoresWithOfficialFirst<
  T extends Pick<Store, 'is_official' | 'slug'>
>(stores: T[]): T[] {
  return [...stores].sort((a, b) => {
    const aOfficial = Boolean(a.is_official || a.slug === 'bazarooo-official');
    const bOfficial = Boolean(b.is_official || b.slug === 'bazarooo-official');
    if (aOfficial === bOfficial) return 0;
    return aOfficial ? -1 : 1;
  });
}

/**
 * Determines whether a store is allowed to appear publicly based on its owner's subscription status.
 * Official and demo stores stay visible; stores with zero subscription rows remain grandfathered
 * unless they have had subscriptions and none is currently active/unexpired.
 */
export function isStoreSubscriptionActive(
  store: Pick<Store, 'owner_id' | 'is_official' | 'is_demo' | 'is_active'>,
  subscriptions: Array<Pick<Subscription, 'seller_id' | 'status' | 'expires_at'>>,
  nowMs = Date.now()
): boolean {
  if (!store.is_active) return false;
  if (store.is_official || store.is_demo) return true;

  const sellerSubs = subscriptions.filter((s) => s.seller_id === store.owner_id);
  if (sellerSubs.length === 0) return true;

  return sellerSubs.some((s) => {
    if (s.status !== 'Active') return false;
    if (!s.expires_at) return true;
    const exp = Date.parse(s.expires_at);
    return Number.isFinite(exp) && exp > nowMs;
  });
}

/**
 * Finds Active subscriptions whose expires_at timestamp has passed.
 */
export function findNewlyExpiredSubscriptions<
  T extends Pick<Subscription, 'id' | 'seller_id' | 'status' | 'expires_at'>
>(subscriptions: T[], nowMs = Date.now()): T[] {
  return subscriptions.filter((s) => {
    if (s.status !== 'Active' || !s.expires_at) return false;
    const exp = Date.parse(s.expires_at);
    return Number.isFinite(exp) && exp <= nowMs;
  });
}

export interface BestSellingProductRow {
  product: Product;
  store: Store | null;
  units_sold: number;
  confirmed_orders_count: number;
  revenue: number;
  currency_code: string;
}

/**
 * Computes best-selling products strictly from confirmed, shipped, or delivered non-cancelled orders.
 * Pending and cancelled orders are NEVER counted.
 */
export function computeBestSellingProducts(params: {
  orders: Order[];
  products: Product[];
  stores: Store[];
  subscriptions?: Array<Pick<Subscription, 'seller_id' | 'status' | 'expires_at'>>;
  from?: string;
  to?: string;
  countryCode?: string;
  includeDemo?: boolean;
  includeHidden?: boolean;
  limit?: number;
  nowMs?: number;
}): BestSellingProductRow[] {
  const nowMs = params.nowMs ?? Date.now();
  const productMap = new Map(params.products.map((p) => [p.id, p]));
  const storeMap = new Map(params.stores.map((s) => [s.id, s]));
  const agg = new Map<
    string,
    { unitsSold: number; orderIds: Set<string>; revenue: number; currency: string }
  >();

  const targetCountry =
    params.countryCode && params.countryCode !== 'all' && params.countryCode !== 'ALL'
      ? params.countryCode.trim().toUpperCase()
      : null;

  for (const ord of params.orders) {
    if (!isStockCommittedOrderStatus(ord.status)) continue;
    if (!params.includeDemo && ord.is_demo) continue;
    const day = (ord.created_at || '').slice(0, 10);
    if (params.from && day < params.from) continue;
    if (params.to && day > params.to) continue;
    if (targetCountry && (ord.shipping_country || '').toUpperCase() !== targetCountry) continue;

    for (const item of ord.items || []) {
      const prod = productMap.get(item.product_id);
      if (!prod) continue;
      const store = storeMap.get(prod.store_id) || null;
      if (!params.includeHidden) {
        if (!isProductPubliclyAvailable(prod)) continue;
        if (!store || !store.is_active) continue;
        if (
          params.subscriptions &&
          !isStoreSubscriptionActive(store, params.subscriptions, nowMs)
        ) {
          continue;
        }
      }
      const qty = Math.max(0, Math.floor(Number(item.quantity) || 0));
      if (qty <= 0) continue;

      let entry = agg.get(prod.id);
      if (!entry) {
        entry = {
          unitsSold: 0,
          orderIds: new Set<string>(),
          revenue: 0,
          currency: (prod.currency_code || ord.currency_code || 'MAD').toUpperCase(),
        };
        agg.set(prod.id, entry);
      }
      entry.unitsSold += qty;
      entry.orderIds.add(ord.id);
      entry.revenue = Math.round((entry.revenue + qty * Number(item.unit_price_mad || prod.price_mad || 0)) * 100) / 100;
    }
  }

  const rows: BestSellingProductRow[] = [];
  for (const [productId, data] of agg.entries()) {
    const product = productMap.get(productId);
    if (!product) continue;
    rows.push({
      product,
      store: storeMap.get(product.store_id) || null,
      units_sold: data.unitsSold,
      confirmed_orders_count: data.orderIds.size,
      revenue: data.revenue,
      currency_code: data.currency,
    });
  }

  rows.sort(
    (a, b) =>
      b.units_sold - a.units_sold ||
      b.confirmed_orders_count - a.confirmed_orders_count ||
      b.revenue - a.revenue
  );

  if (params.limit && params.limit > 0) {
    return rows.slice(0, params.limit);
  }
  return rows;
}

export interface RatingStats {
  rating_avg: number;
  rating_count: number;
  breakdown: Record<1 | 2 | 3 | 4 | 5, number>;
}

export function computeRatingStats(reviews: Array<{ rating: number }>): RatingStats {
  const breakdown: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let total = 0;
  let count = 0;
  for (const r of reviews) {
    const num = Math.round(Number(r.rating));
    if (!Number.isFinite(num) || num < 1 || num > 5) continue;
    const star = num as 1 | 2 | 3 | 4 | 5;
    breakdown[star] += 1;
    total += star;
    count += 1;
  }
  const rating_avg = count > 0 ? Math.round((total / count) * 10) / 10 : 0;
  return { rating_avg, rating_count: count, breakdown };
}

export function parseNonNegativeInt(val: unknown, fallback = 0): number {
  const safeFallback = Number.isFinite(fallback) ? Math.max(0, Math.floor(fallback)) : 0;
  if (val === undefined || val === null || val === '') return safeFallback;
  const parsed = Number(val);
  if (!Number.isFinite(parsed)) return safeFallback;
  return Math.max(0, Math.floor(parsed));
}

export function normalizeCategoryId(
  rawCategoryId: unknown,
  categories: Array<{ id: string; slug?: string; is_active?: boolean }>,
  fallbackCategoryId?: string
): string {
  const active = categories.filter((c) => c.is_active !== false);
  const pool = active.length > 0 ? active : categories;
  const raw = typeof rawCategoryId === 'string' ? rawCategoryId.trim() : '';
  if (raw) {
    const byId = pool.find((c) => c.id === raw);
    if (byId) return byId.id;
    const bySlug = pool.find((c) => c.slug && c.slug.toLowerCase() === raw.toLowerCase());
    if (bySlug) return bySlug.id;
  }
  const fb = typeof fallbackCategoryId === 'string' ? fallbackCategoryId.trim() : '';
  if (fb) {
    const fbMatch = pool.find((c) => c.id === fb || (c.slug && c.slug.toLowerCase() === fb.toLowerCase()));
    if (fbMatch) return fbMatch.id;
  }
  const other = pool.find((c) => c.id === 'cat-other' || c.slug === 'other');
  if (other) return other.id;
  return pool[0]?.id || 'cat-other';
}

function normalizeTextKey(val: string): string {
  return val.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function findDuplicateProduct(
  products: Array<Pick<Product, 'id' | 'store_id' | 'title_ar' | 'title_en' | 'sku'>>,
  candidate: {
    store_id: string;
    title_ar: string;
    title_en?: string;
    sku?: string;
    excludeProductId?: string;
  }
): Pick<Product, 'id' | 'store_id' | 'title_ar' | 'title_en' | 'sku'> | null {
  const targetTitleAr = normalizeTextKey(candidate.title_ar || '');
  const targetTitleEn = normalizeTextKey(candidate.title_en || '');
  const targetSku = normalizeTextKey(candidate.sku || '');

  for (const p of products) {
    if (p.store_id !== candidate.store_id) continue;
    if (candidate.excludeProductId && p.id === candidate.excludeProductId) continue;

    if (targetSku && p.sku && normalizeTextKey(p.sku) === targetSku) {
      return p;
    }
    const existingAr = normalizeTextKey(p.title_ar || '');
    const existingEn = normalizeTextKey(p.title_en || '');
    if (targetTitleAr && existingAr && targetTitleAr === existingAr) {
      return p;
    }
    if (targetTitleEn && existingEn && targetTitleEn === existingEn) {
      return p;
    }
  }
  return null;
}

export function isRapidDuplicateOrder(
  orders: Array<
    Pick<
      Order,
      'store_id' | 'customer_phone' | 'shipping_address' | 'status' | 'created_at'
    > & { items?: Array<{ product_id: string; quantity: number }> }
  >,
  candidate: {
    store_id: string;
    product_id: string;
    quantity: number;
    customer_phone: string;
    shipping_address: string;
  },
  nowMs = Date.now(),
  windowMs = 20_000
): boolean {
  const phoneKey = candidate.customer_phone.replace(/\D/g, '');
  const addrKey = normalizeTextKey(candidate.shipping_address);
  if (!phoneKey || !addrKey) return false;

  for (const ord of orders) {
    if (ord.status === 'cancelled') continue;
    if (ord.store_id !== candidate.store_id) continue;
    const createdMs = Date.parse(ord.created_at);
    if (!Number.isFinite(createdMs) || nowMs - createdMs > windowMs || createdMs > nowMs + 5_000) {
      continue;
    }
    const ordPhoneKey = (ord.customer_phone || '').replace(/\D/g, '');
    const ordAddrKey = normalizeTextKey(ord.shipping_address || '');
    if (ordPhoneKey !== phoneKey || ordAddrKey !== addrKey) continue;
    const matchesItem = (ord.items || []).some(
      (it) => it.product_id === candidate.product_id && it.quantity === candidate.quantity
    );
    if (matchesItem) return true;
  }
  return false;
}

export const DEFAULT_MARKET_CATEGORIES: Category[] = [
  {
    id: 'cat-fashion',
    slug: 'fashion-clothing',
    section: 'market',
    name_ar: 'الملابس والأزياء',
    name_fr: 'Mode & Vêtements',
    name_en: 'Fashion & Clothing',
    attributes_schema: [
      { key: 'size', label_ar: 'المقاس', label_fr: 'Taille', label_en: 'Size', type: 'select', options: ['XS', 'S', 'M', 'L', 'XL', 'XXL'], required: false },
      { key: 'color', label_ar: 'اللون', label_fr: 'Couleur', label_en: 'Color', type: 'text', required: false },
      { key: 'type', label_ar: 'النوع / الخامة', label_fr: 'Type / Matière', label_en: 'Type', type: 'text', required: false },
    ],
    sort_order: 1,
    is_active: true,
  },
  {
    id: 'cat-shoes',
    slug: 'shoes',
    section: 'market',
    name_ar: 'الأحذية',
    name_fr: 'Chaussures',
    name_en: 'Shoes',
    attributes_schema: [
      { key: 'size', label_ar: 'المقاس (EU)', label_fr: 'Pointure', label_en: 'Size', type: 'text', required: false },
      { key: 'color', label_ar: 'اللون', label_fr: 'Couleur', label_en: 'Color', type: 'text', required: false },
    ],
    sort_order: 2,
    is_active: true,
  },
  {
    id: 'cat-accessories',
    slug: 'accessories',
    section: 'market',
    name_ar: 'الإكسسوارات',
    name_fr: 'Accessoires',
    name_en: 'Accessories',
    attributes_schema: [],
    sort_order: 3,
    is_active: true,
  },
  {
    id: 'cat-electronics',
    slug: 'phones-electronics',
    section: 'market',
    name_ar: 'الهواتف والإلكترونيات',
    name_fr: 'Téléphones & Électronique',
    name_en: 'Phones & Electronics',
    attributes_schema: [
      { key: 'brand', label_ar: 'الماركة', label_fr: 'Marque', label_en: 'Brand', type: 'text', required: false },
      { key: 'model', label_ar: 'الموديل', label_fr: 'Modèle', label_en: 'Model', type: 'text', required: false },
      { key: 'specs', label_ar: 'المواصفات', label_fr: 'Caractéristiques', label_en: 'Specs', type: 'text', required: false },
    ],
    sort_order: 4,
    is_active: true,
  },
  {
    id: 'cat-beauty',
    slug: 'beauty-care',
    section: 'market',
    name_ar: 'الجمال والعناية',
    name_fr: 'Beauté & Soins',
    name_en: 'Beauty & Care',
    attributes_schema: [],
    sort_order: 5,
    is_active: true,
  },
  {
    id: 'cat-home',
    slug: 'home-kitchen',
    section: 'market',
    name_ar: 'المنزل والمطبخ',
    name_fr: 'Maison & Cuisine',
    name_en: 'Home & Kitchen',
    attributes_schema: [],
    sort_order: 6,
    is_active: true,
  },
  {
    id: 'cat-sports',
    slug: 'sports',
    section: 'market',
    name_ar: 'الرياضة',
    name_fr: 'Sport',
    name_en: 'Sports',
    attributes_schema: [],
    sort_order: 7,
    is_active: true,
  },
  {
    id: 'cat-kids',
    slug: 'kids',
    section: 'market',
    name_ar: 'الأطفال',
    name_fr: 'Enfants',
    name_en: 'Kids',
    attributes_schema: [],
    sort_order: 8,
    is_active: true,
  },
  {
    id: 'cat-other',
    slug: 'other',
    section: 'market',
    name_ar: 'منتجات أخرى',
    name_fr: 'Autres produits',
    name_en: 'Other Products',
    attributes_schema: [],
    sort_order: 9,
    is_active: true,
  },
];

export const DEFAULT_IMMOBILIER_CATEGORIES: Category[] = [
  {
    id: 'cat-immo-apartments',
    slug: 'immo-apartments',
    section: 'immobilier',
    name_ar: 'شقق للبيع والكراء',
    name_fr: 'Appartements',
    name_en: 'Apartments',
    attributes_schema: [],
    sort_order: 101,
    is_active: true,
  },
  {
    id: 'cat-immo-houses',
    slug: 'immo-houses-villas',
    section: 'immobilier',
    name_ar: 'منازل',
    name_fr: 'Maisons',
    name_en: 'Houses',
    attributes_schema: [],
    sort_order: 102,
    is_active: true,
  },
  {
    id: 'cat-immo-villas',
    slug: 'immo-villas',
    section: 'immobilier',
    name_ar: 'فيلات',
    name_fr: 'Villas',
    name_en: 'Villas',
    attributes_schema: [],
    sort_order: 103,
    is_active: true,
  },
  {
    id: 'cat-immo-land',
    slug: 'immo-land',
    section: 'immobilier',
    name_ar: 'أراضٍ',
    name_fr: 'Terrains',
    name_en: 'Land',
    attributes_schema: [],
    sort_order: 104,
    is_active: true,
  },
  {
    id: 'cat-immo-commercial',
    slug: 'immo-commercial-shops',
    section: 'immobilier',
    name_ar: 'محلات تجارية',
    name_fr: 'Locaux commerciaux',
    name_en: 'Shops',
    attributes_schema: [],
    sort_order: 105,
    is_active: true,
  },
  {
    id: 'cat-immo-offices',
    slug: 'immo-offices',
    section: 'immobilier',
    name_ar: 'مكاتب',
    name_fr: 'Bureaux',
    name_en: 'Offices',
    attributes_schema: [],
    sort_order: 106,
    is_active: true,
  },
  {
    id: 'cat-immo-other',
    slug: 'immo-other-properties',
    section: 'immobilier',
    name_ar: 'عقارات أخرى',
    name_fr: 'Autres biens',
    name_en: 'Other properties',
    attributes_schema: [],
    sort_order: 107,
    is_active: true,
  },
];

export const DEFAULT_AUTO_CATEGORIES: Category[] = [
  {
    id: 'cat-auto-cars',
    slug: 'auto-cars',
    section: 'auto',
    name_ar: 'سيارات',
    name_fr: 'Voitures',
    name_en: 'Cars',
    attributes_schema: [],
    sort_order: 201,
    is_active: true,
  },
  {
    id: 'cat-auto-suvs',
    slug: 'auto-suvs-4x4',
    section: 'auto',
    name_ar: 'سيارات الدفع الرباعي',
    name_fr: 'SUV & 4x4',
    name_en: 'SUVs & 4x4',
    attributes_schema: [],
    sort_order: 202,
    is_active: true,
  },
  {
    id: 'cat-auto-motorcycles',
    slug: 'auto-motorcycles',
    section: 'auto',
    name_ar: 'دراجات نارية',
    name_fr: 'Motos',
    name_en: 'Motorcycles',
    attributes_schema: [],
    sort_order: 203,
    is_active: true,
  },
  {
    id: 'cat-auto-commercial',
    slug: 'auto-commercial',
    section: 'auto',
    name_ar: 'مركبات تجارية ونفعية',
    name_fr: 'Utilitaires',
    name_en: 'Commercial Vehicles',
    attributes_schema: [],
    sort_order: 204,
    is_active: true,
  },
];

export function excludeOwnStores<T extends Pick<Store, 'owner_id'>>(
  stores: T[],
  currentUserId?: string | null
): T[] {
  if (!currentUserId) return stores;
  return stores.filter((s) => s.owner_id !== currentUserId);
}

export interface ResolvedCountryPlanPricing {
  countryCode: string;
  currencyCode: string;
  monthlyPrice: number;
  annualPrice: number;
  amount: number;
  trialDays: number;
  durationDays: number;
  billingInterval: BillingInterval;
  isCountrySpecific: boolean;
}

export function resolvePlanPricingForCountry(
  plan: Pick<
    SubscriptionPlan,
    'price_mad' | 'annual_price_mad' | 'currency_code' | 'duration_days' | 'trial_days' | 'country_pricing' | 'is_active'
  >,
  countryCode?: string | null,
  countries: Array<Pick<Country, 'code' | 'default_currency'>> = [],
  billingInterval: BillingInterval = 'monthly'
): ResolvedCountryPlanPricing {
  const code = String(countryCode || 'MA').trim().toUpperCase() || 'MA';
  const matchedCountry = countries.find((c) => c.code.toUpperCase() === code);
  const entry = (plan.country_pricing || []).find(
    (cp) => cp.country_code.toUpperCase() === code && cp.is_active !== false
  );

  const baseMonthly = entry
    ? Number(entry.monthly_price)
    : Number(plan.price_mad);
  const safeMonthly = Number.isFinite(baseMonthly) && baseMonthly > 0 ? Math.round(baseMonthly * 100) / 100 : 0;

  const rawAnnual = entry
    ? Number(entry.annual_price)
    : Number.isFinite(plan.annual_price_mad) && Number(plan.annual_price_mad) > 0
      ? Number(plan.annual_price_mad)
      : safeMonthly * 10;
  const safeAnnual = Number.isFinite(rawAnnual) && rawAnnual > 0 ? Math.round(rawAnnual * 100) / 100 : safeMonthly * 10;

  const currencyCode = (
    entry?.currency_code ||
    (entry ? matchedCountry?.default_currency : undefined) ||
    plan.currency_code ||
    matchedCountry?.default_currency ||
    'MAD'
  ).toUpperCase();

  const trialDays = Math.max(
    0,
    Math.floor(Number(entry?.trial_days ?? plan.trial_days ?? 0) || 0)
  );
  const durationDays =
    billingInterval === 'annual' ? 365 : Math.max(1, Math.floor(plan.duration_days || 30));

  return {
    countryCode: code,
    currencyCode,
    monthlyPrice: safeMonthly,
    annualPrice: safeAnnual,
    amount: billingInterval === 'annual' ? safeAnnual : safeMonthly,
    trialDays,
    durationDays,
    billingInterval,
    isCountrySpecific: Boolean(entry),
  };
}

export function validateProductAttributesForCategory(
  rawAttributes: unknown,
  schema: CategoryAttributeField[] = []
): {
  valid: boolean;
  sanitized: Record<string, string | number | boolean>;
  missingKeys: string[];
} {
  const input =
    rawAttributes && typeof rawAttributes === 'object' && !Array.isArray(rawAttributes)
      ? (rawAttributes as Record<string, unknown>)
      : {};
  const sanitized: Record<string, string | number | boolean> = {};
  const missingKeys: string[] = [];

  for (const field of schema) {
    const rawVal = input[field.key];
    const hasVal = rawVal !== undefined && rawVal !== null && String(rawVal).trim() !== '';
    if (field.required && !hasVal) {
      missingKeys.push(field.key);
      continue;
    }
    if (!hasVal) continue;
    if (field.type === 'number') {
      const n = Number(rawVal);
      if (Number.isFinite(n)) sanitized[field.key] = n;
    } else {
      sanitized[field.key] = String(rawVal).trim().slice(0, 120);
    }
  }

  for (const [k, v] of Object.entries(input)) {
    if (k in sanitized) continue;
    if (v === undefined || v === null) continue;
    const str = String(v).trim();
    if (!str) continue;
    sanitized[k] = typeof v === 'number' || typeof v === 'boolean' ? v : str.slice(0, 120);
  }

  return {
    valid: missingKeys.length === 0,
    sanitized,
    missingKeys,
  };
}

export function filterRealEstateListings<T extends RealEstateListing>(
  listings: T[],
  filters: {
    q?: string;
    countryCode?: string;
    city?: string;
    categoryId?: string;
    listingType?: string;
    propertyType?: string;
    minPrice?: number;
    maxPrice?: number;
    includeNonActive?: boolean;
  }
): T[] {
  const q = normalizeSearchText(filters.q || '');
  const city = normalizeSearchText(filters.city || '');
  return listings.filter((item) => {
    if (!filters.includeNonActive && item.status !== 'active') return false;
    if (filters.countryCode && filters.countryCode !== 'all' && filters.countryCode !== 'ALL') {
      if (item.country_code.toUpperCase() !== filters.countryCode.toUpperCase()) return false;
    }
    if (city && !normalizeSearchText(item.city).includes(city)) return false;
    if (filters.categoryId && filters.categoryId !== 'all' && item.category_id !== filters.categoryId) {
      return false;
    }
    if (filters.listingType && filters.listingType !== 'all' && item.listing_type !== filters.listingType) {
      return false;
    }
    if (filters.propertyType && filters.propertyType !== 'all' && item.property_type !== filters.propertyType) {
      return false;
    }
    if (Number.isFinite(filters.minPrice) && (filters.minPrice as number) > 0 && item.price < (filters.minPrice as number)) {
      return false;
    }
    if (Number.isFinite(filters.maxPrice) && (filters.maxPrice as number) > 0 && item.price > (filters.maxPrice as number)) {
      return false;
    }
    if (q) {
      const hay = normalizeSearchText(
        `${item.title_ar} ${item.title_fr} ${item.title_en} ${item.description_ar} ${item.description_en} ${item.city} ${item.neighborhood || ''}`
      );
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function filterAutoListings<T extends AutoListing>(
  listings: T[],
  filters: {
    q?: string;
    countryCode?: string;
    city?: string;
    categoryId?: string;
    condition?: string;
    brand?: string;
    fuelType?: string;
    transmission?: string;
    minPrice?: number;
    maxPrice?: number;
    minYear?: number;
    includeNonActive?: boolean;
  }
): T[] {
  const q = normalizeSearchText(filters.q || '');
  const city = normalizeSearchText(filters.city || '');
  const brand = normalizeSearchText(filters.brand || '');
  return listings.filter((item) => {
    if (!filters.includeNonActive && item.status !== 'active') return false;
    if (filters.countryCode && filters.countryCode !== 'all' && filters.countryCode !== 'ALL') {
      if (item.country_code.toUpperCase() !== filters.countryCode.toUpperCase()) return false;
    }
    if (city && !normalizeSearchText(item.city).includes(city)) return false;
    if (brand && !normalizeSearchText(item.brand).includes(brand)) return false;
    if (filters.categoryId && filters.categoryId !== 'all' && item.category_id !== filters.categoryId) {
      return false;
    }
    if (filters.condition && filters.condition !== 'all' && item.condition !== filters.condition) {
      return false;
    }
    if (filters.fuelType && filters.fuelType !== 'all' && item.fuel_type !== filters.fuelType) {
      return false;
    }
    if (filters.transmission && filters.transmission !== 'all' && item.transmission !== filters.transmission) {
      return false;
    }
    if (Number.isFinite(filters.minPrice) && (filters.minPrice as number) > 0 && item.price < (filters.minPrice as number)) {
      return false;
    }
    if (Number.isFinite(filters.maxPrice) && (filters.maxPrice as number) > 0 && item.price > (filters.maxPrice as number)) {
      return false;
    }
    if (Number.isFinite(filters.minYear) && (filters.minYear as number) > 0 && item.year < (filters.minYear as number)) {
      return false;
    }
    if (q) {
      const hay = normalizeSearchText(
        `${item.title_ar} ${item.title_fr} ${item.title_en} ${item.brand} ${item.model} ${item.year} ${item.city} ${item.description_ar}`
      );
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function unlinkProductFromReel<T extends { id: string; product_id: string | null; updated_at: string }>(
  video: T,
  nowIso: string
): T {
  return {
    ...video,
    product_id: null,
    updated_at: nowIso,
  };
}

export function validateClientMediaFile(
  file: { type: string; size: number; name?: string },
  opts: { accept: 'image' | 'video' | 'both' | 'proof'; maxSizeMb: number }
): { valid: boolean; errorCode?: 'EMPTY_FILE' | 'INVALID_TYPE' | 'FILE_TOO_LARGE' } {
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { valid: false, errorCode: 'EMPTY_FILE' };
  }
  const mime = String(file.type || '').toLowerCase();
  const ext = String(file.name || '').toLowerCase();
  const isImg = mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|avif)$/.test(ext);
  const isVid = mime.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/.test(ext);
  const isPdf = mime === 'application/pdf' || /\.pdf$/.test(ext);

  let typeOk = false;
  if (opts.accept === 'image') typeOk = isImg;
  else if (opts.accept === 'video') typeOk = isVid;
  else if (opts.accept === 'proof') typeOk = isImg || isPdf;
  else typeOk = isImg || isVid;

  if (!typeOk) {
    return { valid: false, errorCode: 'INVALID_TYPE' };
  }
  const maxBytes = Math.max(1, opts.maxSizeMb) * 1024 * 1024;
  if (file.size > maxBytes) {
    return { valid: false, errorCode: 'FILE_TOO_LARGE' };
  }
  return { valid: true };
}

export const ALLOWED_PROPERTY_TYPES = [
  'apartment',
  'house',
  'villa',
  'land',
  'commercial',
  'office',
  'other',
] as const;

export function validateRealEstateListingInput(input: {
  title?: unknown;
  city?: unknown;
  price?: unknown;
  contact_phone?: unknown;
  property_type?: unknown;
}): { valid: boolean; error?: string } {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  const city = typeof input.city === 'string' ? input.city.trim() : '';
  const phone = typeof input.contact_phone === 'string' ? input.contact_phone.trim() : '';
  const price = Number(input.price);
  if (title.length < 3) return { valid: false, error: 'Property title must be at least 3 characters' };
  if (!city) return { valid: false, error: 'City is required' };
  if (!Number.isFinite(price) || price <= 0) return { valid: false, error: 'Valid positive price is required' };
  if (phone.length < 6) return { valid: false, error: 'Contact phone number is required' };
  if (
    input.property_type !== undefined &&
    !ALLOWED_PROPERTY_TYPES.includes(String(input.property_type) as any)
  ) {
    return { valid: false, error: 'Invalid property type' };
  }
  return { valid: true };
}

export function validateAutoListingInput(input: {
  brand?: unknown;
  model?: unknown;
  year?: unknown;
  price?: unknown;
  city?: unknown;
  contact_phone?: unknown;
}): { valid: boolean; error?: string } {
  const brand = typeof input.brand === 'string' ? input.brand.trim() : '';
  const model = typeof input.model === 'string' ? input.model.trim() : '';
  const city = typeof input.city === 'string' ? input.city.trim() : '';
  const phone = typeof input.contact_phone === 'string' ? input.contact_phone.trim() : '';
  const year = Number(input.year);
  const price = Number(input.price);
  if (!brand || !model) return { valid: false, error: 'Car brand and model are required' };
  if (!Number.isFinite(year) || year < 1960 || year > new Date().getFullYear() + 2) {
    return { valid: false, error: 'Valid vehicle year is required' };
  }
  if (!Number.isFinite(price) || price <= 0) return { valid: false, error: 'Valid positive price is required' };
  if (!city) return { valid: false, error: 'City is required' };
  if (phone.length < 6) return { valid: false, error: 'Contact phone number is required' };
  return { valid: true };
}

export function sanitizeSafeUrl(
  raw: unknown,
  options?: { allowRelative?: boolean; bareDomainPrefix?: string }
): string | null {
  if (typeof raw !== 'string') return null;
  let value = raw.trim();
  if (!value) return null;
  // Strip ASCII control characters / newlines / whitespace tricks before checking protocol
  if (/[\u0000-\u001f\u007f]/.test(value)) return null;
  if (value.startsWith('//') || value.startsWith('\\\\')) return null;

  const allowRelative = options?.allowRelative !== false;
  if (allowRelative && value.startsWith('/') && !value.startsWith('//')) {
    return value;
  }

  if (options?.bareDomainPrefix && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value) && !value.includes(':')) {
    value = `${options.bareDomainPrefix}${value.replace(/^@+/, '')}`;
  }

  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function sanitizePhoneHref(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/[^\d+]/g, '');
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length < 4) return null;
  return `tel:${cleaned.startsWith('+') ? `+${digits}` : digits}`;
}

export function canTransitionBankTransferStatus(
  current: 'Pending' | 'Approved' | 'Rejected' | 'ProofRequested' | string,
  action: 'approve' | 'reject' | 'request_proof' | 'resubmit'
): boolean {
  if (action === 'approve' || action === 'reject' || action === 'request_proof') {
    if (current === 'Approved') return false;
    return current === 'Pending' || current === 'ProofRequested' || (action === 'approve' && current === 'Rejected');
  }
  if (action === 'resubmit') {
    return current === 'Rejected' || current === 'ProofRequested';
  }
  return false;
}

export function canTransitionWithdrawalStatus(
  current: 'pending' | 'approved' | 'paid' | 'rejected' | string,
  next: 'approved' | 'paid' | 'rejected'
): boolean {
  if (current === 'paid' || current === 'rejected') return false;
  if (current === 'approved' && next === 'approved') return false;
  return true;
}


