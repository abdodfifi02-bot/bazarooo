import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Flag,
  Globe2,
  Heart,
  Play,
  Share2,
  Store as StoreIcon,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import { getLocalizedText } from '../lib/i18n';
import { resolveProductStatus } from '../shared/rbac';
import { buildWhatsAppOrderUrl, formatMoney } from '../shared/rules';
import type { Category, Product, ProductVideo, Store } from '../shared/types';
import { AppLoadingSkeleton } from './AppLoadingSkeleton';
import { ProductImage } from './ProductImage';
import { ReportModal, type ReportTarget } from './ReportModal';
import { ShareModal, type SharePayload } from './ShareModal';
import { ReviewsSection, StarRatingBadge, type ReviewItem } from './StarRating';

interface ProductDetailData extends Product {
  final_price_mad: number;
  store: Store | null;
  category: Category | null;
  videos: ProductVideo[];
  reviews?: ReviewItem[];
  rating_breakdown?: Record<number, number>;
  is_favorited: boolean;
}

export function ProductDetailView() {
  const { user, lang, t, isRtl, bootstrap, selectedProductId, navigate, pushToast, bumpDataVersion } = useApp();
  const [product, setProduct] = useState<ProductDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeImage, setActiveImage] = useState(0);
  const [customerName, setCustomerName] = useState(user?.full_name || '');
  const [customerPhone, setCustomerPhone] = useState(user?.phone || '');
  const [shippingCountry, setShippingCountry] = useState(
    user?.country_code || bootstrap?.settings?.default_country_code || 'MA'
  );
  const [city, setCity] = useState(user?.city || '');
  const [address, setAddress] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [orderPlaced, setOrderPlaced] = useState<{
    id: string;
    coupon_code?: string | null;
    discount_amount?: number;
    total_mad?: number;
  } | null>(null);
  const [sharePayload, setSharePayload] = useState<SharePayload | null>(null);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);

  const countries = bootstrap?.countries || [];
  const deliveryCountries = countries.filter((c) => c.is_active && c.delivery_available);
  const currencies = bootstrap?.currencies || [];

  useEffect(() => {
    if (!selectedProductId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setOrderPlaced(null);
    apiFetch<{ product: ProductDetailData }>(`/api/products/${selectedProductId}`)
      .then((res) => {
        setProduct(res.product);
        setActiveImage(0);
        if (res.product.store?.country_code && !user?.country_code) {
          setShippingCountry(res.product.store.country_code);
        }
      })
      .catch(() => setProduct(null))
      .finally(() => setLoading(false));
  }, [selectedProductId, user?.country_code]);

  useEffect(() => {
    if (!user) return;
    setCustomerName((prev) => prev || user.full_name || '');
    setCustomerPhone((prev) => prev || user.phone || '');
    setCity((prev) => prev || user.city || '');
    if (user.country_code) {
      setShippingCountry(user.country_code);
    }
  }, [user]);

  const handleFavorite = async () => {
    if (!user || !product) {
      navigate('auth');
      return;
    }
    try {
      const res = await apiFetch<{ favorited: boolean; favorites_count: number }>(
        `/api/products/${product.id}/favorite`,
        { method: 'POST' }
      );
      setProduct({ ...product, is_favorited: res.favorited, favorites_count: res.favorites_count });
    } catch (err: any) {
      pushToast(err?.message || 'Error', 'error');
    }
  };

  const handleOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!product || submitting) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        order: { id: string; coupon_code?: string | null; discount_amount?: number; total_mad?: number };
      }>('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          product_id: product.id,
          quantity,
          customer_name: customerName,
          customer_phone: customerPhone,
          shipping_country: shippingCountry,
          shipping_city: city,
          shipping_address: address,
          coupon_code: couponCode.trim() || undefined,
        }),
      });
      setOrderPlaced(res.order);
      pushToast(t.product.orderSuccess, 'success');
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitProductReview = async (payload: { rating: number; comment: string }) => {
    if (!product) return;
    try {
      const res = await apiFetch<{
        review: ReviewItem;
        rating_avg: number;
        rating_count: number;
        rating_breakdown: Record<number, number>;
      }>(`/api/products/${product.id}/reviews`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setProduct((prev) => {
        if (!prev) return null;
        const prevReviews = prev.reviews || [];
        const filtered = prevReviews.filter(
          (r) => r.id !== res.review.id && r.user_id !== res.review.user_id
        );
        return {
          ...prev,
          rating_avg: res.rating_avg,
          rating_count: res.rating_count,
          rating_breakdown: res.rating_breakdown,
          reviews: [res.review, ...filtered],
        };
      });
      bumpDataVersion();
      pushToast(t.ratings.reviewSaved, 'success');
    } catch (err: any) {
      pushToast(err.message, 'error');
      throw err;
    }
  };

  const BackIcon = isRtl ? ArrowRight : ArrowLeft;

  if (loading) {
    return <AppLoadingSkeleton compact />;
  }

  if (!product) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <p className="text-neutral-600 mb-4">{t.common.noResults}</p>
        <button
          type="button"
          onClick={() => navigate('marketplace')}
          className="px-5 py-2.5 rounded-xl bg-[#111111] text-white text-sm font-semibold cursor-pointer"
        >
          {t.browseMarket}
        </button>
      </div>
    );
  }

  const title = getLocalizedText(lang, product.title_ar, product.title_fr, product.title_en);
  const desc = getLocalizedText(lang, product.description_ar, product.description_fr, product.description_en);
  const catName = product.category
    ? getLocalizedText(lang, product.category.name_ar, product.category.name_fr, product.category.name_en)
    : '';
  const curCode = product.currency_code || product.store?.currency_code || 'MAD';
  const storeCountry = countries.find((c) => c.code === product.store?.country_code);
  const storeLocation = [
    product.store?.city,
    storeCountry ? getLocalizedText(lang, storeCountry.name_ar, storeCountry.name_fr, storeCountry.name_en) : product.store?.country_code,
  ]
    .filter(Boolean)
    .join(', ');
  const lifecycleStatus = resolveProductStatus(product);
  const availCountries = (product.available_countries || []).map((c) => c.toUpperCase());
  const isCountrySupported =
    availCountries.length === 0 ||
    availCountries.includes('ALL') ||
    availCountries.includes((shippingCountry || '').toUpperCase());
  const isPurchasable = lifecycleStatus === 'ACTIVE' && product.stock > 0;

  return (
    <div className="max-w-7xl mx-auto px-4 md:px-6 py-8 pb-24 lg:pb-16">
      <div className="flex items-center justify-between gap-4 mb-6">
        <button
          type="button"
          onClick={() => navigate('marketplace')}
          className="inline-flex items-center gap-2 text-sm font-semibold text-neutral-600 hover:text-[#111111] cursor-pointer"
        >
          <BackIcon className="w-4 h-4" />
          <span>{t.nav.marketplace}</span>
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              setReportTarget({
                targetType: 'product',
                targetId: product.id,
                label: title,
              })
            }
            className="px-3 py-2 rounded-xl border border-neutral-200 bg-white hover:border-red-300 text-xs font-semibold text-neutral-600 hover:text-red-600 flex items-center gap-1.5 cursor-pointer"
          >
            <Flag className="w-3.5 h-3.5" />
            <span>{t.common.report}</span>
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
            className="px-4 py-2 rounded-xl border border-neutral-200 bg-white hover:border-[#FF5A1F] text-xs font-bold text-[#111111] flex items-center gap-2 cursor-pointer"
          >
            <Share2 className="w-4 h-4 text-[#FF5A1F]" />
            <span>{t.common.share}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Gallery */}
        <div className="lg:col-span-6 space-y-3">
          <div className="relative aspect-[4/3] rounded-2xl overflow-hidden bg-neutral-100 border border-neutral-200">
            <ProductImage
              src={product.images[activeImage] || product.images[0]}
              alt={title}
              className="w-full h-full object-cover"
            />
          </div>

          {product.images.length > 1 && (
            <div className="flex gap-2">
              {product.images.map((img, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setActiveImage(i)}
                  className={`w-20 h-16 rounded-xl overflow-hidden border-2 cursor-pointer ${
                    activeImage === i ? 'border-[#FF5A1F]' : 'border-neutral-200'
                  }`}
                >
                  <ProductImage src={img} alt={`${title} ${i + 1}`} className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}

          {(product.video_url || product.videos?.[0]?.video_url) && (
            <div className="rounded-2xl overflow-hidden border border-neutral-200 bg-black">
              <video
                src={product.video_url || product.videos[0].video_url || undefined}
                poster={product.images[0] || product.videos?.[0]?.poster_url}
                controls
                playsInline
                data-testid="product-inline-video"
                className="w-full max-h-[380px] object-contain bg-black"
              />
            </div>
          )}

          {product.videos.length > 0 && (
            <div className="p-4 rounded-2xl bg-neutral-900 text-white flex items-center justify-between gap-4">
              <div>
                <p className="text-xs text-[#FF5A1F] font-semibold">{t.nav.feed}</p>
                <p className="text-sm font-bold mt-0.5">
                  {lang === 'ar'
                    ? 'شاهد فيديو عرض هذا المنتج في الخلاصة'
                    : 'Watch this product video in the feed'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('feed', { videoId: product.videos[0].id })}
                className="px-4 py-2 rounded-xl bg-[#FF5A1F] text-white text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>{t.exploreFeed}</span>
              </button>
            </div>
          )}
        </div>

        {/* Right Contiguous Purchase Module */}
        <div className="lg:col-span-6 bg-white rounded-2xl border border-neutral-200 p-6 space-y-5">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500 mb-2">
              <span>{catName}</span>
              <span aria-hidden="true">·</span>
              <span className={product.stock <= 0 || !product.is_active ? 'text-red-600 font-bold' : ''}>
                {product.stock > 0 && product.is_active
                  ? `${t.common.inStock} (${product.stock})`
                  : t.common.outOfStock}
              </span>
              {product.sku && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num">SKU: {product.sku}</span>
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
            <h1 className="text-2xl md:text-3xl font-extrabold text-[#111111]">{title}</h1>
            <div className="mt-2">
              <StarRatingBadge
                average={product.rating_avg || 0}
                count={product.rating_count || 0}
                size="md"
              />
            </div>
            <div className="flex items-baseline gap-3 mt-3">
              <span className="text-3xl font-extrabold text-[#111111] font-mono-num">
                {formatMoney(product.final_price_mad, curCode, currencies, lang)}
              </span>
              {(product.discount_percent > 0 ||
                (typeof product.compare_at_price === 'number' &&
                  product.compare_at_price > product.final_price_mad)) && (
                <span className="text-base text-neutral-400 line-through font-mono-num">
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
              <span className="text-xs font-mono-num text-neutral-500">{curCode}</span>
            </div>
          </div>

          <p className="text-sm text-neutral-600 leading-relaxed">{desc}</p>

          {((product.sizes && product.sizes.length > 0) ||
            (product.colors && product.colors.length > 0)) && (
            <div
              data-testid="product-variants-chips"
              className="rounded-xl border border-neutral-200 bg-neutral-50 p-3.5 space-y-2.5"
            >
              {product.sizes && product.sizes.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-neutral-600">
                    {t.officialTeam.sizesLabel}:
                  </span>
                  {product.sizes.map((sz) => (
                    <span
                      key={sz}
                      className="px-2.5 py-1 rounded-lg bg-white border border-neutral-200 text-xs font-bold font-mono-num text-[#111111]"
                    >
                      {sz}
                    </span>
                  ))}
                </div>
              )}
              {product.colors && product.colors.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-neutral-600">
                    {t.officialTeam.colorsLabel}:
                  </span>
                  {product.colors.map((clr) => (
                    <span
                      key={clr}
                      className="px-2.5 py-1 rounded-lg bg-white border border-neutral-200 text-xs font-semibold text-[#111111]"
                    >
                      {clr}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {product.attributes && Object.keys(product.attributes).length > 0 && (
            <div
              data-testid="product-attributes-specs"
              className="rounded-xl border border-neutral-200 bg-neutral-50 p-3.5 space-y-2"
            >
              <p className="text-xs font-extrabold text-[#111111]">
                {lang === 'ar'
                  ? 'مواصفات المنتج'
                  : lang === 'fr'
                    ? 'Caractéristiques'
                    : 'Specifications'}
              </p>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                {Object.entries(product.attributes)
                  .filter(([, val]) => val !== '' && val !== null && val !== undefined)
                  .map(([key, val]) => {
                    const fieldDef = product.category?.attributes_schema?.find((f) => f.key === key);
                    const fieldLabel = fieldDef
                      ? getLocalizedText(lang, fieldDef.label_ar, fieldDef.label_fr, fieldDef.label_en)
                      : key;
                    return (
                      <div
                        key={key}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white border border-neutral-200"
                      >
                        <dt className="text-neutral-500 font-medium">{fieldLabel}</dt>
                        <dd className="font-bold text-[#111111] truncate">{String(val)}</dd>
                      </div>
                    );
                  })}
              </dl>
            </div>
          )}

          {/* Store Card (zero bank info) */}
          {product.store && (
            <div className="p-4 rounded-xl bg-neutral-50 border border-neutral-200 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() =>
                  navigate('stores', { storeId: product.store!.slug || product.store!.id })
                }
                className="flex items-center gap-3 min-w-0 text-start group cursor-pointer"
              >
                <div className="w-10 h-10 rounded-xl bg-neutral-200 overflow-hidden shrink-0">
                  <ProductImage src={product.store.logo_url} alt={product.store.name} className="w-full h-full object-cover" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#111111] group-hover:text-[#FF5A1F] transition-colors truncate flex items-center gap-1.5">
                    <StoreIcon className="w-3.5 h-3.5 text-[#FF5A1F] shrink-0" />
                    <span className="truncate">{product.store.name}</span>
                  </p>
                  <p className="text-xs text-neutral-500 flex items-center gap-1 truncate">
                    <Globe2 className="w-3 h-3 shrink-0" />
                    <span className="truncate">{storeLocation}</span>
                  </p>
                </div>
              </button>
              <button
                type="button"
                onClick={() =>
                  navigate('stores', { storeId: product.store!.slug || product.store!.id })
                }
                className="px-3 py-1.5 rounded-lg border border-neutral-200 bg-white text-xs font-semibold hover:bg-neutral-100 shrink-0 cursor-pointer"
              >
                {lang === 'ar' ? 'زيارة المتجر' : 'Visit Store'}
              </button>
            </div>
          )}

          {/* Direct Actions: WhatsApp, Favorite & Share */}
          <div className="flex flex-wrap gap-2.5">
            {product.store && (
              <a
                href={buildWhatsAppOrderUrl(
                  product.store.whatsapp_phone,
                  title,
                  product.final_price_mad,
                  product.store.name,
                  null,
                  curCode,
                  storeCountry?.phone_prefix || '212'
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 min-w-[170px] py-3 px-4 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-sm font-semibold text-center transition-colors"
              >
                {t.common.whatsappSeller}
              </a>
            )}
            <button
              type="button"
              onClick={handleFavorite}
              className={`px-4 py-3 rounded-xl border text-sm font-semibold flex items-center gap-2 cursor-pointer ${
                product.is_favorited
                  ? 'border-[#FF5A1F] text-[#FF5A1F] bg-orange-50'
                  : 'border-neutral-200 text-neutral-700 hover:bg-neutral-50'
              }`}
            >
              <Heart className={`w-4 h-4 ${product.is_favorited ? 'fill-current' : ''}`} />
              <span>{product.is_favorited ? t.product.favorited : t.product.addToFavorites}</span>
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
              className="px-4 py-3 rounded-xl border border-neutral-200 text-neutral-700 hover:border-[#FF5A1F] text-sm font-semibold flex items-center gap-2 cursor-pointer"
            >
              <Share2 className="w-4 h-4 text-[#FF5A1F]" />
              <span>{t.common.share}</span>
            </button>
          </div>

          {/* Direct Order Form */}
          <div className="pt-4 border-t border-neutral-200">
            <h2 className="text-base font-bold text-[#111111] mb-3">{t.product.orderNow}</h2>
            {!isPurchasable ? (
              <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 space-y-2">
                <p className="text-sm font-bold">{t.common.outOfStock}</p>
                <p className="text-xs">
                  {lifecycleStatus === 'DRAFT' || lifecycleStatus === 'HIDDEN'
                    ? lang === 'ar'
                      ? 'هذا المنتج غير منشور حالياً من قبل البائع.'
                      : 'This product is currently unavailable for ordering.'
                    : lang === 'ar'
                      ? 'هذا المنتج غير متوفر للطلب حالياً بسبب نفاد الكمية.'
                      : lang === 'fr'
                        ? 'Ce produit est actuellement en rupture de stock.'
                        : 'This product is currently out of stock and unavailable for ordering.'}
                </p>
                <button
                  type="button"
                  disabled
                  className="w-full py-2.5 rounded-xl bg-neutral-200 text-neutral-500 text-sm font-bold cursor-not-allowed"
                >
                  {t.common.outOfStock}
                </button>
              </div>
            ) : orderPlaced ? (
              <div
                data-testid="order-placed-confirmation"
                className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 space-y-3"
              >
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold">{t.product.orderSuccess}</p>
                    <p className="text-xs font-mono-num mt-1">
                      {lang === 'ar' ? 'رقم الطلب:' : 'Order ID:'} #{orderPlaced.id.slice(0, 8)}
                      {typeof orderPlaced.total_mad === 'number'
                        ? ` · ${formatMoney(orderPlaced.total_mad, curCode, currencies, lang)}`
                        : ''}
                    </p>
                    {orderPlaced.coupon_code && (orderPlaced.discount_amount || 0) > 0 && (
                      <p className="text-xs font-mono-num text-emerald-700 mt-1">
                        {orderPlaced.coupon_code}: -{formatMoney(orderPlaced.discount_amount || 0, curCode, currencies, lang)}
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {user && (
                    <button
                      type="button"
                      onClick={() => navigate('profile')}
                      className="px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer transition-colors"
                    >
                      {lang === 'ar' ? 'عرض طلباتي' : lang === 'fr' ? 'Mes commandes' : 'My Orders'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setOrderPlaced(null)}
                    className="px-3.5 py-2 rounded-lg bg-white border border-emerald-300 text-emerald-800 hover:bg-emerald-100 text-xs font-bold cursor-pointer transition-colors"
                  >
                    {lang === 'ar' ? 'طلب كمية أخرى' : lang === 'fr' ? 'Nouvelle commande' : 'Order Again'}
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('marketplace')}
                    className="px-3.5 py-2 rounded-lg bg-white border border-neutral-200 text-neutral-700 hover:border-[#FF5A1F] text-xs font-bold cursor-pointer transition-colors"
                  >
                    {t.browseMarket}
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleOrder} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-neutral-600 mb-1">
                      {t.product.customerName}
                    </label>
                    <input
                      type="text"
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl focus:outline-none focus:border-[#FF5A1F]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-600 mb-1">
                      {t.product.customerPhone}
                    </label>
                    <input
                      type="tel"
                      required
                      dir="ltr"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="+..."
                      className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl font-mono-num focus:outline-none focus:border-[#FF5A1F]"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-neutral-600 mb-1">
                      {t.common.country}
                    </label>
                    <select
                      value={shippingCountry}
                      onChange={(e) => setShippingCountry(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl bg-white focus:outline-none focus:border-[#FF5A1F]"
                    >
                      {(deliveryCountries.length > 0 ? deliveryCountries : countries).map((c) => (
                        <option key={c.code} value={c.code}>
                          {getLocalizedText(lang, c.name_ar, c.name_fr, c.name_en)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-600 mb-1">
                      {t.product.city}
                    </label>
                    <input
                      type="text"
                      required
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl focus:outline-none focus:border-[#FF5A1F]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-600 mb-1">
                      {t.product.quantity}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, product.stock)}
                      value={quantity}
                      onChange={(e) => setQuantity(Math.max(1, Number(e.target.value)))}
                      className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl font-mono-num focus:outline-none focus:border-[#FF5A1F]"
                    />
                  </div>
                  <div className="flex flex-col justify-end">
                    <p className="text-xs text-neutral-500">Total</p>
                    <p className="text-base font-extrabold text-[#FF5A1F] font-mono-num">
                      {formatMoney(product.final_price_mad * quantity, curCode, currencies, lang)}
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-neutral-600 mb-1">
                      {t.product.address}
                    </label>
                    <input
                      type="text"
                      required
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl focus:outline-none focus:border-[#FF5A1F]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-600 mb-1">
                      {lang === 'ar' ? 'كود الخصم (اختياري)' : 'Discount Coupon (Optional)'}
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      data-testid="checkout-coupon-input"
                      value={couponCode}
                      onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                      placeholder="SAVE10"
                      className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl font-mono-num uppercase focus:outline-none focus:border-[#FF5A1F]"
                    />
                  </div>
                </div>
                {!isCountrySupported && (
                  <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                    {lang === 'ar'
                      ? `هذا المنتج غير متاح للشحن حالياً إلى ${shippingCountry}.`
                      : `This product does not currently ship to ${shippingCountry}.`}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={submitting || !isPurchasable || !isCountrySupported}
                  data-testid="place-order-submit-btn"
                  className="w-full py-3 rounded-xl bg-[#FF5A1F] hover:bg-[#e54b14] disabled:opacity-50 text-white text-sm font-bold cursor-pointer transition-colors"
                >
                  {submitting ? t.common.loading : t.product.placeOrder}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>

      <div className="mt-8">
        <ReviewsSection
          title={t.ratings.productReviews}
          writeTitle={t.ratings.writeReview}
          placeholder={t.ratings.commentPlaceholder}
          reviews={product.reviews || []}
          average={product.rating_avg || 0}
          count={product.rating_count || 0}
          breakdown={product.rating_breakdown}
          testId="product-reviews-section"
          onSubmitReview={handleSubmitProductReview}
        />
      </div>

      <ShareModal payload={sharePayload} onClose={() => setSharePayload(null)} />
      <ReportModal target={reportTarget} onClose={() => setReportTarget(null)} />
    </div>
  );
}
