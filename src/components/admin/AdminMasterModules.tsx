import React, { useCallback, useEffect, useState } from 'react';
import {
  Award,
  Bell,
  Check,
  CheckCircle2,
  FolderPlus,
  Package,
  Pencil,
  Plus,
  Send,
  Sparkles,
  Store as StoreIcon,
  Trash2,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiFetch } from '../../lib/api';
import { getLocalizedText } from '../../lib/i18n';
import { formatMoney, getCountryFlagEmoji } from '../../shared/rules';
import type {
  AffiliateProfile,
  Category,
  CategoryAttributeField,
  Country,
  Currency,
  FeaturedProduct,
  Notification,
  OfficialStoreSettings,
  Order,
  PlatformSection,
  Product,
  Profile,
  Store,
} from '../../shared/types';
import { ProductImage } from '../ProductImage';
import { AdminEmployeesTeamPanel } from './AdminEmployeesTeamPanel';

interface AdminFeaturedRow extends FeaturedProduct {
  product: Product | null;
  store: Store | null;
}

interface AdminAffiliateDirectoryRow extends Profile {
  affiliateProfile: AffiliateProfile | null;
  clicks_count: number;
  referred_sellers_count: number;
  total_commissions: number;
}

interface AdminCustomerRow extends Profile {
  orders_count: number;
  total_spent: number;
}

interface Props {
  section: 'employees' | 'official_store' | 'featured' | 'affiliates' | 'customers' | 'categories' | 'notifications';
  allCountries: Country[];
  allCurrencies: Currency[];
  categories: Category[];
  allProducts: Array<Product & { store?: Store | null }>;
  onRefreshParent: () => Promise<void>;
}

export function AdminMasterModules({
  section,
  allCountries,
  allCurrencies,
  categories,
  allProducts,
  onRefreshParent,
}: Props) {
  const { lang, t, bootstrap, pushToast, bumpDataVersion } = useApp();
  const defaultCur = bootstrap?.settings?.default_currency || 'MAD';

  // ---------------- OFFICIAL STORE ----------------
  const [offStore, setOffStore] = useState<Store | null>(null);
  const [offSettings, setOffSettings] = useState<OfficialStoreSettings | null>(null);
  const [offProducts, setOffProducts] = useState<Product[]>([]);
  const [offOrders, setOffOrders] = useState<Order[]>([]);
  const [offSalesByCur, setOffSalesByCur] = useState<Record<string, number>>({});
  const [loadingOff, setLoadingOff] = useState(false);

  const [offName, setOffName] = useState('');
  const [offDesc, setOffDesc] = useState('');
  const [offWhatsapp, setOffWhatsapp] = useState('');
  const [offEmail, setOffEmail] = useState('');
  const [offSlaHours, setOffSlaHours] = useState('24');
  const [offShipAr, setOffShipAr] = useState('');
  const [offShipEn, setOffShipEn] = useState('');
  const [offRetAr, setOffRetAr] = useState('');
  const [offRetEn, setOffRetEn] = useState('');

  const activeCategories = categories.filter((c) => c.is_active !== false);
  const firstActiveCategoryId = activeCategories[0]?.id || categories[0]?.id || 'cat-electronics';

  const [offProdTitleAr, setOffProdTitleAr] = useState('');
  const [offProdTitleEn, setOffProdTitleEn] = useState('');
  const [offProdDescAr, setOffProdDescAr] = useState('');
  const [offProdPrice, setOffProdPrice] = useState('');
  const [offProdCurrency, setOffProdCurrency] = useState(defaultCur);
  const [offProdDiscount, setOffProdDiscount] = useState('0');
  const [offProdStock, setOffProdStock] = useState('25');
  const [offProdCategory, setOffProdCategory] = useState(firstActiveCategoryId);
  const [offProdSku, setOffProdSku] = useState('');
  const [offProdImage, setOffProdImage] = useState('');
  const [editingOffProdId, setEditingOffProdId] = useState<string | null>(null);
  const [savingOffSettings, setSavingOffSettings] = useState(false);
  const [savingOffProd, setSavingOffProd] = useState(false);

  // ---------------- FEATURED ----------------
  const [featuredItems, setFeaturedItems] = useState<AdminFeaturedRow[]>([]);
  const [loadingFeatured, setLoadingFeatured] = useState(false);
  const [savingFeatured, setSavingFeatured] = useState(false);
  const [featProductId, setFeatProductId] = useState('');
  const [featTitleAr, setFeatTitleAr] = useState('');
  const [featTitleEn, setFeatTitleEn] = useState('');
  const [featDescAr, setFeatDescAr] = useState('');
  const [featDescEn, setFeatDescEn] = useState('');
  const [featPriority, setFeatPriority] = useState('1');
  const [featCountries, setFeatCountries] = useState<string[]>(['ALL']);
  const [featStartsAt, setFeatStartsAt] = useState('');
  const [featEndsAt, setFeatEndsAt] = useState('');

  // ---------------- AFFILIATES DIRECTORY ----------------
  const [affiliates, setAffiliates] = useState<AdminAffiliateDirectoryRow[]>([]);
  const [loadingAffiliates, setLoadingAffiliates] = useState(false);
  const [rejectAffId, setRejectAffId] = useState<string | null>(null);
  const [rejectAffReason, setRejectAffReason] = useState('');
  const [editingAffCodeId, setEditingAffCodeId] = useState<string | null>(null);
  const [editingAffCodeVal, setEditingAffCodeVal] = useState('');

  // ---------------- CUSTOMERS ----------------
  const [customers, setCustomers] = useState<AdminCustomerRow[]>([]);
  const [loadingCustomers, setLoadingCustomers] = useState(false);
  const [customerSearch, setCustomerSearch] = useState('');

  // ---------------- CATEGORIES ----------------
  const [catSectionFilter, setCatSectionFilter] = useState<'all' | 'market' | 'immobilier' | 'auto'>('all');
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [catSection, setCatSection] = useState<'market' | 'immobilier' | 'auto'>('market');
  const [catNameAr, setCatNameAr] = useState('');
  const [catNameFr, setCatNameFr] = useState('');
  const [catNameEn, setCatNameEn] = useState('');
  const [catSlug, setCatSlug] = useState('');
  const [catSortOrder, setCatSortOrder] = useState('');
  const [catAttributes, setCatAttributes] = useState<Array<CategoryAttributeField & { _optionsText?: string }>>([]);
  const [savingCat, setSavingCat] = useState(false);

  // ---------------- NOTIFICATIONS ----------------
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loadingNotifs, setLoadingNotifs] = useState(false);
  const [savingNotif, setSavingNotif] = useState(false);
  const [notifTargetRole, setNotifTargetRole] = useState('ALL');
  const [notifTargetUserId, setNotifTargetUserId] = useState('');
  const [notifTitleAr, setNotifTitleAr] = useState('');
  const [notifTitleEn, setNotifTitleEn] = useState('');
  const [notifBodyAr, setNotifBodyAr] = useState('');
  const [notifBodyEn, setNotifBodyEn] = useState('');

  const loadOfficialStore = useCallback(async () => {
    setLoadingOff(true);
    try {
      const res = await apiFetch<{
        store: Store;
        settings: OfficialStoreSettings | null;
        products: Product[];
        orders: Order[];
        salesByCurrency: Record<string, number>;
      }>('/api/admin/official-store');
      setOffStore(res.store);
      setOffSettings(res.settings);
      setOffProducts(res.products || []);
      setOffOrders(res.orders || []);
      setOffSalesByCur(res.salesByCurrency || {});
      if (res.store) {
        setOffName(res.store.name);
        setOffDesc(res.store.description);
        setOffWhatsapp(res.store.whatsapp_phone);
        setOffEmail(res.store.contact_email || '');
      }
      if (res.settings) {
        setOffSlaHours(String(res.settings.dispatch_sla_hours || 24));
        setOffShipAr(res.settings.shipping_policy_ar || '');
        setOffShipEn(res.settings.shipping_policy_en || '');
        setOffRetAr(res.settings.return_policy_ar || '');
        setOffRetEn(res.settings.return_policy_en || '');
      }
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setLoadingOff(false);
    }
  }, [pushToast]);

  const loadFeatured = useCallback(async () => {
    setLoadingFeatured(true);
    try {
      const res = await apiFetch<{ featuredProducts: AdminFeaturedRow[] }>('/api/admin/featured-products');
      setFeaturedItems(res.featuredProducts || []);
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setLoadingFeatured(false);
    }
  }, [pushToast]);

  const loadAffiliates = useCallback(async () => {
    setLoadingAffiliates(true);
    try {
      const res = await apiFetch<{ affiliates: AdminAffiliateDirectoryRow[] }>('/api/admin/affiliate/affiliates');
      setAffiliates(res.affiliates || []);
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setLoadingAffiliates(false);
    }
  }, [pushToast]);

  const loadCustomers = useCallback(async () => {
    setLoadingCustomers(true);
    try {
      const res = await apiFetch<{ customers: AdminCustomerRow[] }>('/api/admin/customers');
      setCustomers(res.customers || []);
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setLoadingCustomers(false);
    }
  }, [pushToast]);

  const loadNotifications = useCallback(async () => {
    setLoadingNotifs(true);
    try {
      const res = await apiFetch<{ notifications: Notification[] }>('/api/admin/notifications');
      setNotifications(res.notifications || []);
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setLoadingNotifs(false);
    }
  }, [pushToast]);

  useEffect(() => {
    if (section === 'official_store') loadOfficialStore();
    if (section === 'featured') loadFeatured();
    if (section === 'affiliates') loadAffiliates();
    if (section === 'customers') loadCustomers();
    if (section === 'notifications') loadNotifications();
  }, [section, loadOfficialStore, loadFeatured, loadAffiliates, loadCustomers, loadNotifications]);

  useEffect(() => {
    if (!editingOffProdId && activeCategories.length > 0 && !activeCategories.some((c) => c.id === offProdCategory)) {
      setOffProdCategory(activeCategories[0].id);
    }
  }, [activeCategories, editingOffProdId, offProdCategory]);

  useEffect(() => {
    const featuredIds = new Set(featuredItems.map((f) => f.product_id));
    const eligible = allProducts.filter(
      (p) => p.is_active && p.stock > 0 && p.status !== 'DRAFT' && p.status !== 'HIDDEN' && !featuredIds.has(p.id)
    );
    setFeatProductId((prev) => (prev && eligible.some((p) => p.id === prev) ? prev : eligible[0]?.id || ''));
  }, [allProducts, featuredItems]);

  // ---------------- 1. EMPLOYEES ----------------
  if (section === 'employees') {
    return <AdminEmployeesTeamPanel onRefreshParent={onRefreshParent} />;
  }

  // ---------------- 2. OFFICIAL STORE ----------------
  if (section === 'official_store') {
    const resetOffProd = () => {
      setEditingOffProdId(null);
      setOffProdTitleAr('');
      setOffProdTitleEn('');
      setOffProdDescAr('');
      setOffProdPrice('');
      setOffProdDiscount('0');
      setOffProdStock('25');
      setOffProdCategory(firstActiveCategoryId);
      setOffProdSku('');
      setOffProdImage('');
    };

    return (
      <div className="space-y-6">
        {loadingOff ? (
          <div className="bg-white rounded-2xl border border-neutral-200 p-8 text-center text-sm text-neutral-500">
            {t.common.loading}
          </div>
        ) : (
          <>
            <div className="bg-[#111111] text-white rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs font-bold text-[#FF5A1F]">OFFICIAL PLATFORM STORE · SLA {offSettings?.dispatch_sla_hours || 24}h</p>
                <h2 className="text-xl font-extrabold mt-1">{offStore?.name || 'BAZAROOO Official Store'}</h2>
              </div>
              <div className="flex flex-wrap gap-3 text-xs font-mono-num">
                <div className="px-3.5 py-2 rounded-xl bg-white/10">
                  {lang === 'ar' ? 'المنتجات' : 'Products'}: <strong>{offProducts.length}</strong>
                </div>
                <div className="px-3.5 py-2 rounded-xl bg-white/10">
                  {lang === 'ar' ? 'الطلبات' : 'Orders'}: <strong>{offOrders.length}</strong>
                </div>
                <div className="px-3.5 py-2 rounded-xl bg-[#FF5A1F]/20 text-[#FF5A1F]">
                  {lang === 'ar' ? 'المبيعات' : 'Sales'}:{' '}
                  <strong>
                    {Object.entries(offSalesByCur).length > 0
                      ? Object.entries(offSalesByCur)
                          .map(([c, a]) => formatMoney(a, c, allCurrencies, lang))
                          .join(' · ')
                      : formatMoney(0, defaultCur, allCurrencies, lang)}
                  </strong>
                </div>
              </div>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (savingOffSettings) return;
                setSavingOffSettings(true);
                try {
                  await apiFetch('/api/admin/official-store', {
                    method: 'PUT',
                    body: JSON.stringify({
                      name: offName,
                      description: offDesc,
                      whatsapp_phone: offWhatsapp,
                      contact_email: offEmail,
                      dispatch_sla_hours: Number(offSlaHours || 24),
                      shipping_policy_ar: offShipAr,
                      shipping_policy_en: offShipEn,
                      return_policy_ar: offRetAr,
                      return_policy_en: offRetEn,
                    }),
                  });
                  pushToast(lang === 'ar' ? 'تم تحديث إعدادات المتجر الرسمي' : 'Official Store updated', 'success');
                  bumpDataVersion();
                  await loadOfficialStore();
                } catch (err: any) {
                  pushToast(err.message, 'error');
                } finally {
                  setSavingOffSettings(false);
                }
              }}
              className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-4"
            >
              <h3 className="text-sm font-extrabold text-[#111111] flex items-center gap-2">
                <StoreIcon className="w-4 h-4 text-[#FF5A1F]" />
                <span>{lang === 'ar' ? 'سياسات وإعدادات متجر BAZAROOO الرسمي' : 'Official Store Settings & Policies'}</span>
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-neutral-600 mb-1">
                    {lang === 'ar' ? 'اسم المتجر الرسمي' : 'Official Store Name'}
                  </label>
                  <input
                    type="text"
                    required
                    value={offName}
                    onChange={(e) => setOffName(e.target.value)}
                    placeholder="Store Name"
                    className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-neutral-600 mb-1">
                    {lang === 'ar' ? 'واتساب الطلبات' : 'WhatsApp Phone'}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={offWhatsapp}
                    onChange={(e) => setOffWhatsapp(e.target.value)}
                    placeholder="WhatsApp"
                    className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl font-code"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-neutral-600 mb-1">
                    {lang === 'ar' ? 'البريد الإلكتروني' : 'Contact Email'}
                  </label>
                  <input
                    type="email"
                    dir="ltr"
                    value={offEmail}
                    onChange={(e) => setOffEmail(e.target.value)}
                    placeholder="Email"
                    className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl font-code"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-neutral-600 mb-1">
                    {lang === 'ar' ? 'مهلة التجهيز (ساعات)' : 'Dispatch SLA (Hours)'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={offSlaHours}
                    onChange={(e) => setOffSlaHours(e.target.value)}
                    placeholder="SLA Hours"
                    className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl font-mono-num"
                  />
                </div>
              </div>
              <textarea
                rows={2}
                value={offDesc}
                onChange={(e) => setOffDesc(e.target.value)}
                placeholder={lang === 'ar' ? 'وصف المتجر الرسمي' : 'Store Description'}
                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
              />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={offShipAr}
                  onChange={(e) => setOffShipAr(e.target.value)}
                  placeholder={lang === 'ar' ? 'سياسة الشحن (AR)' : 'Shipping Policy (AR)'}
                  className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                />
                <input
                  type="text"
                  dir="ltr"
                  value={offShipEn}
                  onChange={(e) => setOffShipEn(e.target.value)}
                  placeholder="Shipping Policy (EN)"
                  className="px-3 py-2 text-xs border border-neutral-300 rounded-xl text-start"
                />
                <input
                  type="text"
                  value={offRetAr}
                  onChange={(e) => setOffRetAr(e.target.value)}
                  placeholder={lang === 'ar' ? 'سياسة الاسترجاع (AR)' : 'Return Policy (AR)'}
                  className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                />
                <input
                  type="text"
                  dir="ltr"
                  value={offRetEn}
                  onChange={(e) => setOffRetEn(e.target.value)}
                  placeholder="Return Policy (EN)"
                  className="px-3 py-2 text-xs border border-neutral-300 rounded-xl text-start"
                />
              </div>
              <button
                type="submit"
                disabled={savingOffSettings}
                className="px-5 py-2 rounded-xl bg-[#FF5A1F] disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
              >
                {savingOffSettings ? t.common.loading : t.common.save}
              </button>
            </form>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (savingOffProd) return;
                  const parsedPrice = Number(offProdPrice);
                  if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
                    pushToast(lang === 'ar' ? 'أدخل سعراً صحيحاً أكبر من 0' : 'Enter a valid price above 0', 'error');
                    return;
                  }
                  const parsedStock = Math.max(0, Math.floor(Number(offProdStock) || 0));
                  const parsedDiscount = Math.min(90, Math.max(0, Math.floor(Number(offProdDiscount) || 0)));
                  setSavingOffProd(true);
                  try {
                    const payload = {
                      title_ar: offProdTitleAr.trim(),
                      title_en: (offProdTitleEn || offProdTitleAr).trim(),
                      description_ar: offProdDescAr.trim(),
                      price_mad: parsedPrice,
                      currency_code: offProdCurrency,
                      discount_percent: parsedDiscount,
                      stock: parsedStock,
                      category_id: offProdCategory || firstActiveCategoryId,
                      sku: offProdSku.trim(),
                      available_countries: ['ALL'],
                      images: offProdImage ? [offProdImage] : undefined,
                    };
                    if (editingOffProdId) {
                      await apiFetch(`/api/admin/official-store/products/${editingOffProdId}`, {
                        method: 'PUT',
                        body: JSON.stringify(payload),
                      });
                    } else {
                      await apiFetch('/api/admin/official-store/products', {
                        method: 'POST',
                        body: JSON.stringify(payload),
                      });
                    }
                    resetOffProd();
                    bumpDataVersion();
                    pushToast(lang === 'ar' ? 'تم حفظ منتج المتجر الرسمي' : 'Official product saved', 'success');
                    await loadOfficialStore();
                    await onRefreshParent();
                  } catch (err: any) {
                    pushToast(err.message, 'error');
                  } finally {
                    setSavingOffProd(false);
                  }
                }}
                className="lg:col-span-5 bg-white rounded-2xl border border-neutral-200 p-5 space-y-3 h-fit"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-extrabold text-[#111111]">
                    {editingOffProdId
                      ? lang === 'ar' ? 'تعديل منتج رسمي' : 'Edit Official Product'
                      : lang === 'ar' ? 'إضافة منتج للمتجر الرسمي' : 'Add Official Product'}
                  </h3>
                  {editingOffProdId && (
                    <button type="button" onClick={resetOffProd} className="text-xs text-neutral-500 cursor-pointer">
                      {t.common.cancel}
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  required
                  placeholder={lang === 'ar' ? 'اسم المنتج (AR)' : 'Product Name (AR)'}
                  value={offProdTitleAr}
                  onChange={(e) => setOffProdTitleAr(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                />
                <input
                  type="text"
                  placeholder="Product Name (EN)"
                  value={offProdTitleEn}
                  onChange={(e) => setOffProdTitleEn(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    required
                    min={0.01}
                    step="0.01"
                    placeholder={lang === 'ar' ? 'السعر' : 'Price'}
                    value={offProdPrice}
                    onChange={(e) => setOffProdPrice(e.target.value)}
                    className="px-3 py-2 text-xs border border-neutral-300 rounded-xl font-mono-num"
                  />
                  <select
                    value={offProdCurrency}
                    onChange={(e) => setOffProdCurrency(e.target.value)}
                    className="px-2 py-2 text-xs border border-neutral-300 rounded-xl bg-white"
                  >
                    {allCurrencies.map((c) => (
                      <option key={c.code} value={c.code}>{c.code}</option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={0}
                    max={90}
                    placeholder="Discount %"
                    value={offProdDiscount}
                    onChange={(e) => setOffProdDiscount(e.target.value)}
                    className="px-3 py-2 text-xs border border-neutral-300 rounded-xl font-mono-num"
                  />
                  <input
                    type="number"
                    min={0}
                    required
                    placeholder="Stock"
                    value={offProdStock}
                    onChange={(e) => setOffProdStock(e.target.value)}
                    className="px-3 py-2 text-xs border border-neutral-300 rounded-xl font-mono-num"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={offProdCategory}
                    onChange={(e) => setOffProdCategory(e.target.value)}
                    data-testid="official-product-category-select"
                    required
                    className="px-2 py-2 text-xs border border-neutral-300 rounded-xl bg-white"
                  >
                    {activeCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {getLocalizedText(lang, c.name_ar, c.name_fr, c.name_en)}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    dir="ltr"
                    placeholder="SKU"
                    value={offProdSku}
                    onChange={(e) => setOffProdSku(e.target.value)}
                    className="px-3 py-2 text-xs border border-neutral-300 rounded-xl font-code"
                  />
                </div>
                <textarea
                  rows={2}
                  placeholder={lang === 'ar' ? 'الوصف' : 'Description'}
                  value={offProdDescAr}
                  onChange={(e) => setOffProdDescAr(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                />
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const fd = new FormData();
                    fd.append('file', f);
                    try {
                      const up = await apiFetch<{ url: string }>('/api/upload/product-image', { method: 'POST', body: fd });
                      setOffProdImage(up.url);
                      pushToast(lang === 'ar' ? 'تم رفع الصورة' : 'Image uploaded', 'success');
                    } catch (err: any) {
                      pushToast(err.message, 'error');
                    }
                  }}
                  className="text-xs w-full"
                />
                <button
                  type="submit"
                  disabled={savingOffProd}
                  data-testid="official-product-submit"
                  className="w-full py-2.5 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                >
                  {savingOffProd
                    ? t.common.loading
                    : editingOffProdId
                      ? t.common.save
                      : lang === 'ar'
                        ? 'إضافة للمتجر الرسمي'
                        : 'Publish Official Product'}
                </button>
              </form>

              <div className="lg:col-span-7 space-y-4">
                <div className="bg-white rounded-2xl border border-neutral-200 divide-y divide-neutral-100">
                  {offProducts.map((p) => (
                    <div key={p.id} className="p-4 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-12 h-12 rounded-xl overflow-hidden bg-neutral-100 shrink-0">
                          <ProductImage src={p.images[0]} alt={p.title_ar} className="w-full h-full object-cover" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#111111] truncate">
                            {getLocalizedText(lang, p.title_ar, p.title_fr, p.title_en)}
                          </p>
                          <p className="text-[11px] font-mono-num text-neutral-500">
                            {formatMoney(p.price_mad, p.currency_code || defaultCur, allCurrencies, lang)} · Stock: {p.stock}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingOffProdId(p.id);
                            setOffProdTitleAr(p.title_ar);
                            setOffProdTitleEn(p.title_en);
                            setOffProdDescAr(p.description_ar);
                            setOffProdPrice(String(p.price_mad));
                            setOffProdCurrency(p.currency_code || defaultCur);
                            setOffProdDiscount(String(p.discount_percent));
                            setOffProdStock(String(p.stock));
                            setOffProdCategory(p.category_id);
                            setOffProdSku(p.sku || '');
                            setOffProdImage(p.images[0] || '');
                          }}
                          className="p-1.5 rounded-lg hover:bg-neutral-100 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await apiFetch(`/api/admin/official-store/products/${p.id}`, { method: 'DELETE' });
                              bumpDataVersion();
                              await loadOfficialStore();
                              await onRefreshParent();
                            } catch (err: any) {
                              pushToast(err.message, 'error');
                            }
                          }}
                          className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {offOrders.length > 0 && (
                  <div className="bg-white rounded-2xl border border-neutral-200 overflow-hidden">
                    <div className="p-4 border-b border-neutral-100">
                      <h4 className="text-xs font-extrabold text-[#111111]">
                        {lang === 'ar' ? 'طلبات المتجر الرسمي' : 'Official Store Orders'}
                      </h4>
                    </div>
                    <div className="divide-y divide-neutral-100">
                      {offOrders.map((o) => (
                        <div key={o.id} className="p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div>
                            <p className="font-bold">{o.customer_name} · {o.shipping_city}</p>
                            <p className="font-mono-num text-neutral-500">
                              #{o.id.slice(0, 8)} · {formatMoney(o.total_mad, o.currency_code, allCurrencies, lang)}
                            </p>
                          </div>
                          <select
                            value={o.status}
                            onChange={async (e) => {
                              try {
                                await apiFetch(`/api/admin/official-store/orders/${o.id}`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({ status: e.target.value }),
                                });
                                await loadOfficialStore();
                              } catch (err: any) {
                                pushToast(err.message, 'error');
                              }
                            }}
                            className="px-2.5 py-1 border border-neutral-300 rounded-lg bg-white text-xs font-semibold"
                          >
                            <option value="pending">pending</option>
                            <option value="confirmed">confirmed</option>
                            <option value="shipped">shipped</option>
                            <option value="delivered">delivered</option>
                            <option value="cancelled">cancelled</option>
                          </select>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    );
  }

  // ---------------- 3. FEATURED PRODUCTS ----------------
  if (section === 'featured') {
    const featuredIds = new Set(featuredItems.map((f) => f.product_id));
    const eligibleProducts = allProducts.filter(
      (p) => p.is_active && p.stock > 0 && p.status !== 'DRAFT' && p.status !== 'HIDDEN' && !featuredIds.has(p.id)
    );

    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (savingFeatured) return;
            const targetProductId = featProductId || eligibleProducts[0]?.id;
            if (!targetProductId) {
              pushToast(
                lang === 'ar' ? 'لا توجد منتجات متاحة للإضافة حالياً' : 'No eligible product selected',
                'error'
              );
              return;
            }
            setSavingFeatured(true);
            try {
              await apiFetch('/api/admin/featured-products', {
                method: 'POST',
                body: JSON.stringify({
                  product_id: targetProductId,
                  promo_title_ar: featTitleAr,
                  promo_title_en: featTitleEn || featTitleAr,
                  promo_desc_ar: featDescAr,
                  promo_desc_en: featDescEn || featDescAr,
                  priority: Number(featPriority || 1),
                  target_countries: featCountries,
                  starts_at: featStartsAt || null,
                  ends_at: featEndsAt || null,
                  is_active: true,
                }),
              });
              setFeatTitleAr('');
              setFeatTitleEn('');
              setFeatDescAr('');
              setFeatDescEn('');
              pushToast(lang === 'ar' ? 'تمت إضافة المنتج إلى المختارات' : 'Product featured', 'success');
              bumpDataVersion();
              await loadFeatured();
            } catch (err: any) {
              pushToast(err.message, 'error');
            } finally {
              setSavingFeatured(false);
            }
          }}
          className="lg:col-span-5 bg-white rounded-2xl border border-neutral-200 p-5 space-y-3 h-fit"
        >
          <h2 className="text-base font-extrabold text-[#111111] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#FF5A1F]" />
            <span>{lang === 'ar' ? 'تمييز منتج في الصفحة الرئيسية' : 'Feature Existing Product'}</span>
          </h2>
          <select
            value={featProductId}
            onChange={(e) => setFeatProductId(e.target.value)}
            data-testid="featured-product-select"
            required
            className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl bg-white"
          >
            {eligibleProducts.length === 0 ? (
              <option value="">
                {lang === 'ar' ? 'جميع المنتجات المؤهلة مميزة بالفعل' : 'All eligible products are already featured'}
              </option>
            ) : (
              eligibleProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {getLocalizedText(lang, p.title_ar, p.title_fr, p.title_en)} ({p.store?.name || p.store_id})
                </option>
              ))
            )}
          </select>
          <input
            type="text"
            placeholder={lang === 'ar' ? 'عنوان ترويجي اختياري (AR)' : 'Promo Title (AR)'}
            value={featTitleAr}
            onChange={(e) => setFeatTitleAr(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
          />
          <input
            type="text"
            placeholder="Promo Title (EN)"
            value={featTitleEn}
            onChange={(e) => setFeatTitleEn(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
          />
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[11px] text-neutral-500 mb-1">Priority</label>
              <input
                type="number"
                min={1}
                value={featPriority}
                onChange={(e) => setFeatPriority(e.target.value)}
                className="w-full px-2.5 py-2 text-xs border border-neutral-300 rounded-xl font-mono-num"
              />
            </div>
            <div>
              <label className="block text-[11px] text-neutral-500 mb-1">Starts</label>
              <input
                type="date"
                value={featStartsAt}
                onChange={(e) => setFeatStartsAt(e.target.value)}
                className="w-full px-2 py-2 text-xs border border-neutral-300 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-[11px] text-neutral-500 mb-1">Ends</label>
              <input
                type="date"
                value={featEndsAt}
                onChange={(e) => setFeatEndsAt(e.target.value)}
                className="w-full px-2 py-2 text-xs border border-neutral-300 rounded-xl"
              />
            </div>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-neutral-600">{lang === 'ar' ? 'الدول المستهدفة' : 'Target Countries'}</span>
            <button
              type="button"
              onClick={() => setFeatCountries((prev) => (prev.includes('ALL') ? ['MA'] : ['ALL']))}
              className="px-2 py-0.5 rounded bg-neutral-100 font-bold cursor-pointer"
            >
              {featCountries.includes('ALL') ? 'ALL' : featCountries.join(', ')}
            </button>
          </div>
          <button
            type="submit"
            disabled={savingFeatured || eligibleProducts.length === 0}
            className="w-full py-2.5 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
          >
            {savingFeatured
              ? t.common.loading
              : lang === 'ar'
                ? 'إضافة إلى المنتجات المختارة'
                : 'Add to Featured Picks'}
          </button>
        </form>

        <div className="lg:col-span-7 space-y-3">
          {loadingFeatured ? (
            <div className="bg-white rounded-2xl border border-neutral-200 p-8 text-center text-xs text-neutral-500">
              {t.common.loading}
            </div>
          ) : featuredItems.length === 0 ? (
            <div className="bg-white rounded-2xl border border-neutral-200 p-8 text-center text-xs text-neutral-500">
              {lang === 'ar' ? 'لا توجد منتجات مختارة حالياً.' : 'No featured products yet.'}
            </div>
          ) : (
            featuredItems.map((fp) => (
              <div key={fp.id} className="bg-white rounded-2xl border border-neutral-200 p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-12 h-12 rounded-xl overflow-hidden bg-neutral-100 shrink-0">
                    <ProductImage src={fp.promo_image_url || fp.product?.images?.[0]} alt={fp.promo_title_ar || 'Featured'} className="w-full h-full object-cover" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#111111] truncate">
                      #{fp.priority} · {fp.promo_title_ar || fp.product?.title_ar || fp.product_id}
                    </p>
                    <p className="text-[11px] text-neutral-500">
                      {fp.store?.name || fp.store_id} · {(fp.target_countries || ['ALL']).join(', ')}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await apiFetch(`/api/admin/featured-products/${fp.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ is_active: !fp.is_active }),
                        });
                        bumpDataVersion();
                        await loadFeatured();
                      } catch (err: any) {
                        pushToast(err.message, 'error');
                      }
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                      fp.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-neutral-200 text-neutral-600'
                    }`}
                  >
                    {fp.is_active ? 'Active' : 'Paused'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await apiFetch(`/api/admin/featured-products/${fp.id}`, { method: 'DELETE' });
                        bumpDataVersion();
                        await loadFeatured();
                      } catch (err: any) {
                        pushToast(err.message, 'error');
                      }
                    }}
                    className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  // ---------------- 4. AFFILIATE DIRECTORY & APPROVALS ----------------
  if (section === 'affiliates') {
    const updateStatus = async (id: string, approval_status: 'approved' | 'rejected' | 'suspended', rejection_reason?: string) => {
      try {
        await apiFetch(`/api/admin/affiliate/affiliates/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({ approval_status, rejection_reason }),
        });
        setRejectAffId(null);
        setRejectAffReason('');
        pushToast(lang === 'ar' ? 'تم تحديث حالة المسوّق' : 'Affiliate status updated', 'success');
        await loadAffiliates();
        await onRefreshParent();
      } catch (err: any) {
        pushToast(err.message, 'error');
      }
    };

    const saveReferralCode = async (id: string, referral_code: string) => {
      try {
        await apiFetch(`/api/admin/affiliate/affiliates/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({ referral_code }),
        });
        setEditingAffCodeId(null);
        setEditingAffCodeVal('');
        pushToast(lang === 'ar' ? 'تم تحديث كود الإحالة' : 'Referral code updated', 'success');
        await loadAffiliates();
      } catch (err: any) {
        pushToast(err.message, 'error');
      }
    };

    return (
      <div className="bg-white rounded-2xl border border-neutral-200 overflow-hidden" data-testid="admin-affiliates-directory">
        <div className="p-5 border-b border-neutral-100 flex items-center justify-between">
          <h2 className="text-base font-extrabold text-[#111111] flex items-center gap-2">
            <Award className="w-5 h-5 text-[#FF5A1F]" />
            <span>{lang === 'ar' ? 'المشاركون في برنامج الإحالة' : 'Affiliate Program Participants'}</span>
          </h2>
          <span className="text-xs font-mono-num text-neutral-500">{affiliates.length}</span>
        </div>

        {rejectAffId && (
          <div className="p-4 bg-red-50 border-b border-red-200 flex flex-wrap items-center gap-2 text-xs">
            <input
              type="text"
              placeholder={lang === 'ar' ? 'سبب الرفض' : 'Rejection reason'}
              value={rejectAffReason}
              onChange={(e) => setRejectAffReason(e.target.value)}
              className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-red-200 bg-white"
            />
            <button
              type="button"
              onClick={() => updateStatus(rejectAffId, 'rejected', rejectAffReason)}
              className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-bold cursor-pointer"
            >
              {lang === 'ar' ? 'تأكيد الرفض' : 'Confirm Reject'}
            </button>
            <button
              type="button"
              onClick={() => setRejectAffId(null)}
              className="px-3 py-1.5 rounded-lg border border-neutral-200 bg-white cursor-pointer"
            >
              {t.common.cancel}
            </button>
          </div>
        )}

        {loadingAffiliates ? (
          <div className="p-8 text-center text-xs text-neutral-500">{t.common.loading}</div>
        ) : affiliates.length === 0 ? (
          <div className="p-8 text-center text-xs text-neutral-500">{t.common.noResults}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-start">
              <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                <tr>
                  <th className="p-3 text-start">{lang === 'ar' ? 'المسوّق' : 'Participant'}</th>
                  <th className="p-3 text-start">{lang === 'ar' ? 'الكود' : 'Code'}</th>
                  <th className="p-3 text-start">{lang === 'ar' ? 'النقرات / البائعون' : 'Clicks / Sellers'}</th>
                  <th className="p-3 text-start">{lang === 'ar' ? 'الأرباح' : 'Earned'}</th>
                  <th className="p-3 text-start">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                  <th className="p-3 text-start">{lang === 'ar' ? 'إجراء' : 'Action'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {affiliates.map((a) => {
                  const st = a.affiliateProfile?.approval_status || 'pending';
                  const isEditingCode = editingAffCodeId === a.id;
                  return (
                    <tr key={a.id} data-testid={`admin-aff-row-${a.id}`}>
                      <td className="p-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-bold text-[#111111]">{a.full_name}</p>
                          <span className="px-1.5 py-0.5 rounded bg-neutral-100 text-neutral-700 text-[10px] font-bold">
                            {a.role}
                          </span>
                        </div>
                        <p className="text-[11px] text-neutral-500 font-code">{a.email}</p>
                      </td>
                      <td className="p-3">
                        {isEditingCode ? (
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              dir="ltr"
                              value={editingAffCodeVal}
                              onChange={(e) => setEditingAffCodeVal(e.target.value)}
                              className="w-28 px-2 py-1 text-xs font-code border border-neutral-300 rounded-lg"
                            />
                            <button
                              type="button"
                              onClick={() => saveReferralCode(a.id, editingAffCodeVal)}
                              className="px-2 py-1 rounded-lg bg-[#111111] text-white text-[10px] font-bold cursor-pointer"
                            >
                              {t.common.save}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingAffCodeId(null)}
                              className="px-2 py-1 rounded-lg border border-neutral-200 text-[10px] cursor-pointer"
                            >
                              {t.common.cancel}
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <span className="font-code font-bold text-[#FF5A1F]">{a.referral_code || '—'}</span>
                            <button
                              type="button"
                              aria-label={`Edit code for ${a.full_name}`}
                              onClick={() => {
                                setEditingAffCodeId(a.id);
                                setEditingAffCodeVal(a.referral_code || '');
                              }}
                              className="p-1 rounded-md text-neutral-400 hover:text-[#111111] hover:bg-neutral-100 cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="p-3 font-mono-num">
                        {lang === 'ar'
                          ? `${a.clicks_count} نقرة · ${a.referred_sellers_count} بائع`
                          : `${a.clicks_count} clicks · ${a.referred_sellers_count} sellers`}
                      </td>
                      <td className="p-3 font-mono-num font-bold">
                        {formatMoney(a.total_commissions, defaultCur, allCurrencies, lang)}
                      </td>
                      <td className="p-3">
                        <span
                          className={`px-2 py-0.5 rounded font-bold ${
                            st === 'approved'
                              ? 'bg-emerald-100 text-emerald-800'
                              : st === 'pending'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-red-100 text-red-700'
                          }`}
                        >
                          {st}
                        </span>
                      </td>
                      <td className="p-3">
                        <div className="flex flex-wrap gap-1.5">
                          {st !== 'approved' && (
                            <button
                              type="button"
                              onClick={() => updateStatus(a.id, 'approved')}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer"
                            >
                              {lang === 'ar' ? 'قبول' : 'Approve'}
                            </button>
                          )}
                          {st !== 'rejected' && (
                            <button
                              type="button"
                              onClick={() => {
                                setRejectAffId(a.id);
                                setRejectAffReason('');
                              }}
                              className="px-2.5 py-1 rounded-lg bg-red-50 text-red-700 font-semibold cursor-pointer"
                            >
                              {lang === 'ar' ? 'رفض' : 'Reject'}
                            </button>
                          )}
                          {st !== 'suspended' && (
                            <button
                              type="button"
                              onClick={() => updateStatus(a.id, 'suspended')}
                              className="px-2.5 py-1 rounded-lg border border-neutral-200 text-neutral-700 font-semibold cursor-pointer"
                            >
                              {lang === 'ar' ? 'تجميد' : 'Suspend'}
                            </button>
                          )}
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
    );
  }

  // ---------------- 5. CUSTOMERS DIRECTORY ----------------
  if (section === 'customers') {
    const filtered = customers.filter((c) => {
      const q = customerSearch.trim().toLowerCase();
      if (!q) return true;
      return `${c.full_name} ${c.email} ${c.phone} ${c.city} ${c.country_code}`.toLowerCase().includes(q);
    });

    return (
      <div className="space-y-4">
        <input
          type="search"
          value={customerSearch}
          onChange={(e) => setCustomerSearch(e.target.value)}
          placeholder={t.common.searchPlaceholder}
          className="w-full max-w-md px-3.5 py-2 text-xs bg-white border border-neutral-200 rounded-xl"
        />
        <div className="bg-white rounded-2xl border border-neutral-200 overflow-x-auto">
          {loadingCustomers ? (
            <div className="p-8 text-center text-xs text-neutral-500">{t.common.loading}</div>
          ) : (
            <table className="w-full text-xs text-start">
              <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                <tr>
                  <th className="p-3 text-start">{lang === 'ar' ? 'العميل' : 'Customer'}</th>
                  <th className="p-3 text-start">Email</th>
                  <th className="p-3 text-start">{t.common.country}</th>
                  <th className="p-3 text-start">{lang === 'ar' ? 'الطلبات' : 'Orders'}</th>
                  <th className="p-3 text-start">{lang === 'ar' ? 'إجمالي الإنفاق' : 'Total Spent'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {filtered.map((c) => (
                  <tr key={c.id}>
                    <td className="p-3 font-bold text-[#111111]">{c.full_name}</td>
                    <td className="p-3 font-code">{c.email}</td>
                    <td className="p-3">
                      {getCountryFlagEmoji(c.country_code)} {c.country_code} · {c.city}
                    </td>
                    <td className="p-3 font-mono-num font-bold">{c.orders_count}</td>
                    <td className="p-3 font-mono-num font-bold text-[#FF5A1F]">
                      {formatMoney(c.total_spent, defaultCur, allCurrencies, lang)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    );
  }

  // ---------------- 6. CATEGORIES ----------------
  if (section === 'categories') {
    const resetCatForm = () => {
      setEditingCatId(null);
      setCatSection('market');
      setCatNameAr('');
      setCatNameFr('');
      setCatNameEn('');
      setCatSlug('');
      setCatSortOrder('');
      setCatAttributes([]);
    };

    const startEditCategory = (c: Category) => {
      setEditingCatId(c.id);
      const sec = c.section === 'immobilier' || c.section === 'auto' ? c.section : 'market';
      setCatSection(sec);
      setCatNameAr(c.name_ar || '');
      setCatNameFr(c.name_fr || '');
      setCatNameEn(c.name_en || '');
      setCatSlug(c.slug || '');
      setCatSortOrder(String(c.sort_order ?? ''));
      setCatAttributes(
        (c.attributes_schema || []).map((f) => ({
          ...f,
          _optionsText: Array.isArray(f.options) ? f.options.join(', ') : '',
        }))
      );
    };

    const filteredCategories = categories.filter((c) => {
      const catSec: PlatformSection = c.section || 'market';
      if (catSectionFilter === 'all') return catSec !== 'business';
      return catSec === catSectionFilter;
    });

    const serializeAttributes = (): CategoryAttributeField[] =>
      catAttributes
        .filter((f) => f.key.trim() || f.label_ar.trim() || f.label_en.trim())
        .map((f, idx) => {
          const cleanKey =
            (f.key || f.label_en || `attr_${idx + 1}`)
              .trim()
              .toLowerCase()
              .replace(/[^a-z0-9_]+/g, '_')
              .replace(/^_+|_+$/g, '') || `attr_${idx + 1}`;
          const opts =
            f.type === 'select'
              ? (f._optionsText || (Array.isArray(f.options) ? f.options.join(',') : ''))
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean)
              : undefined;
          return {
            key: cleanKey,
            label_ar: (f.label_ar || f.label_en || cleanKey).trim(),
            label_fr: (f.label_fr || f.label_en || f.label_ar || cleanKey).trim(),
            label_en: (f.label_en || f.label_ar || cleanKey).trim(),
            type: f.type || 'text',
            options: opts && opts.length > 0 ? opts : undefined,
            required: Boolean(f.required),
          };
        });

    const sectionLabel = (sec?: string) => {
      if (sec === 'immobilier') return 'Immobilier';
      if (sec === 'auto') return 'Auto';
      return 'Market';
    };

    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          data-testid="admin-category-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (savingCat) return;
            setSavingCat(true);
            try {
              const payload = {
                section: catSection,
                name_ar: catNameAr.trim(),
                name_fr: (catNameFr || catNameEn).trim(),
                name_en: catNameEn.trim(),
                slug: catSlug.trim() || undefined,
                sort_order: catSortOrder ? Number(catSortOrder) : undefined,
                attributes_schema: serializeAttributes(),
              };
              if (editingCatId) {
                await apiFetch(`/api/admin/categories/${editingCatId}`, {
                  method: 'PATCH',
                  body: JSON.stringify(payload),
                });
                pushToast(lang === 'ar' ? 'تم تحديث الفئة وخصائصها' : 'Category updated', 'success');
              } else {
                await apiFetch('/api/admin/categories', {
                  method: 'POST',
                  body: JSON.stringify(payload),
                });
                pushToast(lang === 'ar' ? 'تمت إضافة الفئة' : 'Category created', 'success');
              }
              resetCatForm();
              await onRefreshParent();
            } catch (err: any) {
              pushToast(err.message, 'error');
            } finally {
              setSavingCat(false);
            }
          }}
          className="lg:col-span-5 bg-white rounded-2xl border border-neutral-200 p-5 space-y-3 h-fit"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-extrabold text-[#111111] flex items-center gap-2">
              <FolderPlus className="w-4 h-4 text-[#FF5A1F]" />
              <span>
                {editingCatId
                  ? lang === 'ar'
                    ? 'تعديل الفئة والخصائص'
                    : 'Edit Category & Attributes'
                  : lang === 'ar'
                    ? 'إضافة فئة جديدة'
                    : 'Create Category'}
              </span>
            </h2>
            {editingCatId && (
              <button
                type="button"
                onClick={resetCatForm}
                className="text-xs font-semibold text-neutral-500 hover:text-[#111111] cursor-pointer"
              >
                {t.common.cancel}
              </button>
            )}
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-neutral-600 mb-1">
              {lang === 'ar' ? 'القسم المستهدف' : 'Platform Section'}
            </label>
            <select
              data-testid="admin-cat-section-select"
              value={catSection}
              onChange={(e) => setCatSection(e.target.value as 'market' | 'immobilier' | 'auto')}
              className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl bg-white font-semibold"
            >
              <option value="market">BAZAROOO Market ({lang === 'ar' ? 'السوق' : 'Marketplace'})</option>
              <option value="immobilier">BAZAROOO Immobilier ({lang === 'ar' ? 'العقارات' : 'Real Estate'})</option>
              <option value="auto">BAZAROOO Auto ({lang === 'ar' ? 'السيارات' : 'Vehicles'})</option>
            </select>
          </div>

          <input
            type="text"
            required
            placeholder={lang === 'ar' ? 'الاسم بالعربية' : 'Arabic Name'}
            value={catNameAr}
            onChange={(e) => setCatNameAr(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
          />
          <input
            type="text"
            required
            placeholder="English Name"
            value={catNameEn}
            onChange={(e) => setCatNameEn(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
          />
          <input
            type="text"
            placeholder="French Name"
            value={catNameFr}
            onChange={(e) => setCatNameFr(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              dir="ltr"
              placeholder="slug (optional)"
              value={catSlug}
              disabled={Boolean(editingCatId)}
              onChange={(e) => setCatSlug(e.target.value)}
              className="px-3 py-2 text-xs border border-neutral-300 rounded-xl font-code disabled:bg-neutral-50"
            />
            <input
              type="number"
              min={1}
              placeholder="Sort #"
              value={catSortOrder}
              onChange={(e) => setCatSortOrder(e.target.value)}
              className="px-3 py-2 text-xs border border-neutral-300 rounded-xl font-mono-num"
            />
          </div>

          {/* Dynamic Category Attributes Schema Builder */}
          <div className="pt-2 border-t border-neutral-100 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#111111]">
                {lang === 'ar' ? 'الخصائص الديناميكية للفئة' : 'Dynamic Attributes Schema'}
              </span>
              <button
                type="button"
                data-testid="admin-cat-add-attr-btn"
                onClick={() =>
                  setCatAttributes((prev) => [
                    ...prev,
                    {
                      key: '',
                      label_ar: '',
                      label_fr: '',
                      label_en: '',
                      type: 'text',
                      _optionsText: '',
                      required: false,
                    },
                  ])
                }
                className="px-2.5 py-1 rounded-lg bg-orange-50 text-[#FF5A1F] text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>{lang === 'ar' ? 'إضافة خاصية' : 'Add Field'}</span>
              </button>
            </div>
            {catAttributes.length === 0 ? (
              <p className="text-[11px] text-neutral-400">
                {lang === 'ar'
                  ? 'لا توجد خصائص مخصصة. أضف حقولاً مثل: المقاس، اللون، الضمان...'
                  : 'No custom fields yet. Add attributes like Size, Color, Warranty...'}
              </p>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto pe-1">
                {catAttributes.map((attr, idx) => (
                  <div key={idx} className="p-2.5 rounded-xl bg-neutral-50 border border-neutral-200 space-y-1.5 text-[11px]">
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        dir="ltr"
                        placeholder="key (e.g. size)"
                        value={attr.key}
                        onChange={(e) =>
                          setCatAttributes((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, key: e.target.value } : x))
                          )
                        }
                        className="px-2 py-1.5 border border-neutral-300 rounded-lg bg-white font-code"
                      />
                      <select
                        value={attr.type}
                        onChange={(e) =>
                          setCatAttributes((prev) =>
                            prev.map((x, i) =>
                              i === idx ? { ...x, type: e.target.value as 'text' | 'number' | 'select' } : x
                            )
                          )
                        }
                        className="px-2 py-1.5 border border-neutral-300 rounded-lg bg-white"
                      >
                        <option value="text">Text</option>
                        <option value="number">Number</option>
                        <option value="select">Select Options</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        placeholder={lang === 'ar' ? 'التسمية بالعربية' : 'Label (AR)'}
                        value={attr.label_ar}
                        onChange={(e) =>
                          setCatAttributes((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, label_ar: e.target.value } : x))
                          )
                        }
                        className="px-2 py-1.5 border border-neutral-300 rounded-lg bg-white"
                      />
                      <input
                        type="text"
                        placeholder="Label (EN)"
                        value={attr.label_en}
                        onChange={(e) =>
                          setCatAttributes((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, label_en: e.target.value } : x))
                          )
                        }
                        className="px-2 py-1.5 border border-neutral-300 rounded-lg bg-white"
                      />
                    </div>
                    {attr.type === 'select' && (
                      <input
                        type="text"
                        placeholder={lang === 'ar' ? 'الخيارات مفصولة بفاصلة: S, M, L' : 'Options comma-separated: S, M, L'}
                        value={attr._optionsText || ''}
                        onChange={(e) =>
                          setCatAttributes((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, _optionsText: e.target.value } : x))
                          )
                        }
                        className="w-full px-2 py-1.5 border border-neutral-300 rounded-lg bg-white"
                      />
                    )}
                    <div className="flex items-center justify-between pt-0.5">
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(attr.required)}
                          onChange={(e) =>
                            setCatAttributes((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, required: e.target.checked } : x))
                            )
                          }
                        />
                        <span>{lang === 'ar' ? 'إلزامي' : 'Required'}</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => setCatAttributes((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-red-600 hover:underline font-semibold cursor-pointer"
                      >
                        {t.common.delete}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={savingCat}
            data-testid="admin-cat-submit-btn"
            className="w-full py-2.5 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
          >
            {savingCat
              ? t.common.loading
              : editingCatId
                ? lang === 'ar'
                  ? 'حفظ التعديلات'
                  : 'Save Changes'
                : lang === 'ar'
                  ? 'إضافة الفئة'
                  : 'Add Category'}
          </button>
        </form>

        <div className="lg:col-span-7 space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: lang === 'ar' ? 'الكل' : 'All' },
                { id: 'market', label: 'Market' },
                { id: 'immobilier', label: 'Immobilier' },
                { id: 'auto', label: 'Auto' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                data-testid={`admin-cat-filter-${f.id}`}
                onClick={() => setCatSectionFilter(f.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                  catSectionFilter === f.id
                    ? 'bg-[#111111] text-white border-[#111111]'
                    : 'bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-50'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="bg-white rounded-2xl border border-neutral-200 divide-y divide-neutral-100">
            {filteredCategories.map((c) => (
              <div key={c.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-xs font-bold text-[#111111]">
                      {getLocalizedText(lang, c.name_ar, c.name_fr, c.name_en)}
                    </p>
                    <span className="px-2 py-0.5 rounded bg-orange-50 text-[#FF5A1F] text-[10px] font-bold">
                      {sectionLabel(c.section)}
                    </span>
                    {Array.isArray(c.attributes_schema) && c.attributes_schema.length > 0 && (
                      <span className="px-2 py-0.5 rounded bg-neutral-100 text-neutral-700 text-[10px] font-mono-num">
                        {c.attributes_schema.length} {lang === 'ar' ? 'خصائص' : 'attrs'}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] font-code text-neutral-500 mt-0.5">
                    {c.slug} · #{c.sort_order}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await apiFetch(`/api/admin/categories/${c.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ is_active: !c.is_active }),
                        });
                        await onRefreshParent();
                      } catch (err: any) {
                        pushToast(err.message, 'error');
                      }
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                      c.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-neutral-200 text-neutral-700'
                    }`}
                  >
                    {c.is_active ? (lang === 'ar' ? 'مفعلة' : 'Active') : lang === 'ar' ? 'مخفية' : 'Hidden'}
                  </button>
                  <button
                    type="button"
                    onClick={() => startEditCategory(c)}
                    aria-label={`Edit ${c.name_en}`}
                    className="p-1.5 rounded-lg border border-neutral-200 hover:bg-neutral-50 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await apiFetch(`/api/admin/categories/${c.id}`, { method: 'DELETE' });
                        pushToast(lang === 'ar' ? 'تم حذف الفئة' : 'Category deleted', 'success');
                        await onRefreshParent();
                      } catch (err: any) {
                        pushToast(err.message, 'error');
                      }
                    }}
                    aria-label={`Delete ${c.name_en}`}
                    className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
            {filteredCategories.length === 0 && (
              <div className="p-8 text-center text-xs text-neutral-500">{t.common.noResults}</div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ---------------- 7. NOTIFICATIONS BROADCAST ----------------
  if (section === 'notifications') {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (savingNotif) return;
            setSavingNotif(true);
            try {
              const res = await apiFetch<{ sentCount: number }>('/api/admin/notifications', {
                method: 'POST',
                body: JSON.stringify({
                  target_role: notifTargetRole,
                  target_user_id: notifTargetUserId.trim() || undefined,
                  title_ar: notifTitleAr,
                  title_en: notifTitleEn || notifTitleAr,
                  body_ar: notifBodyAr,
                  body_en: notifBodyEn || notifBodyAr,
                }),
              });
              setNotifTitleAr('');
              setNotifTitleEn('');
              setNotifBodyAr('');
              setNotifBodyEn('');
              setNotifTargetUserId('');
              pushToast(
                lang === 'ar'
                  ? `تم إرسال الإشعار إلى ${res.sentCount} مستخدم`
                  : `Sent notification to ${res.sentCount} users`,
                'success'
              );
              await loadNotifications();
            } catch (err: any) {
              pushToast(err.message, 'error');
            } finally {
              setSavingNotif(false);
            }
          }}
          className="lg:col-span-5 bg-white rounded-2xl border border-neutral-200 p-5 space-y-3 h-fit"
        >
          <h2 className="text-base font-extrabold text-[#111111] flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#FF5A1F]" />
            <span>{lang === 'ar' ? 'إرسال إشعارات جماعية' : 'Broadcast Notification'}</span>
          </h2>
          <select
            value={notifTargetRole}
            onChange={(e) => setNotifTargetRole(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl bg-white"
          >
            <option value="ALL">{lang === 'ar' ? 'جميع المستخدمين' : 'All Users'}</option>
            <option value="MERCHANT">{lang === 'ar' ? 'التجار فقط' : 'Merchants Only'}</option>
            <option value="AFFILIATE">{lang === 'ar' ? 'المسوقون فقط' : 'Affiliates Only'}</option>
            <option value="CUSTOMER">{lang === 'ar' ? 'العملاء فقط' : 'Customers Only'}</option>
            <option value="EMPLOYEE">{lang === 'ar' ? 'الموظفون فقط' : 'Employees Only'}</option>
          </select>
          <input
            type="text"
            dir="ltr"
            placeholder={lang === 'ar' ? 'معرف مستخدم محدد (اختياري)' : 'Specific User ID (optional)'}
            value={notifTargetUserId}
            onChange={(e) => setNotifTargetUserId(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl font-code"
          />
          <input
            type="text"
            required
            placeholder={lang === 'ar' ? 'عنوان الإشعار (AR)' : 'Title (AR)'}
            value={notifTitleAr}
            onChange={(e) => setNotifTitleAr(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
          />
          <input
            type="text"
            placeholder="Title (EN)"
            value={notifTitleEn}
            onChange={(e) => setNotifTitleEn(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
          />
          <textarea
            rows={3}
            required
            placeholder={lang === 'ar' ? 'نص الإشعار (AR)' : 'Message Body (AR)'}
            value={notifBodyAr}
            onChange={(e) => setNotifBodyAr(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
          />
          <textarea
            rows={2}
            placeholder="Message Body (EN)"
            value={notifBodyEn}
            onChange={(e) => setNotifBodyEn(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
          />
          <button
            type="submit"
            disabled={savingNotif}
            className="w-full py-2.5 rounded-xl bg-[#FF5A1F] hover:bg-orange-600 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{savingNotif ? t.common.loading : lang === 'ar' ? 'إرسال الإشعار' : 'Send Notification'}</span>
          </button>
        </form>

        <div className="lg:col-span-7 bg-white rounded-2xl border border-neutral-200 divide-y divide-neutral-100 max-h-[540px] overflow-y-auto">
          {loadingNotifs ? (
            <div className="p-8 text-center text-xs text-neutral-500">{t.common.loading}</div>
          ) : notifications.length === 0 ? (
            <div className="p-8 text-center text-xs text-neutral-500">{t.common.noResults}</div>
          ) : (
            notifications.map((n) => (
              <div key={n.id} className="p-3.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-[#111111]">
                    {getLocalizedText(lang, n.title_ar, n.title_fr, n.title_en)}
                  </p>
                  <span className="text-[10px] font-mono-num text-neutral-400">
                    {n.created_at.slice(0, 16).replace('T', ' ')}
                  </span>
                </div>
                <p className="text-xs text-neutral-600">
                  {getLocalizedText(lang, n.body_ar, n.body_fr, n.body_en)}
                </p>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  return null;
}
