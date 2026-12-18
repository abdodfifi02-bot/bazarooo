import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALLOWED_PROPERTY_TYPES,
  DEFAULT_MARKET_CATEGORIES,
  buildCanonicalStoreUrl,
  buildShareLinks,
  buildWhatsAppOrderUrl,
  calculateDiscountedPrice,
  calculateSubscriptionDates,
  canSellerPublishProduct,
  canSellerPublishVideo,
  canTransitionBankTransferStatus,
  canTransitionWithdrawalStatus,
  computeAdminCountryAnalytics,
  computeBestSellingProducts,
  computeOrderStatusInventoryDelta,
  computeOrderStockTransition,
  computeRatingStats,
  computeSellerSalesByCountry,
  computeShareAnalytics,
  computeStoryExpiry,
  computeSubscriptionAmountFromPlan,
  excludeOwnStores,
  filterAutoListings,
  filterDemoDeletion,
  filterFeedVideos,
  filterGlobalProducts,
  filterGlobalStores,
  filterRealEstateListings,
  findDuplicateProduct,
  findNewlyExpiredSubscriptions,
  formatCurrencyMad,
  formatMoney,
  generateUniqueStoreSlug,
  getCountryFlagEmoji,
  getProductStockStatus,
  isProductPubliclyAvailable,
  isRapidDuplicateOrder,
  isStoreSubscriptionActive,
  isStoryActive,
  isValidUploadFile,
  maskAccountNumber,
  normalizeCategoryId,
  normalizeStoreSlug,
  paginateArray,
  parseNonNegativeInt,
  resolvePlanPricingForCountry,
  resolveStoreSlugLookup,
  sanitizePhoneHref,
  sanitizeSafeUrl,
  sortStoresWithOfficialFirst,
  toMaskedBankAccount,
  unlinkProductFromReel,
  validateAutoListingInput,
  validateBankTransferInput,
  validateClientMediaFile,
  validateProductAttributesForCategory,
  validateRealEstateListingInput,
  validateStoreSlug,
} from './rules';
import type { AutoListing, BankAccount, Country, Currency, Order, Product, Profile, RealEstateListing, ShareEvent, Store, Subscription, SubscriptionPlan } from './types';

test('calculateDiscountedPrice computes prices accurately', () => {
  assert.equal(calculateDiscountedPrice(249, 0), 249);
  assert.equal(calculateDiscountedPrice(300, 20), 240);
  assert.equal(calculateDiscountedPrice(199, 150), 19.9);
});

test('calculateSubscriptionDates computes accurate start and expiration timestamps', () => {
  const start = new Date('2026-01-01T00:00:00.000Z');
  const { startsAt, expiresAt } = calculateSubscriptionDates(start, 30);
  assert.equal(startsAt, '2026-01-01T00:00:00.000Z');
  assert.equal(expiresAt, '2026-01-31T00:00:00.000Z');
});

test('computeSubscriptionAmountFromPlan uses server plan price and rejects inactive plans', () => {
  assert.equal(computeSubscriptionAmountFromPlan({ price_mad: 99, is_active: true }), 99);
  assert.throws(() => computeSubscriptionAmountFromPlan({ price_mad: 99, is_active: false }));
});

test('seller product and video limits enforce active subscription and plan tier', () => {
  assert.equal(canSellerPublishProduct({ max_products: 20 }, 5, 'Pending').allowed, false);
  assert.equal(canSellerPublishProduct({ max_products: 20 }, 20, 'Active').allowed, false);
  assert.equal(canSellerPublishProduct({ max_products: 20 }, 19, 'Active').allowed, true);
  assert.equal(canSellerPublishVideo({ allow_video: false }, 'Active').allowed, false);
  assert.equal(canSellerPublishVideo({ allow_video: true }, 'Active').allowed, true);
});

test('validateBankTransferInput rejects underpayment and missing reference', () => {
  const invalid = validateBankTransferInput({
    transferAmount: 50,
    transferReference: '12',
    transferDate: '2026-11-20',
    sendingBank: 'CIH Bank',
    expectedPlanPrice: 99,
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.includes('AMOUNT_BELOW_PLAN_PRICE'));
  assert.ok(invalid.errors.includes('INVALID_REFERENCE'));

  const valid = validateBankTransferInput({
    transferAmount: 99,
    transferReference: 'VIR-994821',
    transferDate: '2026-11-20',
    sendingBank: 'CIH Bank',
    expectedPlanPrice: 99,
  });
  assert.equal(valid.valid, true);
});

test('filterDemoDeletion deletes ONLY is_demo === true records and preserves real records', () => {
  const records = [
    { id: 'demo-1', name: 'Demo Store', is_demo: true },
    { id: 'real-1', name: 'Real Store', is_demo: false },
    { id: 'demo-2', name: 'Demo Store 2', is_demo: true },
    { id: 'real-2', name: 'Real Store 2', is_demo: false },
  ];
  const { kept, deletedCount } = filterDemoDeletion(records);
  assert.equal(deletedCount, 2);
  assert.deepEqual(kept.map((r) => r.id), ['real-1', 'real-2']);
});

test('buildWhatsAppOrderUrl supports Moroccan and international phone numbers', () => {
  const maUrl = buildWhatsAppOrderUrl('0612345678', 'سماعات لاسلكية', 249, 'متجر أطلس', 'CREATOR10');
  assert.ok(maUrl.startsWith('https://wa.me/212612345678?text='));
  assert.ok(decodeURIComponent(maUrl).includes('CREATOR10'));

  const intlUrl = buildWhatsAppOrderUrl('+971501234567', 'Watch', 450, 'Dubai Boutique', null, 'AED', '971');
  assert.ok(intlUrl.startsWith('https://wa.me/971501234567?text='));
  assert.ok(decodeURIComponent(intlUrl).includes('450 AED'));
});

test('maskAccountNumber and toMaskedBankAccount never leak full IBAN/RIB numbers', () => {
  const maskedIban = maskAccountNumber('MA64 2307 8041 9283 7465 0011 2244');
  assert.equal(maskedIban, 'MA64 •••• •••• •••• 2244');
  assert.ok(!maskedIban.includes('23078041'));

  const fullBank: BankAccount = {
    id: 'b1',
    bank_code: 'CIH',
    bank_name: 'CIH Bank',
    logo_url: null,
    account_holder: 'BAZAROOO GLOBAL',
    rib: '230 780 4192837465001122 44',
    iban: 'MA64 2307 8041 9283 7465 0011 2244',
    swift_bic: 'CIHMMAMC',
    country_code: 'MA',
    currency_code: 'MAD',
    instructions_ar: 'Secret instructions',
    instructions_fr: 'Secret instructions',
    instructions_en: 'Secret instructions',
    sort_order: 1,
    is_active: true,
    updated_at: '2026-01-01T00:00:00Z',
  };
  const masked = toMaskedBankAccount(fullBank) as unknown as Record<string, unknown>;
  assert.equal(masked.rib, undefined);
  assert.equal(masked.iban, undefined);
  assert.equal(masked.swift_bic, undefined);
  assert.equal(masked.masked_account, 'IBAN: MA64 •••• •••• •••• 2244');
});

test('formatMoney formats assigned currencies cleanly without inventing exchange rates', () => {
  const currencies: Currency[] = [
    { id: 'c1', code: 'USD', symbol: '$', symbol_en: '$', name_ar: 'دولار', name_fr: 'Dollar', name_en: 'US Dollar', decimal_places: 2, is_active: true, sort_order: 1, updated_at: '' },
    { id: 'c2', code: 'AED', symbol: 'د.إ.', symbol_en: 'AED', name_ar: 'درهم إماراتي', name_fr: 'AED', name_en: 'UAE Dirham', decimal_places: 2, is_active: true, sort_order: 2, updated_at: '' },
  ];
  assert.equal(formatMoney(120, 'USD', currencies, 'en'), '$120');
  assert.equal(formatMoney(120.5, 'USD', currencies, 'en'), '$120.50');
  assert.equal(formatMoney(350, 'AED', currencies, 'ar'), '350 د.إ.');
  assert.equal(formatCurrencyMad(249, 'fr'), '249 DH');
  assert.equal(formatCurrencyMad(249, 'ar'), '249 د.م.');
});

test('filterGlobalProducts and filterGlobalStores filter by country and currency accurately', () => {
  const stores = [
    { id: 's-ma', country_code: 'MA', currency_code: 'MAD', name: 'Atlas', username: 'atlas', city: 'Casablanca', region: '', description: '' } as Store,
    { id: 's-ae', country_code: 'AE', currency_code: 'AED', name: 'Dubai Tech', username: 'dubaitech', city: 'Dubai', region: '', description: '' } as Store,
  ];
  const map = new Map(stores.map((s) => [s.id, s]));
  const products = [
    { id: 'p1', store_id: 's-ma', category_id: 'cat-1', title_ar: 'سماعة', title_fr: 'Casque', title_en: 'Headset', description_ar: '', description_fr: '', description_en: '', currency_code: 'MAD', discount_percent: 10, stock: 5 } as Product,
    { id: 'p2', store_id: 's-ae', category_id: 'cat-1', title_ar: 'ساعة', title_fr: 'Montre', title_en: 'Watch', description_ar: '', description_fr: '', description_en: '', currency_code: 'AED', discount_percent: 0, stock: 5 } as Product,
  ];

  assert.deepEqual(filterGlobalProducts(products, map, { countryCode: 'AE' }).map((p) => p.id), ['p2']);
  assert.deepEqual(filterGlobalProducts(products, map, { currencyCode: 'MAD' }).map((p) => p.id), ['p1']);
  assert.deepEqual(filterGlobalStores(stores, { countryCode: 'AE' }).map((s) => s.id), ['s-ae']);
});

test('buildShareLinks and computeShareAnalytics generate accurate targets and breakdowns', () => {
  const links = buildShareLinks({ url: 'https://bazarooo.example/product/p1', title: 'ANC Headphones' });
  assert.ok(links.whatsapp.startsWith('https://wa.me/?text='));
  assert.ok(links.facebook.includes(encodeURIComponent('https://bazarooo.example/product/p1')));
  assert.ok(links.telegram.startsWith('https://t.me/share/url?'));
  assert.ok(links.x.startsWith('https://twitter.com/intent/tweet?'));

  const events: ShareEvent[] = [
    { id: '1', target_type: 'product', target_id: 'p1', store_id: 's1', product_id: 'p1', video_id: null, creator_id: null, platform: 'whatsapp', user_id: null, country_code: 'MA', is_demo: false, created_at: '' },
    { id: '2', target_type: 'store', target_id: 's1', store_id: 's1', product_id: null, video_id: null, creator_id: null, platform: 'copy_link', user_id: null, country_code: 'FR', is_demo: false, created_at: '' },
    { id: '3', target_type: 'video', target_id: 'v1', store_id: 's1', product_id: 'p1', video_id: 'v1', creator_id: null, platform: 'instagram', user_id: null, country_code: 'AE', is_demo: false, created_at: '' },
  ];
  const summary = computeShareAnalytics(events);
  assert.equal(summary.totalShares, 3);
  assert.equal(summary.productShares, 1);
  assert.equal(summary.storeShares, 1);
  assert.equal(summary.videoShares, 1);
  assert.equal(summary.byPlatform.whatsapp, 1);
  assert.equal(summary.byPlatform.instagram, 1);
});

test('isValidUploadFile validates MIME and size bounds', () => {
  assert.equal(isValidUploadFile('image/png', 1024, ['image/png', 'application/pdf']).valid, true);
  assert.equal(isValidUploadFile('application/x-msdownload', 1024, ['image/png', 'application/pdf']).valid, false);
});

test('getCountryFlagEmoji and filterFeedVideos handle global codes and following/search tabs', () => {
  assert.equal(getCountryFlagEmoji('MA'), '🇲🇦');
  assert.equal(getCountryFlagEmoji('ae'), '🇦🇪');
  assert.equal(getCountryFlagEmoji(''), '🌍');

  const vids = [
    {
      id: 'v1',
      title_ar: 'سماعة',
      title_fr: 'Casque',
      title_en: 'Headset',
      following_store: true,
      following_creator: false,
      product: { title_ar: 'سماعة', title_fr: 'Casque', title_en: 'ANC Headphones' },
      store: { name: 'Atlas Tech', city: 'Casablanca', country_code: 'MA' },
      creator: null,
    },
    {
      id: 'v2',
      title_ar: 'ساعة',
      title_fr: 'Montre',
      title_en: 'Watch',
      following_store: false,
      following_creator: false,
      product: { title_ar: 'ساعة', title_fr: 'Montre', title_en: 'Luxury Watch' },
      store: { name: 'Dubai Boutique', city: 'Dubai', country_code: 'AE' },
      creator: { handle: '@dubaistyle' },
    },
  ];
  assert.deepEqual(filterFeedVideos(vids, { tab: 'for_you' }).map((v) => v.id), ['v1', 'v2']);
  assert.deepEqual(filterFeedVideos(vids, { tab: 'following' }).map((v) => v.id), ['v1']);
  assert.deepEqual(filterFeedVideos(vids, { tab: 'for_you', query: 'dubai' }).map((v) => v.id), ['v2']);
});

test('store slug validation, uniqueness, canonical URL, and old-slug redirect lookup', () => {
  assert.equal(normalizeStoreSlug('  @Atlas_Shop 2026! '), 'atlas-shop-2026');
  assert.equal(validateStoreSlug('admin').reason, 'RESERVED');
  assert.equal(validateStoreSlug('ab').reason, 'TOO_SHORT');
  assert.equal(validateStoreSlug('atlas-tech-store').valid, true);

  const unique = generateUniqueStoreSlug('atlas-tech', ['atlas-tech', 'atlas-tech-2']);
  assert.equal(unique, 'atlas-tech-3');

  const stores = [
    { id: 'st-1', slug: 'atlas-studio', username: 'atlasstudio', previous_slugs: ['atlas-tech-old'] },
  ];
  assert.equal(resolveStoreSlugLookup(stores, 'atlas-studio').redirectToSlug, null);
  const oldLookup = resolveStoreSlugLookup(stores, 'atlas-tech-old');
  assert.equal(oldLookup.matchedVia, 'previous_slug');
  assert.equal(oldLookup.redirectToSlug, 'atlas-studio');
  assert.equal(buildCanonicalStoreUrl('https://bazarooo.com/', 'atlas-studio'), 'https://bazarooo.com/store/atlas-studio');
});

test('story expiration and array pagination utilities behave accurately', () => {
  const created = new Date('2026-11-25T10:00:00.000Z');
  const exp = computeStoryExpiry(created, 24);
  assert.equal(exp, '2026-11-26T10:00:00.000Z');
  assert.equal(
    isStoryActive({ is_active: true, is_suspended: false, expires_at: exp }, Date.parse('2026-11-26T09:59:00.000Z')),
    true
  );
  assert.equal(
    isStoryActive({ is_active: true, is_suspended: false, expires_at: exp }, Date.parse('2026-11-26T10:01:00.000Z')),
    false
  );
  assert.equal(
    isStoryActive({ is_active: true, is_suspended: true, expires_at: exp }, Date.parse('2026-11-25T12:00:00.000Z')),
    false
  );

  const page = paginateArray([1, 2, 3, 4, 5], 2, 2);
  assert.deepEqual(page.items, [3, 4]);
  assert.equal(page.total, 5);
  assert.equal(page.hasMore, true);
});

test('isProductPubliclyAvailable and getProductStockStatus reflect stock and active flags', () => {
  assert.equal(isProductPubliclyAvailable({ is_active: true, stock: 5 }), true);
  assert.equal(isProductPubliclyAvailable({ is_active: true, stock: 0 }), false);
  assert.equal(isProductPubliclyAvailable({ is_active: true, stock: -2 }), false);
  assert.equal(isProductPubliclyAvailable({ is_active: false, stock: 10 }), false);
  assert.equal(isProductPubliclyAvailable(null), false);

  assert.equal(getProductStockStatus(0, 5), 'out_of_stock');
  assert.equal(getProductStockStatus(3, 5), 'low_stock');
  assert.equal(getProductStockStatus(5, 5), 'low_stock');
  assert.equal(getProductStockStatus(6, 5), 'in_stock');
});

test('computeOrderStockTransition deducts ONCE on confirmation and restores ONCE on cancel', () => {
  // Pending -> pending does not deduct yet
  assert.deepEqual(computeOrderStockTransition({ nextStatus: 'pending', stockDeducted: false, quantity: 2 }), {
    delta: 0,
    nextStockDeducted: false,
  });

  // Pending -> confirmed deducts once
  assert.deepEqual(computeOrderStockTransition({ nextStatus: 'confirmed', stockDeducted: false, quantity: 2 }), {
    delta: -2,
    nextStockDeducted: true,
  });

  // Confirmed -> shipped -> delivered never double-deducts
  assert.deepEqual(computeOrderStockTransition({ nextStatus: 'shipped', stockDeducted: true, quantity: 2 }), {
    delta: 0,
    nextStockDeducted: true,
  });
  assert.deepEqual(computeOrderStockTransition({ nextStatus: 'delivered', stockDeducted: true, quantity: 2 }), {
    delta: 0,
    nextStockDeducted: true,
  });

  // Cancelling a pending (undeducted) order restores 0
  assert.deepEqual(computeOrderStockTransition({ nextStatus: 'cancelled', stockDeducted: false, quantity: 2 }), {
    delta: 0,
    nextStockDeducted: false,
  });

  // Cancelling a confirmed (deducted) order restores +qty
  assert.deepEqual(computeOrderStockTransition({ nextStatus: 'cancelled', stockDeducted: true, quantity: 2 }), {
    delta: 2,
    nextStockDeducted: false,
  });

  // Legacy helper consistency check
  assert.equal(computeOrderStatusInventoryDelta('pending', 'confirmed', 3), -3);
  assert.equal(computeOrderStatusInventoryDelta('confirmed', 'shipped', 3), 0);
  assert.equal(computeOrderStatusInventoryDelta('confirmed', 'cancelled', 3), 3);
});

test('computeSellerSalesByCountry and computeAdminCountryAnalytics aggregate multi-currency sales and active sellers accurately', () => {
  const orders: Array<Pick<Order, 'shipping_country' | 'currency_code' | 'total_mad' | 'status'>> = [
    { shipping_country: 'MA', currency_code: 'MAD', total_mad: 250, status: 'delivered' },
    { shipping_country: 'MA', currency_code: 'MAD', total_mad: 100, status: 'cancelled' },
    { shipping_country: 'AE', currency_code: 'AED', total_mad: 400, status: 'confirmed' },
  ];

  const sellerSales = computeSellerSalesByCountry(orders, 'MA');
  assert.equal(sellerSales.length, 2);
  const maSellerRow = sellerSales.find((r) => r.country_code === 'MA')!;
  assert.equal(maSellerRow.orders_count, 2);
  assert.equal(maSellerRow.active_orders_count, 1);
  assert.equal(maSellerRow.revenue_by_currency.MAD, 250);
  assert.equal(maSellerRow.status_breakdown.cancelled, 1);

  const countries: Array<Pick<Country, 'code'>> = [{ code: 'MA' }, { code: 'AE' }];
  const stores: Array<Pick<Store, 'country_code' | 'is_active' | 'owner_id'>> = [
    { country_code: 'MA', is_active: true, owner_id: 's1' },
    { country_code: 'AE', is_active: true, owner_id: 's2' },
  ];
  const profiles: Array<Pick<Profile, 'id' | 'role' | 'country_code' | 'is_suspended'>> = [
    { id: 's1', role: 'SELLER', country_code: 'MA', is_suspended: false },
    { id: 's2', role: 'SELLER', country_code: 'AE', is_suspended: false },
    { id: 's3', role: 'SELLER', country_code: 'AE', is_suspended: true },
  ];

  const adminRows = computeAdminCountryAnalytics(countries, stores, orders, profiles);
  const maAdmin = adminRows.find((r) => r.country_code === 'MA')!;
  const aeAdmin = adminRows.find((r) => r.country_code === 'AE')!;
  assert.equal(maAdmin.stores_count, 1);
  assert.equal(maAdmin.active_sellers_count, 1);
  assert.equal(maAdmin.sales_by_currency.MAD, 250);
  assert.equal(aeAdmin.active_sellers_count, 1);
  assert.equal(aeAdmin.sales_by_currency.AED, 400);
});

test('sortStoresWithOfficialFirst, subscription expiration/visibility, and Best Sellers exclude pending/cancelled', () => {
  const stores = [
    { id: 's-1', owner_id: 'u-1', slug: 'atlas-shop', is_official: false, is_demo: false, is_active: true } as Store,
    { id: 'store-bazarooo-official', owner_id: 'admin-1', slug: 'bazarooo-official', is_official: true, is_demo: false, is_active: true } as Store,
    { id: 's-2', owner_id: 'u-2', slug: 'expired-shop', is_official: false, is_demo: false, is_active: true } as Store,
  ];
  const sorted = sortStoresWithOfficialFirst(stores);
  assert.equal(sorted[0].slug, 'bazarooo-official');

  const nowMs = Date.parse('2026-11-29T12:00:00.000Z');
  const subs: Subscription[] = [
    {
      id: 'sub-u1',
      seller_id: 'u-1',
      store_id: 's-1',
      plan_id: 'plan-pro',
      status: 'Active',
      payment_method: 'paypal',
      starts_at: '2026-10-01T00:00:00.000Z',
      expires_at: '2026-12-15T00:00:00.000Z',
      is_demo: false,
      created_at: '2026-10-01T00:00:00.000Z',
      updated_at: '2026-10-01T00:00:00.000Z',
    },
    {
      id: 'sub-u2',
      seller_id: 'u-2',
      store_id: 's-2',
      plan_id: 'plan-pro',
      status: 'Active',
      payment_method: 'bank_transfer',
      starts_at: '2026-10-01T00:00:00.000Z',
      expires_at: '2026-11-28T00:00:00.000Z',
      is_demo: false,
      created_at: '2026-10-01T00:00:00.000Z',
      updated_at: '2026-10-01T00:00:00.000Z',
    },
  ];
  const newlyExpired = findNewlyExpiredSubscriptions(subs, nowMs);
  assert.deepEqual(newlyExpired.map((s) => s.id), ['sub-u2']);
  assert.equal(isStoreSubscriptionActive(stores[0], subs, nowMs), true);
  assert.equal(isStoreSubscriptionActive(stores[1], subs, nowMs), true);
  assert.equal(isStoreSubscriptionActive(stores[2], subs, nowMs), false);

  const products: Product[] = [
    { id: 'p-1', store_id: 's-1', category_id: 'cat-1', title_ar: 'P1', title_fr: 'P1', title_en: 'P1', description_ar: '', description_fr: '', description_en: '', price_mad: 100, currency_code: 'MAD', discount_percent: 0, stock: 10, images: [], is_active: true, favorites_count: 0, views_count: 0, is_demo: false, created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z' },
    { id: 'p-2', store_id: 's-2', category_id: 'cat-1', title_ar: 'P2', title_fr: 'P2', title_en: 'P2', description_ar: '', description_fr: '', description_en: '', price_mad: 200, currency_code: 'MAD', discount_percent: 0, stock: 10, images: [], is_active: true, favorites_count: 0, views_count: 0, is_demo: false, created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z' },
  ];
  const orders: Order[] = [
    { id: 'o-pending', customer_id: 'c1', store_id: 's-1', customer_name: 'A', customer_phone: '06', shipping_country: 'MA', shipping_city: 'Casa', shipping_address: 'X', total_mad: 900, currency_code: 'MAD', status: 'pending', affiliate_code: null, items: [{ id: 'i1', order_id: 'o-pending', product_id: 'p-1', quantity: 9, unit_price_mad: 100 }], is_demo: false, created_at: '2026-11-20T00:00:00Z', updated_at: '2026-11-20T00:00:00Z' },
    { id: 'o-cancel', customer_id: 'c1', store_id: 's-1', customer_name: 'A', customer_phone: '06', shipping_country: 'MA', shipping_city: 'Casa', shipping_address: 'X', total_mad: 500, currency_code: 'MAD', status: 'cancelled', affiliate_code: null, items: [{ id: 'i2', order_id: 'o-cancel', product_id: 'p-1', quantity: 5, unit_price_mad: 100 }], is_demo: false, created_at: '2026-11-21T00:00:00Z', updated_at: '2026-11-21T00:00:00Z' },
    { id: 'o-conf', customer_id: 'c1', store_id: 's-1', customer_name: 'A', customer_phone: '06', shipping_country: 'MA', shipping_city: 'Casa', shipping_address: 'X', total_mad: 300, currency_code: 'MAD', status: 'confirmed', affiliate_code: null, items: [{ id: 'i3', order_id: 'o-conf', product_id: 'p-1', quantity: 3, unit_price_mad: 100 }], is_demo: false, created_at: '2026-11-22T00:00:00Z', updated_at: '2026-11-22T00:00:00Z' },
    { id: 'o-exp', customer_id: 'c1', store_id: 's-2', customer_name: 'B', customer_phone: '06', shipping_country: 'MA', shipping_city: 'Casa', shipping_address: 'Y', total_mad: 400, currency_code: 'MAD', status: 'delivered', affiliate_code: null, items: [{ id: 'i4', order_id: 'o-exp', product_id: 'p-2', quantity: 2, unit_price_mad: 200 }], is_demo: false, created_at: '2026-11-22T00:00:00Z', updated_at: '2026-11-22T00:00:00Z' },
  ];

  const bestPublic = computeBestSellingProducts({ orders, products, stores, subscriptions: subs, nowMs });
  assert.equal(bestPublic.length, 1);
  assert.equal(bestPublic[0].product.id, 'p-1');
  assert.equal(bestPublic[0].units_sold, 3);
  assert.equal(bestPublic[0].confirmed_orders_count, 1);
  assert.equal(bestPublic[0].revenue, 300);
});

test('computeRatingStats calculates average, count, and 1-5 breakdown accurately', () => {
  const empty = computeRatingStats([]);
  assert.equal(empty.rating_avg, 0);
  assert.equal(empty.rating_count, 0);
  assert.deepEqual(empty.breakdown, { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 });

  const stats = computeRatingStats([{ rating: 5 }, { rating: 4 }, { rating: 5 }, { rating: 2 }]);
  assert.equal(stats.rating_count, 4);
  assert.equal(stats.rating_avg, 4);
  assert.deepEqual(stats.breakdown, { 1: 0, 2: 1, 3: 0, 4: 1, 5: 2 });
});

test('parseNonNegativeInt safely parses undefined, empty, and NaN without leaking NaN', () => {
  assert.equal(parseNonNegativeInt(undefined, 0), 0);
  assert.equal(parseNonNegativeInt('', 5), 5);
  assert.equal(parseNonNegativeInt('not-a-num', 1), 1);
  assert.equal(parseNonNegativeInt(-4, 0), 0);
  assert.equal(parseNonNegativeInt('12.9', 0), 12);
});

test('normalizeCategoryId validates against active categories and falls back cleanly', () => {
  const cats = [
    { id: 'cat-electronics', slug: 'electronics', is_active: true },
    { id: 'cat-fashion', slug: 'fashion', is_active: true },
    { id: 'cat-other', slug: 'other', is_active: true },
    { id: 'cat-hidden', slug: 'hidden', is_active: false },
  ];
  assert.equal(normalizeCategoryId('cat-fashion', cats), 'cat-fashion');
  assert.equal(normalizeCategoryId('electronics', cats), 'cat-electronics');
  assert.equal(normalizeCategoryId('cat-hidden', cats), 'cat-other');
  assert.equal(normalizeCategoryId('', cats), 'cat-other');
});

test('findDuplicateProduct and isRapidDuplicateOrder block duplicates cleanly', () => {
  const existingProducts = [
    { id: 'p-1', store_id: 's-1', title_ar: 'ساعة ذكية برو', title_en: 'Smart Watch Pro', sku: 'SW-01' },
  ];
  assert.ok(
    findDuplicateProduct(existingProducts, {
      store_id: 's-1',
      title_ar: '  ساعة ذكية   برو ',
      sku: '',
    })
  );
  assert.ok(
    findDuplicateProduct(existingProducts, {
      store_id: 's-1',
      title_ar: 'اسم آخر',
      sku: 'sw-01',
    })
  );
  assert.equal(
    findDuplicateProduct(existingProducts, {
      store_id: 's-1',
      title_ar: 'ساعة ذكية برو',
      sku: 'SW-01',
      excludeProductId: 'p-1',
    }),
    null
  );
  assert.equal(
    findDuplicateProduct(existingProducts, {
      store_id: 's-2',
      title_ar: 'ساعة ذكية برو',
      sku: 'SW-01',
    }),
    null
  );

  const nowMs = Date.parse('2026-11-29T12:00:10.000Z');
  const recentOrders = [
    {
      store_id: 's-1',
      customer_phone: '+212 612-345-678',
      shipping_address: 'Rue Mohammed V, Casablanca',
      status: 'pending' as const,
      items: [{ product_id: 'p-1', quantity: 2 }],
      created_at: '2026-11-29T12:00:00.000Z',
    },
  ];
  assert.equal(
    isRapidDuplicateOrder(
      recentOrders,
      {
        store_id: 's-1',
        product_id: 'p-1',
        quantity: 2,
        customer_phone: '212612345678',
        shipping_address: 'rue mohammed v,  casablanca',
      },
      nowMs
    ),
    true
  );
  assert.equal(
    isRapidDuplicateOrder(
      recentOrders,
      {
        store_id: 's-1',
        product_id: 'p-1',
        quantity: 1,
        customer_phone: '212612345678',
        shipping_address: 'rue mohammed v, casablanca',
      },
      nowMs
    ),
    false
  );
});

test('DEFAULT_MARKET_CATEGORIES, excludeOwnStores, country plan pricing, attribute validation, and Immobilier/Auto filters', () => {
  assert.equal(DEFAULT_MARKET_CATEGORIES.length, 9);
  const fashion = DEFAULT_MARKET_CATEGORIES.find((c) => c.id === 'cat-fashion')!;
  assert.ok(fashion.attributes_schema?.some((f) => f.key === 'size'));
  assert.ok(fashion.attributes_schema?.some((f) => f.key === 'color'));

  const attrCheck = validateProductAttributesForCategory(
    { size: 'L', color: 'Black' },
    [{ key: 'size', label_ar: 'المقاس', label_fr: 'Taille', label_en: 'Size', type: 'select', options: ['S', 'M', 'L'], required: true }]
  );
  assert.equal(attrCheck.valid, true);
  assert.equal(attrCheck.sanitized.size, 'L');

  const missingReq = validateProductAttributesForCategory(
    { color: 'Black' },
    [{ key: 'size', label_ar: 'المقاس', label_fr: 'Taille', label_en: 'Size', type: 'select', options: ['S', 'M', 'L'], required: true }]
  );
  assert.equal(missingReq.valid, false);
  assert.deepEqual(missingReq.missingKeys, ['size']);

  const stores = [
    { id: 's-mine', owner_id: 'u-me' } as Store,
    { id: 's-other', owner_id: 'u-other' } as Store,
  ];
  assert.deepEqual(excludeOwnStores(stores, 'u-me').map((s) => s.id), ['s-other']);

  const plan: SubscriptionPlan = {
    id: 'plan-pro',
    code: 'PRO',
    name_ar: 'احترافي',
    name_fr: 'Pro',
    name_en: 'Pro',
    tagline_ar: '',
    tagline_fr: '',
    tagline_en: '',
    price_mad: 99,
    annual_price_mad: 990,
    currency_code: 'MAD',
    duration_days: 30,
    trial_days: 7,
    country_pricing: [
      { country_code: 'SA', currency_code: 'SAR', monthly_price: 49, annual_price: 490, trial_days: 14, is_active: true },
      { country_code: 'FR', currency_code: 'EUR', monthly_price: 12, annual_price: 120, trial_days: 7, is_active: true },
    ],
    max_products: 100,
    allow_video: true,
    priority_visibility: true,
    promo_tools: true,
    features_ar: [],
    features_fr: [],
    features_en: [],
    sort_order: 2,
    is_active: true,
    updated_at: '',
  };
  const saPrice = resolvePlanPricingForCountry(plan, 'SA', [], 'monthly');
  assert.equal(saPrice.amount, 49);
  assert.equal(saPrice.currencyCode, 'SAR');
  assert.equal(saPrice.trialDays, 14);
  const frAnnual = resolvePlanPricingForCountry(plan, 'FR', [], 'annual');
  assert.equal(frAnnual.amount, 120);
  assert.equal(frAnnual.currencyCode, 'EUR');

  const immo: RealEstateListing[] = [
    {
      id: 're-1',
      owner_id: 'u-1',
      category_id: 'cat-immo-apartments',
      listing_type: 'sale',
      property_type: 'apartment',
      title_ar: 'شقة فاخرة',
      title_fr: 'Appartement',
      title_en: 'Luxury Apt',
      description_ar: 'إطلالة بحرية',
      description_fr: '',
      description_en: '',
      price: 900000,
      currency_code: 'MAD',
      country_code: 'MA',
      city: 'Casablanca',
      area_sqm: 120,
      rooms: 3,
      images: [],
      contact_phone: '0600000000',
      status: 'active',
      views_count: 0,
      created_at: '',
      updated_at: '',
    },
  ];
  assert.equal(filterRealEstateListings(immo, { countryCode: 'MA', listingType: 'sale' }).length, 1);
  assert.equal(filterRealEstateListings(immo, { countryCode: 'MA', listingType: 'rent' }).length, 0);

  const autos: AutoListing[] = [
    {
      id: 'au-1',
      owner_id: 'u-1',
      category_id: 'cat-auto-cars',
      condition: 'used',
      brand: 'Dacia',
      model: 'Duster',
      year: 2023,
      mileage_km: 35000,
      fuel_type: 'diesel',
      transmission: 'manual',
      title_ar: 'داسيا داستر',
      title_fr: 'Dacia Duster',
      title_en: 'Dacia Duster',
      description_ar: '',
      description_fr: '',
      description_en: '',
      price: 165000,
      currency_code: 'MAD',
      country_code: 'MA',
      city: 'Rabat',
      images: [],
      contact_phone: '0600000000',
      status: 'active',
      views_count: 0,
      created_at: '',
      updated_at: '',
    },
  ];
  assert.equal(filterAutoListings(autos, { brand: 'dacia', minYear: 2022 }).length, 1);
  assert.equal(filterAutoListings(autos, { fuelType: 'electric' }).length, 0);
});

test('unlinkProductFromReel detaches product_id without deleting reel or mutating product', () => {
  const originalProduct = { id: 'prod-1', title_ar: 'هاتف', stock: 10 };
  const reel = {
    id: 'vid-1',
    product_id: 'prod-1' as string | null,
    video_url: 'https://cdn.example/reel.mp4',
    updated_at: '2026-11-01T00:00:00.000Z',
  };
  const updatedReel = unlinkProductFromReel(reel, '2026-12-01T10:00:00.000Z');
  assert.equal(updatedReel.id, 'vid-1');
  assert.equal(updatedReel.video_url, 'https://cdn.example/reel.mp4');
  assert.equal(updatedReel.product_id, null);
  assert.equal(updatedReel.updated_at, '2026-12-01T10:00:00.000Z');
  assert.equal(originalProduct.id, 'prod-1');
});

test('validateClientMediaFile validates MIME/extension, non-empty size, and MB bounds', () => {
  assert.equal(
    validateClientMediaFile({ type: 'image/webp', size: 512 * 1024, name: 'story.webp' }, { accept: 'both', maxSizeMb: 15 }).valid,
    true
  );
  assert.equal(
    validateClientMediaFile({ type: 'video/mp4', size: 10 * 1024 * 1024, name: 'story.mp4' }, { accept: 'video', maxSizeMb: 15 }).valid,
    true
  );
  assert.equal(
    validateClientMediaFile({ type: 'application/x-msdownload', size: 1024, name: 'bad.exe' }, { accept: 'both', maxSizeMb: 15 }).errorCode,
    'INVALID_TYPE'
  );
  assert.equal(
    validateClientMediaFile({ type: 'video/mp4', size: 20 * 1024 * 1024, name: 'huge.mp4' }, { accept: 'both', maxSizeMb: 15 }).errorCode,
    'FILE_TOO_LARGE'
  );
  assert.equal(
    validateClientMediaFile({ type: 'image/png', size: 0, name: 'empty.png' }, { accept: 'image', maxSizeMb: 5 }).errorCode,
    'EMPTY_FILE'
  );
});

test('Immobilier 7 categories and Auto/RealEstate listing input validators enforce constraints', () => {
  assert.equal(ALLOWED_PROPERTY_TYPES.length, 7);
  assert.ok(ALLOWED_PROPERTY_TYPES.includes('other'));
  assert.ok(ALLOWED_PROPERTY_TYPES.includes('office'));

  assert.equal(
    validateRealEstateListingInput({
      title: 'شقة وسط المدينة',
      city: 'Casablanca',
      price: 850000,
      contact_phone: '0612345678',
      property_type: 'other',
    }).valid,
    true
  );
  assert.equal(
    validateRealEstateListingInput({
      title: 'أب',
      city: 'Casablanca',
      price: 850000,
      contact_phone: '0612345678',
      property_type: 'apartment',
    }).valid,
    false
  );
  assert.equal(
    validateRealEstateListingInput({
      title: 'شقة رائعة',
      city: 'Casablanca',
      price: 850000,
      contact_phone: '0612345678',
      property_type: 'spaceship',
    }).valid,
    false
  );

  assert.equal(
    validateAutoListingInput({
      brand: 'Renault',
      model: 'Clio',
      year: 2022,
      price: 135000,
      city: 'Rabat',
      contact_phone: '0611223344',
    }).valid,
    true
  );
  assert.equal(
    validateAutoListingInput({
      brand: 'Renault',
      model: 'Clio',
      year: 1920,
      price: 135000,
      city: 'Rabat',
      contact_phone: '0611223344',
    }).valid,
    false
  );
});

test('sanitizeSafeUrl rejects javascript/data/protocol-relative URLs and normalizes valid links', () => {
  assert.equal(sanitizeSafeUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeSafeUrl('  JaVaScRiPt:alert(1)'), null);
  assert.equal(sanitizeSafeUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(sanitizeSafeUrl('vbscript:msgbox(1)'), null);
  assert.equal(sanitizeSafeUrl('//evil.example/payload.png'), null);
  assert.equal(sanitizeSafeUrl('https://evil.com/\nfoo'), null);

  assert.equal(sanitizeSafeUrl('https://bazarooo.ma/store/demo'), 'https://bazarooo.ma/store/demo');
  assert.equal(sanitizeSafeUrl('/api/media/files/logo.png'), '/api/media/files/logo.png');
  assert.equal(sanitizeSafeUrl('/api/media/files/logo.png', { allowRelative: false }), null);
  assert.equal(
    sanitizeSafeUrl('@bazarooo.official', { allowRelative: false, bareDomainPrefix: 'https://instagram.com/' }),
    'https://instagram.com/bazarooo.official'
  );
});

test('sanitizePhoneHref strips injection characters and builds safe tel: URLs', () => {
  assert.equal(sanitizePhoneHref('+212 612-345-678'), 'tel:+212612345678');
  assert.equal(sanitizePhoneHref('0612345678'), 'tel:0612345678');
  assert.equal(sanitizePhoneHref('javascript:alert(1)'), null);
  assert.equal(sanitizePhoneHref('12'), null);
});

test('bank transfer and affiliate withdrawal state-machine helpers block invalid terminal transitions', () => {
  assert.equal(canTransitionBankTransferStatus('Pending', 'approve'), true);
  assert.equal(canTransitionBankTransferStatus('Pending', 'reject'), true);
  assert.equal(canTransitionBankTransferStatus('Pending', 'request_proof'), true);
  assert.equal(canTransitionBankTransferStatus('Approved', 'reject'), false);
  assert.equal(canTransitionBankTransferStatus('Approved', 'request_proof'), false);
  assert.equal(canTransitionBankTransferStatus('Approved', 'resubmit'), false);
  assert.equal(canTransitionBankTransferStatus('Pending', 'resubmit'), false);
  assert.equal(canTransitionBankTransferStatus('Rejected', 'resubmit'), true);
  assert.equal(canTransitionBankTransferStatus('ProofRequested', 'resubmit'), true);

  assert.equal(canTransitionWithdrawalStatus('pending', 'approved'), true);
  assert.equal(canTransitionWithdrawalStatus('approved', 'paid'), true);
  assert.equal(canTransitionWithdrawalStatus('approved', 'approved'), false);
  assert.equal(canTransitionWithdrawalStatus('paid', 'rejected'), false);
  assert.equal(canTransitionWithdrawalStatus('rejected', 'paid'), false);
});

