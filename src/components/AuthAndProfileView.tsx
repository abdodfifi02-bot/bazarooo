import React, { useEffect, useState } from 'react';
import { Award, Bookmark, Building2, Car, Download, ExternalLink, Eye, EyeOff, Store as StoreIcon, User as UserIcon } from 'lucide-react';
import { getPostLoginRoute, useApp } from '../context/AppContext';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { apiFetch } from '../lib/api';
import { getLocalizedText } from '../lib/i18n';
import {
  hasRole,
  isAdminUser,
  isMerchantRole,
  isMerchantUser,
} from '../shared/rbac';
import { formatMoney, getCountryFlagEmoji } from '../shared/rules';
import type {
  AffiliateProfile,
  AutoListing,
  EmployeeProfile,
  Language,
  Order,
  Product,
  Profile,
  RealEstateListing,
  Store,
} from '../shared/types';
import { BazaroooLogo } from './BazaroooLogo';
import { ProductImage } from './ProductImage';

interface EnrichedCustomerOrder extends Omit<Order, 'items'> {
  store?: Store | null;
  items: Array<{
    id: string;
    order_id: string;
    product_id: string;
    quantity: number;
    unit_price_mad: number;
    product?: Product | null;
  }>;
}

function getOrderStatusMeta(status: string, lang: Language) {
  switch (status) {
    case 'confirmed':
      return {
        label: lang === 'ar' ? 'مؤكد' : lang === 'fr' ? 'Confirmée' : 'Confirmed',
        cls: 'bg-blue-50 text-blue-700 border-blue-200',
      };
    case 'shipped':
      return {
        label: lang === 'ar' ? 'قيد الشحن' : lang === 'fr' ? 'Expédiée' : 'Shipped',
        cls: 'bg-purple-50 text-purple-700 border-purple-200',
      };
    case 'delivered':
      return {
        label: lang === 'ar' ? 'تم التسليم' : lang === 'fr' ? 'Livrée' : 'Delivered',
        cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      };
    case 'cancelled':
      return {
        label: lang === 'ar' ? 'ملغى' : lang === 'fr' ? 'Annulée' : 'Cancelled',
        cls: 'bg-red-50 text-red-700 border-red-200',
      };
    default:
      return {
        label: lang === 'ar' ? 'قيد الانتظار' : lang === 'fr' ? 'En attente' : 'Pending',
        cls: 'bg-amber-50 text-amber-800 border-amber-200',
      };
  }
}

function GoogleGIcon() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

export function AuthAndProfileView({ mode }: { mode: 'auth' | 'profile' }) {
  const { user, myStore, setUser, logout, lang, setLang, t, bootstrap, navigate, pushToast, setInstallGuideOpen } = useApp();
  const { canInstall, hasNativePrompt, isInstalled, promptInstall } = usePWAInstall();

  const handleInstallApp = async () => {
    if (hasNativePrompt) {
      const outcome = await promptInstall();
      if (outcome === 'accepted') return;
    }
    setInstallGuideOpen(true);
  };
  const initialRefParam = (() => {
    try {
      const q = new URLSearchParams(window.location.search).get('ref');
      if (q && q.trim()) return q.trim();
      return localStorage.getItem('bazarooo_ref') || '';
    } catch {
      return '';
    }
  })();

  const [authTab, setAuthTab] = useState<'login' | 'register'>(() => {
    try {
      const q = new URLSearchParams(window.location.search);
      if (q.get('ref') || q.get('page') === 'register') return 'register';
    } catch {
      // ignore
    }
    return 'login';
  });

  const countries = bootstrap?.countries || [];
  const currencies = bootstrap?.currencies || [];
  const defaultCountry = bootstrap?.settings?.default_country_code || countries[0]?.code || 'MA';
  const defaultCurrency = bootstrap?.settings?.default_currency || 'MAD';

  // Login / Register state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [countryCode, setCountryCode] = useState(defaultCountry);
  const [city, setCity] = useState('');
  const [role, setRole] = useState<'CUSTOMER' | 'MERCHANT' | 'AFFILIATE'>('MERCHANT');
  const [referralCode, setReferralCode] = useState(initialRefParam);
  const [submitting, setSubmitting] = useState(false);

  // Forgot password inline state
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotSending, setForgotSending] = useState(false);

  // Google OAuth state
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleNotice, setGoogleNotice] = useState<{ message: string; callbackUrl?: string } | null>(null);

  // Profile state
  const [myOrders, setMyOrders] = useState<EnrichedCustomerOrder[]>([]);
  const [favorites, setFavorites] = useState<Array<Product & { final_price_mad: number }>>([]);
  const [myImmobilier, setMyImmobilier] = useState<RealEstateListing[]>([]);
  const [myAuto, setMyAuto] = useState<AutoListing[]>([]);
  const [savedImmobilier, setSavedImmobilier] = useState<RealEstateListing[]>([]);
  const [savedAuto, setSavedAuto] = useState<AutoListing[]>([]);
  const [editName, setEditName] = useState(user?.full_name || '');
  const [editPhone, setEditPhone] = useState(user?.phone || '');
  const [editCountry, setEditCountry] = useState(user?.country_code || defaultCountry);
  const [editCity, setEditCity] = useState(user?.city || '');

  useEffect(() => {
    setCountryCode((prev) => prev || defaultCountry);
  }, [defaultCountry]);

  useEffect(() => {
    if (user) {
      setEditName(user.full_name);
      setEditPhone(user.phone);
      setEditCountry(user.country_code || defaultCountry);
      setEditCity(user.city);
      apiFetch<{ orders: EnrichedCustomerOrder[] }>('/api/orders/my').then((r) => setMyOrders(r.orders)).catch(() => {});
      apiFetch<{ products: any[] }>('/api/favorites').then((r) => setFavorites(r.products)).catch(() => {});
      apiFetch<{ immobilier: RealEstateListing[]; auto: AutoListing[] }>('/api/my/listings')
        .then((r) => {
          setMyImmobilier(r.immobilier || []);
          setMyAuto(r.auto || []);
        })
        .catch(() => {});
      apiFetch<{ immobilier: RealEstateListing[]; auto: AutoListing[] }>('/api/my/saved-listings')
        .then((r) => {
          setSavedImmobilier(r.immobilier || []);
          setSavedAuto(r.auto || []);
        })
        .catch(() => {});
    }
  }, [user, defaultCountry]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        user: Profile;
        myStore?: Store | null;
        employeeProfile?: EmployeeProfile | null;
        affiliateProfile?: AffiliateProfile | null;
        token: string;
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setUser(res.user, res.token, {
        employeeProfile: res.employeeProfile ?? null,
        affiliateProfile: res.affiliateProfile ?? null,
        myStore: res.myStore ?? null,
      });
      pushToast(lang === 'ar' ? 'تم تسجيل الدخول بنجاح' : 'Signed in successfully', 'success');
      navigate(getPostLoginRoute(res.user));
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        user?: Profile;
        myStore?: Store | null;
        affiliateProfile?: AffiliateProfile | null;
        token?: string;
        requires_email_confirmation?: boolean;
        message?: string;
      }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          email,
          password,
          full_name: fullName,
          phone,
          country_code: countryCode,
          city,
          role,
          preferred_lang: lang,
          referral_code: isMerchantRole(role) && referralCode.trim() ? referralCode.trim() : undefined,
        }),
      });
      if (!res.user || !res.token) {
        pushToast(
          res.message ||
            (lang === 'ar'
              ? 'تم إنشاء الحساب. تحقق من بريدك الإلكتروني قبل تسجيل الدخول.'
              : 'Account created. Check your email before signing in.'),
          'info'
        );
        setAuthTab('login');
        return;
      }
      try {
        localStorage.removeItem('bazarooo_ref');
      } catch {
        // ignore
      }
      setUser(res.user, res.token, {
        employeeProfile: null,
        affiliateProfile: res.affiliateProfile ?? null,
        myStore: res.myStore ?? null,
      });
      pushToast(lang === 'ar' ? 'تم إنشاء الحساب بنجاح' : 'Account created', 'success');
      navigate(getPostLoginRoute(res.user));
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetEmail = (forgotEmail || email).trim();
    if (!targetEmail || !targetEmail.includes('@')) {
      pushToast(lang === 'ar' ? 'أدخل بريداً إلكترونياً صحيحاً' : 'Enter a valid email address', 'error');
      return;
    }
    setForgotSending(true);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: targetEmail }),
      });
      pushToast(res.message, 'info');
      setForgotOpen(false);
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setForgotSending(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setGoogleBusy(true);
    setGoogleNotice(null);
    try {
      const chosenRole = authTab === 'register' ? role : 'CUSTOMER';
      const refQuery =
        isMerchantRole(chosenRole) && referralCode.trim()
          ? `&ref=${encodeURIComponent(referralCode.trim())}`
          : '';
      const resp = await fetch(
        `/api/auth/google/url?role=${encodeURIComponent(chosenRole)}&lang=${encodeURIComponent(lang)}${refQuery}`
      );
      const data = await resp.json();
      if (!resp.ok || !data?.configured || !data?.url) {
        const msg =
          data?.error ||
          (lang === 'ar'
            ? 'تسجيل الدخول عبر Google يتطلب إعداد مفاتيح Google OAuth أو Supabase في الخادم.'
            : 'Google Sign-In requires Google OAuth or Supabase credentials configured on the server.');
        setGoogleNotice({ message: msg, callbackUrl: data?.callbackUrl });
        pushToast(msg, 'error');
        return;
      }

      window.location.assign(data.url);
    } catch (err: any) {
      const msg = err?.message || (lang === 'ar' ? 'تعذر بدء تسجيل الدخول عبر Google' : 'Failed to start Google Sign-In');
      setGoogleNotice({ message: msg });
      pushToast(msg, 'error');
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ user: any }>('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({
          full_name: editName,
          phone: editPhone,
          country_code: editCountry,
          city: editCity,
          preferred_lang: lang,
        }),
      });
      setUser(res.user);
      pushToast(lang === 'ar' ? 'تم تحديث الملف الشخصي' : 'Profile updated', 'success');
    } catch (err: any) {
      pushToast(err.message, 'error');
    }
  };

  if (mode === 'profile' && user) {
    return (
      <div className="max-w-5xl mx-auto px-4 md:px-6 py-8 pb-24 lg:pb-16 space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-[#111111] text-white flex items-center justify-center overflow-hidden">
              {user.avatar_url ? (
                <img src={user.avatar_url} alt={user.full_name} className="w-full h-full object-cover" />
              ) : (
                <UserIcon className="w-6 h-6" />
              )}
            </div>
            <div>
              <h1 className="text-2xl font-extrabold text-[#111111]">{user.full_name}</h1>
              <p className="text-xs text-neutral-500 font-mono-num">
                {user.email} · {user.role} · {getCountryFlagEmoji(user.country_code)} {user.country_code}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canInstall && !isInstalled && (
              <button
                type="button"
                onClick={handleInstallApp}
                data-testid="profile-install-btn"
                className="px-3.5 py-2 rounded-xl border border-neutral-200 bg-white hover:border-[#FF5A1F] text-[#111111] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#FF5A1F]" />
                <span>{t.pwa.installApp}</span>
              </button>
            )}
            {isMerchantUser(user) && (
              <button
                type="button"
                onClick={() => navigate('seller')}
                className="px-4 py-2 rounded-xl bg-[#FF5A1F] text-white text-xs font-bold cursor-pointer"
              >
                {t.nav.seller}
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate('affiliate')}
              data-testid="profile-affiliate-btn"
              className={
                hasRole(user, 'AFFILIATE')
                  ? 'px-4 py-2 rounded-xl bg-[#FF5A1F] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer'
                  : 'px-3.5 py-2 rounded-xl border border-neutral-200 bg-white hover:border-[#FF5A1F] text-[#111111] text-xs font-semibold flex items-center gap-1.5 cursor-pointer'
              }
            >
              <Award className={`w-3.5 h-3.5 ${hasRole(user, 'AFFILIATE') ? 'text-white' : 'text-[#FF5A1F]'}`} />
              <span>{t.nav.affiliate}</span>
            </button>
            {hasRole(user, 'EMPLOYEE') && (
              <button
                type="button"
                onClick={() => navigate('employee')}
                className="px-4 py-2 rounded-xl bg-[#FF5A1F] text-white text-xs font-bold cursor-pointer"
              >
                {lang === 'ar' ? 'بوابة الموظف' : 'Employee Portal'}
              </button>
            )}
            {isAdminUser(user) && (
              <button
                type="button"
                onClick={() => navigate('admin')}
                className="px-4 py-2 rounded-xl bg-[#111111] text-white text-xs font-bold cursor-pointer"
              >
                {t.nav.admin}
              </button>
            )}
            <button
              type="button"
              onClick={logout}
              className="px-4 py-2 rounded-xl border border-red-200 text-red-600 text-xs font-bold cursor-pointer"
            >
              {lang === 'ar' ? 'تسجيل الخروج' : 'Sign Out'}
            </button>
          </div>
        </div>

        {/* Prominent Merchant Store Management Card */}
        {isMerchantUser(user) && (
          <div
            data-testid="profile-my-store-card"
            className="bg-[#111111] text-white rounded-2xl p-5 md:p-6 flex flex-wrap items-center justify-between gap-4"
          >
            {myStore ? (
              <>
                <div className="flex items-center gap-4 min-w-0">
                  <div className="w-14 h-14 rounded-2xl overflow-hidden bg-white/10 border border-white/20 shrink-0">
                    <ProductImage src={myStore.logo_url} alt={myStore.name} className="w-full h-full object-cover" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold text-[#FF5A1F]">
                      {lang === 'ar' ? 'متجري / إدارة المتجر' : 'My Store / Store Management'}
                    </p>
                    <h2 className="text-lg font-extrabold truncate">{myStore.name}</h2>
                    <p dir="ltr" className="text-xs font-code text-neutral-300 truncate text-start">
                      /store/{myStore.slug || myStore.id}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => navigate('stores', { storeId: myStore.slug || myStore.id })}
                    className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'عرض المتجر' : 'View Store'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('seller')}
                    className="px-4 py-2.5 rounded-xl bg-[#FF5A1F] hover:bg-[#e54b14] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <StoreIcon className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'إدارة المتجر' : 'Manage Store'}</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="space-y-1">
                  <p className="text-xs font-bold text-[#FF5A1F]">
                    {lang === 'ar' ? 'متجري / إدارة المتجر' : 'My Store / Store Management'}
                  </p>
                  <p className="text-sm font-bold">
                    {lang === 'ar'
                      ? 'أنشئ متجرك الآن وابدأ في نشر المنتجات والريلز والقصص'
                      : 'Create your store now to publish products, reels, and stories'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('seller', { sellerTab: 'store' })}
                  className="px-5 py-2.5 rounded-xl bg-[#FF5A1F] hover:bg-[#e54b14] text-white text-xs font-bold cursor-pointer"
                >
                  {lang === 'ar' ? 'إنشاء وإدارة متجري' : 'Create & Manage Store'}
                </button>
              </>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleUpdateProfile}
            className="lg:col-span-5 bg-white rounded-2xl border border-neutral-200 p-6 space-y-4 h-fit"
          >
            <h2 className="text-base font-bold text-[#111111]">
              {lang === 'ar' ? 'بيانات الحساب واللغة' : 'Account & Language'}
            </h2>
            <div>
              <label className="block text-xs font-medium text-neutral-600 mb-1">
                {t.product.customerName}
              </label>
              <input
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-600 mb-1">
                {t.product.customerPhone}
              </label>
              <input
                type="tel"
                dir="ltr"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl font-mono-num text-start"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-neutral-600 mb-1">
                  {t.common.country}
                </label>
                <select
                  value={editCountry}
                  onChange={(e) => setEditCountry(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl bg-white"
                >
                  {countries.map((c) => (
                    <option key={c.code} value={c.code}>
                      {getCountryFlagEmoji(c.code)} {getLocalizedText(lang, c.name_ar, c.name_fr, c.name_en)}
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
                  value={editCity}
                  onChange={(e) => setEditCity(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-600 mb-1">
                {lang === 'ar' ? 'اللغة' : 'Language'}
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(['ar', 'fr', 'en'] as const).map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setLang(code)}
                    className={`py-2 text-xs font-semibold rounded-lg border cursor-pointer ${
                      lang === code ? 'bg-[#111111] text-white border-[#111111]' : 'bg-white border-neutral-200'
                    }`}
                  >
                    {code === 'ar' ? 'العربية' : code === 'fr' ? 'Français' : 'English'}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-[#111111] text-white text-sm font-bold cursor-pointer"
            >
              {t.common.save}
            </button>
          </form>

          <div className="lg:col-span-7 space-y-6">
            <div className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-3" data-testid="profile-my-orders">
              <h2 className="text-base font-bold text-[#111111]">
                {lang === 'ar' ? 'طلباتي' : lang === 'fr' ? 'Mes commandes' : 'My Orders'} ({myOrders.length})
              </h2>
              {myOrders.length === 0 ? (
                <div className="py-4 space-y-3">
                  <p className="text-sm text-neutral-500">{t.common.noResults}</p>
                  <button
                    type="button"
                    onClick={() => navigate('marketplace')}
                    className="px-4 py-2 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-bold cursor-pointer transition-colors"
                  >
                    {t.browseMarket}
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {myOrders.map((ord) => {
                    const firstItem = ord.items?.[0];
                    const firstProd = firstItem?.product;
                    const itemTitle = firstProd
                      ? getLocalizedText(lang, firstProd.title_ar, firstProd.title_fr, firstProd.title_en)
                      : `#${ord.id.slice(0, 8)}`;
                    const statusMeta = getOrderStatusMeta(ord.status, lang);
                    return (
                      <div
                        key={ord.id}
                        className="p-3.5 rounded-xl border border-neutral-200 hover:border-neutral-300 flex items-center justify-between gap-3 text-sm"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {firstProd?.images?.[0] && (
                            <button
                              type="button"
                              onClick={() => navigate('product', { productId: firstProd.id })}
                              className="w-12 h-12 rounded-xl overflow-hidden bg-neutral-100 border border-neutral-200 shrink-0 cursor-pointer"
                            >
                              <ProductImage
                                src={firstProd.images[0]}
                                alt={itemTitle}
                                className="w-full h-full object-cover"
                              />
                            </button>
                          )}
                          <div className="min-w-0 space-y-0.5">
                            {firstProd ? (
                              <button
                                type="button"
                                onClick={() => navigate('product', { productId: firstProd.id })}
                                className="font-bold text-[#111111] hover:text-[#FF5A1F] truncate block text-start cursor-pointer max-w-full"
                              >
                                {itemTitle}
                                {firstItem?.quantity && firstItem.quantity > 1 ? ` × ${firstItem.quantity}` : ''}
                              </button>
                            ) : (
                              <p className="font-mono-num text-xs font-bold text-[#111111]">#{ord.id.slice(0, 8)}</p>
                            )}
                            <div className="flex flex-wrap items-center gap-1.5 text-xs text-neutral-500">
                              <span className="font-mono-num">#{ord.id.slice(0, 8)}</span>
                              {ord.store && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      navigate('stores', { storeId: ord.store!.slug || ord.store!.id })
                                    }
                                    className="hover:text-[#FF5A1F] truncate cursor-pointer"
                                  >
                                    {ord.store.name}
                                  </button>
                                </>
                              )}
                              {[ord.shipping_city, ord.shipping_country].filter(Boolean).length > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="truncate">
                                    {[ord.shipping_city, ord.shipping_country].filter(Boolean).join(', ')}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="text-end shrink-0 space-y-1">
                          <p className="font-mono-num font-bold text-[#FF5A1F]">
                            {formatMoney(ord.total_mad, ord.currency_code || defaultCurrency, currencies, lang)}
                          </p>
                          <span
                            className={`inline-block px-2 py-0.5 rounded-md border text-[11px] font-bold ${statusMeta.cls}`}
                          >
                            {statusMeta.label}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-3">
              <h2 className="text-base font-bold text-[#111111]">
                {lang === 'ar' ? 'المفضلة' : 'Saved Favorites'} ({favorites.length})
              </h2>
              {favorites.length === 0 ? (
                <p className="text-sm text-neutral-500">{t.common.noResults}</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {favorites.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => navigate('product', { productId: p.id })}
                      className="p-3 rounded-xl border border-neutral-200 text-start hover:border-[#FF5A1F] cursor-pointer"
                    >
                      <p className="text-sm font-bold truncate">
                        {getLocalizedText(lang, p.title_ar, p.title_fr, p.title_en)}
                      </p>
                      <p className="text-xs text-[#FF5A1F] font-mono-num mt-1">
                        {formatMoney(p.final_price_mad, p.currency_code || defaultCurrency, currencies, lang)}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-4" data-testid="profile-my-listings">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#111111] flex items-center gap-2">
                  <Bookmark className="w-4 h-4 text-[#FF5A1F]" />
                  <span>{t.listings.myAdsTitle}</span>
                </h2>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => navigate('immobilier')}
                    className="px-2.5 py-1 rounded-lg bg-neutral-100 hover:bg-orange-50 text-[11px] font-bold text-[#111111] cursor-pointer"
                  >
                    {t.nav.immobilier}
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('auto')}
                    className="px-2.5 py-1 rounded-lg bg-neutral-100 hover:bg-orange-50 text-[11px] font-bold text-[#111111] cursor-pointer"
                  >
                    {t.nav.auto}
                  </button>
                </div>
              </div>

              {myImmobilier.length + myAuto.length + savedImmobilier.length + savedAuto.length === 0 ? (
                <p className="text-sm text-neutral-500">{t.common.noResults}</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {myImmobilier.map((item) => (
                    <button
                      key={`my-immo-${item.id}`}
                      type="button"
                      onClick={() => navigate('immobilier', { immobilierId: item.id })}
                      className="p-3 rounded-xl border border-neutral-200 text-start hover:border-[#FF5A1F] cursor-pointer flex items-start gap-2.5"
                    >
                      <Building2 className="w-4 h-4 text-[#FF5A1F] shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <p className="text-[10px] font-bold text-neutral-500 uppercase">
                          {lang === 'ar' ? 'إعلاني · عقار' : 'My Property Ad'}
                        </p>
                        <p className="text-sm font-bold text-[#111111] truncate">
                          {getLocalizedText(lang, item.title_ar, item.title_fr, item.title_en)}
                        </p>
                        <p className="text-xs text-[#FF5A1F] font-mono-num mt-0.5">
                          {formatMoney(item.price, item.currency_code, currencies, lang)} · {item.city}
                        </p>
                      </div>
                    </button>
                  ))}
                  {myAuto.map((item) => (
                    <button
                      key={`my-auto-${item.id}`}
                      type="button"
                      onClick={() => navigate('auto', { autoId: item.id })}
                      className="p-3 rounded-xl border border-neutral-200 text-start hover:border-[#FF5A1F] cursor-pointer flex items-start gap-2.5"
                    >
                      <Car className="w-4 h-4 text-[#FF5A1F] shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <p className="text-[10px] font-bold text-neutral-500 uppercase">
                          {lang === 'ar' ? 'إعلاني · سيارة' : 'My Car Ad'}
                        </p>
                        <p className="text-sm font-bold text-[#111111] truncate">
                          {getLocalizedText(lang, item.title_ar, item.title_fr, item.title_en)}
                        </p>
                        <p className="text-xs text-[#FF5A1F] font-mono-num mt-0.5">
                          {formatMoney(item.price, item.currency_code, currencies, lang)} · {item.city}
                        </p>
                      </div>
                    </button>
                  ))}
                  {savedImmobilier.map((item) => (
                    <button
                      key={`saved-immo-${item.id}`}
                      type="button"
                      onClick={() => navigate('immobilier', { immobilierId: item.id })}
                      className="p-3 rounded-xl border border-orange-200 bg-orange-50/40 text-start hover:border-[#FF5A1F] cursor-pointer flex items-start gap-2.5"
                    >
                      <Bookmark className="w-4 h-4 text-[#FF5A1F] shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <p className="text-[10px] font-bold text-[#FF5A1F] uppercase">
                          {t.listings.savedListing} · {t.nav.immobilier}
                        </p>
                        <p className="text-sm font-bold text-[#111111] truncate">
                          {getLocalizedText(lang, item.title_ar, item.title_fr, item.title_en)}
                        </p>
                        <p className="text-xs text-[#FF5A1F] font-mono-num mt-0.5">
                          {formatMoney(item.price, item.currency_code, currencies, lang)} · {item.city}
                        </p>
                      </div>
                    </button>
                  ))}
                  {savedAuto.map((item) => (
                    <button
                      key={`saved-auto-${item.id}`}
                      type="button"
                      onClick={() => navigate('auto', { autoId: item.id })}
                      className="p-3 rounded-xl border border-orange-200 bg-orange-50/40 text-start hover:border-[#FF5A1F] cursor-pointer flex items-start gap-2.5"
                    >
                      <Bookmark className="w-4 h-4 text-[#FF5A1F] shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <p className="text-[10px] font-bold text-[#FF5A1F] uppercase">
                          {t.listings.savedListing} · {t.nav.auto}
                        </p>
                        <p className="text-sm font-bold text-[#111111] truncate">
                          {getLocalizedText(lang, item.title_ar, item.title_fr, item.title_en)}
                        </p>
                        <p className="text-xs text-[#FF5A1F] font-mono-num mt-0.5">
                          {formatMoney(item.price, item.currency_code, currencies, lang)} · {item.city}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const googleDividerAndButton = (
    <div className="space-y-3 pt-1">
      <div className="flex items-center gap-3">
        <span className="h-px flex-1 bg-neutral-200" />
        <span className="text-xs font-semibold text-neutral-400">{t.auth.orDivider}</span>
        <span className="h-px flex-1 bg-neutral-200" />
      </div>

      <button
        type="button"
        onClick={handleGoogleSignIn}
        disabled={googleBusy}
        data-testid="google-signin-btn"
        className="w-full py-3 px-4 rounded-xl bg-white hover:bg-neutral-50 text-[#111111] border border-neutral-300 text-sm font-bold flex items-center justify-center gap-2.5 shadow-xs transition-colors cursor-pointer disabled:opacity-60"
      >
        <GoogleGIcon />
        <span>{googleBusy ? t.common.loading : t.auth.googleSignIn}</span>
      </button>

      {googleNotice && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-1.5">
          <p className="font-semibold leading-relaxed">{googleNotice.message}</p>
          {googleNotice.callbackUrl && (
            <p className="font-mono-num text-[11px] bg-white/80 px-2 py-1 rounded-lg border border-amber-200 break-all" dir="ltr">
              Callback URL: {googleNotice.callbackUrl}
            </p>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="max-w-md mx-auto px-4 py-10 pb-24 lg:pb-16">
      <div className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-6 shadow-xs">
        <div className="flex flex-col items-center text-center gap-2.5">
          <BazaroooLogo size="lg" />
          <div>
            <h1 className="text-2xl font-extrabold text-[#111111]">BAZAROOO</h1>
            <p className="text-xs text-neutral-500 mt-1">{t.tagline}</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1 p-1 bg-neutral-100 rounded-xl text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setAuthTab('login');
              setGoogleNotice(null);
            }}
            className={`py-2.5 rounded-lg cursor-pointer transition-colors ${
              authTab === 'login' ? 'bg-white text-[#111111] shadow-xs' : 'text-neutral-600'
            }`}
          >
            {t.nav.login}
          </button>
          <button
            type="button"
            onClick={() => {
              setAuthTab('register');
              setGoogleNotice(null);
            }}
            className={`py-2.5 rounded-lg cursor-pointer transition-colors ${
              authTab === 'register' ? 'bg-white text-[#111111] shadow-xs' : 'text-neutral-600'
            }`}
          >
            {t.auth.registerTab}
          </button>
        </div>

        {authTab === 'login' && (
          <div className="space-y-4">
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-neutral-600 mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-xl"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-neutral-600">
                    {lang === 'ar' ? 'كلمة المرور' : 'Password'}
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setForgotOpen((v) => !v);
                      setForgotEmail((prev) => prev || email);
                    }}
                    className="text-[11px] font-semibold text-[#FF5A1F] hover:underline cursor-pointer"
                  >
                    {t.auth.forgotPassword}
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3.5 pe-11 py-2.5 text-sm border border-neutral-300 rounded-xl"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? t.auth.hidePassword : t.auth.showPassword}
                    className="absolute inset-y-0 end-0 px-3 flex items-center text-neutral-500 hover:text-[#111111] cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 rounded-xl bg-[#FF5A1F] hover:bg-[#e54b14] text-white text-sm font-bold cursor-pointer transition-colors"
              >
                {submitting ? t.common.loading : t.nav.login}
              </button>
            </form>

            {forgotOpen && (
              <form
                onSubmit={handleForgotPassword}
                className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200 space-y-2.5"
              >
                <p className="text-xs text-neutral-600">{t.auth.forgotPrompt}</p>
                <div className="flex gap-2">
                  <input
                    type="email"
                    required
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="flex-1 px-3 py-2 text-xs border border-neutral-300 rounded-lg bg-white"
                  />
                  <button
                    type="submit"
                    disabled={forgotSending}
                    className="px-3 py-2 rounded-lg bg-[#111111] text-white text-xs font-bold cursor-pointer shrink-0"
                  >
                    {forgotSending ? t.common.loading : t.auth.sendReset}
                  </button>
                </div>
              </form>
            )}

            {googleDividerAndButton}
          </div>
        )}

        {authTab === 'register' && (
          <div className="space-y-4">
            <form onSubmit={handleRegister} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-neutral-600 mb-1">
                  {lang === 'ar' ? 'نوع الحساب' : 'Account Role'}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['CUSTOMER', 'MERCHANT', 'AFFILIATE'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      data-testid={`register-role-${r}`}
                      onClick={() => setRole(r)}
                      className={`py-2 rounded-xl border text-xs font-bold cursor-pointer ${
                        role === r
                          ? 'bg-[#111111] text-white border-[#111111]'
                          : 'bg-white text-neutral-700 border-neutral-200'
                      }`}
                    >
                      {r === 'CUSTOMER'
                        ? lang === 'ar'
                          ? 'مستخدم'
                          : 'Customer'
                        : r === 'MERCHANT'
                          ? lang === 'ar'
                            ? 'تاجر'
                            : 'Merchant'
                          : lang === 'ar'
                            ? 'مسوّق المنصة'
                            : 'Affiliate'}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-600 mb-1">
                  {t.product.customerName}
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-neutral-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-600 mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-neutral-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-600 mb-1">
                  {t.common.country}
                </label>
                <select
                  value={countryCode}
                  onChange={(e) => setCountryCode(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-neutral-300 rounded-xl bg-white"
                >
                  {countries.map((c) => (
                    <option key={c.code} value={c.code}>
                      {getCountryFlagEmoji(c.code)} {getLocalizedText(lang, c.name_ar, c.name_fr, c.name_en)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-neutral-600 mb-1">
                    {t.product.customerPhone}
                  </label>
                  <input
                    type="tel"
                    dir="ltr"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+212... / +971..."
                    className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl font-mono-num text-start"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-600 mb-1">
                    {t.product.city}
                  </label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder={lang === 'ar' ? 'المدينة' : 'City'}
                    className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl"
                  />
                </div>
              </div>
              {isMerchantRole(role) && (
                <div>
                  <label className="block text-xs font-medium text-neutral-600 mb-1">
                    {lang === 'ar'
                      ? 'رمز إحالة المسوّق (اختياري)'
                      : lang === 'fr'
                        ? 'Code de parrainage affilié (optionnel)'
                        : 'Affiliate Referral Code (Optional)'}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    data-testid="referral-code-input"
                    value={referralCode}
                    onChange={(e) => setReferralCode(e.target.value)}
                    placeholder="ZAYD-REF"
                    className="w-full px-3.5 py-2 text-sm border border-neutral-300 rounded-xl font-mono-num uppercase text-start"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-neutral-600 mb-1">
                  {lang === 'ar' ? 'كلمة المرور (6 أحرف+)' : 'Password (min 6 chars)'}
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3.5 pe-11 py-2 text-sm border border-neutral-300 rounded-xl"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? t.auth.hidePassword : t.auth.showPassword}
                    className="absolute inset-y-0 end-0 px-3 flex items-center text-neutral-500 hover:text-[#111111] cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 rounded-xl bg-[#FF5A1F] hover:bg-[#e54b14] text-white text-sm font-bold cursor-pointer transition-colors"
              >
                {submitting ? t.common.loading : t.auth.registerTab}
              </button>
            </form>

            {googleDividerAndButton}
          </div>
        )}

        {canInstall && !isInstalled && (
          <div className="pt-4 border-t border-neutral-200">
            <button
              type="button"
              onClick={handleInstallApp}
              data-testid="auth-install-btn"
              className="w-full py-2.5 px-4 rounded-xl border border-neutral-200 bg-neutral-50 hover:border-[#FF5A1F] text-[#111111] text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <Download className="w-4 h-4 text-[#FF5A1F]" />
              <span>{t.pwa.installApp}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
