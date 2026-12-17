import React, { useEffect, useState } from 'react';
import { Globe2, Heart, Play, Search, Share2, SlidersHorizontal } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import { getLocalizedText } from '../lib/i18n';
import { buildWhatsAppOrderUrl, formatMoney } from '../shared/rules';
import type { Category, FeaturedProduct, OfficialStoreSettings, Product, Store } from '../shared/types';
import { ProductImage } from './ProductImage';
import { ShareModal, type SharePayload } from './ShareModal';
import { StarRatingBadge } from './StarRating';

interface MarketProduct extends Product {
  final_price_mad: number;
  store: Store | null;
  category: Category | null;
  has_video: boolean;
  video_id?: string | null;
  is_favorited: boolean;
}

interface FeaturedItem extends FeaturedProduct {
  product: MarketProduct;
  store: Store | null;
}

interface BestSellerMarketProduct extends MarketProduct {
  confirmed_units_sold: number;
  confirmed_orders_count: number;
}

export function MarketplaceView() {
  const { user, lang, t, bootstrap, navigate, pushToast, dataVersion, selectedCountry, setSelectedCountry } = useApp();
  const [products, setProducts] = useState<MarketProduct[]>([]);
  const [bestSellers, setBestSellers] = useState<BestSellerMarketProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('all');
  const [countryFilter, setCountryFilter] = useState(selectedCountry || 'all');
  const [currencyFilter, setCurrencyFilter] = useState('all');
  const [discountOnly, setDiscountOnly] = useState(false);
  const [inStockOnly, setInStockOnly] = useState(false);
  const [sort, setSort] = useState('newest');
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [featuredPicks, setFeaturedPicks] = useState<FeaturedItem[]>([]);
  const [officialStore, setOfficialStore] = useState<{ store: Store; settings: OfficialStoreSettings } | null>(null);
  const [sharePayload, setSharePayload] = useState<SharePayload | null>(null);

  const PAGE_SIZE = 12;
  const countries = (bootstrap?.countries || []).filter((c) => c.is_active && c.marketplace_enabled);
  const currencies = bootstrap?.currencies || [];

  useEffect(() => {
    setCountryFilter(selectedCountry || 'all');
  }, [selectedCountry]);

  const buildQueryParams = (offsetVal: number) => {
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (category !== 'all') params.set('category', category);
    if (countryFilter !== 'all') params.set('country', countryFilter);
    if (currencyFilter !== 'all') params.set('currency', currencyFilter);
    if (discountOnly) params.set('discountOnly', 'true');
    if (inStockOnly) params.set('inStockOnly', 'true');
    params.set('sort', sort);
    params.set('limit', String(PAGE_SIZE));
    params.set('offset', String(offsetVal));
    return params.toString();
  };

  useEffect(() => {
    let active = true;
    const cqFirst = countryFilter && countryFilter !== 'all' ? `?country=${encodeURIComponent(countryFilter)}` : '';
    const cqAmp = countryFilter && countryFilter !== 'all' ? `&country=${encodeURIComponent(countryFilter)}` : '';
    Promise.all([
      apiFetch<{ featuredProducts: FeaturedItem[] }>(`/api/featured-products${cqFirst}`).catch(() => ({ featuredProducts: [] })),
      apiFetch<{ store: Store; settings: OfficialStoreSettings }>(`/api/official-store${cqFirst}`).catch(() => null),
      apiFetch<{ products: BestSellerMarketProduct[] }>(`/api/products/best-sellers?limit=4${cqAmp}`).catch(() => ({
        products: [],
      })),
    ]).then(([fRes, offRes, bsRes]) => {
      if (!active) return;
      setFeaturedPicks((fRes?.featuredProducts || []).slice(0, 4));
      setOfficialStore(offRes?.store ? { store: offRes.store, settings: offRes.settings } : null);
      setBestSellers((bsRes?.products || []).slice(0, 4));
    });
    return () => {
      active = false;
    };
  }, [countryFilter, dataVersion]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiFetch<{ products: MarketProduct[]; hasMore?: boolean }>(`/api/products?${buildQueryParams(0)}`)
      .then((res) => {
        if (active) {
          setProducts(res.products);
          setHasMore(Boolean(res.hasMore));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [q, category, countryFilter, currencyFilter, discountOnly, inStockOnly, sort, dataVersion, user?.id]);

  const loadMoreProducts = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const res = await apiFetch<{ products: MarketProduct[]; hasMore?: boolean }>(
        `/api/products?${buildQueryParams(products.length)}`
      );
      setProducts((prev) => [...prev, ...res.products]);
      setHasMore(Boolean(res.hasMore));
    } finally {
      setLoadingMore(false);
    }
  };

  const toggleFavorite = async (productId: string) => {
    if (!user) {
      pushToast(
        lang === 'ar'
          ? 'يرجى تسجيل الدخول لحفظ المنتجات في المفضلة'
          : 'Please sign in to save favorites',
        'info'
      );
      navigate('auth');
      return;
    }
    const res = await apiFetch<{ favorited: boolean; favorites_count: number }>(
      `/api/products/${productId}/favorite`,
      { method: 'POST' }
    );
    setProducts((prev) =>
      prev.map((p) =>
        p.id === productId
          ? { ...p, is_favorited: res.favorited, favorites_count: res.favorites_count }
          : p
      )
    );
  };

  const getCountryName = (code?: string) => {
    if (!code) return '';
    const c = (bootstrap?.countries || []).find((x) => x.code === code);
    return c ? getLocalizedText(lang, c.name_ar, c.name_fr, c.name_en) : code;
  };

  const getCountryPrefix = (code?: string) => {
    if (!code) return '212';
    return (bootstrap?.countries || []).find((x) => x.code === code)?.phone_prefix || '212';
  };

  if (bootstrap?.settings?.enabled_sections?.market === false) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="text-2xl font-extrabold text-[#111111]">{t.sections.marketTitle}</h1>
        <p className="text-sm text-neutral-600">{t.sections.sectionDisabled}</p>
        <button
          type="button"
          onClick={() => navigate('home')}
          className="px-6 py-2.5 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-sm font-bold cursor-pointer transition-colors"
        >
          {t.nav.home}
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 md:px-6 py-8 pb-24 lg:pb-16">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="text-3xl font-extrabold text-[#111111]">{t.nav.marketplace}</h1>
          <p className="text-sm text-neutral-500 mt-1">
            {lang === 'ar'
              ? 'استكشف منتجات من مختلف البلدان وتواصل مع البائعين حول العالم'
              : lang === 'fr'
                ? 'Explorez des produits de différents pays et contactez des vendeurs mondiaux'
                : 'Explore products from different countries and connect with sellers worldwide'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-neutral-400 absolute top-1/2 -translate-y-1/2 start-3.5" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t.common.searchPlaceholder}
              className="w-full ps-10 pe-3.5 py-2.5 text-sm bg-white border border-neutral-200 rounded-xl focus:outline-none focus:border-[#FF5A1F]"
            />
          </div>
          <select
            aria-label={t.common.country}
            value={countryFilter}
            onChange={(e) => {
              setCountryFilter(e.target.value);
              setSelectedCountry(e.target.value);
            }}
            className="px-3 py-2.5 text-sm bg-white border border-neutral-200 rounded-xl focus:outline-none focus:border-[#FF5A1F]"
          >
            <option value="all">{t.common.allCountries}</option>
            {countries.map((c) => (
              <option key={c.code} value={c.code}>
                {getLocalizedText(lang, c.name_ar, c.name_fr, c.name_en)}
              </option>
            ))}
          </select>
          <select
            aria-label={t.common.currency}
            value={currencyFilter}
            onChange={(e) => setCurrencyFilter(e.target.value)}
            className="px-3 py-2.5 text-sm bg-white border border-neutral-200 rounded-xl focus:outline-none focus:border-[#FF5A1F] font-mono-num"
          >
            <option value="all">{t.common.allCurrencies}</option>
            {currencies.map((cur) => (
              <option key={cur.code} value={cur.code}>
                {cur.code} ({lang === 'ar' ? cur.symbol : cur.symbol_en})
              </option>
            ))}
          </select>
          <select
            aria-label="Sort products"
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            className="px-3.5 py-2.5 text-sm bg-white border border-neutral-200 rounded-xl focus:outline-none focus:border-[#FF5A1F]"
          >
            <option value="newest">{t.common.sortNewest}</option>
            <option value="popular">{t.common.sortPopular}</option>
            <option value="price_asc">{t.common.sortPriceAsc}</option>
            <option value="price_desc">{t.common.sortPriceDesc}</option>
          </select>
        </div>
      </div>

      {/* Category Filter Tabs & Attribute Toggles */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-6 mb-6 border-b border-neutral-200">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          <button
            type="button"
            onClick={() => setCategory('all')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              category === 'all'
                ? 'bg-[#111111] text-white'
                : 'bg-white border border-neutral-200 text-neutral-700 hover:bg-neutral-100'
            }`}
          >
            {t.common.allCategories}
          </button>
          {(bootstrap?.categories || [])
            .filter((cat) => cat.is_active !== false && (!cat.section || cat.section === 'market'))
            .map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  category === cat.id
                    ? 'bg-[#111111] text-white'
                    : 'bg-white border border-neutral-200 text-neutral-700 hover:bg-neutral-100'
                }`}
              >
                {getLocalizedText(lang, cat.name_ar, cat.name_fr, cat.name_en)}
              </button>
            ))}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className="text-neutral-400 hidden sm:inline">
            <SlidersHorizontal className="w-4 h-4" />
          </span>
          <label className="flex items-center gap-2 text-xs font-medium text-neutral-700 cursor-pointer">
            <input
              type="checkbox"
              checked={discountOnly}
              onChange={(e) => setDiscountOnly(e.target.checked)}
              className="accent-[#FF5A1F] w-4 h-4"
            />
            <span>{t.common.discountOnly}</span>
          </label>
          <label className="flex items-center gap-2 text-xs font-medium text-neutral-700 cursor-pointer">
            <input
              type="checkbox"
              checked={inStockOnly}
              onChange={(e) => setInStockOnly(e.target.checked)}
              className="accent-[#FF5A1F] w-4 h-4"
            />
            <span>{t.common.stockOnly}</span>
          </label>
        </div>
      </div>

      {/* Official Store & Featured Picks Strip (when browsing unfiltered) */}
      {!q.trim() && category === 'all' && (officialStore || featuredPicks.length > 0) && (
        <div className="mb-8 space-y-4">
          {officialStore && (
            <div className="bg-[#111111] text-white rounded-2xl p-4 md:p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-white/10 overflow-hidden shrink-0">
                  <ProductImage
                    src={officialStore.store.logo_url}
                    alt={officialStore.store.name}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-bold text-[#FF5A1F]">
                    {lang === 'ar' ? 'المتجر الرسمي المعتمد' : 'Official Platform Store'} · SLA {officialStore.settings?.dispatch_sla_hours || 24}h
                  </p>
                  <p className="text-sm font-extrabold truncate">{officialStore.store.name}</p>
                </div>
              </div>
              <button
                type="button"
                data-testid="market-official-store-btn"
                onClick={() => navigate('stores', { storeId: officialStore.store.slug || officialStore.store.id })}
                className="px-4 py-2 rounded-xl bg-[#FF5A1F] hover:bg-orange-600 text-white text-xs font-bold cursor-pointer shrink-0"
              >
                {lang === 'ar' ? 'زيارة المتجر الرسمي' : 'Visit Official Store'}
              </button>
            </div>
          )}
          {featuredPicks.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {featuredPicks.map((fp) => {
                const fTitle =
                  getLocalizedText(lang, fp.promo_title_ar, fp.promo_title_fr, fp.promo_title_en) ||
                  getLocalizedText(lang, fp.product.title_ar, fp.product.title_fr, fp.product.title_en);
                const fCur = fp.product.currency_code || fp.store?.currency_code || 'MAD';
                return (
                  <button
                    key={fp.id}
                    type="button"
                    onClick={() => navigate('product', { productId: fp.product.id })}
                    className="bg-white rounded-xl border border-neutral-200 hover:border-[#FF5A1F] p-3 flex items-center gap-3 text-start cursor-pointer transition-colors"
                  >
                    <div className="w-14 h-14 rounded-lg bg-neutral-100 overflow-hidden shrink-0">
                      <ProductImage
                        src={fp.promo_image_url || fp.product.images[0]}
                        alt={fTitle}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold text-[#FF5A1F]">
                        {lang === 'ar' ? 'منتج مختار' : 'Featured'}
                      </p>
                      <p className="text-xs font-bold text-[#111111] truncate">{fTitle}</p>
                      <p className="text-xs font-extrabold text-[#111111] font-mono-num mt-0.5">
                        {formatMoney(fp.product.final_price_mad, fCur, currencies, lang)}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
          {bestSellers.length > 0 && (
            <div className="space-y-3 pt-2" data-testid="market-best-sellers">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-extrabold text-[#111111]">{t.bestSellers.title}</h2>
                <span className="text-xs text-neutral-500">{t.bestSellers.subtitle}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {bestSellers.map((bs) => {
                  const bsTitle = getLocalizedText(lang, bs.title_ar, bs.title_fr, bs.title_en);
                  const bsCur = bs.currency_code || bs.store?.currency_code || 'MAD';
                  return (
                    <button
                      key={bs.id}
                      type="button"
                      onClick={() => navigate('product', { productId: bs.id })}
                      className="bg-white rounded-xl border border-neutral-200 hover:border-[#FF5A1F] p-3 flex items-center gap-3 text-start cursor-pointer transition-colors"
                    >
                      <div className="w-14 h-14 rounded-lg bg-neutral-100 overflow-hidden shrink-0">
                        <ProductImage src={bs.images[0]} alt={bsTitle} className="w-full h-full object-cover" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold text-[#FF5A1F] font-mono-num tabular-nums truncate">
                          {bs.confirmed_units_sold} {t.bestSellers.unitsSold}
                        </p>
                        <p className="text-xs font-bold text-[#111111] truncate">{bsTitle}</p>
                        <p className="text-xs font-extrabold text-[#111111] font-mono-num tabular-nums mt-0.5">
                          {formatMoney(bs.final_price_mad, bsCur, currencies, lang)}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Product Grid */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="h-80 rounded-2xl bg-neutral-200 animate-pulse" />
          ))}
        </div>
      ) : products.length === 0 ? (
        <div className="p-12 rounded-2xl border border-neutral-200 bg-white text-center">
          <p className="text-neutral-600 text-sm mb-3">{t.common.noResults}</p>
          <button
            type="button"
            onClick={() => {
              setQ('');
              setCategory('all');
              setCountryFilter('all');
              setSelectedCountry('all');
              setCurrencyFilter('all');
              setDiscountOnly(false);
              setInStockOnly(false);
            }}
            className="px-4 py-2 rounded-lg bg-[#111111] text-white text-xs font-semibold cursor-pointer"
          >
            {lang === 'ar' ? 'إعادة ضبط الفلاتر' : 'Reset filters'}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {products.map((product) => {
            const title = getLocalizedText(lang, product.title_ar, product.title_fr, product.title_en);
            const catName = product.category
              ? getLocalizedText(lang, product.category.name_ar, product.category.name_fr, product.category.name_en)
              : '';
            const curCode = product.currency_code || product.store?.currency_code || 'MAD';
            const countryLabel = getCountryName(product.store?.country_code);
            return (
              <div
                key={product.id}
                className="bg-white rounded-2xl border border-neutral-200 overflow-hidden flex flex-col hover:-translate-y-0.5 transition-transform duration-200"
              >
                <div className="relative aspect-[4/3] bg-neutral-100 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => navigate('product', { productId: product.id })}
                    className="w-full h-full block cursor-pointer"
                  >
                    <ProductImage
                      src={product.images[0]}
                      alt={title}
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                  </button>
                  <div className="absolute top-3 end-3 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setSharePayload({
                          targetType: 'product',
                          targetId: product.id,
                          title,
                          subtitle: formatMoney(product.final_price_mad, curCode, currencies, lang),
                          path: `/product/${product.id}`,
                          countryCode: product.store?.country_code,
                        })
                      }
                      aria-label={t.common.share}
                      className="w-9 h-9 rounded-full bg-white/90 text-neutral-700 hover:text-[#FF5A1F] flex items-center justify-center backdrop-blur-xs cursor-pointer transition-colors"
                    >
                      <Share2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleFavorite(product.id)}
                      aria-label={t.product.addToFavorites}
                      className={`w-9 h-9 rounded-full flex items-center justify-center backdrop-blur-xs cursor-pointer transition-colors ${
                        product.is_favorited
                          ? 'bg-[#FF5A1F] text-white'
                          : 'bg-white/90 text-neutral-700 hover:text-[#FF5A1F]'
                      }`}
                    >
                      <Heart className={`w-4 h-4 ${product.is_favorited ? 'fill-current' : ''}`} />
                    </button>
                  </div>
                  {product.has_video && (
                    <button
                      type="button"
                      onClick={() => navigate('feed', { videoId: product.video_id || undefined })}
                      aria-label={t.nav.feed}
                      className="absolute bottom-3 end-3 px-2.5 py-1 rounded-lg bg-black/70 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      <span>Video</span>
                    </button>
                  )}
                </div>

                <div className="p-5 flex-1 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-neutral-500 mb-1">
                      <span>{catName}</span>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={() =>
                          product.store &&
                          navigate('stores', { storeId: product.store.slug || product.store.id })
                        }
                        className="truncate hover:text-[#FF5A1F] cursor-pointer"
                      >
                        {product.store?.name}
                      </button>
                      {countryLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 truncate">
                            <Globe2 className="w-3 h-3 text-neutral-400 shrink-0" />
                            <span>{countryLabel}</span>
                          </span>
                        </>
                      )}
                      {product.discount_percent > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#FF5A1F] font-bold font-mono-num">
                            -{product.discount_percent}%
                          </span>
                        </>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate('product', { productId: product.id })}
                      className="text-base font-bold text-[#111111] hover:text-[#FF5A1F] text-start line-clamp-1 cursor-pointer"
                    >
                      {title}
                    </button>
                    <p className="text-xs text-neutral-500 mt-1 line-clamp-1">
                      {product.stock > 0
                        ? `${t.common.inStock} (${product.stock})`
                        : t.common.outOfStock}
                      {product.sku ? ` · SKU: ${product.sku}` : ''}
                    </p>
                    {(product.rating_count || 0) > 0 && (
                      <div className="mt-1.5">
                        <StarRatingBadge average={product.rating_avg} count={product.rating_count} />
                      </div>
                    )}
                  </div>

                  <div className="mt-4 pt-3 border-t border-neutral-100 flex items-center justify-between gap-2">
                    <div className="flex items-baseline gap-2">
                      <span className="text-lg font-extrabold text-[#111111] font-mono-num">
                        {formatMoney(product.final_price_mad, curCode, currencies, lang)}
                      </span>
                      {(product.discount_percent > 0 ||
                        (typeof product.compare_at_price === 'number' &&
                          product.compare_at_price > product.final_price_mad)) && (
                        <span className="text-xs text-neutral-400 line-through font-mono-num">
                          {formatMoney(
                            typeof product.compare_at_price === 'number' &&
                              product.compare_at_price > product.final_price_mad
                              ? product.compare_at_price
                              : product.price_mad,
                            curCode,
                            currencies,
                            lang
                          )}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {product.store && (
                        <a
                          href={buildWhatsAppOrderUrl(
                            product.store.whatsapp_phone,
                            title,
                            product.final_price_mad,
                            product.store.name,
                            null,
                            curCode,
                            getCountryPrefix(product.store.country_code)
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1.5 rounded-lg border border-neutral-200 text-xs font-semibold text-neutral-700 hover:bg-neutral-100"
                        >
                          WhatsApp
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => navigate('product', { productId: product.id })}
                        className="px-3 py-1.5 rounded-lg bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-semibold cursor-pointer transition-colors"
                      >
                        {t.common.viewProduct}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {!loading && hasMore && (
        <div className="mt-8 flex justify-center">
          <button
            type="button"
            disabled={loadingMore}
            onClick={loadMoreProducts}
            className="px-6 py-3 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-sm font-bold cursor-pointer transition-colors disabled:opacity-50"
          >
            {loadingMore ? t.common.loading : t.common.loadMore}
          </button>
        </div>
      )}

      <ShareModal payload={sharePayload} onClose={() => setSharePayload(null)} />
    </div>
  );
}
