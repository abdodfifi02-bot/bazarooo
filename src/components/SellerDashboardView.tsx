import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Eye,
  FileUp,
  Film,
  Globe,
  Image as ImageIcon,
  Layers,
  Link2,
  MessageSquare,
  Package,
  Palette,
  Pencil,
  Plus,
  Search,
  Settings,
  Share2,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Star,
  Store as StoreIcon,
  Tag,
  Trash2,
  Truck,
  Unlink,
  Upload,
  Users,
  Video,
  Wallet,
  X,
} from 'lucide-react';
import { type SellerTab, useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import { getLocalizedText } from '../lib/i18n';
import { isAdminUser, isMerchantUser } from '../shared/rbac';
import {
  buildCanonicalStoreUrl,
  type CountrySalesSummary,
  formatMoney,
  getCountryFlagEmoji,
  getProductStockStatus,
} from '../shared/rules';
import type {
  BankTransferRequest,
  MaskedBankAccount,
  Order,
  Payment,
  Product,
  ProductLifecycleStatus,
  ProductVideo,
  ShareAnalyticsSummary,
  SharePlatform,
  Store,
  StoreReview,
  Story,
  StoryView,
  Subscription,
  SubscriptionPlan,
} from '../shared/types';
import { PlansAndCheckoutView } from './PlansAndCheckoutView';
import { MediaUploadControl } from './MediaUploadControl';
import { ProductImage } from './ProductImage';
import { SellerOperationsPanels } from './seller/SellerOperationsPanels';
import { ShareModal, type SharePayload } from './ShareModal';
import { StarRatingBadge } from './StarRating';

interface EnrichedSellerStory extends Story {
  is_expired: boolean;
  remaining_ms: number;
  product: Product | null;
  viewers: StoryView[];
}

interface SellerFollower {
  id: string;
  full_name: string;
  country_code: string;
  city: string;
  avatar_url: string | null;
}

interface SellerOverviewPayload {
  store: Store | null;
  subscription: Subscription | null;
  plan: SubscriptionPlan | null;
  products: Product[];
  videos: ProductVideo[];
  stories: EnrichedSellerStory[];
  reviews: StoreReview[];
  followers: SellerFollower[];
  orders: Array<
    Order & { items: Array<{ id: string; quantity: number; unit_price_mad: number; product: Product | null }> }
  >;
  transferRequests: Array<
    BankTransferRequest & { plan: SubscriptionPlan | null; destination_bank?: MaskedBankAccount | null }
  >;
  payments: Array<Payment & { plan: SubscriptionPlan | null }>;
  shareAnalytics: ShareAnalyticsSummary;
  salesByCountry?: CountrySalesSummary[];
  stockStats?: {
    lowStockThreshold: number;
    outOfStockCount: number;
    lowStockCount: number;
  };
  metrics: {
    totalProducts: number;
    totalOrders: number;
    todayOrdersCount?: number;
    pendingOrdersCount?: number;
    completedOrdersCount?: number;
    availableStockUnits?: number;
    totalRevenueByCurrency?: Record<string, number>;
    videoViews: number;
    storyViews?: number;
    activeStories?: number;
    storeVisits: number;
    followersCount?: number;
    favorites: number;
  };
}

interface UsernameCheckResult {
  available: boolean;
  normalized: string;
  reason?: string;
  suggestions?: string[];
}

const PLATFORM_LABELS: Record<SharePlatform, string> = {
  whatsapp: 'WhatsApp',
  facebook: 'Facebook',
  messenger: 'Messenger',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  telegram: 'Telegram',
  x: 'X / Twitter',
  copy_link: 'Copy Link',
  native: 'Native Share',
};

export function SellerDashboardView() {
  const { user, lang, t, bootstrap, navigate, pushToast, bumpDataVersion, sellerInitialTab, setSellerInitialTab } =
    useApp();
  const [tab, setTab] = useState<SellerTab>(sellerInitialTab || 'overview');
  const [data, setData] = useState<SellerOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);

  const countries = bootstrap?.countries || [];
  const cities = bootstrap?.cities || [];
  const currencies = bootstrap?.currencies || [];
  const activeCategories = (bootstrap?.categories || []).filter(
    (c) => c.is_active !== false && (!c.section || c.section === 'market')
  );
  const firstActiveCategoryId = activeCategories[0]?.id || 'cat-electronics';
  const defaultCountry = bootstrap?.settings?.default_country_code || countries[0]?.code || 'MA';
  const defaultCurrency = bootstrap?.settings?.default_currency || currencies[0]?.code || 'MAD';
  const maxStoryMb = bootstrap?.settings?.story_max_file_mb || 15;
  const maxStoryVideoSec = bootstrap?.settings?.story_max_video_seconds || 30;
  const storyDurationHours = bootstrap?.settings?.story_duration_hours || 24;
  const [savingStore, setSavingStore] = useState(false);
  const [savingProduct, setSavingProduct] = useState(false);
  const [savingVideo, setSavingVideo] = useState(false);

  // Store Form & Appearance & Settings
  const [storeName, setStoreName] = useState('');
  const [storeUsername, setStoreUsername] = useState('');
  const [storeCategory, setStoreCategory] = useState('cat-other');
  const [storeDesc, setStoreDesc] = useState('');
  const [storeCountry, setStoreCountry] = useState(defaultCountry);
  const [storeRegion, setStoreRegion] = useState('');
  const [storeCity, setStoreCity] = useState('');
  const [storeCurrency, setStoreCurrency] = useState(defaultCurrency);
  const [storeWhatsapp, setStoreWhatsapp] = useState('');
  const [storeContactEmail, setStoreContactEmail] = useState('');
  const [storeLogo, setStoreLogo] = useState<string | null>(null);
  const [storeBanner, setStoreBanner] = useState<string | null>(null);
  const [bannerPosition, setBannerPosition] = useState<'top' | 'center' | 'bottom'>('center');
  const [socialInstagram, setSocialInstagram] = useState('');
  const [socialTiktok, setSocialTiktok] = useState('');
  const [socialFacebook, setSocialFacebook] = useState('');
  const [socialWebsite, setSocialWebsite] = useState('');

  // YouCan-style unified Settings & Analytics subtabs
  const [settingsSubTab, setSettingsSubTab] = useState<
    'store' | 'appearance' | 'delivery' | 'payment_settings' | 'discounts' | 'slug'
  >('store');
  const [analyticsSubTab, setAnalyticsSubTab] = useState<
    'countries' | 'shares' | 'customers' | 'reviews' | 'followers'
  >('countries');

  // Username availability check
  const [usernameCheck, setUsernameCheck] = useState<UsernameCheckResult | null>(null);
  const [checkingUsername, setCheckingUsername] = useState(false);

  // Share & Copy Store URL
  const [sharePayload, setSharePayload] = useState<SharePayload | null>(null);
  const [copiedStoreUrl, setCopiedStoreUrl] = useState(false);

  // Product Form (multi-image gallery + compare-at price + inline video + restock auto-republish)
  const [editingProdId, setEditingProdId] = useState<string | null>(null);
  const [prodSku, setProdSku] = useState('');
  const [prodCountry, setProdCountry] = useState(defaultCountry);
  const [prodAvailableCountries, setProdAvailableCountries] = useState<string[]>(['ALL']);
  const [prodStatus, setProdStatus] = useState<ProductLifecycleStatus>('ACTIVE');
  const [prodIsActive, setProdIsActive] = useState(true);
  const [prodTitleAr, setProdTitleAr] = useState('');
  const [prodTitleFr, setProdTitleFr] = useState('');
  const [prodTitleEn, setProdTitleEn] = useState('');
  const [prodDescAr, setProdDescAr] = useState('');
  const [prodPrice, setProdPrice] = useState('');
  const [prodCompareAtPrice, setProdCompareAtPrice] = useState('');
  const [prodCurrency, setProdCurrency] = useState(defaultCurrency);
  const [prodDiscount, setProdDiscount] = useState('0');
  const [prodStock, setProdStock] = useState('10');
  const [prodAutoRepublish, setProdAutoRepublish] = useState(true);
  const [prodCategory, setProdCategory] = useState('cat-electronics');
  const [prodAttributes, setProdAttributes] = useState<Record<string, string | number | boolean>>({});
  const [prodImages, setProdImages] = useState<string[]>([]);
  const [prodVideoUrl, setProdVideoUrl] = useState('');
  const [productSearch, setProductSearch] = useState('');

  // Inventory inline stock drafts
  const [inventoryDrafts, setInventoryDrafts] = useState<
    Record<string, { stock: string; autoRepublish: boolean }>
  >({});
  const [savingStockId, setSavingStockId] = useState<string | null>(null);

  // Video / Reel Form (optional product live-search)
  const [editingVideoId, setEditingVideoId] = useState<string | null>(null);
  const [vidProductId, setVidProductId] = useState('');
  const [reelProdSearch, setReelProdSearch] = useState('');
  const [vidKind, setVidKind] = useState<'reel' | 'video'>('reel');
  const [vidTitle, setVidTitle] = useState('');
  const [vidDesc, setVidDesc] = useState('');
  const [vidUrl, setVidUrl] = useState('');
  const [vidCoverUrl, setVidCoverUrl] = useState('');
  const [vidR2Key, setVidR2Key] = useState<string | null>(null);
  const [vidStreamUid, setVidStreamUid] = useState<string | null>(null);
  const [vidPlaybackUrl, setVidPlaybackUrl] = useState<string | null>(null);
  const [vidAutoplay, setVidAutoplay] = useState(true);
  const [vidSound, setVidSound] = useState(false);

  // Story Form + Viewers modal
  const [storyMediaType, setStoryMediaType] = useState<'image' | 'video'>('image');
  const [storyMediaUrl, setStoryMediaUrl] = useState('');
  const [storyR2Key, setStoryR2Key] = useState<string | null>(null);
  const [storyStreamUid, setStoryStreamUid] = useState<string | null>(null);
  const [storyPlaybackUrl, setStoryPlaybackUrl] = useState<string | null>(null);
  const [storyCaption, setStoryCaption] = useState('');
  const [storyProductId, setStoryProductId] = useState('');
  const [storyDurationSelect, setStoryDurationSelect] = useState<12 | 24 | 48>(24);
  const [publishingStory, setPublishingStory] = useState(false);
  const [viewersModalStory, setViewersModalStory] = useState<EnrichedSellerStory | null>(null);

  // Resubmit proof state
  const [resubmitId, setResubmitId] = useState<string | null>(null);
  const [resubmitFile, setResubmitFile] = useState<File | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<SellerOverviewPayload>('/api/seller/overview');
      setData(res);
      const drafts: Record<string, { stock: string; autoRepublish: boolean }> = {};
      for (const p of res.products || []) {
        drafts[p.id] = {
          stock: String(p.stock),
          autoRepublish: p.auto_republish_on_restock !== false,
        };
      }
      setInventoryDrafts(drafts);

      if (res.store) {
        setStoreName(res.store.name);
        setStoreUsername(res.store.slug || res.store.username || '');
        setStoreCategory(res.store.category_id || firstActiveCategoryId);
        setStoreDesc(res.store.description);
        setStoreCountry(res.store.country_code || defaultCountry);
        setStoreRegion(res.store.region || '');
        setStoreCity(res.store.city || '');
        setStoreCurrency(res.store.currency_code || defaultCurrency);
        setStoreWhatsapp(res.store.whatsapp_phone);
        setStoreContactEmail(res.store.contact_email || '');
        setStoreLogo(res.store.logo_url);
        setStoreBanner(res.store.banner_url || null);
        const pos = res.store.banner_position;
        setBannerPosition(pos === 'top' || pos === 'bottom' ? pos : 'center');
        setSocialInstagram(res.store.social_links?.instagram || '');
        setSocialTiktok(res.store.social_links?.tiktok || '');
        setSocialFacebook(res.store.social_links?.facebook || '');
        setSocialWebsite(res.store.social_links?.website || '');
        setProdCurrency(res.store.currency_code || defaultCurrency);
        setProdCountry(res.store.country_code || defaultCountry);
      }
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [pushToast, defaultCountry, defaultCurrency, firstActiveCategoryId]);

  useEffect(() => {
    const prods = data?.products || [];
    setVidProductId((prev) => (prev && prods.some((p) => p.id === prev) ? prev : ''));
    setStoryProductId((prev) => (prev && prods.some((p) => p.id === prev) ? prev : ''));
  }, [data?.products]);

  useEffect(() => {
    if (activeCategories.length === 0) return;
    if (!activeCategories.some((c) => c.id === storeCategory)) {
      setStoreCategory(activeCategories[0].id);
    }
    if (!editingProdId && !activeCategories.some((c) => c.id === prodCategory)) {
      setProdCategory(
        data?.store?.category_id && activeCategories.some((c) => c.id === data.store!.category_id)
          ? data.store!.category_id
          : activeCategories[0].id
      );
    }
  }, [activeCategories, storeCategory, prodCategory, editingProdId, data?.store]);

  useEffect(() => {
    if (sellerInitialTab) {
      if (
        sellerInitialTab === 'store' ||
        sellerInitialTab === 'appearance' ||
        sellerInitialTab === 'delivery' ||
        sellerInitialTab === 'payment_settings' ||
        sellerInitialTab === 'discounts'
      ) {
        setTab('settings');
        setSettingsSubTab(sellerInitialTab);
      } else if (
        sellerInitialTab === 'customers' ||
        sellerInitialTab === 'reviews' ||
        sellerInitialTab === 'followers'
      ) {
        setTab('analytics');
        setAnalyticsSubTab(sellerInitialTab);
      } else if (sellerInitialTab === 'payments') {
        setTab('subscription');
      } else {
        setTab(sellerInitialTab);
      }
      setSellerInitialTab(null);
    }
  }, [sellerInitialTab, setSellerInitialTab]);

  useEffect(() => {
    if (user && (isMerchantUser(user) || isAdminUser(user))) {
      loadOverview();
    } else {
      setLoading(false);
    }
  }, [user, loadOverview]);

  // Debounced live username/slug check
  useEffect(() => {
    const trimmed = storeUsername.trim();
    if (!trimmed) {
      setUsernameCheck(null);
      return;
    }
    const timer = setTimeout(async () => {
      setCheckingUsername(true);
      try {
        const q = new URLSearchParams({ username: trimmed });
        if (data?.store?.id) q.set('storeId', data.store.id);
        const res = await apiFetch<UsernameCheckResult>(`/api/stores/check-username?${q.toString()}`);
        setUsernameCheck(res);
      } catch {
        setUsernameCheck(null);
      } finally {
        setCheckingUsername(false);
      }
    }, 320);
    return () => clearTimeout(timer);
  }, [storeUsername, data?.store?.id]);

  if (!user || (!isMerchantUser(user) && !isAdminUser(user))) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="text-2xl font-extrabold text-[#111111]">{t.nav.seller}</h1>
        <p className="text-sm text-neutral-600">
          {lang === 'ar'
            ? 'يرجى تسجيل الدخول بحساب تاجر لإدارة متجرك واشتراكاتك.'
            : 'Please sign in with a Merchant account to manage your store and subscriptions.'}
        </p>
        <button
          type="button"
          onClick={() => navigate('auth')}
          className="px-6 py-3 rounded-xl bg-[#FF5A1F] text-white text-sm font-bold cursor-pointer"
        >
          {t.nav.login}
        </button>
      </div>
    );
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const canonicalStoreUrl = data?.store
    ? buildCanonicalStoreUrl(origin, data.store.slug || data.store.id)
    : '';

  const handleCopyStoreUrl = async () => {
    if (!canonicalStoreUrl) return;
    try {
      await navigator.clipboard.writeText(canonicalStoreUrl);
      setCopiedStoreUrl(true);
      pushToast(t.share.copiedToast, 'success');
      setTimeout(() => setCopiedStoreUrl(false), 2200);
    } catch {
      pushToast(canonicalStoreUrl, 'info');
    }
  };

  const setCoverImage = (idx: number) => {
    setProdImages((prev) => {
      if (idx <= 0 || idx >= prev.length) return prev;
      const next = [...prev];
      const [picked] = next.splice(idx, 1);
      next.unshift(picked);
      return next;
    });
  };

  const moveProdImage = (idx: number, delta: -1 | 1) => {
    setProdImages((prev) => {
      const target = idx + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const removeProdImage = (idx: number) => {
    setProdImages((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSaveStore = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (savingStore) return;
    setSavingStore(true);
    try {
      const res = await apiFetch<{ store: Store }>('/api/seller/store', {
        method: 'POST',
        body: JSON.stringify({
          name: storeName || data?.store?.name || '',
          username: storeUsername,
          slug: storeUsername,
          category_id: storeCategory || firstActiveCategoryId,
          description: storeDesc,
          country_code: storeCountry,
          region: storeRegion,
          city: storeCity,
          currency_code: storeCurrency,
          whatsapp_phone: storeWhatsapp || data?.store?.whatsapp_phone || '',
          contact_email: storeContactEmail,
          social_links: {
            instagram: socialInstagram,
            tiktok: socialTiktok,
            facebook: socialFacebook,
            website: socialWebsite,
          },
          logo_url: storeLogo,
          banner_url: storeBanner,
          banner_position: bannerPosition,
        }),
      });
      if (res.store?.slug) {
        setStoreUsername(res.store.slug);
      }
      pushToast(lang === 'ar' ? 'تم حفظ بيانات المتجر بنجاح' : 'Store saved', 'success');
      bumpDataVersion();
      await loadOverview();
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setSavingStore(false);
    }
  };

  const resetProductForm = () => {
    setEditingProdId(null);
    setProdSku('');
    setProdCountry(data?.store?.country_code || defaultCountry);
    setProdAvailableCountries(['ALL']);
    setProdStatus('ACTIVE');
    setProdIsActive(true);
    setProdTitleAr('');
    setProdTitleFr('');
    setProdTitleEn('');
    setProdDescAr('');
    setProdPrice('');
    setProdCompareAtPrice('');
    setProdDiscount('0');
    setProdStock('10');
    setProdAutoRepublish(true);
    const defaultCat =
      data?.store?.category_id && activeCategories.some((c) => c.id === data.store!.category_id)
        ? data.store!.category_id
        : firstActiveCategoryId;
    setProdCategory(defaultCat);
    setProdAttributes({});
    setProdImages([]);
    setProdVideoUrl('');
    setProdCurrency(data?.store?.currency_code || defaultCurrency);
  };

  const startEditProduct = (p: Product) => {
    const pCur = p.currency_code || data?.store?.currency_code || defaultCurrency;
    setEditingProdId(p.id);
    setProdSku(p.sku || '');
    setProdCountry(p.country_code || data?.store?.country_code || defaultCountry);
    setProdAvailableCountries(
      Array.isArray(p.available_countries) && p.available_countries.length > 0 ? p.available_countries : ['ALL']
    );
    setProdStatus(p.status || (p.is_active ? 'ACTIVE' : 'HIDDEN'));
    setProdIsActive(p.is_active);
    setProdTitleAr(p.title_ar);
    setProdTitleFr(p.title_fr);
    setProdTitleEn(p.title_en);
    setProdDescAr(p.description_ar);
    setProdPrice(String(p.price_mad));
    setProdCompareAtPrice(p.compare_at_price ? String(p.compare_at_price) : '');
    setProdCurrency(pCur);
    setProdDiscount(String(p.discount_percent));
    setProdStock(String(p.stock));
    setProdAutoRepublish(p.auto_republish_on_restock !== false);
    setProdCategory(p.category_id || firstActiveCategoryId);
    setProdAttributes(p.attributes && typeof p.attributes === 'object' ? { ...p.attributes } : {});
    setProdImages(Array.isArray(p.images) ? [...p.images] : []);
    setProdVideoUrl(p.video_url || '');
    setTab('add_product');
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingProduct) return;
    const parsedPrice = Number(prodPrice);
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      pushToast(lang === 'ar' ? 'أدخل سعراً صحيحاً أكبر من 0' : 'Please enter a valid price above 0', 'error');
      return;
    }
    const parsedStock = Math.max(0, Math.floor(Number(prodStock) || 0));
    const parsedDiscount = Math.min(90, Math.max(0, Math.floor(Number(prodDiscount) || 0)));
    const parsedCompareAt = Number(prodCompareAtPrice);
    setSavingProduct(true);
    try {
      const payload = {
        category_id: prodCategory || firstActiveCategoryId,
        sku: prodSku.trim(),
        country_code: prodCountry,
        available_countries: prodAvailableCountries.length > 0 ? prodAvailableCountries : ['ALL'],
        status: prodStatus,
        is_active: prodStatus === 'HIDDEN' ? false : prodIsActive,
        title_ar: prodTitleAr.trim(),
        title_fr: (prodTitleFr || prodTitleAr).trim(),
        title_en: (prodTitleEn || prodTitleAr).trim(),
        description_ar: prodDescAr.trim(),
        price_mad: parsedPrice,
        compare_at_price: Number.isFinite(parsedCompareAt) && parsedCompareAt > parsedPrice ? parsedCompareAt : null,
        currency_code: prodCurrency,
        discount_percent: parsedDiscount,
        stock: parsedStock,
        auto_republish_on_restock: prodAutoRepublish,
        attributes: prodAttributes,
        images: prodImages.length > 0 ? prodImages : undefined,
        video_url: prodVideoUrl.trim() ? prodVideoUrl.trim() : null,
      };
      if (editingProdId) {
        await apiFetch(`/api/seller/products/${editingProdId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        pushToast(lang === 'ar' ? 'تم تحديث المنتج بنجاح' : 'Product updated', 'success');
      } else {
        await apiFetch('/api/seller/products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        pushToast(lang === 'ar' ? 'تم إضافة المنتج بنجاح' : 'Product added', 'success');
      }
      resetProductForm();
      bumpDataVersion();
      await loadOverview();
      setTab('products');
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setSavingProduct(false);
    }
  };

  const handleSaveInventoryStock = async (productId: string, publishNow?: boolean) => {
    const draft = inventoryDrafts[productId];
    if (!draft) return;
    setSavingStockId(productId);
    try {
      await apiFetch(`/api/seller/products/${productId}/stock`, {
        method: 'PATCH',
        body: JSON.stringify({
          stock: Math.max(0, Math.floor(Number(draft.stock) || 0)),
          auto_republish_on_restock: draft.autoRepublish,
          ...(publishNow ? { publish_now: true } : {}),
        }),
      });
      pushToast(lang === 'ar' ? 'تم تحديث المخزون بنجاح' : 'Inventory updated', 'success');
      bumpDataVersion();
      await loadOverview();
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setSavingStockId(null);
    }
  };

  const handleDeleteProduct = async (id: string) => {
    try {
      await apiFetch(`/api/seller/products/${id}`, { method: 'DELETE' });
      pushToast(lang === 'ar' ? 'تم حذف المنتج' : 'Product deleted', 'success');
      bumpDataVersion();
      await loadOverview();
    } catch (err: any) {
      pushToast(err.message, 'error');
    }
  };

  const resetVideoForm = () => {
    setEditingVideoId(null);
    setVidProductId('');
    setReelProdSearch('');
    setVidKind('reel');
    setVidTitle('');
    setVidDesc('');
    setVidUrl('');
    setVidCoverUrl('');
    setVidR2Key(null);
    setVidStreamUid(null);
    setVidPlaybackUrl(null);
    setVidAutoplay(true);
    setVidSound(false);
  };

  const startEditVideo = (v: ProductVideo) => {
    setEditingVideoId(v.id);
    setVidProductId(v.product_id || '');
    setReelProdSearch('');
    setVidKind(v.media_kind === 'video' ? 'video' : 'reel');
    setVidTitle(v.title_ar || v.title_en || '');
    setVidDesc(v.description_ar || v.description_en || '');
    setVidUrl(v.video_url || '');
    setVidCoverUrl(v.cover_url || v.poster_url || '');
    setVidR2Key(v.r2_key || null);
    setVidStreamUid(v.stream_uid || null);
    setVidPlaybackUrl(v.playback_url || null);
    setVidAutoplay(v.autoplay_default !== false);
    setVidSound(Boolean(v.sound_default));
  };

  const handleCreateVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingVideo) return;
    setSavingVideo(true);
    try {
      const derivedTitle = vidTitle.trim() || vidDesc.trim().slice(0, 60) || data?.store?.name || 'BAZAROOO Reel';
      const payload = {
        product_id: vidProductId || null,
        media_kind: vidKind,
        title_ar: derivedTitle,
        description_ar: vidDesc.trim(),
        description_fr: vidDesc.trim(),
        description_en: vidDesc.trim(),
        video_url: vidUrl || null,
        poster_url: vidCoverUrl || undefined,
        cover_url: vidCoverUrl || null,
        r2_key: vidR2Key,
        stream_uid: vidStreamUid,
        playback_url: vidPlaybackUrl,
        autoplay_default: vidAutoplay,
        sound_default: vidSound,
      };
      if (editingVideoId) {
        await apiFetch(`/api/seller/videos/${editingVideoId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        pushToast(lang === 'ar' ? 'تم تحديث الفيديو بنجاح' : 'Video updated', 'success');
      } else {
        await apiFetch('/api/seller/videos', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        pushToast(lang === 'ar' ? 'تم نشر الفيديو بنجاح' : 'Video published', 'success');
      }
      resetVideoForm();
      bumpDataVersion();
      await loadOverview();
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setSavingVideo(false);
    }
  };

  const handleDeleteVideo = async (videoId: string) => {
    try {
      await apiFetch(`/api/seller/videos/${videoId}`, { method: 'DELETE' });
      if (editingVideoId === videoId) resetVideoForm();
      pushToast(lang === 'ar' ? 'تم حذف الفيديو' : 'Video deleted', 'success');
      bumpDataVersion();
      await loadOverview();
    } catch (err: any) {
      pushToast(err.message, 'error');
    }
  };

  const handleUnlinkVideoProduct = async (videoId: string) => {
    try {
      await apiFetch(`/api/seller/videos/${videoId}`, {
        method: 'PUT',
        body: JSON.stringify({ product_id: null }),
      });
      if (editingVideoId === videoId) setVidProductId('');
      pushToast(t.feed.linkedProductRemoved, 'success');
      bumpDataVersion();
      await loadOverview();
    } catch (err: any) {
      pushToast(err.message, 'error');
    }
  };

  const handleCreateStory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!storyMediaUrl.trim()) {
      pushToast(lang === 'ar' ? 'يرجى رفع صورة أو فيديو للقصة' : 'Please upload a story image or video', 'error');
      return;
    }
    setPublishingStory(true);
    try {
      await apiFetch('/api/seller/stories', {
        method: 'POST',
        body: JSON.stringify({
          media_type: storyMediaType,
          media_url: storyMediaUrl.trim(),
          r2_key: storyR2Key,
          stream_uid: storyStreamUid,
          playback_url: storyPlaybackUrl,
          caption: storyCaption.trim(),
          product_id: storyProductId || null,
          duration_hours: storyDurationSelect,
        }),
      });
      setStoryMediaUrl('');
      setStoryR2Key(null);
      setStoryStreamUid(null);
      setStoryPlaybackUrl(null);
      setStoryCaption('');
      setStoryProductId('');
      setStoryDurationSelect(24);
      pushToast(lang === 'ar' ? 'تم نشر القصة بنجاح!' : 'Story published!', 'success');
      bumpDataVersion();
      await loadOverview();
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setPublishingStory(false);
    }
  };

  const handleDeleteStory = async (storyId: string) => {
    try {
      await apiFetch(`/api/seller/stories/${storyId}`, { method: 'DELETE' });
      pushToast(lang === 'ar' ? 'تم حذف القصة' : 'Story deleted', 'success');
      bumpDataVersion();
      await loadOverview();
    } catch (err: any) {
      pushToast(err.message, 'error');
    }
  };

  const handleResubmitProof = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resubmitId || !resubmitFile) return;
    const fd = new FormData();
    fd.append('proof', resubmitFile);
    try {
      await apiFetch(`/api/seller/subscriptions/bank-transfer/${resubmitId}/resubmit`, {
        method: 'POST',
        body: fd,
      });
      setResubmitId(null);
      setResubmitFile(null);
      pushToast(lang === 'ar' ? 'تم إرسال الوصل الجديد للمراجعة' : 'New proof submitted', 'success');
      await loadOverview();
    } catch (err: any) {
      pushToast(err.message, 'error');
    }
  };

  const countryCities = cities.filter((c) => c.country_code === storeCountry);
  const linkedPreviewProduct = data?.products.find((p) => p.id === storyProductId) || null;
  const activeStoriesList = (data?.stories || []).filter((s) => !s.is_expired && !s.is_suspended && s.is_active);
  const archivedStoriesList = (data?.stories || []).filter((s) => s.is_expired || s.is_suspended || !s.is_active);

  const stockAlertCount = (data?.stockStats?.outOfStockCount || 0) + (data?.stockStats?.lowStockCount || 0);
  const filteredProducts = (data?.products || []).filter((p) => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return true;
    return `${p.title_ar} ${p.title_fr} ${p.title_en} ${p.sku || ''}`.toLowerCase().includes(q);
  });

  // Streamlined YouCan-inspired sidebar navigation
  const tabs: Array<{ id: SellerTab; label: string; icon: any; badge?: number }> = [
    { id: 'overview', label: t.seller.sections.overview, icon: BarChart3 },
    { id: 'products', label: t.seller.sections.products, icon: Package, badge: data?.products.length },
    { id: 'add_product', label: lang === 'ar' ? 'إضافة منتج' : 'Add Product', icon: Plus },
    { id: 'orders', label: t.seller.sections.orders, icon: ShoppingCart, badge: data?.orders.length },
    { id: 'inventory', label: lang === 'ar' ? 'المخزون' : 'Inventory', icon: Layers, badge: stockAlertCount },
    { id: 'videos', label: t.seller.sections.videos, icon: Film, badge: data?.videos.length },
    { id: 'stories', label: t.seller.sections.stories, icon: Sparkles, badge: activeStoriesList.length },
    { id: 'settings', label: lang === 'ar' ? 'الإعدادات' : 'Settings', icon: Settings },
    { id: 'analytics', label: lang === 'ar' ? 'التحليلات والعملاء' : 'Analytics', icon: Globe },
    { id: 'subscription', label: t.seller.sections.subscription, icon: CreditCard },
  ];

  const bannerObjectClass =
    bannerPosition === 'top' ? 'object-top' : bannerPosition === 'bottom' ? 'object-bottom' : 'object-center';

  return (
    <div className="max-w-7xl mx-auto px-4 md:px-6 py-6 md:py-8 pb-24 lg:pb-16 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-bold text-[#FF5A1F] tracking-wide">
            BAZAROOO · {t.seller.title}
          </p>
          <h1 className="text-2xl md:text-3xl font-extrabold text-[#111111] truncate">{t.nav.seller}</h1>
          <p className="text-xs md:text-sm text-neutral-500 mt-1 truncate">
            {data?.store
              ? `${data.store.name} · @${data.store.slug || data.store.username} (${data.store.country_code} · ${data.store.currency_code})`
              : user.full_name}{' '}
            · {user.email}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {data?.store && (
            <>
              <button
                type="button"
                onClick={handleCopyStoreUrl}
                className="px-3 py-2 rounded-xl border border-neutral-200 bg-white hover:border-[#FF5A1F] font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                {copiedStoreUrl ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 text-[#FF5A1F]" />}
                <span>{copiedStoreUrl ? t.common.copied : t.common.copyStoreLink}</span>
              </button>
              <button
                type="button"
                onClick={() => navigate('stores', { storeId: data.store!.slug || data.store!.id })}
                className="px-3.5 py-2 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{t.common.openStore}</span>
              </button>
            </>
          )}
          <span
            className={`px-2.5 py-1.5 rounded-lg font-bold font-mono-num ${
              data?.subscription?.status === 'Active'
                ? 'bg-emerald-100 text-emerald-800'
                : data?.subscription?.status === 'Pending'
                  ? 'bg-amber-100 text-amber-800'
                  : data?.subscription?.status === 'Rejected'
                    ? 'bg-red-100 text-red-800'
                    : 'bg-neutral-200 text-neutral-700'
            }`}
          >
            {data?.subscription?.status || 'None'}
          </span>
        </div>
      </div>

      {/* Responsive Layout: Desktop Sidebar + Mobile Horizontal Tab Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Mobile & Tablet Horizontal Scroll Tabs */}
        <div className="lg:hidden flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-2 border-b border-neutral-200">
          {tabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active ? 'bg-[#111111] text-white' : 'bg-white border border-neutral-200 text-neutral-700 hover:bg-neutral-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono-num font-bold ${
                      active ? 'bg-[#FF5A1F] text-white' : 'bg-neutral-100 text-neutral-600'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Desktop Sidebar Navigation */}
        <aside className="hidden lg:block lg:col-span-3 bg-white rounded-2xl border border-neutral-200 p-2.5 space-y-1 sticky top-20">
          {tabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                  active ? 'bg-[#111111] text-white' : 'text-neutral-700 hover:bg-neutral-100'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#FF5A1F]' : 'text-neutral-500'}`} />
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono-num font-bold shrink-0 ${
                      active ? 'bg-[#FF5A1F] text-white' : 'bg-neutral-100 text-neutral-600'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </aside>

        {/* Main Content Area */}
        <div className="lg:col-span-9 min-w-0 space-y-6">
          {loading ? (
            <div className="bg-white rounded-2xl border border-neutral-200 p-12 text-center text-sm text-neutral-500">
              {t.common.loading}
            </div>
          ) : (
            <>
              {/* Subscription Expired Alert Banner */}
              {data?.subscription?.status === 'Expired' && (
                <div
                  data-testid="seller-subscription-expired-banner"
                  className="bg-red-50 border border-red-200 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                    <div className="space-y-1 min-w-0">
                      <h2 className="text-sm font-extrabold text-red-900">
                        {t.seller.subscriptionExpiredTitle}
                      </h2>
                      <p className="text-xs text-red-800 leading-relaxed">
                        {t.seller.subscriptionExpiredDesc}
                      </p>
                      {(tab === 'add_product' || tab === 'videos' || tab === 'stories') && (
                        <p className="text-[11px] font-bold text-red-700 pt-0.5">
                          {lang === 'ar'
                            ? 'ملاحظة: المنتجات والفيديوهات والقصص الجديدة ستظهر للعامة فور تجديد الاشتراك.'
                            : 'Note: Products, videos, and stories will become visible to shoppers immediately after renewal.'}
                        </p>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid="seller-renew-now-btn"
                    onClick={() => setTab('subscription')}
                    className="px-4 py-2.5 rounded-xl bg-[#FF5A1F] hover:bg-orange-600 text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                  >
                    {t.seller.renewNow}
                  </button>
                </div>
              )}

              {/* 1. OVERVIEW */}
              {tab === 'overview' && data && (
                <div className="space-y-6">
                  {/* Canonical Store Link Card */}
                  {data.store && (
                    <div className="bg-[#111111] text-white rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
                      <div className="min-w-0 space-y-1">
                        <p className="text-[11px] text-[#FF5A1F] font-bold uppercase tracking-wider">
                          {lang === 'ar' ? 'رابط متجرك المباشر على BAZAROOO' : 'Your Live BAZAROOO Store URL'}
                        </p>
                        <p dir="ltr" className="text-sm font-code text-white truncate">
                          {canonicalStoreUrl}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleCopyStoreUrl}
                          className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          {copiedStoreUrl ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{lang === 'ar' ? 'نسخ رابط متجري' : 'Copy Store Link'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setSharePayload({
                              targetType: 'store',
                              targetId: data.store!.id,
                              title: data.store!.name,
                              subtitle: data.store!.description,
                              path: `/store/${data.store!.slug || data.store!.id}`,
                              countryCode: data.store!.country_code,
                            })
                          }
                          className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          <span>{lang === 'ar' ? 'مشاركة متجري' : 'Share Store'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate('stores', { storeId: data.store!.slug || data.store!.id })}
                          className="px-3.5 py-2 rounded-xl bg-[#FF5A1F] hover:bg-orange-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>{lang === 'ar' ? 'فتح صفحة متجري' : 'Open Store'}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* KPI Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                    {[
                      { label: t.seller.sections.products, val: data.metrics.totalProducts.toLocaleString() },
                      {
                        label: lang === 'ar' ? 'المخزون المتاح' : 'Available Stock',
                        val: (data.metrics.availableStockUnits ?? 0).toLocaleString(),
                      },
                      { label: t.seller.sections.orders, val: data.metrics.totalOrders.toLocaleString() },
                      {
                        label: lang === 'ar' ? 'طلبات اليوم' : 'Today Orders',
                        val: (data.metrics.todayOrdersCount ?? 0).toLocaleString(),
                      },
                      {
                        label: lang === 'ar' ? 'طلبات قيد التنفيذ' : 'Pending Orders',
                        val: (data.metrics.pendingOrdersCount ?? 0).toLocaleString(),
                      },
                      {
                        label: lang === 'ar' ? 'طلبات مكتملة' : 'Completed Orders',
                        val: (data.metrics.completedOrdersCount ?? 0).toLocaleString(),
                      },
                      {
                        label: lang === 'ar' ? 'إجمالي الإيرادات' : 'Total Revenue',
                        val:
                          Object.entries(data.metrics.totalRevenueByCurrency || {}).length > 0
                            ? Object.entries(data.metrics.totalRevenueByCurrency || {})
                                .map(([cur, amt]) => formatMoney(amt, cur, currencies, lang))
                                .join(' · ')
                            : formatMoney(0, data.store?.currency_code || defaultCurrency, currencies, lang),
                      },
                      { label: lang === 'ar' ? 'مشاهدات الفيديو' : 'Video Views', val: data.metrics.videoViews.toLocaleString() },
                      { label: lang === 'ar' ? 'مشاهدات القصص' : 'Story Views', val: (data.metrics.storyViews || 0).toLocaleString() },
                      { label: lang === 'ar' ? 'القصص النشطة' : 'Active Stories', val: (data.metrics.activeStories || 0).toLocaleString() },
                      { label: lang === 'ar' ? 'زيارات المتجر' : 'Store Visits', val: data.metrics.storeVisits.toLocaleString() },
                      {
                        label: t.seller.sections.followers,
                        val: (data.metrics.followersCount || data.store?.followers_count || 0).toLocaleString(),
                      },
                      { label: lang === 'ar' ? 'المفضلة' : 'Favorites', val: data.metrics.favorites.toLocaleString() },
                    ].map((kpi, idx) => (
                      <div key={idx} className="bg-white rounded-2xl border border-neutral-200 p-4">
                        <p className="text-xs text-neutral-500">{kpi.label}</p>
                        <p className="text-xl font-extrabold text-[#111111] font-mono-num mt-1 truncate">
                          {kpi.val}
                        </p>
                      </div>
                    ))}
                  </div>

                  {/* Inventory Stock Alerts */}
                  {data.stockStats && (data.stockStats.outOfStockCount > 0 || data.stockStats.lowStockCount > 0) && (
                    <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <AlertCircle className="w-5 h-5 text-amber-700 shrink-0" />
                        <div className="text-xs text-amber-950 space-y-0.5">
                          <p className="font-bold">
                            {lang === 'ar'
                              ? `تنبيهات المخزون (${data.stockStats.outOfStockCount} نفد · ${data.stockStats.lowStockCount} منخفض)`
                              : `Inventory Alerts (${data.stockStats.outOfStockCount} out of stock · ${data.stockStats.lowStockCount} low stock)`}
                          </p>
                          <p className="text-amber-800">
                            {t.seller.lowStockThresholdLabel}: {data.stockStats.lowStockThreshold}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setTab('inventory')}
                        className="px-3.5 py-2 rounded-xl bg-amber-900 text-white text-xs font-bold cursor-pointer"
                      >
                        {lang === 'ar' ? 'تحديث المخزون' : 'Manage Inventory'}
                      </button>
                    </div>
                  )}

                  {/* SALES BY COUNTRY */}
                  <div className="bg-white rounded-2xl border border-neutral-200 p-5 md:p-6 space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h2 className="text-base font-bold text-[#111111] flex items-center gap-2">
                          <Globe className="w-4 h-4 text-[#FF5A1F]" />
                          <span>{t.seller.salesByCountry}</span>
                        </h2>
                        <p className="text-xs text-neutral-500 mt-0.5">
                          {lang === 'ar'
                            ? 'توزيع الطلبات والإيرادات وحالات الطلب حسب دولة الشحن'
                            : 'Orders, revenue per currency, and status breakdown by shipping country'}
                        </p>
                      </div>
                    </div>

                    {(!data.salesByCountry || data.salesByCountry.length === 0) ? (
                      <p className="text-xs text-neutral-500 py-2">{t.common.noResults}</p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-start">
                          <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                            <tr>
                              <th className="p-3 text-start">{t.common.country}</th>
                              <th className="p-3 text-start">{t.seller.sections.orders}</th>
                              <th className="p-3 text-start">{lang === 'ar' ? 'الإيرادات' : 'Revenue'}</th>
                              <th className="p-3 text-start">{lang === 'ar' ? 'توزيع الحالات' : 'Status Breakdown'}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-neutral-100">
                            {data.salesByCountry.map((row) => {
                              const cObj = countries.find((c) => c.code === row.country_code);
                              const cLabel = cObj
                                ? getLocalizedText(lang, cObj.name_ar, cObj.name_fr, cObj.name_en)
                                : row.country_code;
                              const revEntries = Object.entries(row.revenue_by_currency || {});
                              return (
                                <tr key={row.country_code}>
                                  <td className="p-3 font-bold text-[#111111]">
                                    {getCountryFlagEmoji(row.country_code)} {cLabel} ({row.country_code})
                                  </td>
                                  <td className="p-3 font-mono-num">
                                    {row.orders_count} ({row.active_orders_count} {lang === 'ar' ? 'نشط' : 'active'})
                                  </td>
                                  <td className="p-3 font-mono-num font-bold text-[#FF5A1F]">
                                    {revEntries.length > 0
                                      ? revEntries
                                          .map(([cur, amt]) => formatMoney(amt, cur, currencies, lang))
                                          .join(' · ')
                                      : '—'}
                                  </td>
                                  <td className="p-3 font-mono-num text-[11px] text-neutral-600">
                                    {Object.entries(row.status_breakdown || {})
                                      .filter(([, cnt]) => cnt > 0)
                                      .map(([stKey, cnt]) => `${stKey}: ${cnt}`)
                                      .join(' · ') || '—'}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* SHARE ANALYTICS SECTION */}
                  <div className="bg-white rounded-2xl border border-neutral-200 p-5 md:p-6 space-y-4">
                    <div>
                      <h2 className="text-base font-bold text-[#111111] flex items-center gap-2">
                        <Share2 className="w-4 h-4 text-[#FF5A1F]" />
                        <span>
                          {lang === 'ar'
                            ? 'تحليلات المشاركة الاجتماعية'
                            : lang === 'fr'
                              ? 'Analytique de partage social'
                              : 'Social Share Analytics'}
                        </span>
                      </h2>
                      <p className="text-xs text-neutral-500 mt-0.5">
                        {lang === 'ar'
                          ? 'عدد نقرات المشاركة المسجلة من المتجر والمنتجات والفيديوهات'
                          : 'Recorded share clicks initiated across your store, products, and videos'}
                      </p>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div className="p-4 rounded-xl bg-[#111111] text-white">
                        <p className="text-xs text-neutral-300">
                          {lang === 'ar' ? 'إجمالي المشاركات' : 'Total Share Clicks'}
                        </p>
                        <p className="text-2xl font-extrabold font-mono-num text-[#FF5A1F] mt-1">
                          {data.shareAnalytics?.totalShares || 0}
                        </p>
                      </div>
                      <div className="p-4 rounded-xl bg-neutral-50 border border-neutral-200">
                        <p className="text-xs text-neutral-500">
                          {lang === 'ar' ? 'مشاركات المنتجات' : 'Product Shares'}
                        </p>
                        <p className="text-2xl font-extrabold font-mono-num text-[#111111] mt-1">
                          {data.shareAnalytics?.productShares || 0}
                        </p>
                      </div>
                      <div className="p-4 rounded-xl bg-neutral-50 border border-neutral-200">
                        <p className="text-xs text-neutral-500">
                          {lang === 'ar' ? 'مشاركات المتجر' : 'Store Shares'}
                        </p>
                        <p className="text-2xl font-extrabold font-mono-num text-[#111111] mt-1">
                          {data.shareAnalytics?.storeShares || 0}
                        </p>
                      </div>
                      <div className="p-4 rounded-xl bg-neutral-50 border border-neutral-200">
                        <p className="text-xs text-neutral-500">
                          {lang === 'ar' ? 'مشاركات الفيديو' : 'Video Shares'}
                        </p>
                        <p className="text-2xl font-extrabold font-mono-num text-[#111111] mt-1">
                          {data.shareAnalytics?.videoShares || 0}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-2 pt-1">
                      {(Object.keys(PLATFORM_LABELS) as SharePlatform[]).map((plat) => (
                        <div
                          key={plat}
                          className="p-2.5 rounded-xl bg-neutral-50 border border-neutral-100 text-center"
                        >
                          <p className="text-[11px] text-neutral-500 truncate">{PLATFORM_LABELS[plat]}</p>
                          <p className="text-sm font-extrabold font-mono-num text-[#111111] mt-0.5">
                            {data.shareAnalytics?.byPlatform?.[plat] || 0}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Subscription & Quick Actions */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-3">
                      <h2 className="text-base font-bold text-[#111111]">
                        {lang === 'ar' ? 'ملخص الاشتراك الحالي' : 'Current Subscription'}
                      </h2>
                      {data.subscription && data.plan ? (
                        <div className="space-y-2 text-sm">
                          <p>
                            <span className="text-neutral-500">{lang === 'ar' ? 'الباقة:' : 'Plan:'}</span>{' '}
                            <span className="font-bold">
                              {getLocalizedText(lang, data.plan.name_ar, data.plan.name_fr, data.plan.name_en)}
                            </span>
                            {data.subscription.billing_interval && (
                              <span className="ms-2 px-2 py-0.5 rounded-md bg-neutral-100 text-[11px] font-mono-num font-semibold text-neutral-700">
                                {data.subscription.billing_interval === 'annual'
                                  ? lang === 'ar' ? 'سنوي' : 'Annual'
                                  : lang === 'ar' ? 'شهري' : 'Monthly'}
                              </span>
                            )}
                          </p>
                          <p>
                            <span className="text-neutral-500">{lang === 'ar' ? 'الحالة:' : 'Status:'}</span>{' '}
                            <span className="font-mono-num font-bold">{data.subscription.status}</span>
                          </p>
                          <p>
                            <span className="text-neutral-500">{lang === 'ar' ? 'حد المنتجات:' : 'Product limit:'}</span>{' '}
                            <span className="font-mono-num">
                              {data.products.length} / {data.plan.max_products}
                            </span>
                          </p>
                          {data.subscription.expires_at && (
                            <p>
                              <span className="text-neutral-500">{lang === 'ar' ? 'تاريخ الانتهاء:' : 'Expires:'}</span>{' '}
                              <span className="font-mono-num">{data.subscription.expires_at.slice(0, 10)}</span>
                            </p>
                          )}
                          {(data.subscription.status === 'Active' || data.subscription.status === 'Pending') && (
                            <div className="pt-2">
                              <button
                                type="button"
                                data-testid="seller-cancel-subscription-btn"
                                onClick={async () => {
                                  try {
                                    await apiFetch(`/api/seller/subscriptions/${data.subscription!.id}/cancel`, {
                                      method: 'POST',
                                    });
                                    pushToast(
                                      lang === 'ar' ? 'تم إلغاء الاشتراك بنجاح' : 'Subscription cancelled',
                                      'info'
                                    );
                                    await loadOverview();
                                  } catch (err: any) {
                                    pushToast(err.message, 'error');
                                  }
                                }}
                                className="px-3.5 py-1.5 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 text-xs font-bold cursor-pointer"
                              >
                                {lang === 'ar' ? 'إلغاء الاشتراك' : lang === 'fr' ? 'Annuler l’abonnement' : 'Cancel Subscription'}
                              </button>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-3">
                          <p className="text-sm text-neutral-600">
                            {lang === 'ar'
                              ? 'لا يوجد اشتراك نشط حالياً. اختر باقة لتفعيل نشر المنتجات.'
                              : 'No active subscription yet. Choose a plan to publish products.'}
                          </p>
                          <button
                            type="button"
                            onClick={() => setTab('subscription')}
                            className="px-4 py-2 rounded-xl bg-[#FF5A1F] text-white text-xs font-bold cursor-pointer"
                          >
                            {t.nav.plans}
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-3">
                      <h2 className="text-base font-bold text-[#111111]">
                        {lang === 'ar' ? 'اختصارات سريعة' : 'Quick Actions'}
                      </h2>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            resetProductForm();
                            setTab('add_product');
                          }}
                          className="px-3.5 py-2 rounded-xl bg-[#FF5A1F] text-white text-xs font-bold cursor-pointer flex items-center gap-1.5"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{lang === 'ar' ? 'إضافة منتج' : 'Add Product'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setTab('stories')}
                          className="px-3.5 py-2 rounded-xl bg-[#111111] text-white text-xs font-bold cursor-pointer flex items-center gap-1.5"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-[#FF5A1F]" />
                          <span>{t.stories.addStory}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setTab('inventory')}
                          className="px-3.5 py-2 rounded-xl border border-neutral-200 text-xs font-semibold hover:bg-neutral-100 cursor-pointer"
                        >
                          {lang === 'ar' ? 'المخزون' : 'Inventory'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSettingsSubTab('appearance');
                            setTab('settings');
                          }}
                          className="px-3.5 py-2 rounded-xl border border-neutral-200 text-xs font-semibold hover:bg-neutral-100 cursor-pointer"
                        >
                          {t.seller.sections.appearance}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSettingsSubTab('store');
                            setTab('settings');
                          }}
                          className="px-3.5 py-2 rounded-xl border border-neutral-200 text-xs font-semibold hover:bg-neutral-100 cursor-pointer"
                        >
                          {t.seller.sections.settings}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* 2. STORE BASIC PROFILE */}
              {tab === 'store' && (
                <form
                  onSubmit={handleSaveStore}
                  className="bg-white rounded-2xl border border-neutral-200 p-5 md:p-6 space-y-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-neutral-100">
                    <h2 className="text-lg font-bold text-[#111111]">
                      {data?.store
                        ? lang === 'ar' ? 'إعدادات المتجر العالمي' : 'Global Store Profile'
                        : lang === 'ar' ? 'إنشاء متجرك على BAZAROOO' : 'Create Your Store on BAZAROOO'}
                    </h2>
                    {data?.store && (
                      <button
                        type="button"
                        onClick={() => navigate('stores', { storeId: data.store!.slug || data.store!.id })}
                        className="px-4 py-2 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>{t.common.openStore}</span>
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-neutral-600 mb-1">
                        {lang === 'ar' ? 'اسم المتجر' : 'Store Name'}
                      </label>
                      <input
                        type="text"
                        required
                        value={storeName}
                        onChange={(e) => setStoreName(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-neutral-600 mb-1">
                        {lang === 'ar' ? 'التصنيف الرئيسي' : 'Store Category'}
                      </label>
                      <select
                        value={storeCategory}
                        onChange={(e) => setStoreCategory(e.target.value)}
                        className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-xl bg-white"
                      >
                        {activeCategories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {getLocalizedText(lang, c.name_ar, c.name_fr, c.name_en)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-neutral-600 mb-1">
                        {t.common.country}
                      </label>
                      <select
                        value={storeCountry}
                        onChange={(e) => {
                          const nextCode = e.target.value;
                          setStoreCountry(nextCode);
                          const matched = countries.find((c) => c.code === nextCode);
                          if (matched && !data?.store) {
                            setStoreCurrency(matched.default_currency);
                          }
                        }}
                        className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-xl bg-white"
                      >
                        {countries.map((c) => (
                          <option key={c.code} value={c.code}>
                            {getLocalizedText(lang, c.name_ar, c.name_fr, c.name_en)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-neutral-600 mb-1">
                        {t.common.region}
                      </label>
                      <input
                        type="text"
                        value={storeRegion}
                        onChange={(e) => setStoreRegion(e.target.value)}
                        className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-neutral-600 mb-1">
                        {t.product.city}
                      </label>
                      <input
                        type="text"
                        required
                        list="seller-country-cities"
                        value={storeCity}
                        onChange={(e) => setStoreCity(e.target.value)}
                        className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-xl"
                      />
                      <datalist id="seller-country-cities">
                        {countryCities.map((c) => (
                          <option key={c.id} value={getLocalizedText(lang, c.name_ar, c.name_fr, c.name_en)} />
                        ))}
                      </datalist>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-neutral-600 mb-1">
                        {t.common.currency}
                      </label>
                      <select
                        value={storeCurrency}
                        onChange={(e) => setStoreCurrency(e.target.value)}
                        className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-xl bg-white font-mono-num"
                      >
                        {currencies.map((cur) => (
                          <option key={cur.code} value={cur.code}>
                            {cur.code} ({cur.symbol_en})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-neutral-600 mb-1">
                        WhatsApp
                      </label>
                      <input
                        type="tel"
                        required
                        dir="ltr"
                        value={storeWhatsapp}
                        onChange={(e) => setStoreWhatsapp(e.target.value)}
                        placeholder="+212600000000 / +971500000000"
                        className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-xl font-mono-num text-start"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-neutral-600 mb-1">
                        {lang === 'ar' ? 'بريد التواصل (اختياري)' : 'Contact Email (Optional)'}
                      </label>
                      <input
                        type="email"
                        dir="ltr"
                        value={storeContactEmail}
                        onChange={(e) => setStoreContactEmail(e.target.value)}
                        placeholder="contact@yourstore.com"
                        className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-xl text-start"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-neutral-600 mb-1">
                      {lang === 'ar' ? 'وصف المتجر' : 'Description'}
                    </label>
                    <textarea
                      rows={3}
                      value={storeDesc}
                      onChange={(e) => setStoreDesc(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-xl"
                    />
                  </div>

                  {/* Social Links */}
                  <div className="space-y-2 pt-2 border-t border-neutral-100">
                    <p className="text-xs font-semibold text-neutral-600">
                      {lang === 'ar' ? 'روابط التواصل الاجتماعي' : 'Social Media Links'}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="url"
                        dir="ltr"
                        placeholder="https://instagram.com/yourstore"
                        value={socialInstagram}
                        onChange={(e) => setSocialInstagram(e.target.value)}
                        className="px-3.5 py-2 text-xs border border-neutral-300 rounded-xl font-code text-start"
                      />
                      <input
                        type="url"
                        dir="ltr"
                        placeholder="https://tiktok.com/@yourstore"
                        value={socialTiktok}
                        onChange={(e) => setSocialTiktok(e.target.value)}
                        className="px-3.5 py-2 text-xs border border-neutral-300 rounded-xl font-code text-start"
                      />
                      <input
                        type="url"
                        dir="ltr"
                        placeholder="https://facebook.com/yourstore"
                        value={socialFacebook}
                        onChange={(e) => setSocialFacebook(e.target.value)}
                        className="px-3.5 py-2 text-xs border border-neutral-300 rounded-xl font-code text-start"
                      />
                      <input
                        type="url"
                        dir="ltr"
                        placeholder="https://yourstore.com"
                        value={socialWebsite}
                        onChange={(e) => setSocialWebsite(e.target.value)}
                        className="px-3.5 py-2 text-xs border border-neutral-300 rounded-xl font-code text-start"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={savingStore}
                    className="px-6 py-2.5 rounded-xl bg-[#FF5A1F] hover:bg-orange-600 disabled:opacity-60 text-white text-sm font-bold cursor-pointer"
                  >
                    {savingStore ? t.common.loading : t.common.save}
                  </button>
                </form>
              )}

              {/* 2. PRODUCTS LIST */}
              {tab === 'products' && data && (
                <div className="space-y-4">
                  <div className="bg-white rounded-2xl border border-neutral-200 p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="relative flex-1 min-w-[200px]">
                      <Search className="w-4 h-4 text-neutral-400 absolute top-1/2 -translate-y-1/2 start-3" />
                      <input
                        type="search"
                        value={productSearch}
                        onChange={(e) => setProductSearch(e.target.value)}
                        placeholder={lang === 'ar' ? 'بحث في منتجات المتجر أو SKU...' : 'Search products or SKU...'}
                        className="w-full ps-9 pe-3 py-2 text-xs border border-neutral-200 rounded-xl bg-neutral-50 focus:bg-white focus:border-[#FF5A1F] outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        resetProductForm();
                        setTab('add_product');
                      }}
                      className="px-4 py-2 rounded-xl bg-[#FF5A1F] hover:bg-orange-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'إضافة منتج جديد' : 'Add Product'}</span>
                    </button>
                  </div>

                  {filteredProducts.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-neutral-200 p-10 text-center text-sm text-neutral-500">
                      {t.common.noResults}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {filteredProducts.map((p) => {
                        const pCur = p.currency_code || data.store?.currency_code || defaultCurrency;
                        const stockStatus = getProductStockStatus(
                          p.stock,
                          data.stockStats?.lowStockThreshold ?? 5
                        );
                        return (
                          <div
                            key={p.id}
                            className="bg-white rounded-2xl border border-neutral-200 p-4 flex flex-wrap items-center justify-between gap-4"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="relative w-16 h-16 rounded-xl overflow-hidden bg-neutral-100 shrink-0">
                                <ProductImage src={p.images[0]} alt={p.title_ar} className="w-full h-full object-cover" />
                                {p.images.length > 1 && (
                                  <span className="absolute bottom-1 end-1 px-1.5 py-0.5 rounded bg-black/75 text-white text-[10px] font-mono-num font-bold">
                                    +{p.images.length - 1}
                                  </span>
                                )}
                              </div>
                              <div className="min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className="text-sm font-bold text-[#111111] truncate">
                                    {getLocalizedText(lang, p.title_ar, p.title_fr, p.title_en)}
                                  </p>
                                  {stockStatus === 'out_of_stock' ? (
                                    <span className="px-2 py-0.5 rounded bg-red-100 text-red-700 text-[10px] font-bold">
                                      {t.common.hiddenOutOfStock}
                                    </span>
                                  ) : stockStatus === 'low_stock' ? (
                                    <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                                      {t.common.lowStock}
                                    </span>
                                  ) : (
                                    <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 text-[10px] font-bold">
                                      {t.common.inStock}
                                    </span>
                                  )}
                                  {!p.is_active && (
                                    <span className="px-2 py-0.5 rounded bg-neutral-200 text-neutral-700 text-[10px] font-bold">
                                      {lang === 'ar' ? 'مخفي' : 'Hidden'}
                                    </span>
                                  )}
                                  {p.video_url && (
                                    <span className="px-2 py-0.5 rounded bg-orange-50 text-[#FF5A1F] text-[10px] font-bold inline-flex items-center gap-1">
                                      <Video className="w-3 h-3" />
                                      <span>{lang === 'ar' ? 'فيديو' : 'Video'}</span>
                                    </span>
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500 font-mono-num">
                                  <span className="font-bold text-[#111111]">
                                    {formatMoney(p.price_mad, pCur, currencies, lang)}
                                  </span>
                                  {p.compare_at_price && p.compare_at_price > p.price_mad && (
                                    <span className="line-through text-neutral-400">
                                      {formatMoney(p.compare_at_price, pCur, currencies, lang)}
                                    </span>
                                  )}
                                  <span>
                                    · {t.common.stockAvailable}: {p.stock}
                                  </span>
                                  {p.sku ? <span>· {p.sku}</span> : null}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await apiFetch(`/api/seller/products/${p.id}`, {
                                      method: 'PUT',
                                      body: JSON.stringify({ is_active: !p.is_active }),
                                    });
                                    bumpDataVersion();
                                    await loadOverview();
                                  } catch (err: any) {
                                    pushToast(err.message, 'error');
                                  }
                                }}
                                className="px-2.5 py-1.5 rounded-lg border border-neutral-200 text-[11px] font-semibold text-neutral-700 hover:bg-neutral-100 cursor-pointer"
                              >
                                {p.is_active ? (lang === 'ar' ? 'إخفاء' : 'Pause') : (lang === 'ar' ? 'تفعيل' : 'Activate')}
                              </button>
                              <button
                                type="button"
                                onClick={() => startEditProduct(p)}
                                aria-label={`Edit ${p.title_ar}`}
                                className="p-2 rounded-lg text-neutral-700 hover:bg-neutral-100 cursor-pointer"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteProduct(p.id)}
                                aria-label={`Delete ${p.title_ar}`}
                                className="p-2 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* 3. ADD / EDIT PRODUCT (YouCan-Style Full Media Gallery + Video Uploader) */}
              {tab === 'add_product' && data && (
                <form
                  onSubmit={handleSaveProduct}
                  className="bg-white rounded-2xl border border-neutral-200 p-5 md:p-6 space-y-6"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-neutral-100">
                    <div>
                      <h2 className="text-lg font-extrabold text-[#111111] flex items-center gap-2">
                        <Plus className="w-5 h-5 text-[#FF5A1F]" />
                        <span>
                          {editingProdId
                            ? lang === 'ar' ? 'تعديل المنتج' : 'Edit Product'
                            : lang === 'ar' ? 'إضافة منتج جديد' : 'Add New Product'}
                        </span>
                      </h2>
                      <p className="text-xs text-neutral-500 mt-0.5">
                        {lang === 'ar'
                          ? 'أضف عدة صور مع اختيار الصورة الرئيسية وفيديو اختياري للمنتج.'
                          : 'Upload multiple photos, set the cover photo, and attach an optional product video.'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {editingProdId && (
                        <button
                          type="button"
                          onClick={resetProductForm}
                          className="px-3 py-1.5 rounded-xl border border-neutral-200 text-xs font-semibold text-neutral-600 hover:bg-neutral-100 cursor-pointer"
                        >
                          {lang === 'ar' ? 'منتج جديد' : 'New Product'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setTab('products')}
                        className="px-3 py-1.5 rounded-xl border border-neutral-200 text-xs font-semibold text-neutral-700 hover:bg-neutral-100 cursor-pointer"
                      >
                        {t.seller.sections.products}
                      </button>
                    </div>
                  </div>

                  {!data.store && (
                    <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
                      <span>
                        {lang === 'ar'
                          ? 'يرجى إنشاء متجرك أولاً من الإعدادات قبل نشر المنتجات.'
                          : 'Create your store in Settings before publishing products.'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSettingsSubTab('store');
                          setTab('settings');
                        }}
                        className="px-3.5 py-1.5 rounded-lg bg-[#111111] text-white font-bold cursor-pointer"
                      >
                        {lang === 'ar' ? 'إعداد المتجر' : 'Setup Store'}
                      </button>
                    </div>
                  )}

                  {/* Basic Info */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="md:col-span-2">
                      <label className="block text-xs font-semibold text-neutral-700 mb-1">
                        {lang === 'ar' ? 'اسم المنتج (بالعربية)' : 'Product Name (AR)'}
                      </label>
                      <input
                        type="text"
                        required
                        value={prodTitleAr}
                        onChange={(e) => setProdTitleAr(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-neutral-600 mb-1">Title (FR)</label>
                      <input
                        type="text"
                        placeholder="Title (FR)"
                        value={prodTitleFr}
                        onChange={(e) => setProdTitleFr(e.target.value)}
                        className="w-full px-3.5 py-2 text-sm border border-neutral-300 rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-neutral-600 mb-1">Title (EN)</label>
                      <input
                        type="text"
                        placeholder="Title (EN)"
                        value={prodTitleEn}
                        onChange={(e) => setProdTitleEn(e.target.value)}
                        className="w-full px-3.5 py-2 text-sm border border-neutral-300 rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-neutral-600 mb-1">
                        {lang === 'ar' ? 'الفئة' : 'Category'}
                      </label>
                      <select
                        value={prodCategory}
                        onChange={(e) => {
                          setProdCategory(e.target.value);
                          setProdAttributes({});
                        }}
                        data-testid="seller-product-category-select"
                        required
                        className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-xl bg-white"
                      >
                        {activeCategories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {getLocalizedText(lang, c.name_ar, c.name_fr, c.name_en)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-neutral-600 mb-1">{t.common.sku}</label>
                      <input
                        type="text"
                        dir="ltr"
                        placeholder="SKU-001"
                        value={prodSku}
                        onChange={(e) => setProdSku(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-xl font-code"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-xs font-medium text-neutral-600 mb-1">
                        {lang === 'ar' ? 'الوصف' : 'Description'}
                      </label>
                      <textarea
                        rows={3}
                        value={prodDescAr}
                        onChange={(e) => setProdDescAr(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-xl"
                      />
                    </div>
                  </div>

                  {/* Dynamic Category Attributes */}
                  {(() => {
                    const selectedCatObj = activeCategories.find((c) => c.id === prodCategory);
                    const schema = selectedCatObj?.attributes_schema || [];
                    if (schema.length === 0) return null;
                    return (
                      <div
                        data-testid="seller-product-attributes-box"
                        className="p-4 rounded-2xl bg-neutral-50 border border-neutral-200 space-y-3"
                      >
                        <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-600">
                          {lang === 'ar'
                            ? `مواصفات فئة: ${getLocalizedText(lang, selectedCatObj!.name_ar, selectedCatObj!.name_fr, selectedCatObj!.name_en)}`
                            : `Category Specs: ${getLocalizedText(lang, selectedCatObj!.name_ar, selectedCatObj!.name_fr, selectedCatObj!.name_en)}`}
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                          {schema.map((field) => {
                            const fLabel = getLocalizedText(lang, field.label_ar, field.label_fr, field.label_en);
                            const val = prodAttributes[field.key] ?? '';
                            return (
                              <div key={field.key}>
                                <label className="block text-xs font-medium text-neutral-600 mb-1">
                                  {fLabel}
                                  {field.required ? ' *' : ''}
                                </label>
                                {field.type === 'select' && Array.isArray(field.options) ? (
                                  <select
                                    required={Boolean(field.required)}
                                    value={String(val)}
                                    onChange={(e) =>
                                      setProdAttributes((prev) => ({ ...prev, [field.key]: e.target.value }))
                                    }
                                    className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl bg-white"
                                  >
                                    <option value="">{lang === 'ar' ? 'اختر...' : 'Select...'}</option>
                                    {field.options.map((opt) => (
                                      <option key={opt} value={opt}>
                                        {opt}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <input
                                    type={field.type === 'number' ? 'number' : 'text'}
                                    required={Boolean(field.required)}
                                    value={String(val)}
                                    onChange={(e) =>
                                      setProdAttributes((prev) => ({
                                        ...prev,
                                        [field.key]:
                                          field.type === 'number' && e.target.value !== ''
                                            ? Number(e.target.value)
                                            : e.target.value,
                                      }))
                                    }
                                    className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl bg-white"
                                  />
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Pricing & Inventory */}
                  <div className="p-4 rounded-2xl bg-neutral-50 border border-neutral-200 space-y-4">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-500">
                      {lang === 'ar' ? 'التسعير والمخزون' : 'Pricing & Stock'}
                    </h3>
                    <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-neutral-600 mb-1">
                          {lang === 'ar' ? 'السعر' : 'Price'}
                        </label>
                        <input
                          type="number"
                          required
                          min={0.01}
                          step="0.01"
                          value={prodPrice}
                          onChange={(e) => setProdPrice(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl bg-white font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-neutral-600 mb-1">
                          {lang === 'ar' ? 'السعر قبل الخصم (اختياري)' : 'Compare at price'}
                        </label>
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={prodCompareAtPrice}
                          onChange={(e) => setProdCompareAtPrice(e.target.value)}
                          placeholder="0.00"
                          className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl bg-white font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-neutral-600 mb-1">{t.common.currency}</label>
                        <select
                          value={prodCurrency}
                          onChange={(e) => setProdCurrency(e.target.value)}
                          className="w-full px-2.5 py-2 text-sm border border-neutral-300 rounded-xl bg-white font-mono-num"
                        >
                          {currencies.map((cur) => (
                            <option key={cur.code} value={cur.code}>
                              {cur.code}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-neutral-600 mb-1">
                          {lang === 'ar' ? 'الخصم %' : 'Discount %'}
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={90}
                          value={prodDiscount}
                          onChange={(e) => setProdDiscount(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl bg-white font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-neutral-600 mb-1">
                          {t.common.stockAvailable}
                        </label>
                        <input
                          type="number"
                          min={0}
                          required
                          value={prodStock}
                          onChange={(e) => setProdStock(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl bg-white font-mono-num"
                        />
                      </div>
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-neutral-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={prodAutoRepublish}
                        onChange={(e) => setProdAutoRepublish(e.target.checked)}
                        className="rounded border-neutral-300"
                      />
                      <span>
                        {lang === 'ar'
                          ? 'إعادة تفعيل المنتج تلقائياً في المتجر عند تجديد المخزون'
                          : 'Auto-republish product automatically when restocked above 0'}
                      </span>
                    </label>
                  </div>

                  {/* Multi-Image Gallery Uploader */}
                  <div className="p-4 rounded-2xl bg-neutral-50 border border-neutral-200 space-y-3">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-600 flex items-center gap-1.5">
                        <ImageIcon className="w-3.5 h-3.5 text-[#FF5A1F]" />
                        <span>{lang === 'ar' ? 'معرض صور المنتج (متعدد الصور)' : 'Product Gallery (Multi-Image)'}</span>
                      </h3>
                      <p className="text-[11px] text-neutral-500 mt-0.5">
                        {lang === 'ar'
                          ? 'الصورة الأولى هي صورة الغلاف. يمكنك تغيير الترتيب أو تحديد صورة الغلاف.'
                          : 'First image is the store cover. Reorder or pick any image as the main cover.'}
                      </p>
                    </div>

                    <MediaUploadControl
                      kind="product_image"
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      allowCamera
                      label={lang === 'ar' ? 'رفع صور المنتج (مع تقدم الرفع)' : 'Upload Product Images (Multi)'}
                      hint={lang === 'ar' ? 'JPG / PNG / WebP — دعم اختيار عدة صور أو الكاميرا' : 'JPG / PNG / WebP — gallery or camera'}
                      onUploaded={(res) => setProdImages((prev) => [...prev, res.url])}
                    />

                    {prodImages.length === 0 ? (
                      <div className="border-2 border-dashed border-neutral-300 rounded-xl p-6 text-center text-xs text-neutral-500 bg-white">
                        {lang === 'ar'
                          ? 'لم يتم رفع صور بعد — اختر صورة واحدة أو عدة صور للمنتج.'
                          : 'No images yet — upload one or multiple product photos.'}
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-3">
                        {prodImages.map((imgUrl, idx) => (
                          <div
                            key={`${imgUrl}-${idx}`}
                            className={`rounded-xl border overflow-hidden bg-white flex flex-col ${
                              idx === 0 ? 'border-[#FF5A1F] ring-2 ring-[#FF5A1F]/20' : 'border-neutral-200'
                            }`}
                          >
                            <div className="relative aspect-square bg-neutral-100">
                              <ProductImage src={imgUrl} alt={`Image ${idx + 1}`} className="w-full h-full object-cover" />
                              {idx === 0 && (
                                <span className="absolute top-1.5 start-1.5 px-1.5 py-0.5 rounded bg-[#FF5A1F] text-white text-[10px] font-bold">
                                  {lang === 'ar' ? 'رئيسية' : 'Cover'}
                                </span>
                              )}
                            </div>
                            <div className="p-1.5 flex items-center justify-between gap-1 border-t border-neutral-100">
                              <div className="flex items-center gap-0.5">
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => moveProdImage(idx, -1)}
                                  aria-label="Move image left"
                                  className="p-1 rounded hover:bg-neutral-100 disabled:opacity-30 cursor-pointer"
                                >
                                  <ArrowLeft className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === prodImages.length - 1}
                                  onClick={() => moveProdImage(idx, 1)}
                                  aria-label="Move image right"
                                  className="p-1 rounded hover:bg-neutral-100 disabled:opacity-30 cursor-pointer"
                                >
                                  <ArrowRight className="w-3 h-3" />
                                </button>
                              </div>
                              <div className="flex items-center gap-1">
                                {idx !== 0 && (
                                  <button
                                    type="button"
                                    onClick={() => setCoverImage(idx)}
                                    className="px-1.5 py-0.5 rounded bg-neutral-100 hover:bg-orange-50 hover:text-[#FF5A1F] text-[10px] font-bold cursor-pointer"
                                  >
                                    {lang === 'ar' ? 'غلاف' : 'Cover'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => removeProdImage(idx)}
                                  aria-label="Remove image"
                                  className="p-1 rounded text-red-600 hover:bg-red-50 cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Optional Product Video Uploader */}
                  <div className="p-4 rounded-2xl bg-neutral-50 border border-neutral-200 space-y-3">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-600 flex items-center gap-1.5">
                        <Video className="w-3.5 h-3.5 text-[#FF5A1F]" />
                        <span>{lang === 'ar' ? 'فيديو المنتج (اختياري)' : 'Product Video (Optional)'}</span>
                      </h3>
                      <p className="text-[11px] text-neutral-500 mt-0.5">
                        {lang === 'ar'
                          ? 'يظهر مباشرة في صفحة المنتج لتعزيز ثقة المشتري.'
                          : 'Displayed directly on the product detail page alongside photos.'}
                      </p>
                    </div>
                    <MediaUploadControl
                      kind="product_video"
                      accept="video/mp4,video/webm,video/quicktime"
                      allowCamera
                      label={lang === 'ar' ? 'رفع فيديو المنتج MP4/WebM/MOV' : 'Upload Product Video (MP4/WebM/MOV)'}
                      previewUrl={prodVideoUrl || undefined}
                      previewType="video"
                      onUploaded={(res) => setProdVideoUrl(res.playbackUrl || res.url)}
                      onClear={() => setProdVideoUrl('')}
                    />
                  </div>

                  {/* Shipping & Lifecycle */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-neutral-600 mb-1">{t.common.country}</label>
                      <select
                        value={prodCountry}
                        onChange={(e) => setProdCountry(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl bg-white"
                      >
                        {countries.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.code} — {getLocalizedText(lang, c.name_ar, c.name_fr, c.name_en)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-neutral-600 mb-1">
                        {lang === 'ar' ? 'حالة النشر' : 'Lifecycle Status'}
                      </label>
                      <select
                        value={prodStatus}
                        onChange={(e) => {
                          const next = e.target.value as ProductLifecycleStatus;
                          setProdStatus(next);
                          setProdIsActive(next !== 'HIDDEN');
                        }}
                        className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl bg-white"
                      >
                        <option value="ACTIVE">{lang === 'ar' ? 'نشط (متاح)' : 'Active'}</option>
                        <option value="DRAFT">{lang === 'ar' ? 'مسودة' : 'Draft'}</option>
                        <option value="OUT_OF_STOCK">{lang === 'ar' ? 'نفد المخزون' : 'Out of Stock'}</option>
                        <option value="HIDDEN">{lang === 'ar' ? 'مخفي' : 'Hidden'}</option>
                      </select>
                    </div>
                    <label className="flex items-center gap-2 text-xs font-semibold text-neutral-700 cursor-pointer pt-5">
                      <input
                        type="checkbox"
                        checked={prodIsActive}
                        onChange={(e) => {
                          setProdIsActive(e.target.checked);
                          if (!e.target.checked) setProdStatus('HIDDEN');
                          else if (prodStatus === 'HIDDEN') setProdStatus('ACTIVE');
                        }}
                        className="rounded border-neutral-300"
                      />
                      <span>{lang === 'ar' ? 'ظاهر في المتجر' : 'Visible in store'}</span>
                    </label>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-medium text-neutral-600">
                        {lang === 'ar' ? 'الدول المتاح فيها الشحن' : 'Available Shipping Countries'}
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setProdAvailableCountries((prev) => (prev.includes('ALL') ? [prodCountry] : ['ALL']))
                        }
                        className={`px-2 py-0.5 rounded text-[11px] font-bold cursor-pointer ${
                          prodAvailableCountries.includes('ALL')
                            ? 'bg-[#FF5A1F] text-white'
                            : 'bg-neutral-100 text-neutral-700'
                        }`}
                      >
                        {prodAvailableCountries.includes('ALL')
                          ? lang === 'ar' ? 'كل الدول (ALL)' : 'All Countries (ALL)'
                          : lang === 'ar' ? 'تحديد دول' : 'Select All'}
                      </button>
                    </div>
                    {!prodAvailableCountries.includes('ALL') && (
                      <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-2 rounded-xl border border-neutral-200 bg-neutral-50">
                        {countries
                          .filter((c) => c.is_active)
                          .map((c) => {
                            const selected = prodAvailableCountries.includes(c.code);
                            return (
                              <button
                                key={c.code}
                                type="button"
                                onClick={() =>
                                  setProdAvailableCountries((prev) =>
                                    selected
                                      ? prev.filter((x) => x !== c.code)
                                      : [...prev.filter((x) => x !== 'ALL'), c.code]
                                  )
                                }
                                className={`px-2 py-0.5 rounded text-[11px] font-mono-num font-bold cursor-pointer ${
                                  selected ? 'bg-[#111111] text-white' : 'bg-white border border-neutral-200 text-neutral-600'
                                }`}
                              >
                                {c.code}
                              </button>
                            );
                          })}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    <button
                      type="submit"
                      disabled={savingProduct}
                      data-testid="seller-product-submit"
                      className="px-6 py-2.5 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] disabled:opacity-60 text-white text-sm font-bold cursor-pointer transition-colors"
                    >
                      {savingProduct
                        ? t.common.loading
                        : editingProdId
                          ? t.common.save
                          : lang === 'ar'
                            ? 'نشر المنتج'
                            : 'Publish Product'}
                    </button>
                    {editingProdId && (
                      <button
                        type="button"
                        onClick={() => {
                          resetProductForm();
                          setTab('products');
                        }}
                        className="px-4 py-2.5 rounded-xl border border-neutral-200 text-xs font-semibold text-neutral-600 hover:bg-neutral-100 cursor-pointer"
                      >
                        {t.common.cancel}
                      </button>
                    )}
                  </div>
                </form>
              )}

              {/* 4. INVENTORY MANAGEMENT */}
              {tab === 'inventory' && data && (
                <div className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-neutral-100">
                    <div>
                      <h2 className="text-base font-extrabold text-[#111111] flex items-center gap-2">
                        <Layers className="w-4 h-4 text-[#FF5A1F]" />
                        <span>{lang === 'ar' ? 'إدارة المخزون السريعة' : 'Quick Inventory Manager'}</span>
                      </h2>
                      <p className="text-xs text-neutral-500 mt-0.5">
                        {lang === 'ar'
                          ? 'عند نفاد الكمية (0) يتحول المنتج إلى "نفد المخزون" تلقائياً، ويُعاد نشره عند تجديد الكمية إذا فُعل الخيار.'
                          : 'When stock reaches 0, products mark Out of Stock automatically; restocking above 0 can auto-republish.'}
                      </p>
                    </div>
                  </div>
                  {data.products.length === 0 ? (
                    <p className="text-sm text-neutral-500 py-6 text-center">{t.common.noResults}</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-start">
                        <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                          <tr>
                            <th className="p-3 text-start">{lang === 'ar' ? 'المنتج' : 'Product'}</th>
                            <th className="p-3 text-start">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                            <th className="p-3 text-start">{t.common.stockAvailable}</th>
                            <th className="p-3 text-start">
                              {lang === 'ar' ? 'إعادة نشر تلقائي' : 'Auto-republish'}
                            </th>
                            <th className="p-3 text-start">{lang === 'ar' ? 'إجراء' : 'Action'}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100">
                          {data.products.map((p) => {
                            const draft = inventoryDrafts[p.id] || {
                              stock: String(p.stock),
                              autoRepublish: p.auto_republish_on_restock !== false,
                            };
                            const stockStatus = getProductStockStatus(
                              p.stock,
                              data.stockStats?.lowStockThreshold ?? 5
                            );
                            return (
                              <tr key={p.id}>
                                <td className="p-3">
                                  <div className="flex items-center gap-2.5">
                                    <div className="w-10 h-10 rounded-lg overflow-hidden bg-neutral-100 shrink-0">
                                      <ProductImage
                                        src={p.images[0]}
                                        alt={p.title_ar}
                                        className="w-full h-full object-cover"
                                      />
                                    </div>
                                    <div className="min-w-0">
                                      <p className="font-bold text-[#111111] truncate max-w-[200px]">
                                        {getLocalizedText(lang, p.title_ar, p.title_fr, p.title_en)}
                                      </p>
                                      {p.sku && <p className="text-[11px] font-code text-neutral-400">{p.sku}</p>}
                                    </div>
                                  </div>
                                </td>
                                <td className="p-3">
                                  {stockStatus === 'out_of_stock' ? (
                                    <span className="px-2 py-0.5 rounded bg-red-100 text-red-700 font-bold">
                                      {t.common.hiddenOutOfStock}
                                    </span>
                                  ) : stockStatus === 'low_stock' ? (
                                    <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-bold">
                                      {t.common.lowStock}
                                    </span>
                                  ) : (
                                    <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 font-bold">
                                      {t.common.inStock}
                                    </span>
                                  )}
                                </td>
                                <td className="p-3">
                                  <input
                                    type="number"
                                    min={0}
                                    data-testid={`inventory-stock-${p.id}`}
                                    value={draft.stock}
                                    onChange={(e) =>
                                      setInventoryDrafts((prev) => ({
                                        ...prev,
                                        [p.id]: { ...draft, stock: e.target.value },
                                      }))
                                    }
                                    className="w-20 px-2.5 py-1.5 border border-neutral-300 rounded-lg font-mono-num bg-white"
                                  />
                                </td>
                                <td className="p-3">
                                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={draft.autoRepublish}
                                      onChange={(e) =>
                                        setInventoryDrafts((prev) => ({
                                          ...prev,
                                          [p.id]: { ...draft, autoRepublish: e.target.checked },
                                        }))
                                      }
                                      className="rounded border-neutral-300"
                                    />
                                    <span>{draft.autoRepublish ? (lang === 'ar' ? 'نعم' : 'Yes') : (lang === 'ar' ? 'لا' : 'No')}</span>
                                  </label>
                                </td>
                                <td className="p-3">
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      disabled={savingStockId === p.id}
                                      onClick={() => handleSaveInventoryStock(p.id, !p.is_active && Number(draft.stock) > 0)}
                                      className="px-3 py-1.5 rounded-lg bg-[#111111] hover:bg-[#FF5A1F] disabled:opacity-50 text-white font-bold cursor-pointer"
                                    >
                                      {savingStockId === p.id ? t.common.loading : t.common.save}
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* 4. VIDEOS & REELS MANAGEMENT */}
              {tab === 'videos' && data && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <form
                    onSubmit={handleCreateVideo}
                    className="lg:col-span-5 bg-white rounded-2xl border border-neutral-200 p-5 space-y-3.5 h-fit"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-base font-bold text-[#111111]">
                        {editingVideoId
                          ? lang === 'ar' ? 'تعديل الفيديو / الريل' : 'Edit Video / Reel'
                          : lang === 'ar' ? 'نشر ريل أو فيديو منتج' : 'Publish Reel or Product Video'}
                      </h2>
                      {editingVideoId && (
                        <button
                          type="button"
                          onClick={resetVideoForm}
                          className="px-2.5 py-1 rounded-lg border border-neutral-200 text-xs font-semibold hover:bg-neutral-50 cursor-pointer"
                        >
                          {t.common.cancel}
                        </button>
                      )}
                    </div>
                    <p className="text-xs text-neutral-500">
                      {lang === 'ar'
                        ? 'متاح في باقات Pro و Business النشطة.'
                        : 'Available on active Pro and Business plans.'}
                    </p>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setVidKind('reel')}
                        className={`py-2 rounded-xl border text-xs font-bold cursor-pointer ${
                          vidKind === 'reel'
                            ? 'bg-[#FF5A1F] text-white border-[#FF5A1F]'
                            : 'bg-white text-neutral-700 border-neutral-200'
                        }`}
                      >
                        {lang === 'ar' ? 'ريل عمودي (Reel 9:16)' : 'Vertical Reel (9:16)'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setVidKind('video')}
                        className={`py-2 rounded-xl border text-xs font-bold cursor-pointer ${
                          vidKind === 'video'
                            ? 'bg-[#111111] text-white border-[#111111]'
                            : 'bg-white text-neutral-700 border-neutral-200'
                        }`}
                      >
                        {lang === 'ar' ? 'فيديو منتج' : 'Product Video'}
                      </button>
                    </div>

                    <MediaUploadControl
                      kind={vidKind === 'reel' ? 'reel' : 'product_video'}
                      accept="video/mp4,video/webm,video/quicktime"
                      allowCamera
                      label={lang === 'ar' ? 'رفع ملف الفيديو (MP4/WebM/MOV)' : 'Upload Video File'}
                      previewUrl={vidPlaybackUrl || vidUrl || undefined}
                      previewType="video"
                      onUploaded={(res) => {
                        setVidUrl(res.url);
                        setVidR2Key(res.r2Key || null);
                        setVidStreamUid(res.streamUid || null);
                        setVidPlaybackUrl(res.playbackUrl || null);
                      }}
                      onClear={() => {
                        setVidUrl('');
                        setVidR2Key(null);
                        setVidStreamUid(null);
                        setVidPlaybackUrl(null);
                      }}
                    />

                    <input
                      type="text"
                      placeholder={lang === 'ar' ? 'عنوان الريل / الفيديو (اختياري)' : 'Reel / Video Title (optional)'}
                      value={vidTitle}
                      onChange={(e) => setVidTitle(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl"
                    />
                    <textarea
                      rows={2}
                      placeholder={lang === 'ar' ? 'وصف الريل يظهر للمشاهدين' : 'Reel description for viewers'}
                      value={vidDesc}
                      onChange={(e) => setVidDesc(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl"
                    />

                    {/* Optional Live-Search Linked Product Picker */}
                    <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-bold text-[#111111]">
                          {lang === 'ar' ? 'ربط منتج (اختياري)' : 'Link a Product (Optional)'}
                        </label>
                        {vidProductId && (
                          <button
                            type="button"
                            onClick={() => setVidProductId('')}
                            className="text-[11px] font-bold text-red-600 hover:underline cursor-pointer"
                          >
                            {lang === 'ar' ? 'إزالة الربط' : 'Unlink'}
                          </button>
                        )}
                      </div>
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-neutral-400 absolute top-1/2 -translate-y-1/2 start-3" />
                        <input
                          type="search"
                          value={reelProdSearch}
                          onChange={(e) => setReelProdSearch(e.target.value)}
                          placeholder={
                            lang === 'ar'
                              ? 'ابحث باسم المنتج للربط (أو اتركه بدون ربط)...'
                              : 'Search product by name (optional)...'
                          }
                          data-testid="seller-reel-product-search"
                          className="w-full ps-8 pe-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg"
                        />
                      </div>
                      <select
                        value={vidProductId}
                        onChange={(e) => setVidProductId(e.target.value)}
                        data-testid="seller-video-product-select"
                        className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg bg-white"
                      >
                        <option value="">
                          {lang === 'ar'
                            ? 'بدون ربط منتج (اختياري)'
                            : lang === 'fr'
                              ? 'Sans produit lié (optionnel)'
                              : 'No linked product (optional)'}
                        </option>
                        {data.products
                          .filter((p) => {
                            const sq = reelProdSearch.trim().toLowerCase();
                            if (!sq) return true;
                            return `${p.title_ar} ${p.title_fr} ${p.title_en} ${p.sku || ''}`
                              .toLowerCase()
                              .includes(sq);
                          })
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {getLocalizedText(lang, p.title_ar, p.title_fr, p.title_en)}
                            </option>
                          ))}
                      </select>
                    </div>

                    <MediaUploadControl
                      kind="product_image"
                      accept="image/jpeg,image/png,image/webp"
                      label={lang === 'ar' ? 'صورة غلاف الريل (اختياري)' : 'Cover Image (Optional)'}
                      previewUrl={vidCoverUrl || undefined}
                      previewType="image"
                      onUploaded={(res) => setVidCoverUrl(res.url)}
                      onClear={() => setVidCoverUrl('')}
                    />

                    <div className="flex flex-wrap items-center gap-4 text-xs font-semibold text-neutral-700 pt-1">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={vidAutoplay}
                          onChange={(e) => setVidAutoplay(e.target.checked)}
                          className="rounded border-neutral-300"
                        />
                        <span>{lang === 'ar' ? 'تشغيل تلقائي' : 'Autoplay'}</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={vidSound}
                          onChange={(e) => setVidSound(e.target.checked)}
                          className="rounded border-neutral-300"
                        />
                        <span>{lang === 'ar' ? 'تشغيل الصوت افتراضياً' : 'Sound On by Default'}</span>
                      </label>
                    </div>

                    <div className="flex items-center gap-2">
                      {editingVideoId && (
                        <button
                          type="button"
                          onClick={resetVideoForm}
                          className="px-4 py-2.5 rounded-xl border border-neutral-300 text-xs font-bold cursor-pointer"
                        >
                          {t.common.cancel}
                        </button>
                      )}
                      <button
                        type="submit"
                        disabled={savingVideo}
                        data-testid="seller-video-submit"
                        className="flex-1 py-2.5 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] disabled:opacity-60 text-white text-sm font-bold cursor-pointer transition-colors"
                      >
                        {savingVideo
                          ? t.common.loading
                          : editingVideoId
                            ? t.common.save
                            : lang === 'ar'
                              ? 'نشر الريل / الفيديو'
                              : 'Publish Reel / Video'}
                      </button>
                    </div>
                  </form>

                  <div className="lg:col-span-7 space-y-3">
                    {data.videos.map((v) => {
                      const linkedProd = v.product_id
                        ? data.products.find((p) => p.id === v.product_id)
                        : null;
                      return (
                        <div
                          key={v.id}
                          className="bg-white rounded-2xl border border-neutral-200 p-4 flex flex-wrap items-center justify-between gap-4"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-14 h-20 rounded-xl overflow-hidden bg-neutral-900 shrink-0 border border-neutral-200">
                              <ProductImage
                                src={v.cover_url || v.poster_url}
                                alt={v.title_ar}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                    v.media_kind === 'reel'
                                      ? 'bg-[#FF5A1F]/15 text-[#FF5A1F]'
                                      : 'bg-neutral-100 text-neutral-700'
                                  }`}
                                >
                                  {v.media_kind === 'reel' ? 'REEL' : 'VIDEO'}
                                </span>
                                {v.r2_key && (
                                  <span className="px-1.5 py-0.5 rounded bg-orange-50 text-[#FF5A1F] text-[10px] font-mono-num font-bold">
                                    R2
                                  </span>
                                )}
                                {v.stream_uid && (
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-mono-num font-bold">
                                    STREAM
                                  </span>
                                )}
                              </div>
                              <p className="text-sm font-bold text-[#111111] truncate mt-1">
                                {getLocalizedText(lang, v.title_ar, v.title_fr, v.title_en)}
                              </p>
                              <p className="text-xs text-neutral-500 font-mono-num mt-0.5">
                                {v.views_count} views · {v.likes_count} likes · {v.shares_count || 0} shares
                              </p>
                              {linkedProd && (
                                <p className="text-[11px] text-[#FF5A1F] font-semibold mt-1 truncate">
                                  🔗 {getLocalizedText(lang, linkedProd.title_ar, linkedProd.title_fr, linkedProd.title_en)}
                                </p>
                              )}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {v.product_id && (
                              <button
                                type="button"
                                data-testid={`seller-unlink-video-${v.id}`}
                                onClick={() => handleUnlinkVideoProduct(v.id)}
                                className="px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <Unlink className="w-3.5 h-3.5" />
                                <span>{t.feed.removeLinkedProduct}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => startEditVideo(v)}
                              aria-label={`Edit ${v.title_ar}`}
                              className="p-2 rounded-lg border border-neutral-200 hover:border-[#FF5A1F] text-neutral-700 hover:text-[#FF5A1F] cursor-pointer"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteVideo(v.id)}
                              aria-label={`Delete ${v.title_ar}`}
                              className="p-2 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                    {data.videos.length === 0 && (
                      <div className="bg-white rounded-2xl border border-neutral-200 p-10 text-center text-sm text-neutral-500">
                        {t.common.noResults}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* 5. STORIES MANAGEMENT */}
              {tab === 'stories' && data && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    {/* Create Story Form */}
                    <form
                      onSubmit={handleCreateStory}
                      className="lg:col-span-7 bg-white rounded-2xl border border-neutral-200 p-5 md:p-6 space-y-4"
                    >
                      <div className="flex items-center justify-between gap-2 pb-3 border-b border-neutral-100">
                        <h2 className="text-base font-extrabold text-[#111111] flex items-center gap-2">
                          <Sparkles className="w-4 h-4 text-[#FF5A1F]" />
                          <span>{t.stories.createTitle}</span>
                        </h2>
                        <span className="text-[11px] font-mono-num text-neutral-500">
                          {storyDurationHours}h · Max {maxStoryMb}MB · {maxStoryVideoSec}s
                        </span>
                      </div>

                      {!data.store && (
                        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                          {lang === 'ar'
                            ? 'أنشئ متجرك أولاً من قسم "متجري" قبل نشر القصص.'
                            : 'Create your store in "My Store" before publishing stories.'}
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-medium text-neutral-600 mb-1.5">
                          {t.stories.mediaType}
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setStoryMediaType('image')}
                            className={`py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 cursor-pointer ${
                              storyMediaType === 'image'
                                ? 'bg-[#111111] text-white border-[#111111]'
                                : 'bg-white text-neutral-700 border-neutral-200'
                            }`}
                          >
                            <ImageIcon className="w-4 h-4" />
                            <span>{t.stories.image}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setStoryMediaType('video')}
                            className={`py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 cursor-pointer ${
                              storyMediaType === 'video'
                                ? 'bg-[#111111] text-white border-[#111111]'
                                : 'bg-white text-neutral-700 border-neutral-200'
                            }`}
                          >
                            <Film className="w-4 h-4" />
                            <span>{t.stories.video}</span>
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-neutral-600 mb-1.5">
                          {t.stories.uploadMedia}
                        </label>
                        <MediaUploadControl
                          kind="story"
                          maxSizeMb={maxStoryMb}
                          maxDurationSec={maxStoryVideoSec}
                          accept={
                            storyMediaType === 'video'
                              ? 'video/mp4,video/webm,video/quicktime'
                              : 'image/jpeg,image/png,image/webp'
                          }
                          allowCamera
                          label={
                            storyMediaType === 'video'
                              ? lang === 'ar' ? 'رفع فيديو القصة (MP4/WebM/MOV)' : 'Upload Story Video'
                              : lang === 'ar' ? 'رفع صورة القصة (JPG/PNG/WebP)' : 'Upload Story Image'
                          }
                          previewUrl={storyPlaybackUrl || storyMediaUrl || undefined}
                          previewType={storyMediaType}
                          onUploaded={(res) => {
                            setStoryMediaUrl(res.url);
                            setStoryMediaType(res.mediaType);
                            setStoryR2Key(res.r2Key || null);
                            setStoryStreamUid(res.streamUid || null);
                            setStoryPlaybackUrl(res.playbackUrl || null);
                          }}
                          onClear={() => {
                            setStoryMediaUrl('');
                            setStoryR2Key(null);
                            setStoryStreamUid(null);
                            setStoryPlaybackUrl(null);
                          }}
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-neutral-600 mb-1">
                          {t.stories.captionLabel}
                        </label>
                        <input
                          type="text"
                          maxLength={240}
                          value={storyCaption}
                          onChange={(e) => setStoryCaption(e.target.value)}
                          placeholder={t.stories.captionPlaceholder}
                          className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-xl"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-neutral-600 mb-1.5">
                          {lang === 'ar' ? 'مدة ظهور القصة' : lang === 'fr' ? 'Durée de la story' : 'Story Duration'}
                        </label>
                        <div className="grid grid-cols-3 gap-2">
                          {([12, 24, 48] as const).map((hrs) => (
                            <button
                              key={hrs}
                              type="button"
                              data-testid={`story-duration-${hrs}`}
                              onClick={() => setStoryDurationSelect(hrs)}
                              className={`py-2 rounded-xl border text-xs font-bold font-mono-num cursor-pointer ${
                                storyDurationSelect === hrs
                                  ? 'bg-[#111111] text-white border-[#111111]'
                                  : 'bg-white text-neutral-700 border-neutral-200'
                              }`}
                            >
                              {hrs} {t.stories.hoursUnit}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-neutral-600 mb-1">
                          {t.stories.linkProductLabel}
                        </label>
                        <select
                          value={storyProductId}
                          onChange={(e) => setStoryProductId(e.target.value)}
                          className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-xl bg-white"
                        >
                          <option value="">{t.stories.noLinkedProduct}</option>
                          {data.products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {getLocalizedText(lang, p.title_ar, p.title_fr, p.title_en)} (
                              {formatMoney(p.price_mad, p.currency_code || defaultCurrency, currencies, lang)})
                            </option>
                          ))}
                        </select>
                      </div>

                      <button
                        type="submit"
                        disabled={!data.store || publishingStory || !storyMediaUrl}
                        className="w-full py-3 rounded-xl bg-[#FF5A1F] hover:bg-orange-600 disabled:opacity-50 text-white text-sm font-bold cursor-pointer transition-colors"
                      >
                        {publishingStory ? t.common.loading : t.stories.publishStory}
                      </button>
                    </form>

                    {/* Live 9:16 Story Preview */}
                    <div className="lg:col-span-5 bg-white rounded-2xl border border-neutral-200 p-5 flex flex-col items-center space-y-3">
                      <p className="text-xs font-bold text-neutral-500 self-start">{t.stories.livePreview}</p>
                      <div className="relative w-full max-w-[260px] aspect-[9/16] rounded-2xl overflow-hidden bg-[#111111] border border-neutral-800 shadow-lg flex flex-col justify-between">
                        {storyMediaUrl ? (
                          storyMediaType === 'video' ? (
                            <video
                              src={storyMediaUrl}
                              autoPlay
                              muted
                              loop
                              playsInline
                              className="absolute inset-0 w-full h-full object-cover"
                            />
                          ) : (
                            <ProductImage
                              src={storyMediaUrl}
                              alt="Story preview"
                              className="absolute inset-0 w-full h-full object-cover"
                            />
                          )
                        ) : (
                          <div className="absolute inset-0 flex flex-col items-center justify-center text-neutral-500 p-4 text-center">
                            <Sparkles className="w-8 h-8 text-[#FF5A1F] mb-2" />
                            <p className="text-xs text-neutral-400">
                              {lang === 'ar'
                                ? 'ستظهر معاينة القصة 9:16 هنا فور رفع الصورة أو الفيديو'
                                : '9:16 story preview appears here once media is uploaded'}
                            </p>
                          </div>
                        )}
                        <div className="relative z-10 p-3 bg-gradient-to-b from-black/70 to-transparent">
                          <div className="h-1 rounded bg-white/40 mb-2 overflow-hidden">
                            <div className="h-full w-2/3 bg-white" />
                          </div>
                          <div className="flex items-center gap-2">
                            <div className="w-7 h-7 rounded-full overflow-hidden border border-white/60 bg-neutral-800 shrink-0">
                              <ProductImage
                                src={data.store?.logo_url}
                                alt={data.store?.name || 'Store'}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <span className="text-xs font-bold text-white truncate">
                              {data.store?.name || storeName || 'BAZAROOO Store'}
                            </span>
                          </div>
                        </div>

                        <div className="relative z-10 p-3 bg-gradient-to-t from-black/80 via-black/40 to-transparent space-y-2">
                          {storyCaption && <p className="text-xs text-white leading-snug">{storyCaption}</p>}
                          {linkedPreviewProduct && (
                            <div className="p-2 rounded-xl bg-white/95 text-[#111111] flex items-center gap-2">
                              <div className="w-9 h-9 rounded-lg overflow-hidden shrink-0 bg-neutral-100">
                                <ProductImage
                                  src={linkedPreviewProduct.images[0]}
                                  alt={linkedPreviewProduct.title_ar}
                                  className="w-full h-full object-cover"
                                />
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="text-[11px] font-bold truncate">
                                  {getLocalizedText(
                                    lang,
                                    linkedPreviewProduct.title_ar,
                                    linkedPreviewProduct.title_fr,
                                    linkedPreviewProduct.title_en
                                  )}
                                </p>
                                <p className="text-[11px] font-extrabold text-[#FF5A1F] font-mono-num">
                                  {formatMoney(
                                    linkedPreviewProduct.price_mad,
                                    linkedPreviewProduct.currency_code || defaultCurrency,
                                    currencies,
                                    lang
                                  )}
                                </p>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Active Stories List */}
                  <div className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-4">
                    <h3 className="text-base font-bold text-[#111111]">
                      {lang === 'ar'
                        ? `القصص النشطة حالياً (${activeStoriesList.length})`
                        : `Active Stories (${activeStoriesList.length})`}
                    </h3>
                    {activeStoriesList.length === 0 ? (
                      <p className="text-xs text-neutral-500">{t.stories.noStories}</p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        {activeStoriesList.map((st) => {
                          const hoursLeft = Math.max(1, Math.ceil(st.remaining_ms / 3600000));
                          return (
                            <div
                              key={st.id}
                              className="rounded-xl border border-neutral-200 overflow-hidden bg-neutral-50 flex flex-col"
                            >
                              <div className="relative h-44 bg-black">
                                {st.media_type === 'video' && st.media_url ? (
                                  <video
                                    src={st.media_url}
                                    muted
                                    playsInline
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <ProductImage
                                    src={st.media_url}
                                    alt={st.caption || 'Story'}
                                    className="w-full h-full object-cover"
                                  />
                                )}
                                <span className="absolute top-2 start-2 px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold">
                                  {t.stories.expiresIn} {hoursLeft}{t.stories.hoursUnit}
                                </span>
                              </div>
                              <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                                <div>
                                  <p className="text-xs font-semibold text-[#111111] line-clamp-2">
                                    {st.caption || (lang === 'ar' ? 'قصة بدون نص' : 'Story update')}
                                  </p>
                                  {st.product && (
                                    <p className="text-[11px] text-[#FF5A1F] font-semibold mt-1 flex items-center gap-1 truncate">
                                      <ShoppingBag className="w-3 h-3 shrink-0" />
                                      <span className="truncate">
                                        {getLocalizedText(lang, st.product.title_ar, st.product.title_fr, st.product.title_en)}
                                      </span>
                                    </p>
                                  )}
                                </div>
                                <div className="flex items-center justify-between pt-2 border-t border-neutral-200 text-xs">
                                  <button
                                    type="button"
                                    onClick={() => setViewersModalStory(st)}
                                    className="font-mono-num font-bold text-[#111111] hover:text-[#FF5A1F] flex items-center gap-1 cursor-pointer"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                    <span>
                                      {st.views_count} {t.stories.viewsCount}
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteStory(st.id)}
                                    aria-label="Delete story"
                                    className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Expired / Suspended Stories */}
                  {archivedStoriesList.length > 0 && (
                    <div className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-3">
                      <h3 className="text-sm font-bold text-neutral-700">
                        {lang === 'ar' ? 'القصص المنتهية أو المعلقة' : 'Expired & Archived Stories'}
                      </h3>
                      <div className="divide-y divide-neutral-100">
                        {archivedStoriesList.map((st) => (
                          <div key={st.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                            <div className="min-w-0">
                              <p className="font-semibold text-[#111111] truncate">
                                {st.caption || st.created_at.slice(0, 10)}
                              </p>
                              <p className="text-neutral-500 font-mono-num">
                                {st.views_count} {t.stories.viewsCount} ·{' '}
                                {st.is_suspended ? t.stories.suspended : t.stories.expired}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleDeleteStory(st.id)}
                              className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* 6. ORDERS */}
              {tab === 'orders' && data && (
                <div className="bg-white rounded-2xl border border-neutral-200 overflow-x-auto">
                  <table className="w-full text-sm text-start">
                    <thead className="bg-neutral-50 border-b border-neutral-200 text-xs text-neutral-500">
                      <tr>
                        <th className="p-3.5 text-start">ID</th>
                        <th className="p-3.5 text-start">{t.product.customerName}</th>
                        <th className="p-3.5 text-start">{t.product.city}</th>
                        <th className="p-3.5 text-start">Total</th>
                        <th className="p-3.5 text-start">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100">
                      {data.orders.map((ord) => (
                        <tr key={ord.id}>
                          <td className="p-3.5 font-mono-num text-xs">{ord.id.slice(0, 8)}</td>
                          <td className="p-3.5">
                            <p className="font-semibold">{ord.customer_name}</p>
                            <p className="text-xs text-neutral-500 font-mono-num">{ord.customer_phone}</p>
                          </td>
                          <td className="p-3.5 text-xs">
                            {[ord.shipping_city, ord.shipping_country].filter(Boolean).join(', ')}
                          </td>
                          <td className="p-3.5 font-mono-num font-bold">
                            {formatMoney(
                              ord.total_mad,
                              ord.currency_code || data.store?.currency_code || defaultCurrency,
                              currencies,
                              lang
                            )}
                          </td>
                          <td className="p-3.5">
                            <select
                              value={ord.status}
                              onChange={async (e) => {
                                try {
                                  await apiFetch(`/api/seller/orders/${ord.id}`, {
                                    method: 'PATCH',
                                    body: JSON.stringify({ status: e.target.value }),
                                  });
                                  bumpDataVersion();
                                  await loadOverview();
                                  pushToast(lang === 'ar' ? 'تم تحديث حالة الطلب' : 'Order status updated', 'success');
                                } catch (err: any) {
                                  pushToast(err.message, 'error');
                                }
                              }}
                              className="px-2 py-1 text-xs border border-neutral-300 rounded-lg bg-white"
                            >
                              <option value="pending">pending</option>
                              <option value="confirmed">confirmed</option>
                              <option value="shipped">shipped</option>
                              <option value="delivered">delivered</option>
                              <option value="cancelled">cancelled</option>
                            </select>
                          </td>
                        </tr>
                      ))}
                      {data.orders.length === 0 && (
                        <tr>
                          <td colSpan={5} className="p-8 text-center text-neutral-500">
                            {t.common.noResults}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {/* 7. REVIEWS */}
              {tab === 'reviews' && data && (
                <div className="space-y-4">
                  <div className="bg-white rounded-2xl border border-neutral-200 p-5 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <h2 className="text-base font-bold text-[#111111] flex items-center gap-2">
                        <MessageSquare className="w-4 h-4 text-[#FF5A1F]" />
                        <span>{t.seller.sections.reviews}</span>
                      </h2>
                      <p className="text-xs text-neutral-500 mt-0.5">
                        {lang === 'ar'
                          ? 'تقييمات وتعليقات العملاء على صفحة متجرك'
                          : 'Customer ratings & feedback on your store'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 font-mono-num">
                      <Star className="w-5 h-5 fill-[#FF5A1F] text-[#FF5A1F]" />
                      <span className="text-xl font-extrabold">{data.store?.rating_avg || 0}</span>
                      <span className="text-xs text-neutral-500">({data.store?.rating_count || 0})</span>
                    </div>
                  </div>

                  {(!data.reviews || data.reviews.length === 0) ? (
                    <div className="bg-white rounded-2xl border border-neutral-200 p-10 text-center text-sm text-neutral-500">
                      {t.common.noResults}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {data.reviews.map((rev) => (
                        <div key={rev.id} className="bg-white rounded-2xl border border-neutral-200 p-4 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-bold text-[#111111]">{rev.author_name}</span>
                            <div className="flex items-center gap-1">
                              {[1, 2, 3, 4, 5].map((n) => (
                                <Star
                                  key={n}
                                  className={`w-3.5 h-3.5 ${
                                    n <= rev.rating ? 'fill-[#FF5A1F] text-[#FF5A1F]' : 'text-neutral-300'
                                  }`}
                                />
                              ))}
                            </div>
                          </div>
                          <p className="text-xs text-neutral-700 leading-relaxed">{rev.comment}</p>
                          <p className="text-[11px] text-neutral-400 font-mono-num">{rev.created_at.slice(0, 10)}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 8. FOLLOWERS */}
              {tab === 'followers' && data && (
                <div className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-4">
                  <div className="flex items-center justify-between pb-3 border-b border-neutral-100">
                    <h2 className="text-base font-bold text-[#111111] flex items-center gap-2">
                      <Users className="w-4 h-4 text-[#FF5A1F]" />
                      <span>{t.seller.sections.followers}</span>
                    </h2>
                    <span className="px-3 py-1 rounded-lg bg-neutral-100 text-xs font-extrabold font-mono-num">
                      {data.store?.followers_count || data.followers?.length || 0} {t.stores.followers}
                    </span>
                  </div>

                  {(!data.followers || data.followers.length === 0) ? (
                    <p className="text-sm text-neutral-500 py-6 text-center">{t.common.noResults}</p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {data.followers.map((fl) => (
                        <div
                          key={fl.id}
                          className="p-3.5 rounded-xl border border-neutral-200 flex items-center gap-3"
                        >
                          <div className="w-10 h-10 rounded-full bg-[#111111] text-white flex items-center justify-center font-bold text-sm shrink-0">
                            {fl.full_name.slice(0, 1).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-[#111111] truncate">{fl.full_name}</p>
                            <p className="text-xs text-neutral-500 truncate">
                              {[fl.city, fl.country_code].filter(Boolean).join(', ')}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 9. SUBSCRIPTION & TRANSFER STATUS */}
              {tab === 'subscription' && data && (
                <div className="space-y-8">
                  {data.transferRequests.length > 0 && (
                    <div className="bg-white rounded-2xl border border-neutral-200 p-5 md:p-6 space-y-4">
                      <h2 className="text-lg font-bold text-[#111111]">
                        {lang === 'ar' ? 'طلبات التحويل البنكي الخاصة بك' : 'Your Bank Transfer Requests'}
                      </h2>
                      <div className="space-y-3">
                        {data.transferRequests.map((tr) => (
                          <div
                            key={tr.id}
                            className="p-4 rounded-xl border border-neutral-200 flex flex-wrap items-center justify-between gap-4"
                          >
                            <div>
                              <p className="text-sm font-bold">
                                {tr.plan
                                  ? getLocalizedText(lang, tr.plan.name_ar, tr.plan.name_fr, tr.plan.name_en)
                                  : tr.plan_id}{' '}
                                ·{' '}
                                <span className="font-mono-num">
                                  {formatMoney(
                                    tr.transfer_amount,
                                    tr.currency_code || tr.plan?.currency_code || defaultCurrency,
                                    currencies,
                                    lang
                                  )}
                                </span>
                              </p>
                              <p className="text-xs text-neutral-500 font-mono-num mt-0.5">
                                Ref: {tr.transfer_reference} · {tr.sending_bank} · {tr.transfer_date}
                                {tr.destination_bank
                                  ? ` → ${tr.destination_bank.bank_name} (${tr.destination_bank.masked_account})`
                                  : ''}
                              </p>
                              {tr.rejection_reason && (
                                <p className="text-xs text-red-700 mt-1 font-medium">
                                  {lang === 'ar' ? 'سبب الرفض:' : 'Rejection reason:'} {tr.rejection_reason}
                                </p>
                              )}
                              {tr.admin_note && <p className="text-xs text-neutral-600 mt-1">{tr.admin_note}</p>}
                            </div>
                            <div className="flex items-center gap-3">
                              <span
                                className={`px-2.5 py-1 rounded-lg text-xs font-bold font-mono-num ${
                                  tr.status === 'Approved'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : tr.status === 'Rejected'
                                      ? 'bg-red-100 text-red-800'
                                      : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {tr.status}
                              </span>
                              {(tr.status === 'Rejected' || tr.status === 'ProofRequested') && (
                                <button
                                  type="button"
                                  onClick={() => setResubmitId(tr.id)}
                                  className="px-3 py-1.5 rounded-lg bg-[#111111] text-white text-xs font-semibold cursor-pointer"
                                >
                                  {lang === 'ar' ? 'رفع وصل جديد' : 'Upload New Proof'}
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>

                      {resubmitId && (
                        <form
                          onSubmit={handleResubmitProof}
                          className="p-4 rounded-xl bg-neutral-50 border border-neutral-200 flex flex-wrap items-center gap-3"
                        >
                          <FileUp className="w-4 h-4 text-[#FF5A1F]" />
                          <input
                            type="file"
                            required
                            accept="image/jpeg,image/png,image/webp,application/pdf"
                            onChange={(e) => setResubmitFile(e.target.files?.[0] || null)}
                            className="text-xs"
                          />
                          <button
                            type="submit"
                            className="px-4 py-2 rounded-lg bg-[#FF5A1F] text-white text-xs font-bold cursor-pointer"
                          >
                            {t.common.submit}
                          </button>
                        </form>
                      )}
                    </div>
                  )}

                  <PlansAndCheckoutView onSubscribed={loadOverview} />

                  {/* Payment History inside Subscription */}
                  <div className="bg-white rounded-2xl border border-neutral-200 overflow-hidden">
                    <div className="p-4 border-b border-neutral-200">
                      <h3 className="text-sm font-bold text-[#111111]">{t.seller.sections.payments}</h3>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm text-start">
                        <thead className="bg-neutral-50 border-b border-neutral-200 text-xs text-neutral-500">
                          <tr>
                            <th className="p-3.5 text-start">Transaction</th>
                            <th className="p-3.5 text-start">Plan</th>
                            <th className="p-3.5 text-start">Provider</th>
                            <th className="p-3.5 text-start">Amount</th>
                            <th className="p-3.5 text-start">Status</th>
                            <th className="p-3.5 text-start">Date</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100">
                          {data.payments.map((pay) => (
                            <tr key={pay.id}>
                              <td className="p-3.5 font-mono-num text-xs">{pay.transaction_id || pay.id.slice(0, 8)}</td>
                              <td className="p-3.5 text-xs font-semibold">
                                {pay.plan
                                  ? getLocalizedText(lang, pay.plan.name_ar, pay.plan.name_fr, pay.plan.name_en)
                                  : pay.plan_id}
                              </td>
                              <td className="p-3.5 text-xs font-mono-num">{pay.provider}</td>
                              <td className="p-3.5 font-mono-num font-bold">
                                {formatMoney(pay.amount, pay.currency || defaultCurrency, currencies, lang)}
                              </td>
                              <td className="p-3.5 font-mono-num text-xs">{pay.status}</td>
                              <td className="p-3.5 font-mono-num text-xs">{pay.created_at.slice(0, 10)}</td>
                            </tr>
                          ))}
                          {data.payments.length === 0 && (
                            <tr>
                              <td colSpan={6} className="p-8 text-center text-neutral-500">
                                {t.common.noResults}
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                  {/* Renewal History inside Subscription */}
                  <div className="bg-white rounded-2xl border border-neutral-200 overflow-hidden" data-testid="seller-renewal-history">
                    <div className="p-4 border-b border-neutral-200 flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-[#111111]">{t.seller.renewalHistory}</h3>
                      {data.subscription?.expires_at && (
                        <span className="text-xs text-neutral-500 font-mono-num tabular-nums">
                          {lang === 'ar' ? 'تاريخ الانتهاء:' : 'Expires:'} {data.subscription.expires_at.slice(0, 10)}
                        </span>
                      )}
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-start">
                        <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                          <tr>
                            <th className="p-3.5 text-start">{lang === 'ar' ? 'تاريخ التجديد' : 'Renewed At'}</th>
                            <th className="p-3.5 text-start">{lang === 'ar' ? 'الحالة السابقة' : 'Previous Status'}</th>
                            <th className="p-3.5 text-start">{lang === 'ar' ? 'تاريخ الانتهاء الجديد' : 'New Expiry'}</th>
                            <th className="p-3.5 text-start">{lang === 'ar' ? 'المبلغ' : 'Amount'}</th>
                            <th className="p-3.5 text-start">{lang === 'ar' ? 'المرجع' : 'Transaction'}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100">
                          {(data.subscription?.renewal_history || []).map((rec, idx) => (
                            <tr key={`${rec.renewed_at}-${idx}`}>
                              <td className="p-3.5 font-mono-num tabular-nums">{rec.renewed_at.slice(0, 10)}</td>
                              <td className="p-3.5 font-mono-num">{rec.previous_status} → Active</td>
                              <td className="p-3.5 font-mono-num tabular-nums font-bold text-emerald-700">
                                {(rec.new_expires_at || '').slice(0, 10) || '—'}
                              </td>
                              <td className="p-3.5 font-mono-num tabular-nums font-bold">
                                {formatMoney(rec.amount, rec.currency || defaultCurrency, currencies, lang)}
                              </td>
                              <td className="p-3.5 font-code text-neutral-500">{rec.transaction_id || rec.payment_id.slice(0, 8)}</td>
                            </tr>
                          ))}
                          {(!data.subscription?.renewal_history || data.subscription.renewal_history.length === 0) && (
                            <tr>
                              <td colSpan={5} className="p-8 text-center text-neutral-500">
                                {t.common.noResults}
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* 10. PAYMENT HISTORY (Direct route fallback) */}
              {tab === 'payments' && data && (
                <div className="bg-white rounded-2xl border border-neutral-200 overflow-x-auto">
                  <table className="w-full text-sm text-start">
                    <thead className="bg-neutral-50 border-b border-neutral-200 text-xs text-neutral-500">
                      <tr>
                        <th className="p-3.5 text-start">Transaction</th>
                        <th className="p-3.5 text-start">Plan</th>
                        <th className="p-3.5 text-start">Provider</th>
                        <th className="p-3.5 text-start">Amount</th>
                        <th className="p-3.5 text-start">Status</th>
                        <th className="p-3.5 text-start">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100">
                      {data.payments.map((pay) => (
                        <tr key={pay.id}>
                          <td className="p-3.5 font-mono-num text-xs">{pay.transaction_id || pay.id.slice(0, 8)}</td>
                          <td className="p-3.5 text-xs font-semibold">
                            {pay.plan
                              ? getLocalizedText(lang, pay.plan.name_ar, pay.plan.name_fr, pay.plan.name_en)
                              : pay.plan_id}
                          </td>
                          <td className="p-3.5 text-xs font-mono-num">{pay.provider}</td>
                          <td className="p-3.5 font-mono-num font-bold">
                            {formatMoney(pay.amount, pay.currency || defaultCurrency, currencies, lang)}
                          </td>
                          <td className="p-3.5 font-mono-num text-xs">{pay.status}</td>
                          <td className="p-3.5 font-mono-num text-xs">{pay.created_at.slice(0, 10)}</td>
                        </tr>
                      ))}
                      {data.payments.length === 0 && (
                        <tr>
                          <td colSpan={6} className="p-8 text-center text-neutral-500">
                            {t.common.noResults}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {/* 11. STORE APPEARANCE (Direct fallback) */}
              {tab === 'appearance' && (
                <div className="bg-white rounded-2xl border border-neutral-200 p-5 md:p-6 space-y-6">
                  <div>
                    <h2 className="text-lg font-extrabold text-[#111111] flex items-center gap-2">
                      <Palette className="w-5 h-5 text-[#FF5A1F]" />
                      <span>{t.seller.sections.appearance}</span>
                    </h2>
                    <p className="text-xs text-neutral-500 mt-1">
                      {lang === 'ar'
                        ? 'خصّص صورة البروفايل الدائرية وصورة غلاف المتجر ووضعية المحاذاة كما تظهر للعملاء.'
                        : 'Customize your circular store avatar, cover banner, and focal position as shoppers see it.'}
                    </p>
                  </div>

                  {/* Live Store Header Mockup */}
                  <div className="rounded-2xl overflow-hidden border border-neutral-200 bg-white">
                    <div className="relative h-36 sm:h-48 bg-neutral-900">
                      {storeBanner ? (
                        <ProductImage
                          src={storeBanner}
                          alt={storeName || 'Cover preview'}
                          className={`w-full h-full object-cover ${bannerObjectClass}`}
                        />
                      ) : (
                        <div className="w-full h-full bg-gradient-to-tr from-[#111111] via-neutral-800 to-[#FF5A1F]/40 flex items-center justify-center text-xs text-neutral-300">
                          {lang === 'ar' ? 'معاينة غلاف المتجر' : 'Store Cover Preview'}
                        </div>
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent" />
                    </div>
                    <div className="px-5 pb-5">
                      <div className="-mt-10 relative z-10 flex items-end gap-4">
                        <div className="w-20 h-20 rounded-full overflow-hidden border-4 border-white bg-white shadow-md shrink-0">
                          <ProductImage
                            src={storeLogo}
                            alt={storeName || 'Avatar preview'}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="pb-1 min-w-0">
                          <p className="text-base font-extrabold text-[#111111] truncate flex items-center gap-1.5">
                            <span>{storeName || 'BAZAROOO Store'}</span>
                            {data?.store?.is_verified && <CheckCircle2 className="w-4 h-4 text-[#FF5A1F] shrink-0" />}
                          </p>
                          <p dir="ltr" className="text-xs font-code text-neutral-500 truncate text-start">
                            @{storeUsername || 'yourstore'}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-4 rounded-xl border border-neutral-200 bg-neutral-50 space-y-3">
                      <label className="block text-xs font-bold text-[#111111]">
                        {lang === 'ar' ? 'الصورة الدائرية للمتجر (Logo / Avatar)' : 'Store Circular Avatar'}
                      </label>
                      <MediaUploadControl
                        kind="store_avatar"
                        accept="image/jpeg,image/png,image/webp"
                        allowCamera
                        label={lang === 'ar' ? 'رفع صورة شعار المتجر' : 'Upload Store Avatar'}
                        previewUrl={storeLogo || undefined}
                        previewType="image"
                        onUploaded={(res) => setStoreLogo(res.url)}
                        onClear={() => setStoreLogo(null)}
                      />
                    </div>
                    <div className="p-4 rounded-xl border border-neutral-200 bg-neutral-50 space-y-3">
                      <label className="block text-xs font-bold text-[#111111]">
                        {lang === 'ar' ? 'صورة الغلاف (Cover Banner)' : 'Store Cover Banner'}
                      </label>
                      <MediaUploadControl
                        kind="store_cover"
                        accept="image/jpeg,image/png,image/webp"
                        allowCamera
                        label={lang === 'ar' ? 'رفع غلاف المتجر' : 'Upload Cover Banner'}
                        previewUrl={storeBanner || undefined}
                        previewType="image"
                        onUploaded={(res) => setStoreBanner(res.url)}
                        onClear={() => setStoreBanner(null)}
                      />
                      <div>
                        <p className="text-[11px] text-neutral-500 mb-1.5">
                          {lang === 'ar' ? 'نقطة تركيز الغلاف:' : 'Cover Focal Alignment:'}
                        </p>
                        <div className="grid grid-cols-3 gap-2">
                          {(['top', 'center', 'bottom'] as const).map((pos) => (
                            <button
                              key={pos}
                              type="button"
                              onClick={() => setBannerPosition(pos)}
                              className={`py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                                bannerPosition === pos
                                  ? 'bg-[#111111] text-white border-[#111111]'
                                  : 'bg-white text-neutral-700 border-neutral-200'
                              }`}
                            >
                              {pos}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={savingStore}
                    onClick={() => handleSaveStore()}
                    className="px-6 py-2.5 rounded-xl bg-[#FF5A1F] hover:bg-orange-600 disabled:opacity-60 text-white text-sm font-bold cursor-pointer"
                  >
                    {savingStore ? t.common.loading : t.common.save}
                  </button>
                </div>
              )}

              {/* 12. UNIFIED SETTINGS (Store Info + Appearance + Delivery + Payouts + Discounts + Canonical Link) */}
              {tab === 'settings' && (
                <div className="space-y-6">
                  <div className="bg-white rounded-2xl border border-neutral-200 p-2 flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: 'store', label: t.seller.sections.store, icon: StoreIcon },
                        { id: 'appearance', label: t.seller.sections.appearance, icon: Palette },
                        { id: 'delivery', label: lang === 'ar' ? 'التوصيل' : 'Delivery', icon: Truck },
                        { id: 'payment_settings', label: lang === 'ar' ? 'استلام الأرباح' : 'Payouts', icon: Wallet },
                        { id: 'discounts', label: lang === 'ar' ? 'الكوبونات' : 'Discounts', icon: Tag },
                        { id: 'slug', label: lang === 'ar' ? 'رابط المتجر' : 'Store Link', icon: Link2 },
                      ] as const
                    ).map((sub) => {
                      const SIcon = sub.icon;
                      const active = settingsSubTab === sub.id;
                      return (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() => setSettingsSubTab(sub.id)}
                          className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                            active ? 'bg-[#111111] text-white' : 'text-neutral-700 hover:bg-neutral-100'
                          }`}
                        >
                          <SIcon className={`w-3.5 h-3.5 ${active ? 'text-[#FF5A1F]' : 'text-neutral-500'}`} />
                          <span>{sub.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {settingsSubTab === 'store' && (
                    <form
                      onSubmit={handleSaveStore}
                      className="bg-white rounded-2xl border border-neutral-200 p-5 md:p-6 space-y-5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-neutral-100">
                        <h2 className="text-lg font-bold text-[#111111]">
                          {data?.store
                            ? lang === 'ar' ? 'إعدادات المتجر العالمي' : 'Global Store Profile'
                            : lang === 'ar' ? 'إنشاء متجرك على BAZAROOO' : 'Create Your Store on BAZAROOO'}
                        </h2>
                        {data?.store && (
                          <button
                            type="button"
                            onClick={() => navigate('stores', { storeId: data.store!.slug || data.store!.id })}
                            className="px-4 py-2 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>{t.common.openStore}</span>
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-neutral-600 mb-1">
                            {lang === 'ar' ? 'اسم المتجر' : 'Store Name'}
                          </label>
                          <input
                            type="text"
                            required
                            value={storeName}
                            onChange={(e) => setStoreName(e.target.value)}
                            className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-xl"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-neutral-600 mb-1">
                            {lang === 'ar' ? 'التصنيف الرئيسي' : 'Store Category'}
                          </label>
                          <select
                            value={storeCategory}
                            onChange={(e) => setStoreCategory(e.target.value)}
                            className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-xl bg-white"
                          >
                            {activeCategories.map((c) => (
                              <option key={c.id} value={c.id}>
                                {getLocalizedText(lang, c.name_ar, c.name_fr, c.name_en)}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-neutral-600 mb-1">{t.common.country}</label>
                          <select
                            value={storeCountry}
                            onChange={(e) => {
                              const nextCode = e.target.value;
                              setStoreCountry(nextCode);
                              const matched = countries.find((c) => c.code === nextCode);
                              if (matched && !data?.store) {
                                setStoreCurrency(matched.default_currency);
                              }
                            }}
                            className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-xl bg-white"
                          >
                            {countries.map((c) => (
                              <option key={c.code} value={c.code}>
                                {getLocalizedText(lang, c.name_ar, c.name_fr, c.name_en)}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-neutral-600 mb-1">{t.common.region}</label>
                          <input
                            type="text"
                            value={storeRegion}
                            onChange={(e) => setStoreRegion(e.target.value)}
                            className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-xl"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-neutral-600 mb-1">{t.product.city}</label>
                          <input
                            type="text"
                            required
                            list="seller-country-cities-settings"
                            value={storeCity}
                            onChange={(e) => setStoreCity(e.target.value)}
                            className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-xl"
                          />
                          <datalist id="seller-country-cities-settings">
                            {countryCities.map((c) => (
                              <option key={c.id} value={getLocalizedText(lang, c.name_ar, c.name_fr, c.name_en)} />
                            ))}
                          </datalist>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-neutral-600 mb-1">{t.common.currency}</label>
                          <select
                            value={storeCurrency}
                            onChange={(e) => setStoreCurrency(e.target.value)}
                            className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-xl bg-white font-mono-num"
                          >
                            {currencies.map((cur) => (
                              <option key={cur.code} value={cur.code}>
                                {cur.code} ({cur.symbol_en})
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-neutral-600 mb-1">WhatsApp</label>
                          <input
                            type="tel"
                            required
                            dir="ltr"
                            value={storeWhatsapp}
                            onChange={(e) => setStoreWhatsapp(e.target.value)}
                            placeholder="+212600000000 / +971500000000"
                            className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-xl font-mono-num text-start"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-neutral-600 mb-1">
                            {lang === 'ar' ? 'بريد التواصل (اختياري)' : 'Contact Email (Optional)'}
                          </label>
                          <input
                            type="email"
                            dir="ltr"
                            value={storeContactEmail}
                            onChange={(e) => setStoreContactEmail(e.target.value)}
                            placeholder="contact@yourstore.com"
                            className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-xl text-start"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-neutral-600 mb-1">
                          {lang === 'ar' ? 'وصف المتجر' : 'Description'}
                        </label>
                        <textarea
                          rows={3}
                          value={storeDesc}
                          onChange={(e) => setStoreDesc(e.target.value)}
                          className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-xl"
                        />
                      </div>
                      <div className="space-y-2 pt-2 border-t border-neutral-100">
                        <p className="text-xs font-semibold text-neutral-600">
                          {lang === 'ar' ? 'روابط التواصل الاجتماعي' : 'Social Media Links'}
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <input
                            type="url"
                            dir="ltr"
                            placeholder="https://instagram.com/yourstore"
                            value={socialInstagram}
                            onChange={(e) => setSocialInstagram(e.target.value)}
                            className="px-3.5 py-2 text-xs border border-neutral-300 rounded-xl font-code text-start"
                          />
                          <input
                            type="url"
                            dir="ltr"
                            placeholder="https://tiktok.com/@yourstore"
                            value={socialTiktok}
                            onChange={(e) => setSocialTiktok(e.target.value)}
                            className="px-3.5 py-2 text-xs border border-neutral-300 rounded-xl font-code text-start"
                          />
                          <input
                            type="url"
                            dir="ltr"
                            placeholder="https://facebook.com/yourstore"
                            value={socialFacebook}
                            onChange={(e) => setSocialFacebook(e.target.value)}
                            className="px-3.5 py-2 text-xs border border-neutral-300 rounded-xl font-code text-start"
                          />
                          <input
                            type="url"
                            dir="ltr"
                            placeholder="https://yourstore.com"
                            value={socialWebsite}
                            onChange={(e) => setSocialWebsite(e.target.value)}
                            className="px-3.5 py-2 text-xs border border-neutral-300 rounded-xl font-code text-start"
                          />
                        </div>
                      </div>
                      <button
                        type="submit"
                        disabled={savingStore}
                        className="px-6 py-2.5 rounded-xl bg-[#FF5A1F] hover:bg-orange-600 disabled:opacity-60 text-white text-sm font-bold cursor-pointer"
                      >
                        {savingStore ? t.common.loading : t.common.save}
                      </button>
                    </form>
                  )}

                  {settingsSubTab === 'appearance' && (
                    <div className="bg-white rounded-2xl border border-neutral-200 p-5 md:p-6 space-y-6">
                      <div>
                        <h2 className="text-lg font-extrabold text-[#111111] flex items-center gap-2">
                          <Palette className="w-5 h-5 text-[#FF5A1F]" />
                          <span>{t.seller.sections.appearance}</span>
                        </h2>
                        <p className="text-xs text-neutral-500 mt-1">
                          {lang === 'ar'
                            ? 'خصّص صورة البروفايل الدائرية وصورة غلاف المتجر ووضعية المحاذاة كما تظهر للعملاء.'
                            : 'Customize your circular store avatar, cover banner, and focal position as shoppers see it.'}
                        </p>
                      </div>
                      <div className="rounded-2xl overflow-hidden border border-neutral-200 bg-white">
                        <div className="relative h-36 sm:h-48 bg-neutral-900">
                          {storeBanner ? (
                            <ProductImage
                              src={storeBanner}
                              alt={storeName || 'Cover preview'}
                              className={`w-full h-full object-cover ${bannerObjectClass}`}
                            />
                          ) : (
                            <div className="w-full h-full bg-gradient-to-tr from-[#111111] via-neutral-800 to-[#FF5A1F]/40 flex items-center justify-center text-xs text-neutral-300">
                              {lang === 'ar' ? 'معاينة غلاف المتجر' : 'Store Cover Preview'}
                            </div>
                          )}
                          <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent" />
                        </div>
                        <div className="px-5 pb-5">
                          <div className="-mt-10 relative z-10 flex items-end gap-4">
                            <div className="w-20 h-20 rounded-full overflow-hidden border-4 border-white bg-white shadow-md shrink-0">
                              <ProductImage
                                src={storeLogo}
                                alt={storeName || 'Avatar preview'}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="pb-1 min-w-0">
                              <p className="text-base font-extrabold text-[#111111] truncate flex items-center gap-1.5">
                                <span>{storeName || 'BAZAROOO Store'}</span>
                                {data?.store?.is_verified && <CheckCircle2 className="w-4 h-4 text-[#FF5A1F] shrink-0" />}
                              </p>
                              <p dir="ltr" className="text-xs font-code text-neutral-500 truncate text-start">
                                @{storeUsername || 'yourstore'}
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="p-4 rounded-xl border border-neutral-200 bg-neutral-50 space-y-3">
                          <label className="block text-xs font-bold text-[#111111]">
                            {lang === 'ar' ? 'الصورة الدائرية للمتجر (Logo / Avatar)' : 'Store Circular Avatar'}
                          </label>
                          <MediaUploadControl
                            kind="store_avatar"
                            accept="image/jpeg,image/png,image/webp"
                            allowCamera
                            label={lang === 'ar' ? 'رفع صورة شعار المتجر' : 'Upload Store Avatar'}
                            previewUrl={storeLogo || undefined}
                            previewType="image"
                            onUploaded={(res) => setStoreLogo(res.url)}
                            onClear={() => setStoreLogo(null)}
                          />
                        </div>
                        <div className="p-4 rounded-xl border border-neutral-200 bg-neutral-50 space-y-3">
                          <label className="block text-xs font-bold text-[#111111]">
                            {lang === 'ar' ? 'صورة الغلاف (Cover Banner)' : 'Store Cover Banner'}
                          </label>
                          <MediaUploadControl
                            kind="store_cover"
                            accept="image/jpeg,image/png,image/webp"
                            allowCamera
                            label={lang === 'ar' ? 'رفع غلاف المتجر' : 'Upload Cover Banner'}
                            previewUrl={storeBanner || undefined}
                            previewType="image"
                            onUploaded={(res) => setStoreBanner(res.url)}
                            onClear={() => setStoreBanner(null)}
                          />
                          <div>
                            <p className="text-[11px] text-neutral-500 mb-1.5">
                              {lang === 'ar' ? 'نقطة تركيز الغلاف:' : 'Cover Focal Alignment:'}
                            </p>
                            <div className="grid grid-cols-3 gap-2">
                              {(['top', 'center', 'bottom'] as const).map((pos) => (
                                <button
                                  key={pos}
                                  type="button"
                                  onClick={() => setBannerPosition(pos)}
                                  className={`py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                                    bannerPosition === pos
                                      ? 'bg-[#111111] text-white border-[#111111]'
                                      : 'bg-white text-neutral-700 border-neutral-200'
                                  }`}
                                >
                                  {pos}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={savingStore}
                        onClick={() => handleSaveStore()}
                        className="px-6 py-2.5 rounded-xl bg-[#FF5A1F] hover:bg-orange-600 disabled:opacity-60 text-white text-sm font-bold cursor-pointer"
                      >
                        {savingStore ? t.common.loading : t.common.save}
                      </button>
                    </div>
                  )}

                  {(settingsSubTab === 'delivery' ||
                    settingsSubTab === 'payment_settings' ||
                    settingsSubTab === 'discounts') && (
                    <SellerOperationsPanels
                      tab={settingsSubTab}
                      store={data?.store || null}
                      onUpdated={loadOverview}
                      onGoToStore={() => setSettingsSubTab('store')}
                    />
                  )}

                  {settingsSubTab === 'slug' && (
                    <form
                      onSubmit={handleSaveStore}
                      className="bg-white rounded-2xl border border-neutral-200 p-5 md:p-6 space-y-5"
                    >
                      <div>
                        <h2 className="text-lg font-extrabold text-[#111111] flex items-center gap-2">
                          <Link2 className="w-5 h-5 text-[#FF5A1F]" />
                          <span>
                            {lang === 'ar' ? 'اسم المستخدم والرابط الفريد للمتجر' : 'Store @username & Canonical URL'}
                          </span>
                        </h2>
                        <p className="text-xs text-neutral-500 mt-1">
                          {lang === 'ar'
                            ? 'سيكون رابط متجرك الرسمي: /store/your-slug مع تحويل تلقائي للروابط القديمة.'
                            : 'Your canonical store profile is hosted at /store/your-slug with automatic redirects from previous slugs.'}
                        </p>
                      </div>
                      <div className="space-y-2">
                        <label className="block text-xs font-semibold text-neutral-700">@username / URL slug</label>
                        <div className="flex flex-wrap items-center gap-2">
                          <div
                            className="flex-1 min-w-[220px] flex items-center border border-neutral-300 rounded-xl overflow-hidden bg-white"
                            dir="ltr"
                          >
                            <span className="px-3 py-2.5 bg-neutral-100 text-xs font-code text-neutral-500 border-e border-neutral-200 shrink-0">
                              {origin}/store/
                            </span>
                            <input
                              type="text"
                              value={storeUsername}
                              onChange={(e) => setStoreUsername(e.target.value)}
                              placeholder="my-store-slug"
                              className="flex-1 px-3 py-2.5 text-sm font-code outline-none min-w-0"
                            />
                          </div>
                          <button
                            type="submit"
                            disabled={savingStore || (usernameCheck !== null && !usernameCheck.available)}
                            className="px-5 py-2.5 rounded-xl bg-[#FF5A1F] hover:bg-orange-600 disabled:opacity-50 text-white text-sm font-bold cursor-pointer"
                          >
                            {savingStore ? t.common.loading : t.common.save}
                          </button>
                        </div>
                        {checkingUsername && <p className="text-xs text-neutral-500">{t.common.loading}</p>}
                        {!checkingUsername && usernameCheck && (
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            {usernameCheck.available ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-bold">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>
                                  {lang === 'ar'
                                    ? `متاح: /store/${usernameCheck.normalized}`
                                    : `Available: /store/${usernameCheck.normalized}`}
                                </span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 text-red-600 font-bold">
                                <AlertCircle className="w-3.5 h-3.5" />
                                <span>
                                  {usernameCheck.reason === 'RESERVED'
                                    ? lang === 'ar' ? 'هذا الاسم محجوز للنظام' : 'Reserved system handle'
                                    : usernameCheck.reason === 'TAKEN'
                                      ? lang === 'ar' ? 'هذا الاسم مستخدم بالفعل' : 'Already taken'
                                      : lang === 'ar'
                                        ? 'استخدم 3 إلى 40 حرفاً إنجليزياً أو أرقاماً أو (-)'
                                        : 'Use 3-40 lowercase letters, numbers, or hyphens'}
                                </span>
                              </span>
                            )}
                            {usernameCheck.suggestions && usernameCheck.suggestions[0] && (
                              <button
                                type="button"
                                onClick={() => setStoreUsername(usernameCheck.suggestions![0])}
                                className="px-2.5 py-1 rounded-lg bg-orange-50 border border-orange-200 text-[#FF5A1F] font-code font-bold cursor-pointer"
                              >
                                {lang === 'ar' ? 'اقتراح:' : 'Try:'} {usernameCheck.suggestions[0]}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                      {data?.store && (
                        <div className="pt-4 border-t border-neutral-100 flex flex-wrap items-center gap-2.5">
                          <button
                            type="button"
                            onClick={handleCopyStoreUrl}
                            className="px-4 py-2.5 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span>{lang === 'ar' ? 'نسخ رابط متجري' : 'Copy Store Link'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setSharePayload({
                                targetType: 'store',
                                targetId: data.store!.id,
                                title: data.store!.name,
                                subtitle: data.store!.description,
                                path: `/store/${data.store!.slug || data.store!.id}`,
                                countryCode: data.store!.country_code,
                              })
                            }
                            className="px-4 py-2.5 rounded-xl border border-neutral-200 hover:border-[#FF5A1F] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                          >
                            <Share2 className="w-3.5 h-3.5 text-[#FF5A1F]" />
                            <span>{lang === 'ar' ? 'مشاركة متجري' : 'Share Store'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => navigate('stores', { storeId: data.store!.slug || data.store!.id })}
                            className="px-4 py-2.5 rounded-xl border border-[#FF5A1F] text-[#FF5A1F] hover:bg-orange-50 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>{lang === 'ar' ? 'فتح صفحة متجري' : 'Open Store Page'}</span>
                          </button>
                        </div>
                      )}
                    </form>
                  )}
                </div>
              )}

              {/* 13. ANALYTICS & CUSTOMERS (Sales by Country + Shares + Customers CRM + Reviews + Followers) */}
              {tab === 'analytics' && data && (
                <div className="space-y-6">
                  <div className="bg-white rounded-2xl border border-neutral-200 p-2 flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: 'countries', label: t.seller.salesByCountry, icon: Globe },
                        { id: 'shares', label: lang === 'ar' ? 'المشاركات' : 'Shares', icon: Share2 },
                        { id: 'customers', label: lang === 'ar' ? 'العملاء' : 'Customers', icon: Users },
                        { id: 'reviews', label: t.seller.sections.reviews, icon: Star },
                        { id: 'followers', label: t.seller.sections.followers, icon: Users },
                      ] as const
                    ).map((sub) => {
                      const SIcon = sub.icon;
                      const active = analyticsSubTab === sub.id;
                      return (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() => setAnalyticsSubTab(sub.id)}
                          className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                            active ? 'bg-[#111111] text-white' : 'text-neutral-700 hover:bg-neutral-100'
                          }`}
                        >
                          <SIcon className={`w-3.5 h-3.5 ${active ? 'text-[#FF5A1F]' : 'text-neutral-500'}`} />
                          <span>{sub.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {analyticsSubTab === 'countries' && (
                    <div className="bg-white rounded-2xl border border-neutral-200 p-5 md:p-6 space-y-4">
                      <h2 className="text-base font-bold text-[#111111] flex items-center gap-2">
                        <Globe className="w-4 h-4 text-[#FF5A1F]" />
                        <span>{t.seller.salesByCountry}</span>
                      </h2>
                      {(!data.salesByCountry || data.salesByCountry.length === 0) ? (
                        <p className="text-xs text-neutral-500 py-2">{t.common.noResults}</p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs text-start">
                            <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                              <tr>
                                <th className="p-3 text-start">{t.common.country}</th>
                                <th className="p-3 text-start">{t.seller.sections.orders}</th>
                                <th className="p-3 text-start">{lang === 'ar' ? 'الإيرادات' : 'Revenue'}</th>
                                <th className="p-3 text-start">{lang === 'ar' ? 'توزيع الحالات' : 'Status'}</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-neutral-100">
                              {data.salesByCountry.map((row) => {
                                const cObj = countries.find((c) => c.code === row.country_code);
                                const cLabel = cObj
                                  ? getLocalizedText(lang, cObj.name_ar, cObj.name_fr, cObj.name_en)
                                  : row.country_code;
                                const revEntries = Object.entries(row.revenue_by_currency || {});
                                return (
                                  <tr key={row.country_code}>
                                    <td className="p-3 font-bold text-[#111111]">
                                      {getCountryFlagEmoji(row.country_code)} {cLabel} ({row.country_code})
                                    </td>
                                    <td className="p-3 font-mono-num">
                                      {row.orders_count} ({row.active_orders_count} {lang === 'ar' ? 'نشط' : 'active'})
                                    </td>
                                    <td className="p-3 font-mono-num font-bold text-[#FF5A1F]">
                                      {revEntries.length > 0
                                        ? revEntries.map(([cur, amt]) => formatMoney(amt, cur, currencies, lang)).join(' · ')
                                        : '—'}
                                    </td>
                                    <td className="p-3 font-mono-num text-[11px] text-neutral-600">
                                      {Object.entries(row.status_breakdown || {})
                                        .filter(([, cnt]) => cnt > 0)
                                        .map(([stKey, cnt]) => `${stKey}: ${cnt}`)
                                        .join(' · ') || '—'}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}

                  {analyticsSubTab === 'shares' && (
                    <div className="bg-white rounded-2xl border border-neutral-200 p-5 md:p-6 space-y-4">
                      <h2 className="text-base font-bold text-[#111111] flex items-center gap-2">
                        <Share2 className="w-4 h-4 text-[#FF5A1F]" />
                        <span>{lang === 'ar' ? 'تحليلات المشاركة الاجتماعية' : 'Social Share Analytics'}</span>
                      </h2>
                      <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-2">
                        {(Object.keys(PLATFORM_LABELS) as SharePlatform[]).map((plat) => (
                          <div key={plat} className="p-2.5 rounded-xl bg-neutral-50 border border-neutral-100 text-center">
                            <p className="text-[11px] text-neutral-500 truncate">{PLATFORM_LABELS[plat]}</p>
                            <p className="text-sm font-extrabold font-mono-num text-[#111111] mt-0.5">
                              {data.shareAnalytics?.byPlatform?.[plat] || 0}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {analyticsSubTab === 'customers' && (
                    <SellerOperationsPanels
                      tab="customers"
                      store={data.store || null}
                      onUpdated={loadOverview}
                      onGoToStore={() => {
                        setSettingsSubTab('store');
                        setTab('settings');
                      }}
                    />
                  )}

                  {analyticsSubTab === 'reviews' && (
                    <div className="space-y-4">
                      {(!data.reviews || data.reviews.length === 0) ? (
                        <div className="bg-white rounded-2xl border border-neutral-200 p-10 text-center text-sm text-neutral-500">
                          {t.common.noResults}
                        </div>
                      ) : (
                        data.reviews.map((rev) => (
                          <div key={rev.id} className="bg-white rounded-2xl border border-neutral-200 p-4 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-bold text-[#111111]">{rev.author_name}</span>
                              <StarRatingBadge average={rev.rating} showCount={false} size="sm" />
                            </div>
                            <p className="text-xs text-neutral-700 leading-relaxed">{rev.comment}</p>
                            <p className="text-[11px] text-neutral-400 font-mono-num">{rev.created_at.slice(0, 10)}</p>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {analyticsSubTab === 'followers' && (
                    <div className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-4">
                      <div className="flex items-center justify-between pb-3 border-b border-neutral-100">
                        <h2 className="text-base font-bold text-[#111111] flex items-center gap-2">
                          <Users className="w-4 h-4 text-[#FF5A1F]" />
                          <span>{t.seller.sections.followers}</span>
                        </h2>
                        <span className="px-3 py-1 rounded-lg bg-neutral-100 text-xs font-extrabold font-mono-num">
                          {data.store?.followers_count || data.followers?.length || 0} {t.stores.followers}
                        </span>
                      </div>
                      {(!data.followers || data.followers.length === 0) ? (
                        <p className="text-sm text-neutral-500 py-6 text-center">{t.common.noResults}</p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {data.followers.map((fl) => (
                            <div key={fl.id} className="p-3.5 rounded-xl border border-neutral-200 flex items-center gap-3">
                              <div className="w-10 h-10 rounded-full bg-[#111111] text-white flex items-center justify-center font-bold text-sm shrink-0">
                                {fl.full_name.slice(0, 1).toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-[#111111] truncate">{fl.full_name}</p>
                                <p className="text-xs text-neutral-500 truncate">
                                  {[fl.city, fl.country_code].filter(Boolean).join(', ')}
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Legacy Direct Fallback Tabs */}
              {(tab === 'customers' ||
                tab === 'discounts' ||
                tab === 'delivery' ||
                tab === 'payment_settings') && (
                <SellerOperationsPanels
                  tab={tab}
                  store={data?.store || null}
                  onUpdated={loadOverview}
                  onGoToStore={() => {
                    setSettingsSubTab('store');
                    setTab('settings');
                  }}
                />
              )}
            </>
          )}
        </div>
      </div>

      {/* Story Viewers Modal */}
      {viewersModalStory && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setViewersModalStory(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 border border-neutral-200 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-neutral-100">
              <h3 className="text-base font-extrabold text-[#111111]">
                {lang === 'ar' ? 'مشاهدات القصة' : 'Story Viewers'} ({viewersModalStory.views_count})
              </h3>
              <button
                type="button"
                onClick={() => setViewersModalStory(null)}
                className="w-8 h-8 rounded-lg hover:bg-neutral-100 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {viewersModalStory.viewers.length === 0 ? (
              <p className="text-xs text-neutral-500 py-4 text-center">{t.common.noResults}</p>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-neutral-100 text-xs">
                {viewersModalStory.viewers.map((sv) => (
                  <div key={sv.id} className="py-2.5 flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#111111]">
                      {sv.viewer_name || (lang === 'ar' ? 'زائر' : 'Visitor')}
                    </span>
                    <span className="font-mono-num text-neutral-400">
                      {sv.viewed_at.slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <ShareModal payload={sharePayload} onClose={() => setSharePayload(null)} />
    </div>
  );
}
