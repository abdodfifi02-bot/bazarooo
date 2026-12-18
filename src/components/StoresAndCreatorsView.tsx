import { useCallback, useEffect, useState } from 'react';
import {
  Camera,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Film,
  Flag,
  Globe,
  Headphones,
  MapPin,
  MessageCircle,
  Play,
  Search,
  Share2,
  ShoppingBag,
  Sparkles,
  Star,
  Store as StoreIcon,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import { getLocalizedText } from '../lib/i18n';
import {
  buildCanonicalStoreUrl,
  buildWhatsAppOrderUrl,
  formatMoney,
  getCountryFlagEmoji,
  isProductPubliclyAvailable,
  sanitizeSafeUrl,
} from '../shared/rules';
import type {
  Category,
  Country,
  OfficialStoreSettings,
  Product,
  ProductVideo,
  Store,
  StoreReview,
  Story,
} from '../shared/types';
import { ProductImage } from './ProductImage';
import { ReportModal, type ReportTarget } from './ReportModal';
import { ShareModal, type SharePayload } from './ShareModal';
import { ReviewsSection, StarRatingBadge } from './StarRating';
import { StoryViewerModal, type StoryGroup, type StorySlide } from './StoriesBarAndViewer';

interface StoreRow extends Store {
  country?: Country | null;
  products_count: number;
  videos_count: number;
  active_stories_count?: number;
  following: boolean;
}

interface StoreDetailResponse {
  store: StoreRow;
  category?: Category | null;
  redirect_to_slug?: string | null;
  products: Array<Product & { final_price_mad: number; is_favorited?: boolean }>;
  videos: Array<ProductVideo & { product?: Product | null }>;
  stories: Array<Story & { product?: (Product & { final_price_mad: number }) | null }>;
  reviews: StoreReview[];
  rating_breakdown?: Record<number, number>;
}

type StoreProfileTab = 'overview' | 'products' | 'videos' | 'stories' | 'reviews' | 'about';

export function StoresView() {
  const {
    user,
    lang,
    t,
    bootstrap,
    selectedStoreId,
    selectedCountry,
    setSelectedCountry,
    handleStoreCanonicalSlug,
    navigate,
    pushToast,
    dataVersion,
    bumpDataVersion,
  } = useApp();
  const [stores, setStores] = useState<StoreRow[]>([]);
  const [hasMoreStores, setHasMoreStores] = useState(false);
  const [loadingMoreStores, setLoadingMoreStores] = useState(false);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [countryFilter, setCountryFilter] = useState(selectedCountry || 'all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [currencyFilter, setCurrencyFilter] = useState('all');
  const [bestSellers, setBestSellers] = useState<
    Array<
      Product & {
        final_price_mad: number;
        confirmed_units_sold: number;
        store: Store | null;
      }
    >
  >([]);

  useEffect(() => {
    setCountryFilter(selectedCountry || 'all');
  }, [selectedCountry]);

  const [storeDetail, setStoreDetail] = useState<StoreDetailResponse | null>(null);
  const [officialPolicy, setOfficialPolicy] = useState<OfficialStoreSettings | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [profileTab, setProfileTab] = useState<StoreProfileTab>('overview');
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Story viewer for store profile
  const [storyViewerOpen, setStoryViewerOpen] = useState(false);

  // Report modal
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);

  // Share modal
  const [sharePayload, setSharePayload] = useState<SharePayload | null>(null);

  // Official Store Support Inquiry modal
  const [supportModalOpen, setSupportModalOpen] = useState(false);
  const [inqName, setInqName] = useState(user?.full_name || '');
  const [inqEmail, setInqEmail] = useState(user?.email || '');
  const [inqPhone, setInqPhone] = useState(user?.phone || '');
  const [inqSubject, setInqSubject] = useState('');
  const [inqMessage, setInqMessage] = useState('');
  const [sendingInq, setSendingInq] = useState(false);

  useEffect(() => {
    if (user) {
      setInqName((prev) => prev || user.full_name || '');
      setInqEmail((prev) => prev || user.email || '');
      setInqPhone((prev) => prev || user.phone || '');
    }
  }, [user]);

  const PAGE_SIZE = 12;
  const countries = (bootstrap?.countries || []).filter((c) => c.marketplace_enabled);
  const currencies = bootstrap?.currencies || [];
  const marketCategories = (bootstrap?.categories || []).filter(
    (cat) => cat.is_active !== false && (!cat.section || cat.section === 'market')
  );

  const getCountryLabel = (code: string) => {
    const match = (bootstrap?.countries || []).find(
      (c) => c.code.toUpperCase() === (code || '').toUpperCase()
    );
    if (!match) return code;
    return getLocalizedText(lang, match.name_ar, match.name_fr, match.name_en);
  };

  const buildStoreQuery = (offsetVal: number) => {
    const params = new URLSearchParams();
    if (searchQuery.trim()) params.set('q', searchQuery.trim());
    if (countryFilter !== 'all') params.set('country', countryFilter);
    if (categoryFilter !== 'all') params.set('category', categoryFilter);
    if (currencyFilter !== 'all') params.set('currency', currencyFilter);
    params.set('limit', String(PAGE_SIZE));
    params.set('offset', String(offsetVal));
    return params.toString();
  };

  useEffect(() => {
    setLoading(true);
    apiFetch<{ stores: StoreRow[]; hasMore?: boolean }>(`/api/stores?${buildStoreQuery(0)}`)
      .then((res) => {
        setStores(res.stores);
        setHasMoreStores(Boolean(res.hasMore));
      })
      .finally(() => setLoading(false));
  }, [searchQuery, countryFilter, categoryFilter, currencyFilter, dataVersion, user?.id]);

  useEffect(() => {
    const cq = countryFilter && countryFilter !== 'all' ? `&country=${encodeURIComponent(countryFilter)}` : '';
    apiFetch<{ products: any[] }>(`/api/products/best-sellers?limit=4${cq}`)
      .then((res) => setBestSellers((res.products || []).slice(0, 4)))
      .catch(() => setBestSellers([]));
  }, [countryFilter, dataVersion]);

  const loadMoreStores = async () => {
    if (loadingMoreStores || !hasMoreStores) return;
    setLoadingMoreStores(true);
    try {
      const res = await apiFetch<{ stores: StoreRow[]; hasMore?: boolean }>(
        `/api/stores?${buildStoreQuery(stores.length)}`
      );
      setStores((prev) => [...prev, ...res.stores]);
      setHasMoreStores(Boolean(res.hasMore));
    } finally {
      setLoadingMoreStores(false);
    }
  };

  const loadStoreProfile = useCallback(
    async (slugOrId: string) => {
      setDetailLoading(true);
      try {
        const res = await apiFetch<StoreDetailResponse>(
          `/api/stores/${encodeURIComponent(slugOrId)}`
        );
        setStoreDetail(res);
        if (res.store?.is_official) {
          apiFetch<{ settings: OfficialStoreSettings }>('/api/official-store')
            .then((off) => setOfficialPolicy(off.settings || null))
            .catch(() => setOfficialPolicy(null));
        } else {
          setOfficialPolicy(null);
        }
        if (res.redirect_to_slug) {
          handleStoreCanonicalSlug(res.redirect_to_slug);
        } else if (res.store?.slug && res.store.slug !== slugOrId) {
          handleStoreCanonicalSlug(res.store.slug);
        }
      } catch (err: any) {
        if (err?.message && !String(err.message).toLowerCase().includes('not found')) {
          pushToast(err.message, 'error');
        }
        setStoreDetail(null);
        setOfficialPolicy(null);
      } finally {
        setDetailLoading(false);
      }
    },
    [pushToast, handleStoreCanonicalSlug]
  );

  useEffect(() => {
    if (selectedStoreId) {
      setProfileTab('overview');
    }
  }, [selectedStoreId]);

  useEffect(() => {
    if (selectedStoreId) {
      loadStoreProfile(selectedStoreId);
    } else {
      setStoreDetail(null);
    }
  }, [selectedStoreId, dataVersion, loadStoreProfile]);

  const toggleFollow = async (storeId: string) => {
    if (!user) {
      navigate('auth');
      return;
    }
    const res = await apiFetch<{ following: boolean; followers_count: number }>(
      `/api/stores/${storeId}/follow`,
      { method: 'POST' }
    );
    setStores((prev) =>
      prev.map((s) =>
        s.id === storeId ? { ...s, following: res.following, followers_count: res.followers_count } : s
      )
    );
    setStoreDetail((prev) =>
      prev && prev.store.id === storeId
        ? { ...prev, store: { ...prev.store, following: res.following, followers_count: res.followers_count } }
        : prev
    );
    pushToast(res.following ? t.common.following : t.common.follow, 'success');
  };

  const handleSubmitStoreReview = async (payload: { rating: number; comment: string }) => {
    if (!user) {
      navigate('auth');
      return;
    }
    if (!storeDetail) return;
    try {
      const res = await apiFetch<{
        review: StoreReview;
        rating_avg: number;
        rating_count: number;
        rating_breakdown: Record<number, number>;
      }>(`/api/stores/${storeDetail.store.id}/reviews`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setStoreDetail((prev) => {
        if (!prev) return null;
        const filtered = prev.reviews.filter(
          (r) => r.id !== res.review.id && r.user_id !== res.review.user_id
        );
        return {
          ...prev,
          store: {
            ...prev.store,
            rating_avg: res.rating_avg,
            rating_count: res.rating_count,
          },
          rating_breakdown: res.rating_breakdown,
          reviews: [res.review, ...filtered],
        };
      });
      setStores((prev) =>
        prev.map((s) =>
          s.id === storeDetail.store.id
            ? { ...s, rating_avg: res.rating_avg, rating_count: res.rating_count }
            : s
        )
      );
      bumpDataVersion();
      pushToast(t.ratings.reviewSaved, 'success');
    } catch (err: any) {
      pushToast(err.message, 'error');
      throw err;
    }
  };

  const activeStore = storeDetail?.store || null;
  const activeCountryObj = activeStore
    ? (bootstrap?.countries || []).find((c) => c.code === activeStore.country_code)
    : null;
  const canonicalUrl = activeStore
    ? buildCanonicalStoreUrl(
        typeof window !== 'undefined' ? window.location.origin : '',
        activeStore.slug || activeStore.id
      )
    : '';

  const copyCanonicalStoreLink = async () => {
    if (!canonicalUrl) return;
    try {
      await navigator.clipboard.writeText(canonicalUrl);
      setCopiedUrl(true);
      pushToast(t.share.copiedToast, 'success');
      setTimeout(() => setCopiedUrl(false), 2500);
    } catch {
      pushToast(canonicalUrl, 'info');
    }
  };

  const storeStoryGroup: StoryGroup[] =
    activeStore && storeDetail?.stories && storeDetail.stories.length > 0
      ? [
          {
            store: {
              id: activeStore.id,
              name: activeStore.name,
              slug: activeStore.slug,
              username: activeStore.username,
              logo_url: activeStore.logo_url,
              is_verified: activeStore.is_verified,
              country_code: activeStore.country_code,
              currency_code: activeStore.currency_code,
            },
            stories: storeDetail.stories.map(
              (s): StorySlide => ({
                ...s,
                product: s.product ?? null,
                viewed: false,
              })
            ),
            hasUnviewed: true,
            latestAt: storeDetail.stories[0]?.created_at || activeStore.created_at,
          },
        ]
      : [];

  return (
    <div className="max-w-7xl mx-auto px-4 md:px-6 py-8 pb-24 lg:pb-16">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="text-3xl font-extrabold text-[#111111]">{t.nav.stores}</h1>
          <p className="text-sm text-neutral-500 mt-1">{t.stores.subtitle}</p>
        </div>
      </div>

      {/* SOCIAL STORE PROFILE VIEW (/store/<slug>) */}
      {selectedStoreId && (
        <section className="mb-10 bg-white rounded-3xl border border-neutral-200 overflow-hidden shadow-xs">
          {detailLoading ? (
            <div className="p-10 space-y-4">
              <div className="h-44 rounded-2xl bg-neutral-200 animate-pulse" />
              <div className="h-24 rounded-2xl bg-neutral-100 animate-pulse" />
            </div>
          ) : !storeDetail || !activeStore ? (
            <div className="p-12 text-center space-y-4">
              <StoreIcon className="w-12 h-12 text-neutral-300 mx-auto" />
              <h2 className="text-xl font-extrabold text-[#111111]">{t.stores.storeNotFound}</h2>
              <p className="text-sm text-neutral-500 max-w-md mx-auto">{t.stores.storeNotFoundDesc}</p>
              <button
                type="button"
                onClick={() => navigate('stores', { storeId: null })}
                className="px-5 py-2.5 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-bold cursor-pointer transition-colors"
              >
                {t.stores.backToStores}
              </button>
            </div>
          ) : (
            <>
              {/* Cover Banner with Focal Position Alignment */}
              <div className="relative h-48 sm:h-60 bg-[#111111] overflow-hidden">
                {activeStore.banner_url ? (
                  <ProductImage
                    src={activeStore.banner_url}
                    alt={activeStore.name}
                    style={{ objectPosition: activeStore.banner_position || 'center' }}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-tr from-[#111111] via-[#1f1f1f] to-[#FF5A1F]/45" />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
                <button
                  type="button"
                  onClick={() => navigate('stores', { storeId: null })}
                  className="absolute top-4 end-4 px-3.5 py-2 rounded-xl bg-black/70 hover:bg-black text-white text-xs font-semibold backdrop-blur-xs cursor-pointer"
                >
                  {lang === 'ar' ? 'كل المتاجر' : lang === 'fr' ? 'Toutes les boutiques' : 'All Stores'}
                </button>
              </div>

              {/* Profile Header Info */}
              <div className="px-5 md:px-7 pb-6">
                <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 pt-3 relative z-10">
                  <div className="flex items-end gap-4">
                    <button
                      type="button"
                      onClick={() => storeStoryGroup.length > 0 && setStoryViewerOpen(true)}
                      aria-label={activeStore.name}
                      className={`-mt-14 sm:-mt-16 w-24 h-24 rounded-full overflow-hidden shrink-0 shadow-lg bg-white p-0.5 ${
                        storeStoryGroup.length > 0
                          ? 'ring-3 ring-[#FF5A1F] cursor-pointer'
                          : 'ring-4 ring-white'
                      }`}
                    >
                      <ProductImage
                        src={activeStore.logo_url}
                        alt={activeStore.name}
                        className="w-full h-full object-cover rounded-full"
                      />
                    </button>
                    <div className="pt-2 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-2xl font-extrabold text-[#111111]">{activeStore.name}</h2>
                        {activeStore.is_official && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[#111111] text-white text-xs font-bold">
                            <span>{lang === 'ar' ? 'المتجر الرسمي' : 'Official Store'}</span>
                          </span>
                        )}
                        {activeStore.is_verified && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-orange-50 text-[#FF5A1F] text-xs font-bold border border-orange-200">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{t.stores.verified}</span>
                          </span>
                        )}
                        {storeDetail.category && (
                          <span className="px-2 py-0.5 rounded-md bg-neutral-100 text-neutral-700 text-xs font-semibold">
                            {getLocalizedText(
                              lang,
                              storeDetail.category.name_ar,
                              storeDetail.category.name_fr,
                              storeDetail.category.name_en
                            )}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 mt-1">
                        <p dir="ltr" className="text-xs font-code text-neutral-500 text-start">
                          @{activeStore.username || activeStore.slug}
                        </p>
                        <button
                          type="button"
                          onClick={() => setProfileTab('reviews')}
                          className="inline-flex items-center hover:opacity-80 cursor-pointer"
                          title={t.ratings.storeReviews}
                        >
                          <StarRatingBadge
                            average={activeStore.rating_avg || 0}
                            count={activeStore.rating_count || 0}
                            size="sm"
                          />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Primary Store CTAs: Follow, Share, Copy Link, WhatsApp, Report */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => toggleFollow(activeStore.id)}
                      className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors min-h-[40px] ${
                        activeStore.following
                          ? 'bg-neutral-200 text-[#111111]'
                          : 'bg-[#111111] hover:bg-[#FF5A1F] text-white'
                      }`}
                    >
                      {activeStore.following ? <UserCheck className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
                      <span>{activeStore.following ? t.common.following : t.common.follow}</span>
                    </button>

                    {activeStore.whatsapp_phone && (
                      <a
                        href={buildWhatsAppOrderUrl(
                          activeStore.whatsapp_phone,
                          activeStore.name,
                          0,
                          activeStore.name,
                          null,
                          activeStore.currency_code,
                          activeCountryObj?.phone_prefix || '212'
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 min-h-[40px]"
                      >
                        <MessageCircle className="w-4 h-4" />
                        <span>{t.common.whatsappSeller}</span>
                      </a>
                    )}

                    <button
                      type="button"
                      onClick={copyCanonicalStoreLink}
                      className="px-3.5 py-2.5 rounded-xl bg-white border border-neutral-200 hover:border-[#FF5A1F] text-[#111111] text-xs font-bold flex items-center gap-1.5 cursor-pointer min-h-[40px]"
                    >
                      {copiedUrl ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4 text-neutral-600" />}
                      <span>{copiedUrl ? t.common.copied : t.common.copyStoreLink}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setSharePayload({
                          targetType: 'store',
                          targetId: activeStore.id,
                          title: activeStore.name,
                          subtitle: `${activeStore.city}, ${getCountryLabel(activeStore.country_code)} — ${activeStore.description}`,
                          path: `/store/${activeStore.slug || activeStore.id}`,
                          countryCode: activeStore.country_code,
                        })
                      }
                      aria-label={`${t.common.share} ${activeStore.name}`}
                      className="px-3.5 py-2.5 rounded-xl bg-white border border-neutral-200 hover:border-[#FF5A1F] text-[#111111] text-xs font-bold flex items-center gap-1.5 cursor-pointer min-h-[40px]"
                    >
                      <Share2 className="w-4 h-4 text-[#FF5A1F]" />
                      <span>{t.common.share}</span>
                    </button>

                    {activeStore.is_official && (
                      <button
                        type="button"
                        data-testid="contact-official-support-btn"
                        onClick={() => setSupportModalOpen(true)}
                        className="px-4 py-2.5 rounded-xl bg-[#FF5A1F] hover:bg-[#e54b14] text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer min-h-[40px] shadow-sm"
                      >
                        <Headphones className="w-4 h-4" />
                        <span>{t.officialTeam.contactSupport}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        setReportTarget({
                          targetType: 'store',
                          targetId: activeStore.id,
                          label: activeStore.name,
                        })
                      }
                      aria-label={t.common.report}
                      className="px-3 py-2.5 rounded-xl bg-white border border-neutral-200 hover:border-red-300 text-neutral-600 hover:text-red-600 text-xs font-semibold flex items-center gap-1 cursor-pointer min-h-[40px]"
                    >
                      <Flag className="w-3.5 h-3.5" />
                      <span>{t.common.report}</span>
                    </button>
                  </div>
                </div>

                {/* Description, Global Location & Metrics */}
                <div className="mt-5 grid grid-cols-1 lg:grid-cols-12 gap-5 pb-5 border-b border-neutral-100">
                  <div className="lg:col-span-8 space-y-3">
                    <p className="text-sm text-neutral-700 leading-relaxed">{activeStore.description}</p>
                    <div className="flex flex-wrap items-center gap-4 text-xs text-neutral-500">
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-[#FF5A1F]" />
                        <span>
                          {[activeStore.city, activeStore.region, getCountryLabel(activeStore.country_code)]
                            .filter(Boolean)
                            .join(', ')}
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1.5 font-mono-num">
                        <Globe className="w-3.5 h-3.5 text-neutral-400" />
                        <span>{activeStore.currency_code}</span>
                      </span>
                    </div>

                    {(() => {
                      const igUrl = sanitizeSafeUrl(activeStore.social_links?.instagram, { allowRelative: false, bareDomainPrefix: 'https://instagram.com/' });
                      const ttUrl = sanitizeSafeUrl(activeStore.social_links?.tiktok, { allowRelative: false, bareDomainPrefix: 'https://tiktok.com/@' });
                      const fbUrl = sanitizeSafeUrl(activeStore.social_links?.facebook, { allowRelative: false, bareDomainPrefix: 'https://facebook.com/' });
                      const webUrl = sanitizeSafeUrl(activeStore.social_links?.website, { allowRelative: false });
                      if (!igUrl && !ttUrl && !fbUrl && !webUrl) return null;
                      return (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {igUrl && (
                            <a
                              href={igUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2.5 py-1 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-xs font-semibold text-neutral-700 inline-flex items-center gap-1"
                            >
                              <span>Instagram</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                          {ttUrl && (
                            <a
                              href={ttUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2.5 py-1 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-xs font-semibold text-neutral-700 inline-flex items-center gap-1"
                            >
                              <span>TikTok</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                          {fbUrl && (
                            <a
                              href={fbUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2.5 py-1 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-xs font-semibold text-neutral-700 inline-flex items-center gap-1"
                            >
                              <span>Facebook</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                          {webUrl && (
                            <a
                              href={webUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2.5 py-1 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-xs font-semibold text-neutral-700 inline-flex items-center gap-1"
                            >
                              <span>Website</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      );
                    })()}
                  </div>

                  <div className="lg:col-span-4 grid grid-cols-3 gap-2">
                    <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-100 text-center">
                      <p className="text-lg font-extrabold text-[#111111] font-mono-num">
                        {activeStore.followers_count.toLocaleString()}
                      </p>
                      <p className="text-[11px] text-neutral-500">{t.stores.followers}</p>
                    </div>
                    <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-100 text-center">
                      <p className="text-lg font-extrabold text-[#111111] font-mono-num">
                        {activeStore.visits_count.toLocaleString()}
                      </p>
                      <p className="text-[11px] text-neutral-500">{t.stores.visits}</p>
                    </div>
                    <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-100 text-center">
                      <p className="text-lg font-extrabold text-[#FF5A1F] font-mono-num flex items-center justify-center gap-1">
                        <Star className="w-4 h-4 fill-[#FF5A1F]" />
                        <span>{activeStore.rating_avg > 0 ? activeStore.rating_avg.toFixed(1) : '—'}</span>
                      </p>
                      <p className="text-[11px] text-neutral-500 font-mono-num">
                        ({activeStore.rating_count})
                      </p>
                    </div>
                  </div>
                </div>

                {/* 6 Required Store Sub-Tabs */}
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-4">
                  {[
                    { id: 'overview' as const, label: t.stores.overviewTab },
                    { id: 'products' as const, label: `${t.stores.productsTab} (${storeDetail.products.length})` },
                    { id: 'videos' as const, label: `${t.stores.videosTab} (${storeDetail.videos.length})` },
                    { id: 'stories' as const, label: `${t.stores.storiesTab} (${storeDetail.stories?.length || 0})` },
                    { id: 'reviews' as const, label: `${t.stores.reviewsTab} (${storeDetail.reviews.length})` },
                    { id: 'about' as const, label: t.stores.aboutTab },
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setProfileTab(item.id)}
                      className={`px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer transition-colors min-h-[38px] ${
                        profileTab === item.id
                          ? 'bg-[#111111] text-white'
                          : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                {/* Tab 1: الرئيسية (Store Overview) */}
                {profileTab === 'overview' && (
                  <div className="space-y-8">
                    {storeDetail.stories && storeDetail.stories.length > 0 && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <h3 className="text-sm font-extrabold text-[#111111] flex items-center gap-1.5">
                            <Sparkles className="w-4 h-4 text-[#FF5A1F]" />
                            <span>{t.stories.barTitle}</span>
                          </h3>
                          <button
                            type="button"
                            onClick={() => setProfileTab('stories')}
                            className="text-xs font-bold text-[#FF5A1F] hover:underline cursor-pointer"
                          >
                            {t.stores.storiesTab} ({storeDetail.stories.length})
                          </button>
                        </div>
                        <div className="flex items-center gap-3 overflow-x-auto no-scrollbar pb-1">
                          {storeDetail.stories.map((st) => (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => setStoryViewerOpen(true)}
                              className="w-28 aspect-[9/14] rounded-2xl overflow-hidden bg-black relative shrink-0 border-2 border-[#FF5A1F] cursor-pointer group"
                            >
                              {st.media_type === 'video' ? (
                                <video
                                  src={st.media_url}
                                  muted
                                  playsInline
                                  preload="metadata"
                                  className="w-full h-full object-cover opacity-90"
                                />
                              ) : (
                                <ProductImage
                                  src={st.media_url}
                                  alt={st.caption || activeStore.name}
                                  className="w-full h-full object-cover opacity-90 group-hover:scale-105 transition-transform"
                                />
                              )}
                              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                              <span className="absolute bottom-2 start-2 end-2 text-[10px] font-bold text-white line-clamp-2 text-start">
                                {st.caption || t.stories.activeNow}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-extrabold text-[#111111]">{t.stores.productsTab}</h3>
                        <button
                          type="button"
                          onClick={() => setProfileTab('products')}
                          className="text-xs font-bold text-[#FF5A1F] hover:underline cursor-pointer"
                        >
                          {lang === 'ar' ? 'عرض كل المنتجات' : 'All Products'}
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        {storeDetail.products.slice(0, 3).map((p) => {
                          const prodTitle = getLocalizedText(lang, p.title_ar, p.title_fr, p.title_en);
                          const prodCurrency = p.currency_code || activeStore.currency_code || 'MAD';
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => navigate('product', { productId: p.id })}
                              className="rounded-2xl border border-neutral-200 overflow-hidden bg-white text-start cursor-pointer group"
                            >
                              <div className="aspect-[4/3] bg-neutral-100 overflow-hidden">
                                <ProductImage
                                  src={p.images[0]}
                                  alt={prodTitle}
                                  loading="lazy"
                                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                />
                              </div>
                              <div className="p-4">
                                <p className="text-sm font-bold text-[#111111] line-clamp-1">{prodTitle}</p>
                                <p className="text-base font-extrabold text-[#FF5A1F] font-mono-num mt-1">
                                  {formatMoney(p.final_price_mad, prodCurrency, currencies, lang)}
                                </p>
                              </div>
                            </button>
                          );
                        })}
                        {storeDetail.products.length === 0 && (
                          <p className="text-sm text-neutral-500 col-span-full py-4">{t.common.noResults}</p>
                        )}
                      </div>
                    </div>

                    {storeDetail.videos.length > 0 && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <h3 className="text-sm font-extrabold text-[#111111]">{t.stores.videosTab}</h3>
                          <button
                            type="button"
                            onClick={() => setProfileTab('videos')}
                            className="text-xs font-bold text-[#FF5A1F] hover:underline cursor-pointer"
                          >
                            {lang === 'ar' ? 'عرض كل الفيديوهات' : 'All Videos'}
                          </button>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                          {storeDetail.videos.slice(0, 4).map((v) => {
                            const vTitle = getLocalizedText(lang, v.title_ar, v.title_fr, v.title_en);
                            return (
                              <button
                                key={v.id}
                                type="button"
                                onClick={() => navigate('feed', { videoId: v.id })}
                                className="relative aspect-[9/14] rounded-2xl overflow-hidden bg-black text-start group cursor-pointer"
                              >
                                <ProductImage
                                  src={v.poster_url}
                                  alt={vTitle}
                                  className="w-full h-full object-cover opacity-90 group-hover:scale-105 transition-transform duration-300"
                                />
                                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/20" />
                                <div className="absolute top-3 end-3 w-8 h-8 rounded-full bg-white/20 backdrop-blur-xs text-white flex items-center justify-center">
                                  <Play className="w-4 h-4 fill-white" />
                                </div>
                                <div className="absolute bottom-3 start-3 end-3 text-white">
                                  <p className="text-xs font-bold line-clamp-2">{vTitle}</p>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Tab 2: المنتجات (Products Grid) */}
                {profileTab === 'products' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {storeDetail.products.map((p) => {
                      const prodTitle = getLocalizedText(lang, p.title_ar, p.title_fr, p.title_en);
                      const prodCurrency = p.currency_code || activeStore.currency_code || 'MAD';
                      return (
                        <div
                          key={p.id}
                          className="rounded-2xl border border-neutral-200 overflow-hidden bg-white flex flex-col justify-between"
                        >
                          <button
                            type="button"
                            onClick={() => navigate('product', { productId: p.id })}
                            className="text-start cursor-pointer group"
                          >
                            <div className="aspect-[4/3] bg-neutral-100 overflow-hidden relative">
                              <ProductImage
                                src={p.images[0]}
                                alt={prodTitle}
                                loading="lazy"
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                              />
                              {p.discount_percent > 0 && (
                                <span className="absolute top-2.5 start-2.5 px-2 py-0.5 rounded bg-[#FF5A1F] text-white text-xs font-bold font-mono-num">
                                  -{p.discount_percent}%
                                </span>
                              )}
                            </div>
                            <div className="p-4 space-y-1.5">
                              <p className="text-sm font-bold text-[#111111] line-clamp-1">{prodTitle}</p>
                              {(p.rating_count || 0) > 0 && (
                                <StarRatingBadge average={p.rating_avg} count={p.rating_count} />
                              )}
                              <p className="text-base font-extrabold text-[#FF5A1F] font-mono-num">
                                {formatMoney(p.final_price_mad, prodCurrency, currencies, lang)}
                              </p>
                            </div>
                          </button>
                          <div className="px-4 pb-3 flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => navigate('product', { productId: p.id })}
                              className="text-xs font-semibold text-[#111111] hover:text-[#FF5A1F] cursor-pointer"
                            >
                              {t.common.viewProduct}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setSharePayload({
                                  targetType: 'product',
                                  targetId: p.id,
                                  title: prodTitle,
                                  subtitle: formatMoney(p.final_price_mad, prodCurrency, currencies, lang),
                                  path: `/product/${p.id}`,
                                  countryCode: activeStore.country_code,
                                })
                              }
                              aria-label={`${t.common.share} ${prodTitle}`}
                              className="p-1.5 rounded-lg hover:bg-neutral-100 text-neutral-600 cursor-pointer"
                            >
                              <Share2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                    {storeDetail.products.length === 0 && (
                      <p className="text-sm text-neutral-500 col-span-full py-6">{t.common.noResults}</p>
                    )}
                  </div>
                )}

                {/* Tab 3: الفيديوهات (Videos Grid) */}
                {profileTab === 'videos' && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                    {storeDetail.videos.map((v) => {
                      const vTitle = getLocalizedText(lang, v.title_ar, v.title_fr, v.title_en);
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => navigate('feed', { videoId: v.id })}
                          className="relative aspect-[9/14] rounded-2xl overflow-hidden bg-black text-start group cursor-pointer"
                        >
                          <ProductImage
                            src={v.poster_url}
                            alt={vTitle}
                            className="w-full h-full object-cover opacity-90 group-hover:scale-105 transition-transform duration-300"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/20" />
                          <div className="absolute top-3 end-3 w-8 h-8 rounded-full bg-white/20 backdrop-blur-xs text-white flex items-center justify-center">
                            <Play className="w-4 h-4 fill-white" />
                          </div>
                          <div className="absolute bottom-3 start-3 end-3 text-white">
                            <p className="text-xs font-bold line-clamp-2">{vTitle}</p>
                            <p className="text-[11px] text-neutral-300 font-mono-num mt-1">
                              {v.views_count.toLocaleString()} views
                            </p>
                          </div>
                        </button>
                      );
                    })}
                    {storeDetail.videos.length === 0 && (
                      <p className="text-sm text-neutral-500 col-span-full py-6">{t.common.noResults}</p>
                    )}
                  </div>
                )}

                {/* Tab 4: القصص (Stories Grid) */}
                {profileTab === 'stories' && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                    {(storeDetail.stories || []).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setStoryViewerOpen(true)}
                        className="relative aspect-[9/15] rounded-2xl overflow-hidden bg-black border-2 border-[#FF5A1F] text-start group cursor-pointer"
                      >
                        {st.media_type === 'video' ? (
                          <video
                            src={st.media_url}
                            muted
                            playsInline
                            preload="metadata"
                            className="w-full h-full object-cover opacity-90"
                          />
                        ) : (
                          <ProductImage
                            src={st.media_url}
                            alt={st.caption || activeStore.name}
                            className="w-full h-full object-cover opacity-90 group-hover:scale-105 transition-transform"
                          />
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/20" />
                        <span className="absolute top-2.5 start-2.5 px-2 py-0.5 rounded bg-[#FF5A1F] text-white text-[10px] font-bold">
                          {t.stories.activeNow}
                        </span>
                        <div className="absolute bottom-3 start-3 end-3 text-white space-y-1">
                          <p className="text-xs font-bold line-clamp-2">{st.caption || activeStore.name}</p>
                          <p className="text-[11px] text-neutral-300 font-mono-num">
                            {st.views_count} {t.stories.viewsCount}
                          </p>
                        </div>
                      </button>
                    ))}
                    {(!storeDetail.stories || storeDetail.stories.length === 0) && (
                      <div className="col-span-full p-8 rounded-2xl bg-neutral-50 border border-neutral-200 text-center text-sm text-neutral-500">
                        {t.stories.noStories}
                      </div>
                    )}
                  </div>
                )}

                {/* Tab 5: التقييمات (Reviews) */}
                {profileTab === 'reviews' && (
                  <ReviewsSection
                    title={t.ratings.storeReviews}
                    writeTitle={t.stores.writeReview}
                    placeholder={t.stores.reviewPlaceholder}
                    reviews={storeDetail.reviews}
                    average={activeStore.rating_avg || 0}
                    count={activeStore.rating_count || 0}
                    breakdown={storeDetail.rating_breakdown}
                    testId="store-reviews-section"
                    onSubmitReview={handleSubmitStoreReview}
                  />
                )}

                {/* Tab 6: حول المتجر (About & Canonical URL) */}
                {profileTab === 'about' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6 bg-neutral-50 rounded-2xl p-6 border border-neutral-100">
                    <div className="space-y-4">
                      <div>
                        <h3 className="text-sm font-bold text-[#111111] mb-1.5">{t.stores.aboutTab}</h3>
                        <p className="text-sm text-neutral-700 leading-relaxed">{activeStore.description}</p>
                      </div>
                      {activeStore.is_official && officialPolicy && (
                        <div className="p-4 rounded-xl bg-white border border-orange-200 space-y-2 text-xs">
                          <p className="font-extrabold text-[#FF5A1F]">
                            {lang === 'ar' ? 'سياسات متجر BAZAROOO الرسمي' : 'BAZAROOO Official Store Policies'} · SLA {officialPolicy.dispatch_sla_hours}h
                          </p>
                          <p className="text-neutral-700">
                            <strong>{lang === 'ar' ? 'الشحن: ' : 'Shipping: '}</strong>
                            {lang === 'ar' ? officialPolicy.shipping_policy_ar : officialPolicy.shipping_policy_en}
                          </p>
                          <p className="text-neutral-700">
                            <strong>{lang === 'ar' ? 'الاسترجاع: ' : 'Returns: '}</strong>
                            {lang === 'ar' ? officialPolicy.return_policy_ar : officialPolicy.return_policy_en}
                          </p>
                        </div>
                      )}
                      <div className="p-3.5 rounded-xl bg-white border border-neutral-200 space-y-2">
                        <p className="text-xs font-bold text-neutral-600">{t.common.copyStoreLink}</p>
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            readOnly
                            dir="ltr"
                            value={canonicalUrl}
                            className="flex-1 px-2.5 py-1.5 rounded-lg bg-neutral-50 border border-neutral-200 text-xs font-code text-neutral-700"
                          />
                          <button
                            type="button"
                            onClick={copyCanonicalStoreLink}
                            className="px-3 py-1.5 rounded-lg bg-[#111111] text-white text-xs font-bold cursor-pointer shrink-0"
                          >
                            {copiedUrl ? t.common.copied : t.common.copy}
                          </button>
                        </div>
                      </div>
                    </div>

                    <dl className="space-y-2.5 text-sm">
                      {storeDetail.category && (
                        <div className="flex justify-between gap-3">
                          <dt className="text-neutral-500">{lang === 'ar' ? 'التصنيف' : 'Category'}</dt>
                          <dd className="font-semibold text-[#111111]">
                            {getLocalizedText(
                              lang,
                              storeDetail.category.name_ar,
                              storeDetail.category.name_fr,
                              storeDetail.category.name_en
                            )}
                          </dd>
                        </div>
                      )}
                      <div className="flex justify-between gap-3">
                        <dt className="text-neutral-500">{t.common.country}</dt>
                        <dd className="font-semibold text-[#111111]">{getCountryLabel(activeStore.country_code)}</dd>
                      </div>
                      {activeStore.region && (
                        <div className="flex justify-between gap-3">
                          <dt className="text-neutral-500">{t.common.region}</dt>
                          <dd className="font-semibold text-[#111111]">{activeStore.region}</dd>
                        </div>
                      )}
                      <div className="flex justify-between gap-3">
                        <dt className="text-neutral-500">{t.product.city}</dt>
                        <dd className="font-semibold text-[#111111]">{activeStore.city || '—'}</dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="text-neutral-500">{t.common.currency}</dt>
                        <dd className="font-mono-num font-bold text-[#111111]">{activeStore.currency_code}</dd>
                      </div>
                      {activeStore.contact_email && (
                        <div className="flex justify-between gap-3">
                          <dt className="text-neutral-500">Email</dt>
                          <dd dir="ltr" className="font-code text-[#111111]">{activeStore.contact_email}</dd>
                        </div>
                      )}
                    </dl>
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      )}

      {/* Best Selling Products Showcase (directory browsing) */}
      {!selectedStoreId && bestSellers.length > 0 && (
        <section className="mb-8" data-testid="stores-best-sellers">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-lg font-extrabold text-[#111111]">{t.bestSellers.title}</h2>
              <p className="text-xs text-neutral-500">{t.bestSellers.subtitle}</p>
            </div>
            <button
              type="button"
              onClick={() => navigate('marketplace')}
              className="text-xs font-bold text-[#FF5A1F] hover:underline cursor-pointer"
            >
              {t.browseMarket}
            </button>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            {bestSellers.map((item) => {
              const title = getLocalizedText(lang, item.title_ar, item.title_fr, item.title_en);
              const curCode = item.currency_code || item.store?.currency_code || 'MAD';
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate('product', { productId: item.id })}
                  className="bg-white rounded-2xl border border-neutral-200 hover:border-[#FF5A1F] overflow-hidden text-start cursor-pointer transition-colors flex flex-col justify-between"
                >
                  <div className="aspect-[4/3] bg-neutral-100 overflow-hidden">
                    <ProductImage src={item.images?.[0]} alt={title} className="w-full h-full object-cover" />
                  </div>
                  <div className="p-3 space-y-1">
                    <p className="text-[11px] text-neutral-500 truncate">
                      {item.store?.name || 'BAZAROOO'} ·{' '}
                      <span className="font-mono-num font-bold text-[#FF5A1F]">
                        {item.confirmed_units_sold} {t.bestSellers.unitsSold}
                      </span>
                    </p>
                    <p className="text-xs font-bold text-[#111111] line-clamp-1">{title}</p>
                    <p className="text-sm font-extrabold text-[#111111] font-mono-num">
                      {formatMoney(item.final_price_mad, curCode, currencies, lang)}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Global Search & Country / Category / Currency Filters */}
      <div className="bg-white rounded-2xl border border-neutral-200 p-4 mb-6 grid grid-cols-1 md:grid-cols-12 gap-3">
        <div className="md:col-span-5 relative">
          <Search className="w-4 h-4 text-neutral-400 absolute top-1/2 -translate-y-1/2 start-3.5" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              lang === 'ar'
                ? 'ابحث باسم المتجر...'
                : lang === 'fr'
                  ? 'Rechercher par nom de boutique...'
                  : 'Search by store name...'
            }
            aria-label={
              lang === 'ar'
                ? 'ابحث باسم المتجر'
                : lang === 'fr'
                  ? 'Rechercher par nom de boutique'
                  : 'Search by store name'
            }
            data-testid="stores-search-input"
            className="w-full ps-10 pe-3.5 py-2.5 text-sm border border-neutral-200 rounded-xl"
          />
        </div>
        <div className="md:col-span-3">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label={t.common.allCategories}
            data-testid="stores-category-filter"
            className="w-full px-3.5 py-2.5 text-sm border border-neutral-200 rounded-xl bg-white"
          >
            <option value="all">{t.common.allCategories}</option>
            {marketCategories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {getLocalizedText(lang, cat.name_ar, cat.name_fr, cat.name_en)}
              </option>
            ))}
          </select>
        </div>
        <div className="md:col-span-2">
          <select
            value={countryFilter}
            onChange={(e) => {
              setCountryFilter(e.target.value);
              setSelectedCountry(e.target.value);
            }}
            aria-label={t.common.country}
            className="w-full px-3 py-2.5 text-sm border border-neutral-200 rounded-xl bg-white"
          >
            <option value="all">{t.common.allCountries}</option>
            {countries.map((c) => (
              <option key={c.code} value={c.code}>
                {getCountryFlagEmoji(c.code)} {getLocalizedText(lang, c.name_ar, c.name_fr, c.name_en)}
              </option>
            ))}
          </select>
        </div>
        <div className="md:col-span-2">
          <select
            value={currencyFilter}
            onChange={(e) => setCurrencyFilter(e.target.value)}
            aria-label={t.common.currency}
            className="w-full px-3 py-2.5 text-sm border border-neutral-200 rounded-xl bg-white"
          >
            <option value="all">{t.common.allCurrencies}</option>
            {currencies.map((cur) => (
              <option key={cur.code} value={cur.code}>
                {cur.code}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Global Stores Directory */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-64 rounded-2xl bg-neutral-200 animate-pulse" />
          ))}
        </div>
      ) : stores.length === 0 ? (
        <div className="p-10 bg-white rounded-2xl border border-neutral-200 text-center text-sm text-neutral-500">
          {t.common.noResults}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {stores.map((store) => (
            <div
              key={store.id}
              data-testid={store.is_official ? 'official-store-card' : `store-card-${store.id}`}
              className={`bg-white rounded-2xl overflow-hidden flex flex-col justify-between transition-shadow hover:shadow-md ${
                store.is_official ? 'border-2 border-[#FF5A1F]' : 'border border-neutral-200'
              }`}
            >
              <div>
                {/* Store Cover Banner */}
                <button
                  type="button"
                  onClick={() => navigate('stores', { storeId: store.slug || store.id })}
                  className="relative h-28 w-full bg-[#111111] overflow-hidden block text-start cursor-pointer group"
                >
                  {store.banner_url ? (
                    <ProductImage
                      src={store.banner_url}
                      alt={store.name}
                      style={{ objectPosition: store.banner_position || 'center' }}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-tr from-[#111111] via-[#222222] to-[#FF5A1F]/45" />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
                  {store.is_official && (
                    <span className="absolute top-2.5 start-2.5 px-2.5 py-0.5 rounded-md bg-[#FF5A1F] text-white text-[10px] font-extrabold">
                      {t.stores.officialLabel}
                    </span>
                  )}
                  <span className="absolute top-2.5 end-2.5 px-2 py-0.5 rounded-md bg-black/65 text-white text-[10px] font-mono-num font-bold">
                    {getCountryFlagEmoji(store.country_code)} {store.currency_code}
                  </span>
                </button>

                {/* Overlapping Circular Store Logo + Follow Button */}
                <div className="px-5 pb-3">
                  <div className="flex items-end justify-between gap-2 -mt-7 relative z-10">
                    <button
                      type="button"
                      onClick={() => navigate('stores', { storeId: store.slug || store.id })}
                      className={`w-14 h-14 rounded-full overflow-hidden bg-white shadow-md p-0.5 shrink-0 cursor-pointer ${
                        (store.active_stories_count || 0) > 0
                          ? 'ring-2 ring-[#FF5A1F]'
                          : 'ring-3 ring-white'
                      }`}
                    >
                      <ProductImage
                        src={store.logo_url}
                        alt={store.name}
                        loading="lazy"
                        className="w-full h-full object-cover rounded-full"
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleFollow(store.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1 shrink-0 cursor-pointer ${
                        store.following
                          ? 'bg-neutral-100 text-[#111111]'
                          : 'bg-[#111111] hover:bg-[#FF5A1F] text-white'
                      }`}
                    >
                      {store.following ? <UserCheck className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
                      <span>{store.following ? t.common.following : t.common.follow}</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => navigate('stores', { storeId: store.slug || store.id })}
                    className="mt-2.5 text-start w-full group cursor-pointer"
                  >
                    <h3 className="text-base font-extrabold text-[#111111] group-hover:text-[#FF5A1F] truncate flex items-center gap-1.5 transition-colors">
                      <span className="truncate">{store.name}</span>
                      {store.is_verified && <CheckCircle2 className="w-4 h-4 text-[#FF5A1F] shrink-0" />}
                    </h3>
                    <p className="text-xs text-neutral-500 truncate mt-0.5">
                      {[store.city, getCountryLabel(store.country_code)].filter(Boolean).join(', ')}
                    </p>
                  </button>

                  <div className="mt-2 flex items-center justify-between gap-2">
                    <StarRatingBadge average={store.rating_avg || 0} count={store.rating_count || 0} />
                    <span className="text-[11px] text-neutral-500 font-mono-num">
                      {store.products_count} {lang === 'ar' ? 'منتج' : 'products'} · {store.followers_count}{' '}
                      {t.stores.followers}
                    </span>
                  </div>

                  <p className="text-xs text-neutral-600 mt-2.5 line-clamp-2">{store.description}</p>
                </div>
              </div>

              <div className="px-5 py-3 border-t border-neutral-100 bg-neutral-50/70 flex items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  onClick={() =>
                    setSharePayload({
                      targetType: 'store',
                      targetId: store.id,
                      title: store.name,
                      subtitle: `${store.city}, ${getCountryLabel(store.country_code)}`,
                      path: `/store/${store.slug || store.id}`,
                      countryCode: store.country_code,
                    })
                  }
                  aria-label={`${t.common.share} ${store.name}`}
                  className="p-1.5 rounded-lg hover:bg-white border border-transparent hover:border-neutral-200 text-neutral-600 cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => navigate('stores', { storeId: store.slug || store.id })}
                  className="px-3.5 py-1.5 rounded-lg bg-[#111111] hover:bg-[#FF5A1F] text-white font-bold cursor-pointer transition-colors"
                >
                  {lang === 'ar' ? 'زيارة المتجر' : lang === 'fr' ? 'Visiter la boutique' : 'Visit Store'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {!loading && hasMoreStores && (
        <div className="mt-8 flex justify-center">
          <button
            type="button"
            disabled={loadingMoreStores}
            onClick={loadMoreStores}
            className="px-6 py-3 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-sm font-bold cursor-pointer transition-colors disabled:opacity-50"
          >
            {loadingMoreStores ? t.common.loading : t.common.loadMore}
          </button>
        </div>
      )}

      <ShareModal payload={sharePayload} onClose={() => setSharePayload(null)} />
      <ReportModal target={reportTarget} onClose={() => setReportTarget(null)} />
      {storeStoryGroup.length > 0 && (
        <StoryViewerModal
          groups={storeStoryGroup}
          initialGroupIndex={storyViewerOpen ? 0 : null}
          onClose={() => setStoryViewerOpen(false)}
        />
      )}

      {supportModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            data-testid="official-support-modal"
            onSubmit={async (e) => {
              e.preventDefault();
              if (sendingInq) return;
              setSendingInq(true);
              try {
                await apiFetch('/api/official-store/inquiries', {
                  method: 'POST',
                  body: JSON.stringify({
                    customer_name: inqName.trim(),
                    customer_email: inqEmail.trim(),
                    customer_phone: inqPhone.trim(),
                    subject: inqSubject.trim(),
                    message: inqMessage.trim(),
                  }),
                });
                setSupportModalOpen(false);
                setInqSubject('');
                setInqMessage('');
                pushToast(
                  lang === 'ar'
                    ? 'تم إرسال استفسارك لفريق دعم BAZAROOO الرسمي'
                    : 'Inquiry sent to BAZAROOO Official Support',
                  'success'
                );
              } catch (err: any) {
                pushToast(err?.message || 'Failed to submit inquiry', 'error');
              } finally {
                setSendingInq(false);
              }
            }}
            className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
              <h3 className="text-base font-extrabold text-[#111111] flex items-center gap-2">
                <Headphones className="w-4 h-4 text-[#FF5A1F]" />
                <span>{t.officialTeam.supportTitle}</span>
              </h3>
              <button
                type="button"
                onClick={() => setSupportModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-neutral-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              required
              value={inqName}
              onChange={(e) => setInqName(e.target.value)}
              placeholder={t.product.customerName}
              className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="email"
                dir="ltr"
                value={inqEmail}
                onChange={(e) => setInqEmail(e.target.value)}
                placeholder="email@example.com"
                className="px-3 py-2 text-xs border border-neutral-300 rounded-xl font-code"
              />
              <input
                type="text"
                dir="ltr"
                value={inqPhone}
                onChange={(e) => setInqPhone(e.target.value)}
                placeholder="+2126..."
                className="px-3 py-2 text-xs border border-neutral-300 rounded-xl font-code"
              />
            </div>
            <input
              type="text"
              required
              value={inqSubject}
              onChange={(e) => setInqSubject(e.target.value)}
              data-testid="official-support-subject"
              placeholder={lang === 'ar' ? 'موضوع الاستفسار' : 'Inquiry subject'}
              className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl"
            />
            <textarea
              rows={3}
              required
              value={inqMessage}
              onChange={(e) => setInqMessage(e.target.value)}
              data-testid="official-support-message"
              placeholder={lang === 'ar' ? 'كيف يمكننا مساعدتك؟' : 'How can our Official Store team help you?'}
              className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSupportModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-neutral-200 text-xs font-bold cursor-pointer"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                disabled={sendingInq}
                data-testid="official-support-submit"
                className="px-5 py-2 rounded-xl bg-[#FF5A1F] hover:bg-[#e54b14] text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {sendingInq ? t.common.loading : t.common.submit}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
