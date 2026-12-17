import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CarFront,
  Globe2,
  Play,
  Share2,
  ShoppingBag,
  Sparkles,
  Store as StoreIcon,
  Tag,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import { getLocalizedText } from '../lib/i18n';
import { formatMoney } from '../shared/rules';
import type { FeaturedProduct, OfficialStoreSettings, Product, ProductVideo, Store } from '../shared/types';
import { ProductImage } from './ProductImage';
import { ShareModal, type SharePayload } from './ShareModal';
import { StarRatingBadge } from './StarRating';
import {
  getOrCreateViewerKey,
  StoriesBar,
  StoryViewerModal,
  type StoryGroup,
} from './StoriesBarAndViewer';

interface EnrichedProduct extends Product {
  final_price_mad: number;
  store: Store | null;
}

interface FeaturedItem extends FeaturedProduct {
  product: EnrichedProduct;
  store: Store | null;
}

interface BestSellerItem extends EnrichedProduct {
  confirmed_units_sold: number;
  confirmed_orders_count: number;
}

export function HomeView() {
  const { lang, t, isRtl, navigate, bootstrap, dataVersion, selectedCountry } = useApp();
  const [products, setProducts] = useState<EnrichedProduct[]>([]);
  const [bestSellers, setBestSellers] = useState<BestSellerItem[]>([]);
  const [featured, setFeatured] = useState<FeaturedItem[]>([]);
  const [officialStore, setOfficialStore] = useState<{ store: Store; settings: OfficialStoreSettings; productsCount: number } | null>(null);
  const [videos, setVideos] = useState<Array<ProductVideo & { product: any; store: Store | null }>>([]);
  const [stores, setStores] = useState<Array<Store & { products_count: number }>>([]);
  const [storyGroups, setStoryGroups] = useState<StoryGroup[]>([]);
  const [activeStoryGroupIdx, setActiveStoryGroupIdx] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [sharePayload, setSharePayload] = useState<SharePayload | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const cq = selectedCountry && selectedCountry !== 'all' ? `&country=${encodeURIComponent(selectedCountry)}` : '';
    const cqFirst = selectedCountry && selectedCountry !== 'all' ? `?country=${encodeURIComponent(selectedCountry)}` : '';
    const viewerKey = encodeURIComponent(getOrCreateViewerKey());
    Promise.all([
      apiFetch<{ products: EnrichedProduct[] }>(`/api/products?sort=popular${cq}`),
      apiFetch<{ products: BestSellerItem[] }>(
        `/api/products/best-sellers?limit=4${cq}`
      ).catch(() => ({ products: [] })),
      apiFetch<{ videos: any[] }>(`/api/videos${cqFirst}`),
      apiFetch<{ stores: any[] }>(`/api/stores${cqFirst}`),
      apiFetch<{ featuredProducts: FeaturedItem[] }>(`/api/featured-products${cqFirst}`).catch(() => ({ featuredProducts: [] })),
      apiFetch<{ store: Store; settings: OfficialStoreSettings; products: any[] }>(`/api/official-store${cqFirst}`).catch(() => null),
      apiFetch<{ storeGroups?: StoryGroup[]; groups?: StoryGroup[] }>(`/api/stories?viewerKey=${viewerKey}`).catch(() => ({
        storeGroups: [],
        groups: [],
      })),
    ])
      .then(([pRes, bsRes, vRes, sRes, fRes, offRes, stRes]) => {
        if (!active) return;
        setProducts(pRes.products.slice(0, 6));
        setBestSellers((bsRes?.products || []).slice(0, 4));
        setVideos(vRes.videos.slice(0, 4));
        setStores(sRes.stores.slice(0, 4));
        setFeatured((fRes?.featuredProducts || []).slice(0, 4));
        setStoryGroups(stRes?.storeGroups || stRes?.groups || []);
        if (offRes?.store) {
          setOfficialStore({
            store: offRes.store,
            settings: offRes.settings,
            productsCount: (offRes.products || []).length,
          });
        } else {
          setOfficialStore(null);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [dataVersion, selectedCountry]);

  const DirectionalArrow = isRtl ? ArrowLeft : ArrowRight;
  const countries = bootstrap?.countries || [];
  const currencies = bootstrap?.currencies || [];
  const getCountryName = (code: string) => {
    const c = countries.find((x) => x.code === code);
    return c ? getLocalizedText(lang, c.name_ar, c.name_fr, c.name_en) : code;
  };

  const specialOffers = products.filter((p) => p.discount_percent > 0).slice(0, 3);

  return (
    <div className="pb-24 lg:pb-16">
      {/* Section 1: Global Storefront Hero */}
      <section className="bg-[#111111] text-white">
        <div className="max-w-7xl mx-auto px-4 md:px-6 py-10 md:py-16 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <p className="text-xs font-semibold tracking-wide text-[#FF5A1F] mb-3 flex items-center gap-1.5">
              <Globe2 className="w-3.5 h-3.5" />
              <span>{t.taglineEn}</span>
            </p>
            <h1 className="text-4xl md:text-5xl font-extrabold leading-tight [text-wrap:balance] mb-4">
              {t.tagline}
            </h1>
            <p className="text-base md:text-lg text-neutral-300 leading-relaxed max-w-xl mb-8">
              {t.heroSubtitle}
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => navigate('feed')}
                className="px-6 py-3 rounded-xl bg-[#FF5A1F] text-white font-semibold text-sm hover:bg-[#e54b14] transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>{t.exploreFeed}</span>
              </button>
              <button
                type="button"
                onClick={() => navigate('marketplace')}
                className="px-6 py-3 rounded-xl bg-white/10 text-white border border-white/20 font-semibold text-sm hover:bg-white/20 transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <ShoppingBag className="w-4 h-4" />
                <span>{t.browseMarket}</span>
              </button>
              <button
                type="button"
                onClick={() => navigate('plans')}
                className="px-4 py-3 rounded-xl text-neutral-300 hover:text-white font-medium text-sm flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <span>{t.startSelling}</span>
                <DirectionalArrow className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() =>
                  setSharePayload({
                    targetType: 'home',
                    targetId: 'home',
                    title: 'BAZAROOO — Discover. Create. Sell.',
                    subtitle: t.heroSubtitle,
                    path: '/',
                  })
                }
                aria-label={t.common.share}
                className="px-4 py-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-sm font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Share2 className="w-4 h-4" />
                <span>{t.common.share}</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="relative h-64 md:h-80 lg:h-full min-h-[280px] rounded-2xl overflow-hidden border border-white/10">
              <ProductImage
                src="/src/assets/images/hero_sellora_morocco_1795556957861.jpg"
                alt="BAZAROOO Global Social Commerce Showcase"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
              <div className="absolute bottom-5 start-5 end-5 flex items-end justify-between gap-4">
                <div>
                  <p className="text-xs text-neutral-300">
                    {lang === 'ar'
                      ? 'تجارة الفيديو المباشرة · عملات وأسواق متعددة'
                      : lang === 'fr'
                        ? 'Commerce vidéo · Marchés internationaux'
                        : 'Global Video Commerce · Multi-Currency'}
                  </p>
                  <p className="text-lg font-bold text-white mt-0.5">
                    {lang === 'ar'
                      ? 'اكتشف متاجر ومنتجات من مختلف دول العالم'
                      : lang === 'fr'
                        ? 'Découvrez des boutiques à travers le monde'
                        : 'Discover stores around the world'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('feed')}
                  className="px-4 py-2 rounded-lg bg-white text-[#111111] text-xs font-bold shrink-0 hover:bg-[#FF5A1F] hover:text-white transition-colors cursor-pointer"
                >
                  {t.nav.feed}
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 1.5: 24h Store Stories Strip */}
      {storyGroups.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 md:px-6 pt-8">
          <div className="bg-white rounded-2xl border border-neutral-200 p-4">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-sm font-extrabold text-[#111111] flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[#FF5A1F]" />
                <span>{t.stories.barTitle}</span>
              </h2>
              <button
                type="button"
                onClick={() => navigate('feed')}
                className="text-xs font-semibold text-[#FF5A1F] hover:underline cursor-pointer"
              >
                {t.nav.feed}
              </button>
            </div>
            <StoriesBar groups={storyGroups} onSelectGroup={(idx) => setActiveStoryGroupIdx(idx)} />
          </div>
        </section>
      )}

      {/* Section 2: Vertical Video Reels Spotlight */}
      <section className="max-w-7xl mx-auto px-4 md:px-6 pt-12">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h2 className="text-2xl font-bold text-[#111111]">{t.feed.title}</h2>
            <p className="text-sm text-neutral-500 mt-1">
              {lang === 'ar'
                ? 'شاهد الفيديوهات القصيرة وتواصل مع البائعين حول العالم'
                : lang === 'fr'
                  ? 'Regardez les vidéos produits et connectez-vous avec les vendeurs'
                  : 'Watch short product reels and connect with sellers worldwide'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('feed')}
            className="text-sm font-semibold text-[#FF5A1F] hover:underline flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <span>{lang === 'ar' ? 'عرض الكل' : lang === 'fr' ? 'Tout voir' : 'See all'}</span>
            <DirectionalArrow className="w-4 h-4" />
          </button>
        </div>

        {loading ? (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="aspect-[9/14] rounded-2xl bg-neutral-200 animate-pulse" />
            ))}
          </div>
        ) : videos.length === 0 ? (
          <div className="p-8 rounded-2xl border border-neutral-200 bg-white text-center text-sm text-neutral-500">
            {t.common.noResults}
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {videos.map((vid) => (
              <div
                key={vid.id}
                className="group relative aspect-[9/14] rounded-2xl overflow-hidden bg-neutral-900"
              >
                <button
                  type="button"
                  onClick={() => navigate('feed', { videoId: vid.id })}
                  className="w-full h-full text-start cursor-pointer block"
                >
                  <ProductImage
                    src={vid.poster_url}
                    alt={getLocalizedText(lang, vid.title_ar, vid.title_fr, vid.title_en)}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setSharePayload({
                      targetType: 'video',
                      targetId: vid.id,
                      title: getLocalizedText(lang, vid.title_ar, vid.title_fr, vid.title_en),
                      subtitle: vid.store?.name || 'BAZAROOO',
                      path: `/video/${vid.id}`,
                      countryCode: vid.store?.country_code,
                    })
                  }
                  aria-label={t.common.share}
                  className="absolute top-3 end-3 w-8 h-8 rounded-full bg-black/55 hover:bg-[#FF5A1F] text-white flex items-center justify-center cursor-pointer transition-colors"
                >
                  <Share2 className="w-3.5 h-3.5" />
                </button>
                <div className="absolute bottom-4 start-4 end-4 text-white z-10 pointer-events-none">
                  {vid.store ? (
                    <button
                      type="button"
                      onClick={() => navigate('stores', { storeId: vid.store!.slug || vid.store!.id })}
                      className="pointer-events-auto text-xs text-neutral-200 hover:text-[#FF5A1F] truncate block max-w-full text-start cursor-pointer"
                    >
                      {vid.store.name} · {vid.views_count.toLocaleString()}
                    </button>
                  ) : (
                    <p className="text-xs text-neutral-300 truncate">
                      BAZAROOO · {vid.views_count.toLocaleString()}
                    </p>
                  )}
                  <p className="text-sm font-bold line-clamp-2 mt-1">
                    {getLocalizedText(lang, vid.title_ar, vid.title_fr, vid.title_en)}
                  </p>
                  {vid.product && (
                    <p className="text-sm font-extrabold text-[#FF5A1F] font-mono-num mt-1">
                      {formatMoney(
                        vid.product.final_price_mad,
                        vid.product.currency_code || vid.store?.currency_code || 'MAD',
                        currencies,
                        lang
                      )}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Section 2.2: BAZAROOO Official Store & Curated Featured Picks */}
      {(officialStore || featured.length > 0) && (
        <section className="max-w-7xl mx-auto px-4 md:px-6 pt-12 space-y-6">
          {officialStore && (
            <div className="bg-white rounded-2xl border border-neutral-200 p-5 md:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                <div className="w-14 h-14 rounded-2xl bg-[#111111] overflow-hidden shrink-0 border border-neutral-200">
                  <ProductImage
                    src={officialStore.store.logo_url}
                    alt={officialStore.store.name}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#FF5A1F]">
                    {lang === 'ar' ? 'متجر المنصة الرسمي' : 'BAZAROOO Official Store'} · SLA {officialStore.settings?.dispatch_sla_hours || 24}h
                  </p>
                  <h2 className="text-lg md:text-xl font-extrabold text-[#111111] truncate">
                    {officialStore.store.name}
                  </h2>
                  <p className="text-xs text-neutral-500 line-clamp-1 mt-0.5">
                    {lang === 'ar' ? officialStore.settings?.shipping_policy_ar : officialStore.settings?.shipping_policy_en}
                  </p>
                </div>
              </div>
              <button
                type="button"
                data-testid="home-official-store-btn"
                onClick={() => navigate('stores', { storeId: officialStore.store.slug || officialStore.store.id })}
                className="px-5 py-2.5 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-bold shrink-0 cursor-pointer transition-colors"
              >
                {lang === 'ar' ? `تصفح المتجر الرسمي (${officialStore.productsCount})` : `Shop Official Store (${officialStore.productsCount})`}
              </button>
            </div>
          )}

          {featured.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-xl md:text-2xl font-bold text-[#111111]">
                    {lang === 'ar' ? 'منتجات BAZAROOO المختارة' : 'BAZAROOO Featured Picks'}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('marketplace')}
                  className="text-sm font-semibold text-[#FF5A1F] hover:underline cursor-pointer"
                >
                  {t.browseMarket}
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {featured.map((item) => {
                  const p = item.product;
                  const title =
                    getLocalizedText(lang, item.promo_title_ar, item.promo_title_fr, item.promo_title_en) ||
                    getLocalizedText(lang, p.title_ar, p.title_fr, p.title_en);
                  const sub = getLocalizedText(lang, item.promo_desc_ar, item.promo_desc_fr, item.promo_desc_en);
                  const curCode = p.currency_code || item.store?.currency_code || 'MAD';
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigate('product', { productId: p.id })}
                      className="bg-white rounded-2xl border border-neutral-200 overflow-hidden text-start hover:border-[#FF5A1F] transition-colors cursor-pointer group flex flex-col justify-between"
                    >
                      <div className="aspect-[4/3] bg-neutral-100 overflow-hidden relative">
                        <ProductImage
                          src={item.promo_image_url || p.images[0]}
                          alt={title}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                        <span className="absolute top-2.5 start-2.5 px-2 py-0.5 rounded bg-[#FF5A1F] text-white text-[10px] font-bold">
                          {lang === 'ar' ? 'مختار' : 'Featured'}
                        </span>
                      </div>
                      <div className="p-4">
                        <p className="text-sm font-bold text-[#111111] line-clamp-1">{title}</p>
                        {sub && <p className="text-xs text-neutral-500 line-clamp-1 mt-0.5">{sub}</p>}
                        <p className="text-base font-extrabold text-[#FF5A1F] font-mono-num mt-2">
                          {formatMoney(p.final_price_mad, curCode, currencies, lang)}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Section 2.25: Best Sellers (Confirmed Orders Only) */}
      {bestSellers.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 md:px-6 pt-12" data-testid="home-best-sellers">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="text-xl md:text-2xl font-bold text-[#111111]">{t.bestSellers.title}</h2>
              <p className="text-xs md:text-sm text-neutral-500 mt-0.5">{t.bestSellers.subtitle}</p>
            </div>
            <button
              type="button"
              onClick={() => navigate('marketplace')}
              className="text-sm font-semibold text-[#FF5A1F] hover:underline flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <span>{t.browseMarket}</span>
              <DirectionalArrow className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {bestSellers.map((item) => {
              const title = getLocalizedText(lang, item.title_ar, item.title_fr, item.title_en);
              const curCode = item.currency_code || item.store?.currency_code || 'MAD';
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate('product', { productId: item.id })}
                  className="bg-white rounded-2xl border border-neutral-200 overflow-hidden text-start hover:border-[#FF5A1F] transition-colors cursor-pointer group flex flex-col justify-between"
                >
                  <div className="aspect-[4/3] bg-neutral-100 overflow-hidden relative">
                    <ProductImage
                      src={item.images[0]}
                      alt={title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  </div>
                  <div className="p-4 space-y-1.5">
                    <p className="text-[11px] text-neutral-500 truncate">
                      {item.store?.name || 'BAZAROOO'} ·{' '}
                      <span className="font-mono-num font-bold text-[#FF5A1F] tabular-nums">
                        {item.confirmed_units_sold} {t.bestSellers.unitsSold}
                      </span>
                    </p>
                    <p className="text-sm font-bold text-[#111111] line-clamp-1">{title}</p>
                    <p className="text-base font-extrabold text-[#111111] font-mono-num tabular-nums">
                      {formatMoney(item.final_price_mad, curCode, currencies, lang)}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Section 2.3: BAZAROOO 3 Independent Platform Sections */}
      {(() => {
        const es = bootstrap?.settings?.enabled_sections || {
          market: true,
          immobilier: true,
          auto: true,
          business: false,
        };
        const sectionCards = [
          es.market !== false && {
            id: 'marketplace' as const,
            title: t.sections.marketTitle,
            desc: t.sections.marketDesc,
            badge: 'MARKET',
            icon: ShoppingBag,
            accent: 'bg-[#FF5A1F]',
            cta: t.sections.exploreSection,
          },
          es.immobilier !== false && {
            id: 'immobilier' as const,
            title: t.sections.immobilierTitle,
            desc: t.sections.immobilierDesc,
            badge: 'IMMOBILIER',
            icon: Building2,
            accent: 'bg-[#111111]',
            cta: t.sections.exploreSection,
          },
          es.auto !== false && {
            id: 'auto' as const,
            title: t.sections.autoTitle,
            desc: t.sections.autoDesc,
            badge: 'AUTO',
            icon: CarFront,
            accent: 'bg-[#FF5A1F]',
            cta: t.sections.exploreSection,
          },
        ].filter(Boolean) as Array<{
          id: 'marketplace' | 'immobilier' | 'auto';
          title: string;
          desc: string;
          badge: string;
          icon: any;
          accent: string;
          cta: string;
        }>;

        if (sectionCards.length === 0) return null;
        return (
          <section className="max-w-7xl mx-auto px-4 md:px-6 pt-12" data-testid="home-platform-sections">
            <div className="mb-5">
              <h2 className="text-xl md:text-2xl font-bold text-[#111111]">
                {lang === 'ar'
                  ? 'أقسام منصة BAZAROOO'
                  : lang === 'fr'
                    ? 'Les univers BAZAROOO'
                    : 'BAZAROOO Marketplace Divisions'}
              </h2>
              <p className="text-xs md:text-sm text-neutral-500 mt-0.5">
                {lang === 'ar'
                  ? 'تجربة موحدة بثلاثة أقسام مستقلة: السوق الإلكتروني، العقارات، والسيارات'
                  : lang === 'fr'
                    ? 'Trois espaces dédiés : Marketplace, Immobilier et Auto'
                    : 'One unified platform across Market, Real Estate, and Auto'}
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {sectionCards.map((sec) => {
                const Icon = sec.icon;
                return (
                  <div
                    key={sec.id}
                    data-testid={`home-section-${sec.id}`}
                    className="bg-white rounded-2xl border border-neutral-200 hover:border-[#FF5A1F] p-5 flex flex-col justify-between gap-4 transition-colors"
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`w-11 h-11 rounded-xl ${sec.accent} text-white flex items-center justify-center shrink-0`}
                        >
                          <Icon className="w-5 h-5" />
                        </span>
                        <span className="text-[11px] font-mono-num font-bold tracking-wider text-neutral-500">
                          {sec.badge}
                        </span>
                      </div>
                      <h3 className="text-lg font-extrabold text-[#111111]">{sec.title}</h3>
                      <p className="text-xs text-neutral-600 leading-relaxed">{sec.desc}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate(sec.id)}
                      className="w-full py-2.5 px-4 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
                    >
                      <span>{sec.cta}</span>
                      <DirectionalArrow className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })()}

      {/* Section 2.5: Special Offers */}
      {specialOffers.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 md:px-6 pt-12">
          <div className="bg-neutral-950 text-white rounded-2xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs font-bold text-[#FF5A1F] flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5" />
                <span>{t.common.discountOnly}</span>
              </p>
              <h2 className="text-xl font-extrabold">
                {lang === 'ar'
                  ? 'عروض خاصة وتخفيضات من متاجر عالمية'
                  : lang === 'fr'
                    ? 'Offres spéciales des boutiques mondiales'
                    : 'Special Offers from Global Stores'}
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {specialOffers.map((offer) => (
                <div
                  key={offer.id}
                  className="flex items-center gap-2 bg-white/10 rounded-xl px-3 py-2 border border-white/10"
                >
                  <button
                    type="button"
                    onClick={() => navigate('product', { productId: offer.id })}
                    className="text-xs font-bold hover:text-[#FF5A1F] cursor-pointer truncate max-w-[160px]"
                  >
                    {getLocalizedText(lang, offer.title_ar, offer.title_fr, offer.title_en)} (-{offer.discount_percent}%)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSharePayload({
                        targetType: 'offer',
                        targetId: offer.id,
                        title: getLocalizedText(lang, offer.title_ar, offer.title_fr, offer.title_en),
                        subtitle: `-${offer.discount_percent}% · ${formatMoney(
                          offer.final_price_mad,
                          offer.currency_code || offer.store?.currency_code || 'MAD',
                          currencies,
                          lang
                        )}`,
                        path: `/product/${offer.id}`,
                        countryCode: offer.store?.country_code,
                      })
                    }
                    aria-label={t.common.share}
                    className="p-1 rounded-lg hover:bg-white/20 text-neutral-300 hover:text-white cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Section 3: Featured Marketplace Products */}
      <section className="max-w-7xl mx-auto px-4 md:px-6 pt-14">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h2 className="text-2xl font-bold text-[#111111]">
              {lang === 'ar'
                ? 'منتجات مختارة من مختلف البلدان'
                : lang === 'fr'
                  ? 'Produits du monde entier'
                  : 'Explore Products Worldwide'}
            </h2>
            <p className="text-sm text-neutral-500 mt-1">
              {lang === 'ar'
                ? 'تسوق بعملات متعددة وتواصل مباشرة مع المتاجر'
                : lang === 'fr'
                  ? 'Prix multi-devises et contact direct avec les vendeurs'
                  : 'Multi-currency pricing with direct seller contact'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('marketplace')}
            className="text-sm font-semibold text-[#FF5A1F] hover:underline flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <span>{t.browseMarket}</span>
            <DirectionalArrow className="w-4 h-4" />
          </button>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-80 rounded-2xl bg-neutral-200 animate-pulse" />
            ))}
          </div>
        ) : products.length === 0 ? (
          <div className="p-8 rounded-2xl border border-neutral-200 bg-white text-center text-sm text-neutral-500">
            {t.common.noResults}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {products.map((product) => {
              const title = getLocalizedText(lang, product.title_ar, product.title_fr, product.title_en);
              const curCode = product.currency_code || product.store?.currency_code || 'MAD';
              return (
                <div
                  key={product.id}
                  className="group bg-white rounded-2xl border border-neutral-200 overflow-hidden hover:-translate-y-0.5 transition-transform duration-200 flex flex-col"
                >
                  <div className="relative aspect-[4/3] bg-neutral-100 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => navigate('product', { productId: product.id })}
                      className="w-full h-full block cursor-pointer text-start"
                    >
                      <ProductImage
                        src={product.images[0]}
                        alt={title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    </button>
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
                      className="absolute top-3 end-3 w-8 h-8 rounded-full bg-white/90 hover:bg-[#FF5A1F] text-neutral-800 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="p-5 flex-1 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-2 text-xs text-neutral-500 mb-1.5">
                        {product.store ? (
                          <button
                            type="button"
                            onClick={() => navigate('stores', { storeId: product.store!.slug || product.store!.id })}
                            className="truncate hover:text-[#FF5A1F] font-medium cursor-pointer"
                          >
                            {product.store.name}
                          </button>
                        ) : (
                          <span className="truncate">BAZAROOO</span>
                        )}
                        {product.store?.country_code && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{getCountryName(product.store.country_code)}</span>
                          </>
                        )}
                        {product.discount_percent > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#FF5A1F] font-semibold font-mono-num">
                              -{product.discount_percent}%
                            </span>
                          </>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => navigate('product', { productId: product.id })}
                        className="text-base font-bold text-[#111111] hover:text-[#FF5A1F] transition-colors text-start line-clamp-1 cursor-pointer"
                      >
                        {title}
                      </button>
                      {(product.rating_count || 0) > 0 && (
                        <div className="mt-1">
                          <StarRatingBadge average={product.rating_avg} count={product.rating_count} />
                        </div>
                      )}
                    </div>
                    <div className="mt-4 pt-3 border-t border-neutral-100 flex items-center justify-between">
                      <div className="flex items-baseline gap-2">
                        <span className="text-lg font-extrabold text-[#111111] font-mono-num">
                          {formatMoney(product.final_price_mad, curCode, currencies, lang)}
                        </span>
                        {product.discount_percent > 0 && (
                          <span className="text-xs text-neutral-400 line-through font-mono-num">
                            {formatMoney(product.price_mad, curCode, currencies, lang)}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => navigate('product', { productId: product.id })}
                        className="px-3.5 py-2 rounded-lg bg-neutral-100 hover:bg-[#111111] hover:text-white text-xs font-semibold text-[#111111] transition-colors cursor-pointer"
                      >
                        {t.common.viewProduct}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 4: Global Stores & Creators + Seller Plans CTA */}
      <section className="max-w-7xl mx-auto px-4 md:px-6 pt-14">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-7 bg-white rounded-2xl border border-neutral-200 p-6">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-xl font-bold text-[#111111] flex items-center gap-2">
                <StoreIcon className="w-5 h-5 text-[#FF5A1F]" />
                <span>{t.nav.stores}</span>
              </h2>
              <button
                type="button"
                onClick={() => navigate('stores')}
                className="text-xs font-semibold text-[#FF5A1F] hover:underline cursor-pointer"
              >
                {lang === 'ar' ? 'جميع المتاجر' : lang === 'fr' ? 'Toutes les boutiques' : 'All Stores'}
              </button>
            </div>
            <div className="divide-y divide-neutral-100">
              {stores.map((store) => (
                <div
                  key={store.id}
                  className="py-3.5 flex items-center justify-between gap-4"
                >
                  <button
                    type="button"
                    onClick={() => navigate('stores', { storeId: store.slug || store.id })}
                    className="flex items-center gap-3 min-w-0 text-start group cursor-pointer"
                  >
                    <div className="w-11 h-11 rounded-xl overflow-hidden bg-neutral-100 shrink-0">
                      <ProductImage
                        src={store.logo_url}
                        alt={store.name}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#111111] group-hover:text-[#FF5A1F] transition-colors truncate">
                        {store.name}
                      </p>
                      <p className="text-xs text-neutral-500 truncate">
                        {[store.city, getCountryName(store.country_code)].filter(Boolean).join(', ')} · {store.products_count}{' '}
                        {lang === 'ar' ? 'منتج' : lang === 'fr' ? 'produits' : 'products'}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('stores', { storeId: store.slug || store.id })}
                    className="px-3 py-1.5 rounded-lg border border-neutral-200 text-xs font-semibold hover:bg-neutral-100 shrink-0 cursor-pointer"
                  >
                    {lang === 'ar' ? 'زيارة' : lang === 'fr' ? 'Visiter' : 'Visit'}
                  </button>
                </div>
              ))}
              {stores.length === 0 && (
                <p className="py-6 text-sm text-neutral-500 text-center">{t.common.noResults}</p>
              )}
            </div>
          </div>

          <div className="lg:col-span-5 bg-[#111111] text-white rounded-2xl p-6 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 text-[#FF5A1F] text-xs font-semibold mb-2">
                <Sparkles className="w-4 h-4" />
                <span>{t.nav.plans}</span>
              </div>
              <h2 className="text-2xl font-extrabold [text-wrap:balance]">
                {lang === 'ar'
                  ? 'أطلق متجرك عالمياً وابدأ البيع اليوم'
                  : lang === 'fr'
                    ? 'Lancez votre boutique mondiale dès aujourd’hui'
                    : 'Launch your global store today'}
              </h2>
              <p className="text-sm text-neutral-300 mt-3 leading-relaxed">
                {lang === 'ar'
                  ? 'باقات مرنة للبائعين حول العالم مع لوحة تحكم متكاملة ودعم التحويل البنكي وPayPal.'
                  : lang === 'fr'
                    ? 'Forfaits flexibles pour vendeurs avec gestion complète, virement bancaire et PayPal.'
                    : 'Flexible seller plans with complete store management, bank transfers, and PayPal.'}
              </p>

              <ul className="mt-5 space-y-2.5 text-xs text-neutral-300">
                <li className="border-b border-white/10 pb-2">
                  {lang === 'ar' ? '• واجهة متجر احترافية ورابط مخصص /store/your-brand' : '• Custom store URL /store/your-brand'}
                </li>
                <li className="border-b border-white/10 pb-2">
                  {lang === 'ar' ? '• إدارة المخزون والطلبات والقصص والفيديوهات' : '• Inventory, orders, stories & video reels'}
                </li>
                <li className="pb-1">
                  {lang === 'ar' ? '• شحن عالمي وعملات متعددة' : '• Multi-currency & global delivery'}
                </li>
              </ul>
            </div>

            <div className="mt-6 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => navigate('plans')}
                className="px-5 py-2.5 rounded-xl bg-[#FF5A1F] text-white text-sm font-semibold hover:bg-[#e54b14] transition-colors cursor-pointer"
              >
                {t.nav.plans}
              </button>
              <button
                type="button"
                onClick={() => navigate('marketplace')}
                className="px-5 py-2.5 rounded-xl bg-white/10 text-white text-sm font-semibold hover:bg-white/20 transition-colors cursor-pointer"
              >
                {t.nav.marketplace}
              </button>
            </div>
          </div>
        </div>
      </section>

      <ShareModal payload={sharePayload} onClose={() => setSharePayload(null)} />
      <StoryViewerModal
        groups={storyGroups}
        initialGroupIndex={activeStoryGroupIdx}
        onClose={() => setActiveStoryGroupIdx(null)}
        onStoryViewed={(storyId, viewsCount) => {
          setStoryGroups((prev) =>
            prev.map((grp) => {
              const stories = grp.stories.map((s) =>
                s.id === storyId ? { ...s, viewed: true, views_count: viewsCount } : s
              );
              return { ...grp, stories, hasUnviewed: stories.some((s) => !s.viewed) };
            })
          );
        }}
      />
    </div>
  );
}
