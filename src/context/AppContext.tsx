import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch, resolveApiUrl, setAuthToken } from '../lib/api';
import { translations } from '../lib/i18n';
import type {
  AffiliateProfile,
  Category,
  City,
  Country,
  Currency,
  EmployeeProfile,
  Language,
  MaskedBankAccount,
  Notification,
  PlatformSettings,
  Profile,
  Region,
  Store,
  SubscriptionPlan,
} from '../shared/types';
import {
  hasRole,
  isAdminUser,
  isMerchantUser,
} from '../shared/rbac';

export type AppPage =
  | 'home'
  | 'feed'
  | 'marketplace'
  | 'immobilier'
  | 'auto'
  | 'product'
  | 'stores'
  | 'affiliate'
  | 'plans'
  | 'seller'
  | 'employee'
  | 'invite'
  | 'notifications'
  | 'admin'
  | 'auth'
  | 'profile'
  | 'not_found';

export function getPostLoginRoute(user: Profile | null | undefined): AppPage {
  if (!user) return 'home';
  if (isMerchantUser(user)) return 'seller';
  if (hasRole(user, 'EMPLOYEE')) return 'employee';
  if (hasRole(user, 'AFFILIATE')) return 'affiliate';
  if (isAdminUser(user)) return 'admin';
  return 'home';
}

export interface ToastMessage {
  id: string;
  text: string;
  tone: 'success' | 'error' | 'info';
}

export interface BootstrapData {
  settings: PlatformSettings;
  countries: Country[];
  regions: Region[];
  cities: City[];
  currencies: Currency[];
  categories: Category[];
  plans: SubscriptionPlan[];
  banks: MaskedBankAccount[];
  paypalStatus: {
    configured: boolean;
    mode: 'sandbox' | 'live';
    webhookConfigured: boolean;
  };
  googleAuthStatus?: {
    configured: boolean;
    mode: 'supabase' | 'google_oauth' | 'unconfigured';
    callbackUrl: string;
    supabaseUrlConfigured: boolean;
    googleClientIdConfigured: boolean;
  };
  supabaseConfigured: boolean;
}

interface ParsedRoute {
  page: AppPage;
  productId?: string | null;
  storeId?: string | null;
  videoId?: string | null;
  immobilierId?: string | null;
  autoId?: string | null;
  inviteToken?: string | null;
}

function parseLocationToRoute(): ParsedRoute {
  const path = window.location.pathname || '/';
  const params = new URLSearchParams(window.location.search);

  const qProd = params.get('product');
  if (qProd) return { page: 'product', productId: qProd };
  const qStore = params.get('store');
  if (qStore) return { page: 'stores', storeId: qStore };
  const qVid = params.get('video');
  if (qVid) return { page: 'feed', videoId: qVid };
  const qImmo = params.get('immobilier');
  if (qImmo) return { page: 'immobilier', immobilierId: qImmo };
  const qAuto = params.get('auto');
  if (qAuto) return { page: 'auto', autoId: qAuto };
  const qInvite = params.get('invite');
  if (qInvite) return { page: 'invite', inviteToken: qInvite };

  const inviteMatch = path.match(/^\/invite\/([^/]+)$/);
  if (inviteMatch) return { page: 'invite', inviteToken: decodeURIComponent(inviteMatch[1]) };

  const prodMatch = path.match(/^\/product\/([^/]+)$/);
  if (prodMatch) return { page: 'product', productId: decodeURIComponent(prodMatch[1]) };

  const storeMatch = path.match(/^\/store\/([^/]+)$/);
  if (storeMatch) return { page: 'stores', storeId: decodeURIComponent(storeMatch[1]) };

  const videoMatch = path.match(/^\/video\/([^/]+)$/);
  if (videoMatch) return { page: 'feed', videoId: decodeURIComponent(videoMatch[1]) };

  const immoMatch = path.match(/^\/immobilier\/([^/]+)$/);
  if (immoMatch) return { page: 'immobilier', immobilierId: decodeURIComponent(immoMatch[1]) };

  const autoMatch = path.match(/^\/auto\/([^/]+)$/);
  if (autoMatch) return { page: 'auto', autoId: decodeURIComponent(autoMatch[1]) };

  if (path === '/creators' || /^\/creator\/[^/]+$/.test(path) || params.get('creator')) {
    return { page: 'feed' };
  }

  const qRef = params.get('ref') || params.get('aff');
  if (qRef && qRef.trim()) {
    try {
      localStorage.setItem('bazarooo_ref', qRef.trim());
    } catch {
      // ignore storage errors
    }
  }
  const qPage = params.get('page');
  if (qPage === 'register' || qPage === 'auth') {
    return { page: 'auth' };
  }

  const trimmedPath = path.replace(/^\/+|\/+$/g, '');
  if (!trimmedPath) {
    return { page: 'feed' };
  }
  if (trimmedPath === 'market') {
    return { page: 'marketplace' };
  }

  const segment = trimmedPath as AppPage;
  const validPages: AppPage[] = [
    'home',
    'feed',
    'marketplace',
    'immobilier',
    'auto',
    'stores',
    'affiliate',
    'plans',
    'seller',
    'employee',
    'notifications',
    'admin',
    'auth',
    'profile',
  ];
  if (validPages.includes(segment)) {
    return { page: segment };
  }
  return { page: 'not_found' };
}

function buildUrlForNavigation(
  p: AppPage,
  opts?: {
    productId?: string;
    storeId?: string;
    videoId?: string;
    immobilierId?: string;
    autoId?: string;
    inviteToken?: string;
  }
): string {
  if (p === 'product' && opts?.productId) return `/product/${encodeURIComponent(opts.productId)}`;
  if (p === 'stores' && opts?.storeId) return `/store/${encodeURIComponent(opts.storeId)}`;
  if (p === 'feed' && opts?.videoId) return `/video/${encodeURIComponent(opts.videoId)}`;
  if (p === 'immobilier' && opts?.immobilierId) return `/immobilier/${encodeURIComponent(opts.immobilierId)}`;
  if (p === 'auto' && opts?.autoId) return `/auto/${encodeURIComponent(opts.autoId)}`;
  if (p === 'feed') return '/';
  if (p === 'invite' && opts?.inviteToken) return `/invite/${encodeURIComponent(opts.inviteToken)}`;
  if (p === 'home') return '/home';
  if (p === 'not_found') return window.location.pathname || '/404';
  return `/${p}`;
}

export type SellerTab =
  | 'overview'
  | 'store'
  | 'products'
  | 'add_product'
  | 'inventory'
  | 'videos'
  | 'stories'
  | 'orders'
  | 'analytics'
  | 'customers'
  | 'discounts'
  | 'delivery'
  | 'payment_settings'
  | 'reviews'
  | 'followers'
  | 'subscription'
  | 'payments'
  | 'appearance'
  | 'settings';

export type AdminTab =
  | 'overview'
  | 'users'
  | 'stores'
  | 'listings'
  | 'subscriptions'
  | 'affiliate'
  | 'employees'
  | 'markets'
  | 'categories'
  | 'settings';

interface AppContextValue {
  user: Profile | null;
  myStore: Store | null;
  employeeProfile: EmployeeProfile | null;
  affiliateProfile: AffiliateProfile | null;
  setUser: (
    u: Profile | null,
    token?: string | null,
    extras?: {
      employeeProfile?: EmployeeProfile | null;
      affiliateProfile?: AffiliateProfile | null;
      myStore?: Store | null;
    }
  ) => void;
  logout: () => Promise<void>;
  lang: Language;
  setLang: (l: Language) => void;
  t: (typeof translations)[Language];
  isRtl: boolean;
  page: AppPage;
  navigate: (
    p: AppPage,
    opts?: {
      productId?: string | null;
      storeId?: string | null;
      videoId?: string | null;
      immobilierId?: string | null;
      autoId?: string | null;
      inviteToken?: string | null;
      planId?: string;
      transferId?: string;
      sellerTab?: SellerTab;
      openReelModal?: boolean;
    }
  ) => void;
  handleStoreCanonicalSlug: (canonicalSlug: string) => void;
  selectedCountry: string;
  setSelectedCountry: (countryCode: string) => void;
  selectedProductId: string | null;
  selectedStoreId: string | null;
  selectedVideoId: string | null;
  selectedImmobilierId: string | null;
  selectedAutoId: string | null;
  inviteToken: string | null;
  selectedPlanId: string | null;
  selectedTransferId: string | null;
  setSelectedTransferId: (id: string | null) => void;
  sellerInitialTab: SellerTab | null;
  setSellerInitialTab: (tab: SellerTab | null) => void;
  reelUploadModalOpen: boolean;
  setReelUploadModalOpen: (open: boolean) => void;
  bootstrap: BootstrapData | null;
  isBootstrapping: boolean;
  refreshBootstrap: () => Promise<void>;
  installGuideOpen: boolean;
  setInstallGuideOpen: (open: boolean) => void;
  notifications: Notification[];
  unreadCount: number;
  refreshNotifications: () => Promise<void>;
  toasts: ToastMessage[];
  pushToast: (text: string, tone?: ToastMessage['tone']) => void;
  dataVersion: number;
  bumpDataVersion: () => void;
  activeReferralBanner: { code: string; dismissed: boolean } | null;
  dismissReferralBanner: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const initialRoute = parseLocationToRoute();
  const [user, setUserState] = useState<Profile | null>(null);
  const [myStore, setMyStoreState] = useState<Store | null>(null);
  const [employeeProfile, setEmployeeProfileState] = useState<EmployeeProfile | null>(null);
  const [affiliateProfile, setAffiliateProfileState] = useState<AffiliateProfile | null>(null);
  const [lang, setLangState] = useState<Language>('ar');
  const [page, setPage] = useState<AppPage>(initialRoute.page);
  const [selectedProductId, setSelectedProductId] = useState<string | null>(initialRoute.productId ?? null);
  const [selectedStoreId, setSelectedStoreId] = useState<string | null>(initialRoute.storeId ?? null);
  const [selectedVideoId, setSelectedVideoId] = useState<string | null>(initialRoute.videoId ?? null);
  const [selectedImmobilierId, setSelectedImmobilierId] = useState<string | null>(initialRoute.immobilierId ?? null);
  const [selectedAutoId, setSelectedAutoId] = useState<string | null>(initialRoute.autoId ?? null);
  const [inviteToken, setInviteToken] = useState<string | null>(initialRoute.inviteToken ?? null);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [selectedTransferId, setSelectedTransferId] = useState<string | null>(null);
  const [sellerInitialTab, setSellerInitialTab] = useState<SellerTab | null>(null);
  const [reelUploadModalOpen, setReelUploadModalOpen] = useState(false);
  const [bootstrap, setBootstrap] = useState<BootstrapData | null>(null);
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [installGuideOpen, setInstallGuideOpen] = useState(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [dataVersion, setDataVersion] = useState(0);
  const [activeReferralBanner, setActiveReferralBanner] = useState<{ code: string; dismissed: boolean } | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const refCode = (params.get('ref') || params.get('aff') || '').trim();
      if (refCode) return { code: refCode, dismissed: false };
    } catch {
      // ignore
    }
    return null;
  });
  const [selectedCountry, setSelectedCountryState] = useState<string>(() => {
    try {
      return localStorage.getItem('bazarooo_country') || 'all';
    } catch {
      return 'all';
    }
  });

  const setSelectedCountry = useCallback((countryCode: string) => {
    const clean = countryCode && countryCode !== 'all' ? countryCode.toUpperCase() : 'all';
    setSelectedCountryState(clean);
    try {
      localStorage.setItem('bazarooo_country', clean);
    } catch {
      // ignore storage failure
    }
  }, []);

  const pushToast = useCallback((text: string, tone: ToastMessage['tone'] = 'info') => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, text, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((x) => x.id !== id));
    }, 4000);
  }, []);

  const bumpDataVersion = useCallback(() => {
    setDataVersion((v) => v + 1);
  }, []);

  const setLang = useCallback((nextLang: Language) => {
    setLangState(nextLang);
    document.documentElement.lang = nextLang;
    document.documentElement.dir = nextLang === 'ar' ? 'rtl' : 'ltr';
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  useEffect(() => {
    const onPopState = () => {
      const parsed = parseLocationToRoute();
      setPage(parsed.page);
      setSelectedProductId(parsed.productId ?? null);
      setSelectedStoreId(parsed.storeId ?? null);
      setSelectedVideoId(parsed.videoId ?? null);
      setSelectedImmobilierId(parsed.immobilierId ?? null);
      setSelectedAutoId(parsed.autoId ?? null);
      setInviteToken(parsed.inviteToken ?? null);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const tr = translations[lang];
    const pageLabels: Record<AppPage, string> = {
      home: `${tr.brand} — ${tr.tagline}`,
      feed: `${tr.feed.title} | ${tr.brand}`,
      marketplace: `${tr.nav.market} | ${tr.brand}`,
      immobilier: `${tr.nav.immobilier} | ${tr.brand}`,
      auto: `${tr.nav.auto} | ${tr.brand}`,
      product: `${tr.common.viewProduct} | ${tr.brand}`,
      stores: `${tr.nav.stores} | ${tr.brand}`,
      affiliate: `${tr.nav.affiliate} | ${tr.brand}`,
      plans: `${tr.nav.plans} | ${tr.brand}`,
      seller: `${tr.nav.seller} | ${tr.brand}`,
      employee: `${lang === 'ar' ? 'بوابة الموظف' : 'Employee Portal'} | ${tr.brand}`,
      invite: `${lang === 'ar' ? 'دعوة فريق العمل' : 'Team Invitation'} | ${tr.brand}`,
      notifications: `${tr.nav.notifications} | ${tr.brand}`,
      admin: `${tr.nav.admin} | ${tr.brand}`,
      auth: `${tr.nav.login} | ${tr.brand}`,
      profile: `${tr.nav.account} | ${tr.brand}`,
      not_found: `404 | ${tr.brand}`,
    };
    document.title = pageLabels[page] || `${tr.brand} — ${tr.taglineEn}`;
  }, [page, lang]);

  const refreshBootstrap = useCallback(async () => {
    try {
      const data = await apiFetch<BootstrapData>('/api/bootstrap');
      setBootstrap(data);
    } catch (err) {
      console.error('Bootstrap error:', err);
    }
  }, []);

  const refreshNotifications = useCallback(async () => {
    try {
      const data = await apiFetch<{ notifications: Notification[]; unreadCount: number }>(
        '/api/notifications'
      );
      setNotifications(data.notifications);
      setUnreadCount(data.unreadCount);
    } catch {
      setNotifications([]);
      setUnreadCount(0);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const bootstrapPromise = refreshBootstrap();
    try {
      const params = new URLSearchParams(window.location.search);
      const refCode = (params.get('ref') || params.get('aff') || '').trim();
      if (refCode) {
        localStorage.setItem('bazarooo_ref', refCode);
        if (sessionStorage.getItem('bazarooo_tracked_ref') !== refCode) {
          sessionStorage.setItem('bazarooo_tracked_ref', refCode);
          const sourceParam = (params.get('utm_source') || params.get('source') || document.referrer || 'direct').trim();
          const tq = new URLSearchParams();
          tq.set('ref', refCode);
          if (sourceParam) tq.set('source', sourceParam.slice(0, 120));
          tq.set('path', window.location.pathname || '/');
          fetch(resolveApiUrl(`/api/affiliate/track-click?${tq.toString()}`))
            .then((r) => (r.ok ? r.json() : null))
            .then((res) => {
              if (res?.referral_code) localStorage.setItem('bazarooo_ref', res.referral_code);
            })
            .catch(() => {});
        }
      }
    } catch {
      // ignore sessionStorage/tracking failures
    }

    const mePromise = apiFetch<{
      user: Profile | null;
      myStore?: Store | null;
      employeeProfile?: EmployeeProfile | null;
      affiliateProfile?: AffiliateProfile | null;
    }>('/api/auth/me')
      .then((res) => {
        if (active && res.user) {
          setUserState(res.user);
          setMyStoreState(res.myStore ?? null);
          setEmployeeProfileState(res.employeeProfile ?? null);
          setAffiliateProfileState(res.affiliateProfile ?? null);
          try {
            if (!localStorage.getItem('bazarooo_country') && res.user.country_code) {
              setSelectedCountry(res.user.country_code);
            }
          } catch {
            // ignore
          }
          refreshNotifications();
        }
      })
      .catch(() => {});

    Promise.allSettled([bootstrapPromise, mePromise]).finally(() => {
      if (active) setIsBootstrapping(false);
    });
    return () => {
      active = false;
    };
  }, [refreshBootstrap, refreshNotifications, setSelectedCountry]);

  const setUser = useCallback(
    (
      u: Profile | null,
      token?: string | null,
      extras?: {
        employeeProfile?: EmployeeProfile | null;
        affiliateProfile?: AffiliateProfile | null;
        myStore?: Store | null;
      }
    ) => {
      if (token !== undefined) {
        setAuthToken(token);
      }
      setUserState(u);
      if (extras && 'employeeProfile' in extras) {
        setEmployeeProfileState(extras.employeeProfile ?? null);
      } else if (!u) {
        setEmployeeProfileState(null);
      }
      if (extras && 'affiliateProfile' in extras) {
        setAffiliateProfileState(extras.affiliateProfile ?? null);
      } else if (!u) {
        setAffiliateProfileState(null);
      }
      if (extras && 'myStore' in extras) {
        setMyStoreState(extras.myStore ?? null);
      } else if (!u) {
        setMyStoreState(null);
      }
      if (u) {
        if (u.country_code) {
          setSelectedCountry(u.country_code);
        }
        refreshNotifications();
      } else {
        setNotifications([]);
        setUnreadCount(0);
      }
    },
    [refreshNotifications, setSelectedCountry]
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUserState(null);
    setMyStoreState(null);
    setEmployeeProfileState(null);
    setAffiliateProfileState(null);
    setNotifications([]);
    setUnreadCount(0);
    setPage('feed');
    window.history.pushState({}, '', '/');
  }, []);

  const handleStoreCanonicalSlug = useCallback((canonicalSlug: string) => {
    if (!canonicalSlug) return;
    const expectedPath = `/store/${encodeURIComponent(canonicalSlug)}`;
    if (window.location.pathname !== expectedPath) {
      window.history.replaceState({}, '', expectedPath);
    }
    setSelectedStoreId((prev) => (prev === canonicalSlug ? prev : canonicalSlug));
  }, []);

  const navigate = useCallback(
    (
      p: AppPage,
      opts?: {
        productId?: string | null;
        storeId?: string | null;
        videoId?: string | null;
        immobilierId?: string | null;
        autoId?: string | null;
        inviteToken?: string | null;
        planId?: string;
        transferId?: string;
        sellerTab?: SellerTab;
        openReelModal?: boolean;
      }
    ) => {
      if (opts?.productId !== undefined) setSelectedProductId(opts.productId);
      else if (p !== 'product') setSelectedProductId(null);

      if (opts?.storeId !== undefined) setSelectedStoreId(opts.storeId);
      else if (p !== 'stores') setSelectedStoreId(null);

      if (opts?.videoId !== undefined) setSelectedVideoId(opts.videoId);
      else if (p !== 'feed') setSelectedVideoId(null);

      if (opts?.immobilierId !== undefined) setSelectedImmobilierId(opts.immobilierId);
      else if (p !== 'immobilier') setSelectedImmobilierId(null);

      if (opts?.autoId !== undefined) setSelectedAutoId(opts.autoId);
      else if (p !== 'auto') setSelectedAutoId(null);

      if (opts?.inviteToken !== undefined) setInviteToken(opts.inviteToken);
      else if (p !== 'invite') setInviteToken(null);

      if (opts?.planId !== undefined) setSelectedPlanId(opts.planId);
      if (opts?.transferId !== undefined) setSelectedTransferId(opts.transferId);
      if (opts?.sellerTab !== undefined) setSellerInitialTab(opts.sellerTab);
      if (opts?.openReelModal !== undefined) setReelUploadModalOpen(opts.openReelModal);

      setPage(p);
      const nextUrl = buildUrlForNavigation(p, {
        productId: opts?.productId ?? undefined,
        storeId: opts?.storeId ?? undefined,
        videoId: opts?.videoId ?? undefined,
        immobilierId: opts?.immobilierId ?? undefined,
        autoId: opts?.autoId ?? undefined,
        inviteToken: opts?.inviteToken ?? undefined,
      });
      if (window.location.pathname + window.location.search !== nextUrl) {
        window.history.pushState({}, '', nextUrl);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    []
  );

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as
        | { type: 'BAZAROOO_GOOGLE_AUTH_SUCCESS'; user: Profile; token: string }
        | { type: 'BAZAROOO_GOOGLE_AUTH_ERROR'; error?: string }
        | undefined;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'BAZAROOO_GOOGLE_AUTH_SUCCESS' && data.user) {
        try {
          localStorage.removeItem('bazarooo_ref');
        } catch {
          // ignore
        }
        setUser(data.user, data.token);
        apiFetch<{
          employeeProfile?: EmployeeProfile | null;
          affiliateProfile?: AffiliateProfile | null;
          myStore?: Store | null;
        }>('/api/auth/me')
          .then((me) => {
            if (me.employeeProfile !== undefined) setEmployeeProfileState(me.employeeProfile ?? null);
            if (me.affiliateProfile !== undefined) setAffiliateProfileState(me.affiliateProfile ?? null);
            if (me.myStore !== undefined) setMyStoreState(me.myStore ?? null);
          })
          .catch(() => {});
        pushToast(
          lang === 'ar' ? 'تم تسجيل الدخول عبر Google بنجاح' : 'Signed in with Google successfully',
          'success'
        );
        navigate(getPostLoginRoute(data.user));
      } else if (data.type === 'BAZAROOO_GOOGLE_AUTH_ERROR') {
        pushToast(
          data.error ||
            (lang === 'ar' ? 'فشل تسجيل الدخول عبر Google' : 'Google Sign-In failed'),
          'error'
        );
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [lang, navigate, pushToast, setUser]);

  const dismissReferralBanner = useCallback(() => {
    setActiveReferralBanner((prev) => (prev ? { ...prev, dismissed: true } : null));
  }, []);

  return (
    <AppContext.Provider
      value={{
        user,
        myStore,
        employeeProfile,
        affiliateProfile,
        setUser,
        logout,
        lang,
        setLang,
        t: translations[lang],
        isRtl: lang === 'ar',
        page,
        navigate,
        handleStoreCanonicalSlug,
        selectedCountry,
        setSelectedCountry,
        selectedProductId,
        selectedStoreId,
        selectedVideoId,
        selectedImmobilierId,
        selectedAutoId,
        inviteToken,
        selectedPlanId,
        selectedTransferId,
        setSelectedTransferId,
        sellerInitialTab,
        setSellerInitialTab,
        reelUploadModalOpen,
        setReelUploadModalOpen,
        bootstrap,
        isBootstrapping,
        refreshBootstrap,
        installGuideOpen,
        setInstallGuideOpen,
        notifications,
        unreadCount,
        refreshNotifications,
        toasts,
        pushToast,
        dataVersion,
        bumpDataVersion,
        activeReferralBanner,
        dismissReferralBanner,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
