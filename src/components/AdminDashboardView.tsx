import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Award,
  BarChart3,
  Building2,
  Car,
  Check,
  CheckCircle2,
  Coins,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Film,
  FolderTree,
  Globe,
  Landmark,
  Layers,
  Lock,
  LogIn,
  LogOut,
  MapPin,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Store as StoreIcon,
  Trash2,
  UserCog,
  Users,
  Wifi,
  XCircle,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { type AdminTab, useApp } from '../context/AppContext';
import { apiFetch, getAuthToken, resolveApiUrl } from '../lib/api';
import { getLocalizedText } from '../lib/i18n';
import { hasRole, isAdminUser, isMerchantUser } from '../shared/rbac';
import {
  type AdminCountryAnalyticsRow,
  buildCanonicalStoreUrl,
  formatMoney,
  getCountryFlagEmoji,
  maskAccountNumber,
} from '../shared/rules';
import type {
  AdminAuditLog,
  AffiliateCommissionRecord,
  AffiliateCommissionRule,
  AffiliateProfile,
  AffiliateWithdrawalRequest,
  AutoListing,
  BankAccount,
  BankTransferRequest,
  BillingInterval,
  Category,
  City,
  CommissionRuleType,
  Country,
  CountryPlanPricing,
  Currency,
  EmployeeProfile,
  EnabledSections,
  Language,
  Order,
  Payment,
  Product,
  Profile,
  RealEstateListing,
  Region,
  Report,
  ReportStatus,
  SellerAffiliateAttribution,
  Store,
  Story,
  Subscription,
  SubscriptionPlan,
  UserRole,
} from '../shared/types';
import { BankIconBadge } from './PlansAndCheckoutView';
import { ProductImage } from './ProductImage';
import { AdminMasterModules } from './admin/AdminMasterModules';

interface EnrichedTransfer extends BankTransferRequest {
  seller: Profile | null;
  store: Store | null;
  plan: SubscriptionPlan | null;
  subscription: Subscription | null;
  destination_bank: BankAccount | null;
}

interface AdminStoreRow extends Store {
  owner?: Profile | null;
  products_count?: number;
  videos_count?: number;
  stories_count?: number;
  reports_count?: number;
}

interface AdminProductRow extends Product {
  store?: Store | null;
  category?: Category | null;
}

interface AdminStoryRow extends Story {
  is_expired?: boolean;
  store?: Store | null;
  product?: Product | null;
}

interface AdminOrderRow extends Order {
  store?: Store | null;
  archived_store_label?: string | null;
}

interface AdminSubscriptionRow extends Subscription {
  seller?: Profile | null;
  store?: Store | null;
  plan?: SubscriptionPlan | null;
}

interface AdminReportRow extends Report {
  target_label?: string;
}

interface MarketsResponse {
  countries: Country[];
  regions: Region[];
  cities: City[];
  currencies: Currency[];
  settings: {
    default_country_code: string;
    default_currency: string;
  };
}

interface AdminAffiliateRuleRow extends AffiliateCommissionRule {
  plan?: SubscriptionPlan | null;
  product?: Product | null;
}

interface AdminAffiliateCommissionRow extends AffiliateCommissionRecord {
  affiliate_name: string;
  affiliate_email: string;
  affiliate_referral_code: string;
  seller_name: string;
  seller_email: string;
  seller_country: string;
  plan?: SubscriptionPlan | null;
}

interface AdminAffiliateWithdrawalRow extends AffiliateWithdrawalRequest {
  affiliate_name: string;
  affiliate_email: string;
}

interface AdminAffiliateAttributionRow extends SellerAffiliateAttribution {
  affiliate_name: string;
  affiliate_email: string;
  seller_name: string;
  seller_email: string;
}

interface AdminAffiliateOverviewResponse {
  financials: {
    currency: string;
    totalCommissionExpenses: number;
    thisMonthCommissionExpenses: number;
    outstandingAffiliateBalances: number;
    pendingCommissionsAmount: number;
    totalPaidWithdrawals: number;
    pendingWithdrawalsCount: number;
    pendingWithdrawalsAmount: number;
    expensesByCurrency: Record<string, number>;
  };
  rules: AdminAffiliateRuleRow[];
  commissions: AdminAffiliateCommissionRow[];
  withdrawals: AdminAffiliateWithdrawalRow[];
  attributions: AdminAffiliateAttributionRow[];
}

export function AdminDashboardView() {
  const { user, setUser, logout, lang, t, isRtl, bootstrap, refreshBootstrap, navigate, pushToast, bumpDataVersion } = useApp();
  const [section, setSection] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<any>(null);
  const [transfers, setTransfers] = useState<EnrichedTransfer[]>([]);
  const [selectedTransfer, setSelectedTransfer] = useState<EnrichedTransfer | null>(null);
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [users, setUsers] = useState<Profile[]>([]);
  const [stores, setStores] = useState<AdminStoreRow[]>([]);
  const [products, setProducts] = useState<AdminProductRow[]>([]);
  const [videos, setVideos] = useState<any[]>([]);
  const [stories, setStories] = useState<AdminStoryRow[]>([]);
  const [orders, setOrders] = useState<AdminOrderRow[]>([]);
  const [subscriptions, setSubscriptions] = useState<AdminSubscriptionRow[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [reports, setReports] = useState<AdminReportRow[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);
  const [adminListings, setAdminListings] = useState<{
    immobilier: Array<RealEstateListing & { owner?: { id: string; full_name: string; email: string } | null }>;
    auto: Array<AutoListing & { owner?: { id: string; full_name: string; email: string } | null }>;
  }>({ immobilier: [], auto: [] });
  const [listingsFilter, setListingsFilter] = useState<'all' | 'immobilier' | 'auto'>('all');
  const [markets, setMarkets] = useState<MarketsResponse>({
    countries: [],
    regions: [],
    cities: [],
    currencies: [],
    settings: { default_country_code: 'MA', default_currency: 'MAD' },
  });
  const [loading, setLoading] = useState(true);

  // Isolated Admin Sign-In form state
  const [adminLoginEmail, setAdminLoginEmail] = useState('');
  const [adminLoginPassword, setAdminLoginPassword] = useState('');
  const [adminLoginBusy, setAdminLoginBusy] = useState(false);
  const [adminLoginError, setAdminLoginError] = useState('');

  // Consolidated 10-section subtab navigation
  const [usersSubTab, setUsersSubTab] = useState<'users' | 'customers'>('users');
  const [storesSubTab, setStoresSubTab] = useState<'stores' | 'official_store' | 'products' | 'best_sellers' | 'featured' | 'orders'>('stores');
  const [affiliateSubTab, setAffiliateSubTab] = useState<'rules_ledger' | 'approvals'>('rules_ledger');
  const [subscriptionsSubTab, setSubscriptionsSubTab] = useState<'subscriptions' | 'plans' | 'transfers' | 'payments' | 'banks'>('subscriptions');
  const [settingsSubTab, setSettingsSubTab] = useState<'general' | 'media' | 'notifications' | 'reports' | 'audit'>('general');

  // Create User form state (POST /api/admin/users)
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [newUserFullName, setNewUserFullName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserPhone, setNewUserPhone] = useState('');
  const [newUserRole, setNewUserRole] = useState<UserRole>('MERCHANT');
  const [newUserIsMerchant, setNewUserIsMerchant] = useState(true);
  const [newUserIsAdmin, setNewUserIsAdmin] = useState(false);
  const [newUserCountry, setNewUserCountry] = useState('MA');
  const [newUserCity, setNewUserCity] = useState('');
  const [creatingUser, setCreatingUser] = useState(false);

  // Best Sellers Analytics state (GET /api/admin/best-sellers)
  const [bestSellersData, setBestSellersData] = useState<{ bestSellers: any[]; storeBreakdown: any[] } | null>(null);
  const [bestSellersLoading, setBestSellersLoading] = useState(false);
  const [bestSellersCountry, setBestSellersCountry] = useState('ALL');
  const [bestSellersFrom, setBestSellersFrom] = useState('');
  const [bestSellersTo, setBestSellersTo] = useState('');

  // Subscriptions filter & expandable renewal history
  const [subStatusFilter, setSubStatusFilter] = useState<'all' | 'Active' | 'Expired' | 'Pending' | 'Rejected' | 'Cancelled'>('all');
  const [expandedSubHistory, setExpandedSubHistory] = useState<Record<string, boolean>>({});

  // Search & Filter states
  const [userSearch, setUserSearch] = useState('');
  const [storeSearch, setStoreSearch] = useState('');
  const [productSearch, setProductSearch] = useState('');
  const [reportFilter, setReportFilter] = useState<'all' | ReportStatus>('all');
  const [copiedStoreId, setCopiedStoreId] = useState<string | null>(null);

  // Store Edit Modal state
  const [editingStore, setEditingStore] = useState<AdminStoreRow | null>(null);
  const [editStoreName, setEditStoreName] = useState('');
  const [editStoreSlug, setEditStoreSlug] = useState('');
  const [editStoreCountry, setEditStoreCountry] = useState('MA');
  const [editStoreCity, setEditStoreCity] = useState('');

  // Report Admin Note Map
  const [reportNotes, setReportNotes] = useState<Record<string, string>>({});

  const [overviewCountryFilter, setOverviewCountryFilter] = useState<string>('all');
  const [overviewFrom, setOverviewFrom] = useState<string>('');
  const [overviewTo, setOverviewTo] = useState<string>('');
  const [overviewPlanFilter, setOverviewPlanFilter] = useState<string>('all');
  const overviewCountryFilterRef = useRef<string>('all');
  const overviewFromRef = useRef<string>('');
  const overviewToRef = useRef<string>('');
  const overviewPlanRef = useRef<string>('all');
  const [overviewFilterLoading, setOverviewFilterLoading] = useState(false);

  // Platform & Story Settings state
  const [platformNameEdit, setPlatformNameEdit] = useState('BAZAROOO');
  const [defaultLangEdit, setDefaultLangEdit] = useState<Language>('ar');
  const [supportWhatsappEdit, setSupportWhatsappEdit] = useState('+212600000000');
  const [defaultCountryEdit, setDefaultCountryEdit] = useState('MA');
  const [defaultCurrencyEdit, setDefaultCurrencyEdit] = useState('MAD');
  const [lowStockThresholdEdit, setLowStockThresholdEdit] = useState('5');
  const [storyDurationEdit, setStoryDurationEdit] = useState('24');
  const [storyMaxSecEdit, setStoryMaxSecEdit] = useState('30');
  const [storyMaxMbEdit, setStoryMaxMbEdit] = useState('15');
  const [affMinWithdrawalEdit, setAffMinWithdrawalEdit] = useState('100');
  const [affValidityDaysEdit, setAffValidityDaysEdit] = useState('365');

  // Payment Verification Controls
  const [zoomedProof, setZoomedProof] = useState(false);
  const [proofBlobUrl, setProofBlobUrl] = useState<string | null>(null);
  const [downloadingProof, setDownloadingProof] = useState(false);
  const [adminNote, setAdminNote] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  // Bank creation / editing & privacy reveal
  const [editingBankId, setEditingBankId] = useState<string | null>(null);
  const [revealedBankIds, setRevealedBankIds] = useState<Record<string, boolean>>({});
  const [bankName, setBankName] = useState('');
  const [bankCode, setBankCode] = useState('');
  const [bankHolder, setBankHolder] = useState('BAZAROOO GLOBAL COMMERCE');
  const [bankRib, setBankRib] = useState('');
  const [bankIban, setBankIban] = useState('');
  const [bankSwift, setBankSwift] = useState('');
  const [bankCountry, setBankCountry] = useState('MA');
  const [bankCurrency, setBankCurrency] = useState('MAD');
  const [bankInstrAr, setBankInstrAr] = useState('');
  const [bankInstrEn, setBankInstrEn] = useState('');
  const [bankLogo, setBankLogo] = useState<string | null>(null);
  const [bankSortOrder, setBankSortOrder] = useState<string>('1');
  const [uploadingBankLogo, setUploadingBankLogo] = useState(false);

  // Global Markets forms
  const [newCountryCode, setNewCountryCode] = useState('');
  const [newCountryNameAr, setNewCountryNameAr] = useState('');
  const [newCountryNameFr, setNewCountryNameFr] = useState('');
  const [newCountryNameEn, setNewCountryNameEn] = useState('');
  const [newCountryPrefix, setNewCountryPrefix] = useState('');
  const [newCountryCurrency, setNewCountryCurrency] = useState('USD');
  const [newCountryDelivery, setNewCountryDelivery] = useState(true);
  const [newCountryMarketEnabled, setNewCountryMarketEnabled] = useState(true);
  const [newCountryMethods, setNewCountryMethods] = useState<string[]>(['bank_transfer', 'paypal', 'cod']);

  const [editingCountryId, setEditingCountryId] = useState<string | null>(null);
  const [editCountryNameEn, setEditCountryNameEn] = useState('');
  const [editCountryNameAr, setEditCountryNameAr] = useState('');
  const [editCountryCurrency, setEditCountryCurrency] = useState('USD');

  const [newRegionCountry, setNewRegionCountry] = useState('MA');
  const [newRegionNameAr, setNewRegionNameAr] = useState('');
  const [newRegionNameEn, setNewRegionNameEn] = useState('');

  const [newCityCountry, setNewCityCountry] = useState('MA');
  const [newCityRegionId, setNewCityRegionId] = useState('');
  const [newCityNameAr, setNewCityNameAr] = useState('');
  const [newCityNameEn, setNewCityNameEn] = useState('');

  const [newCurCode, setNewCurCode] = useState('');
  const [newCurSymbol, setNewCurSymbol] = useState('');
  const [newCurSymbolEn, setNewCurSymbolEn] = useState('');
  const [newCurNameAr, setNewCurNameAr] = useState('');
  const [newCurNameEn, setNewCurNameEn] = useState('');
  const [newCurDecimals, setNewCurDecimals] = useState('2');

  // Plan inline edit state
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [planPriceEdit, setPlanPriceEdit] = useState('');
  const [planAnnualPriceEdit, setPlanAnnualPriceEdit] = useState('');
  const [planCurrencyEdit, setPlanCurrencyEdit] = useState('MAD');
  const [planDaysEdit, setPlanDaysEdit] = useState('');
  const [planTrialDaysEdit, setPlanTrialDaysEdit] = useState('14');
  const [planMaxProdEdit, setPlanMaxProdEdit] = useState('');
  const [planCountryPricingEdit, setPlanCountryPricingEdit] = useState<CountryPlanPricing[]>([]);

  // Affiliate Commission Settings & Ledger state (subscription-only)
  const [affOverview, setAffOverview] = useState<AdminAffiliateOverviewResponse | null>(null);
  const [affQuery, setAffQuery] = useState('');
  const [affCountryFilter, setAffCountryFilter] = useState('all');
  const [affPlanFilter, setAffPlanFilter] = useState('all');
  const [affStatusFilter, setAffStatusFilter] = useState('all');
  const [newRulePlanId, setNewRulePlanId] = useState('');
  const [newRuleInterval, setNewRuleInterval] = useState<BillingInterval | 'all'>('monthly');
  const [newRuleType, setNewRuleType] = useState<CommissionRuleType>('fixed');
  const [newRuleValue, setNewRuleValue] = useState('10');
  const [newRuleCurrency, setNewRuleCurrency] = useState('MAD');
  const [newRuleApplyRenewals, setNewRuleApplyRenewals] = useState(true);
  const [newRuleActive, setNewRuleActive] = useState(true);
  const [savingRule, setSavingRule] = useState(false);

  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [editRuleInterval, setEditRuleInterval] = useState<BillingInterval | 'all'>('monthly');
  const [editRuleType, setEditRuleType] = useState<CommissionRuleType>('fixed');
  const [editRuleValue, setEditRuleValue] = useState('');
  const [editRuleCurrency, setEditRuleCurrency] = useState('MAD');
  const [editRuleApplyRenewals, setEditRuleApplyRenewals] = useState(true);
  const [editRuleActive, setEditRuleActive] = useState(true);

  const [rejectingCommissionId, setRejectingCommissionId] = useState<string | null>(null);
  const [commissionRejectReason, setCommissionRejectReason] = useState('');
  const [rejectingWithdrawalId, setRejectingWithdrawalId] = useState<string | null>(null);
  const [withdrawalRejectReason, setWithdrawalRejectReason] = useState('');
  const [refundingPaymentId, setRefundingPaymentId] = useState<string | null>(null);
  const [refundReason, setRefundReason] = useState('');
  const [refundTargetStatus, setRefundTargetStatus] = useState<'refunded' | 'disputed'>('refunded');

  // Video replace state
  const [replaceVideoId, setReplaceVideoId] = useState<string | null>(null);
  const [replaceVideoUrl, setReplaceVideoUrl] = useState('');

  // Platform Section Toggles & Live Integrations state
  const [enabledSectionsEdit, setEnabledSectionsEdit] = useState<EnabledSections>({
    market: bootstrap?.settings?.enabled_sections?.market !== false,
    immobilier: bootstrap?.settings?.enabled_sections?.immobilier !== false,
    auto: bootstrap?.settings?.enabled_sections?.auto !== false,
    business: false,
  });
  const [integrationStatus, setIntegrationStatus] = useState<any | null>(null);
  const [checkingIntegrations, setCheckingIntegrations] = useState(false);

  const allCurrencies = markets.currencies.length > 0 ? markets.currencies : bootstrap?.currencies || [];
  const allCountries = markets.countries.length > 0 ? markets.countries : bootstrap?.countries || [];
  const defaultCur = bootstrap?.settings?.default_currency || 'MAD';
  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  const loadAffiliateOverview = useCallback(
    async (overrides?: { q?: string; country?: string; plan_id?: string; status?: string }) => {
      try {
        const params = new URLSearchParams();
        const qVal = overrides?.q ?? affQuery;
        const cVal = overrides?.country ?? affCountryFilter;
        const pVal = overrides?.plan_id ?? affPlanFilter;
        const sVal = overrides?.status ?? affStatusFilter;
        if (qVal.trim()) params.set('q', qVal.trim());
        if (cVal && cVal !== 'all') params.set('country', cVal);
        if (pVal && pVal !== 'all') params.set('plan_id', pVal);
        if (sVal && sVal !== 'all') params.set('status', sVal);
        const res = await apiFetch<AdminAffiliateOverviewResponse>(
          `/api/admin/affiliate/overview${params.toString() ? `?${params.toString()}` : ''}`
        );
        setAffOverview(res);
      } catch (err: any) {
        pushToast(err.message, 'error');
      }
    },
    [affCountryFilter, affPlanFilter, affQuery, affStatusFilter, pushToast]
  );

  const buildOverviewUrl = (country: string, from: string, to: string, planId: string) => {
    const q = new URLSearchParams();
    q.set('country', country || 'all');
    if (from) q.set('from', from);
    if (to) q.set('to', to);
    if (planId && planId !== 'all') q.set('plan_id', planId);
    return `/api/admin/overview?${q.toString()}`;
  };

  const loadAllAdminData = useCallback(async () => {
    setLoading(true);
    try {
      const ovUrl = buildOverviewUrl(
        overviewCountryFilterRef.current,
        overviewFromRef.current,
        overviewToRef.current,
        overviewPlanRef.current
      );
      const [ov, tr, bk, us, st, pr, vd, sr, ord, sub, py, rep, ct, lg, mk, aff, lst, intg] =
        await Promise.all([
          apiFetch(ovUrl),
          apiFetch<{ transfers: EnrichedTransfer[] }>('/api/admin/bank-transfers'),
          apiFetch<{ banks: BankAccount[] }>('/api/admin/banks'),
          apiFetch<{ users: Profile[] }>('/api/admin/users'),
          apiFetch<{ stores: AdminStoreRow[] }>('/api/admin/stores'),
          apiFetch<{ products: AdminProductRow[] }>('/api/admin/products'),
          apiFetch<{ videos: any[] }>('/api/admin/videos'),
          apiFetch<{ stories: AdminStoryRow[] }>('/api/admin/stories'),
          apiFetch<{ orders: AdminOrderRow[] }>('/api/admin/orders'),
          apiFetch<{ subscriptions: AdminSubscriptionRow[] }>('/api/admin/subscriptions'),
          apiFetch<{ payments: Payment[] }>('/api/admin/payments'),
          apiFetch<{ reports: AdminReportRow[] }>('/api/admin/reports'),
          apiFetch<{ categories: Category[] }>('/api/admin/categories'),
          apiFetch<{ logs: AdminAuditLog[] }>('/api/admin/audit-logs'),
          apiFetch<MarketsResponse>('/api/admin/markets'),
          apiFetch<AdminAffiliateOverviewResponse>('/api/admin/affiliate/overview'),
          apiFetch<{ immobilier: any[]; auto: any[] }>('/api/admin/listings').catch(() => ({ immobilier: [], auto: [] })),
          apiFetch<any>('/api/admin/integrations/status').catch(() => null),
        ]);
      setOverview(ov);
      setTransfers(tr.transfers);
      setBanks(bk.banks);
      setUsers(us.users);
      setStores(st.stores);
      setProducts(pr.products);
      setVideos(vd.videos);
      setStories(sr.stories);
      setOrders(ord.orders);
      setSubscriptions(sub.subscriptions);
      setPayments(py.payments);
      setReports(rep.reports);
      setCategories(ct.categories);
      setAuditLogs(lg.logs);
      setMarkets(mk);
      setAffOverview(aff);
      setAdminListings({
        immobilier: lst?.immobilier || [],
        auto: lst?.auto || [],
      });
      if (intg) setIntegrationStatus(intg);
      setDefaultCountryEdit(mk.settings.default_country_code || 'MA');
      setDefaultCurrencyEdit(mk.settings.default_currency || 'MAD');
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  const loadBestSellers = useCallback(
    async (overrides?: { country?: string; from?: string; to?: string }) => {
      setBestSellersLoading(true);
      try {
        const params = new URLSearchParams();
        const c = overrides?.country ?? bestSellersCountry;
        const f = overrides?.from ?? bestSellersFrom;
        const tVal = overrides?.to ?? bestSellersTo;
        if (c && c !== 'ALL') params.set('country', c);
        if (f) params.set('from', f);
        if (tVal) params.set('to', tVal);
        const res = await apiFetch<{ bestSellers: any[]; storeBreakdown: any[] }>(
          `/api/admin/best-sellers${params.toString() ? `?${params.toString()}` : ''}`
        );
        setBestSellersData(res);
      } catch (err: any) {
        pushToast(err.message, 'error');
      } finally {
        setBestSellersLoading(false);
      }
    },
    [bestSellersCountry, bestSellersFrom, bestSellersTo, pushToast]
  );

  const handleTestIntegrations = useCallback(async () => {
    setCheckingIntegrations(true);
    try {
      const res = await apiFetch<any>('/api/admin/integrations/status');
      setIntegrationStatus(res);
      pushToast(
        lang === 'ar' ? 'تم فحص الاتصال المباشر بالخدمات' : 'Live integration status refreshed',
        'success'
      );
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setCheckingIntegrations(false);
    }
  }, [lang, pushToast]);

  const applyOverviewFilters = useCallback(
    async (next: { country?: string; from?: string; to?: string; plan_id?: string }) => {
      const c = next.country ?? overviewCountryFilterRef.current;
      const f = next.from ?? overviewFromRef.current;
      const tDate = next.to ?? overviewToRef.current;
      const p = next.plan_id ?? overviewPlanRef.current;

      setOverviewCountryFilter(c);
      setOverviewFrom(f);
      setOverviewTo(tDate);
      setOverviewPlanFilter(p);
      overviewCountryFilterRef.current = c;
      overviewFromRef.current = f;
      overviewToRef.current = tDate;
      overviewPlanRef.current = p;

      setOverviewFilterLoading(true);
      try {
        const ov = await apiFetch(buildOverviewUrl(c, f, tDate, p));
        setOverview(ov);
      } catch (err: any) {
        pushToast(err.message, 'error');
      } finally {
        setOverviewFilterLoading(false);
      }
    },
    [pushToast]
  );

  const handleOverviewCountryChange = useCallback(
    async (nextCountry: string) => {
      await applyOverviewFilters({ country: nextCountry });
    },
    [applyOverviewFilters]
  );

  useEffect(() => {
    if (bootstrap?.settings) {
      setPlatformNameEdit(bootstrap.settings.platform_name || 'BAZAROOO');
      setDefaultLangEdit(bootstrap.settings.default_language);
      setSupportWhatsappEdit(bootstrap.settings.support_whatsapp);
      setDefaultCountryEdit(bootstrap.settings.default_country_code || 'MA');
      setDefaultCurrencyEdit(bootstrap.settings.default_currency || 'MAD');
      setLowStockThresholdEdit(String(bootstrap.settings.low_stock_threshold ?? 5));
      setStoryDurationEdit(String(bootstrap.settings.story_duration_hours || 24));
      setStoryMaxSecEdit(String(bootstrap.settings.story_max_video_seconds || 30));
      setStoryMaxMbEdit(String(bootstrap.settings.story_max_file_mb || 15));
      setAffMinWithdrawalEdit(String(bootstrap.settings.affiliate_min_withdrawal ?? 100));
      setAffValidityDaysEdit(String(bootstrap.settings.affiliate_referral_validity_days ?? 365));
      setEnabledSectionsEdit({
        market: bootstrap.settings.enabled_sections?.market !== false,
        immobilier: bootstrap.settings.enabled_sections?.immobilier !== false,
        auto: bootstrap.settings.enabled_sections?.auto !== false,
        business: false,
      });
    }
  }, [bootstrap?.settings]);

  useEffect(() => {
    if (isAdminUser(user)) {
      loadAllAdminData();
    } else {
      setLoading(false);
    }
  }, [user, loadAllAdminData]);

  useEffect(() => {
    if (section === 'stores' && storesSubTab === 'best_sellers' && isAdminUser(user)) {
      loadBestSellers();
    }
  }, [section, storesSubTab, user, loadBestSellers]);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    if (!selectedTransfer?.proof_path) {
      setProofBlobUrl(null);
      return;
    }
    const token = getAuthToken();
    const url = resolveApiUrl(`/api/files/payment-proofs/${encodeURIComponent(selectedTransfer.proof_path)}`);
    fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      credentials: 'include',
    })
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (!active || !blob) return;
        objectUrl = URL.createObjectURL(blob);
        setProofBlobUrl(objectUrl);
      })
      .catch(() => {
        if (active) setProofBlobUrl(null);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [selectedTransfer?.id, selectedTransfer?.proof_path]);

  const handleDownloadProof = async () => {
    if (!selectedTransfer?.proof_path || downloadingProof) return;
    setDownloadingProof(true);
    try {
      const token = getAuthToken();
      const url = resolveApiUrl(`/api/files/payment-proofs/${encodeURIComponent(selectedTransfer.proof_path)}?download=1`);
      const res = await fetch(url, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Download failed');
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = selectedTransfer.proof_filename || 'payment-proof';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 1000);
    } catch (err: any) {
      pushToast(err?.message || 'Failed to download payment proof', 'error');
    } finally {
      setDownloadingProof(false);
    }
  };

  const handleIsolatedAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (adminLoginBusy) return;
    setAdminLoginBusy(true);
    setAdminLoginError('');
    try {
      const res = await apiFetch<{
        user: Profile;
        employeeProfile?: EmployeeProfile | null;
        affiliateProfile?: AffiliateProfile | null;
        myStore?: Store | null;
        token: string;
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: adminLoginEmail.trim(),
          password: adminLoginPassword,
        }),
      });
      if (!isAdminUser(res.user)) {
        setAdminLoginError(
          lang === 'ar'
            ? 'هذا الحساب لا يملك صلاحيات إدارة المنصة (ADMIN).'
            : 'This account does not have Platform Admin (ADMIN) privileges.'
        );
        return;
      }
      setUser(res.user, res.token, {
        employeeProfile: res.employeeProfile,
        affiliateProfile: res.affiliateProfile,
        myStore: res.myStore,
      });
      setAdminLoginPassword('');
      pushToast(lang === 'ar' ? 'تم تسجيل الدخول إلى لوحة الإدارة' : 'Signed in to Admin Console', 'success');
    } catch (err: any) {
      setAdminLoginError(err?.message || (lang === 'ar' ? 'فشل تسجيل الدخول' : 'Authentication failed'));
    } finally {
      setAdminLoginBusy(false);
    }
  };

  if (!user || !isAdminUser(user)) {
    return (
      <div className="max-w-md mx-auto px-4 py-14 space-y-6" data-testid="isolated-admin-login-gate">
        <div className="bg-white rounded-3xl border border-neutral-200 shadow-lg p-6 md:p-8 space-y-5">
          <div className="text-center space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-[#111111] text-[#FF5A1F] flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6" />
            </div>
            <p className="text-[11px] font-bold tracking-wider text-[#FF5A1F] uppercase">BAZAROOO ADMIN PORTAL</p>
            <h1 className="text-xl font-extrabold text-[#111111]">{t.admin.title}</h1>
            <p className="text-xs text-neutral-500">
              {lang === 'ar'
                ? 'دخول خاص ومستقل لإدارة منصة BAZAROOO.'
                : 'Restricted platform administration access.'}
            </p>
          </div>

          {user && (
            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs space-y-2.5">
              <p className="font-semibold text-amber-900">
                {hasRole(user, 'EMPLOYEE')
                  ? lang === 'ar'
                    ? `أنت مسجل حالياً كموظف (${user.email}). يمكنك فتح مساحة الموظفين أو تسجيل الدخول بحساب ADMIN أدناه.`
                    : `Signed in as Employee (${user.email}). Open Staff Workspace or sign in with an Admin account below.`
                  : lang === 'ar'
                    ? `الحساب الحالي (${user.email}) لا يملك صلاحيات الإدارة.`
                    : `Signed in as ${user.email}, which does not have Admin permissions.`}
              </p>
              <div className="flex flex-wrap gap-2">
                {hasRole(user, 'EMPLOYEE') && (
                  <button
                    type="button"
                    onClick={() => navigate('employee')}
                    className="px-3 py-1.5 rounded-xl bg-[#FF5A1F] text-white font-bold cursor-pointer"
                  >
                    {lang === 'ar' ? 'فتح لوحة الموظفين' : 'Open Staff Workspace'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => logout()}
                  className="px-3 py-1.5 rounded-xl border border-amber-300 bg-white text-neutral-800 font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'تسجيل الخروج' : 'Sign Out'}</span>
                </button>
              </div>
            </div>
          )}

          <form onSubmit={handleIsolatedAdminLogin} className="space-y-3" data-testid="isolated-admin-login-form">
            {adminLoginError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
                {adminLoginError}
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                {lang === 'ar' ? 'البريد الإلكتروني للإدارة' : 'Admin Email'}
              </label>
              <input
                type="email"
                required
                dir="ltr"
                value={adminLoginEmail}
                onChange={(e) => setAdminLoginEmail(e.target.value)}
                placeholder="admin@bazarooo.com"
                data-testid="isolated-admin-email"
                className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-xl font-code text-start"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                {lang === 'ar' ? 'كلمة المرور' : 'Password'}
              </label>
              <input
                type="password"
                required
                value={adminLoginPassword}
                onChange={(e) => setAdminLoginPassword(e.target.value)}
                placeholder="••••••••"
                data-testid="isolated-admin-password"
                className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-xl"
              />
            </div>
            <button
              type="submit"
              disabled={adminLoginBusy}
              data-testid="isolated-admin-submit"
              className="w-full py-3 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <LogIn className="w-4 h-4" />
              <span>{adminLoginBusy ? t.common.loading : lang === 'ar' ? 'دخول لوحة الإدارة' : 'Sign In to Admin'}</span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  const openTransferDetails = (tr: EnrichedTransfer) => {
    setSelectedTransfer(tr);
    setAdminNote(tr.admin_note || '');
    setRejectionReason(tr.rejection_reason || '');
    setZoomedProof(false);
  };

  const handleApproveTransfer = async () => {
    if (!selectedTransfer) return;
    setActionBusy(true);
    try {
      await apiFetch(`/api/admin/bank-transfers/${selectedTransfer.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ admin_note: adminNote }),
      });
      pushToast(
        lang === 'ar' ? 'تمت الموافقة وتفعيل الاشتراك بنجاح' : 'Payment approved and subscription activated',
        'success'
      );
      setSelectedTransfer(null);
      await loadAllAdminData();
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setActionBusy(false);
    }
  };

  const handleRejectTransfer = async () => {
    if (!selectedTransfer) return;
    if (!rejectionReason.trim()) {
      pushToast(lang === 'ar' ? 'يرجى كتابة سبب الرفض قبل الإرسال' : 'Rejection reason is required', 'error');
      return;
    }
    setActionBusy(true);
    try {
      await apiFetch(`/api/admin/bank-transfers/${selectedTransfer.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ rejection_reason: rejectionReason, admin_note: adminNote }),
      });
      pushToast(
        lang === 'ar' ? 'تم رفض الطلب وإشعار البائع' : 'Transfer rejected and seller notified',
        'success'
      );
      setSelectedTransfer(null);
      await loadAllAdminData();
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setActionBusy(false);
    }
  };

  const handleRequestNewProof = async () => {
    if (!selectedTransfer) return;
    setActionBusy(true);
    try {
      await apiFetch(`/api/admin/bank-transfers/${selectedTransfer.id}/request-proof`, {
        method: 'POST',
        body: JSON.stringify({ admin_note: adminNote }),
      });
      pushToast(lang === 'ar' ? 'تم إرسال طلب وصل جديد للبائع' : 'New proof requested from seller', 'success');
      setSelectedTransfer(null);
      await loadAllAdminData();
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setActionBusy(false);
    }
  };

  const resetBankForm = () => {
    setEditingBankId(null);
    setBankName('');
    setBankCode('');
    setBankHolder('BAZAROOO GLOBAL COMMERCE');
    setBankRib('');
    setBankIban('');
    setBankSwift('');
    setBankCountry(defaultCountryEdit || 'MA');
    setBankCurrency(defaultCurrencyEdit || 'MAD');
    setBankInstrAr('');
    setBankInstrEn('');
    setBankLogo(null);
    setBankSortOrder(String(banks.length + 1));
  };

  const handleSaveBank = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        bank_name: bankName,
        bank_code: bankCode || bankName.slice(0, 6).toUpperCase(),
        account_holder: bankHolder,
        rib: bankRib,
        iban: bankIban,
        swift_bic: bankSwift,
        country_code: bankCountry,
        currency_code: bankCurrency,
        instructions_ar: bankInstrAr,
        instructions_fr: bankInstrEn || bankInstrAr,
        instructions_en: bankInstrEn || bankInstrAr,
        logo_url: bankLogo,
        sort_order: Number(bankSortOrder) || banks.length + 1,
      };
      if (editingBankId) {
        await apiFetch(`/api/admin/banks/${editingBankId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        pushToast(lang === 'ar' ? 'تم تحديث الحساب البنكي' : 'Bank account updated', 'success');
      } else {
        await apiFetch('/api/admin/banks', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        pushToast(lang === 'ar' ? 'تم إضافة الحساب البنكي بنجاح' : 'Bank account added', 'success');
      }
      resetBankForm();
      await refreshBootstrap();
      await loadAllAdminData();
    } catch (err: any) {
      pushToast(err.message, 'error');
    }
  };

  const handleDeleteBank = async (bank: BankAccount) => {
    try {
      await apiFetch(`/api/admin/banks/${bank.id}`, { method: 'DELETE' });
      await refreshBootstrap();
      await loadAllAdminData();
      pushToast(lang === 'ar' ? 'تم حذف الحساب البنكي' : 'Bank account deleted', 'success');
    } catch (err: any) {
      pushToast(err.message, 'error');
    }
  };

  const handleCreateCountry = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/markets/countries', {
        method: 'POST',
        body: JSON.stringify({
          code: newCountryCode,
          name_ar: newCountryNameAr || newCountryNameEn,
          name_fr: newCountryNameFr || newCountryNameEn,
          name_en: newCountryNameEn,
          phone_prefix: newCountryPrefix,
          default_currency: newCountryCurrency,
          payment_methods: newCountryMethods,
          delivery_available: newCountryDelivery,
          marketplace_enabled: newCountryMarketEnabled,
        }),
      });
      setNewCountryCode('');
      setNewCountryNameAr('');
      setNewCountryNameFr('');
      setNewCountryNameEn('');
      setNewCountryPrefix('');
      await refreshBootstrap();
      await loadAllAdminData();
      pushToast(lang === 'ar' ? 'تمت إضافة الدولة' : 'Country added', 'success');
    } catch (err: any) {
      pushToast(err.message, 'error');
    }
  };

  const handleMoveCountryOrder = async (country: Country, delta: number) => {
    try {
      await apiFetch(`/api/admin/markets/countries/${country.id}`, {
        method: 'PUT',
        body: JSON.stringify({ sort_order: Math.max(1, country.sort_order + delta) }),
      });
      await refreshBootstrap();
      await loadAllAdminData();
    } catch (err: any) {
      pushToast(err.message, 'error');
    }
  };

  const handleDeleteCountry = async (country: Country) => {
    try {
      await apiFetch(`/api/admin/markets/countries/${country.id}`, { method: 'DELETE' });
      await refreshBootstrap();
      await loadAllAdminData();
      pushToast(lang === 'ar' ? 'تم حذف الدولة' : 'Country deleted', 'success');
    } catch (err: any) {
      pushToast(err.message, 'error');
    }
  };

  const handleCopyAdminStoreUrl = async (st: AdminStoreRow) => {
    const url = buildCanonicalStoreUrl(origin, st.slug || st.id);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedStoreId(st.id);
      pushToast(t.share.copiedToast, 'success');
      setTimeout(() => setCopiedStoreId(null), 2000);
    } catch {
      pushToast(url, 'info');
    }
  };

  const handleSaveEditedStore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStore) return;
    try {
      await apiFetch(`/api/admin/stores/${editingStore.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: editStoreName,
          slug: editStoreSlug,
          country_code: editStoreCountry,
          city: editStoreCity,
        }),
      });
      setEditingStore(null);
      bumpDataVersion();
      await loadAllAdminData();
      pushToast(lang === 'ar' ? 'تم تحديث بيانات المتجر' : 'Store updated', 'success');
    } catch (err: any) {
      pushToast(err.message, 'error');
    }
  };

  const BackIcon = isRtl ? ArrowRight : ArrowLeft;
  const pendingTransfersCount = transfers.filter((x) => x.status === 'Pending' || x.status === 'ProofRequested').length;
  const openReportsCount = reports.filter((r) => r.status === 'open' || r.status === 'reviewing').length;
  const pendingAffiliateActionsCount =
    (affOverview?.commissions || []).filter((c) => c.status === 'pending').length +
    (affOverview?.withdrawals || []).filter((w) => w.status === 'pending' || w.status === 'approved').length;
  const totalClassifiedListingsCount = adminListings.immobilier.length + adminListings.auto.length;

  const navigateAdminSection = (target: AdminTab) => {
    setSelectedTransfer(null);
    setSection(target);
  };

  // Canonical 10-Section Admin Console Navigation
  const navItems: Array<{ id: AdminTab; label: string; icon: any; badge?: number }> = [
    { id: 'overview', label: t.admin.overview, icon: BarChart3 },
    { id: 'users', label: t.admin.users, icon: Users, badge: users.length },
    { id: 'stores', label: t.admin.stores, icon: StoreIcon, badge: stores.length },
    { id: 'listings', label: t.admin.listings, icon: Building2, badge: totalClassifiedListingsCount },
    { id: 'subscriptions', label: t.admin.subscriptions, icon: Layers, badge: pendingTransfersCount || subscriptions.length },
    { id: 'affiliate', label: t.admin.affiliate, icon: Award, badge: pendingAffiliateActionsCount },
    { id: 'employees', label: t.admin.employees, icon: UserCog },
    { id: 'markets', label: t.admin.globalMarkets, icon: Globe },
    { id: 'categories', label: t.admin.categories, icon: FolderTree, badge: categories.length },
    { id: 'settings', label: t.admin.settings, icon: Settings, badge: openReportsCount },
  ];

  const filteredUsers = users.filter((u) => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return true;
    return `${u.full_name} ${u.email} ${u.role} ${u.country_code}`.toLowerCase().includes(q);
  });

  const filteredStores = stores.filter((s) => {
    const q = storeSearch.trim().toLowerCase();
    if (!q) return true;
    return `${s.name} ${s.slug} ${s.city} ${s.country_code} ${s.owner?.email || ''}`.toLowerCase().includes(q);
  });

  const filteredProducts = products.filter((p) => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return true;
    return `${p.title_ar} ${p.title_en} ${p.store?.name || ''}`.toLowerCase().includes(q);
  });

  const filteredReports = reports.filter((r) => (reportFilter === 'all' ? true : r.status === reportFilter));

  return (
    <div className="max-w-7xl mx-auto px-4 md:px-6 py-6 md:py-8 pb-24 lg:pb-16 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-bold text-[#FF5A1F]">ADMIN CONSOLE · BAZAROOO GLOBAL</p>
          <h1 className="text-2xl md:text-3xl font-extrabold text-[#111111]">{t.admin.title}</h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadAllAdminData}
            className="px-4 py-2 rounded-xl border border-neutral-200 bg-white text-xs font-semibold flex items-center gap-1.5 hover:bg-neutral-100 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'تحديث' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* Responsive Shell: Mobile Tabs + Desktop Sidebar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:hidden flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-2 border-b border-neutral-200">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`admin-mobile-nav-${item.id}`}
                onClick={() => navigateAdminSection(item.id)}
                className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#111111] text-white'
                    : 'bg-white border border-neutral-200 text-neutral-700 hover:bg-neutral-100'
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

        <aside className="hidden lg:block lg:col-span-3 bg-white rounded-2xl border border-neutral-200 p-2.5 space-y-1 sticky top-20" data-testid="admin-sidebar-nav">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`admin-nav-${item.id}`}
                onClick={() => navigateAdminSection(item.id)}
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

        <div className="lg:col-span-9 min-w-0 space-y-6">
          {loading ? (
            <div className="bg-white rounded-2xl border border-neutral-200 p-12 text-center text-sm text-neutral-500">
              {t.common.loading}
            </div>
          ) : (
            <>
              {/* 1. OVERVIEW */}
              {section === 'overview' && overview && (
                <div className="space-y-6">
                  {/* Country Filter & Scoped Summary */}
                  <div className="bg-white rounded-2xl border border-neutral-200 p-4 sm:p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <Globe className="w-4 h-4 text-[#FF5A1F]" />
                        <h2 className="text-sm font-extrabold text-[#111111]">
                          {t.admin.analyticsByCountry}
                        </h2>
                        {overviewFilterLoading && (
                          <span className="text-[11px] text-neutral-400">{t.common.loading}</span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="date"
                          aria-label="From Date"
                          value={overviewFrom}
                          onChange={(e) => applyOverviewFilters({ from: e.target.value })}
                          className="px-2.5 py-1.5 text-xs border border-neutral-300 rounded-xl bg-white"
                        />
                        <input
                          type="date"
                          aria-label="To Date"
                          value={overviewTo}
                          onChange={(e) => applyOverviewFilters({ to: e.target.value })}
                          className="px-2.5 py-1.5 text-xs border border-neutral-300 rounded-xl bg-white"
                        />
                        <select
                          aria-label="Plan Filter"
                          value={overviewPlanFilter}
                          onChange={(e) => applyOverviewFilters({ plan_id: e.target.value })}
                          className="px-2.5 py-1.5 text-xs font-semibold border border-neutral-300 rounded-xl bg-white"
                        >
                          <option value="all">{lang === 'ar' ? 'كل الباقات' : 'All Plans'}</option>
                          {(bootstrap?.plans || []).map((pl) => (
                            <option key={pl.id} value={pl.id}>
                              {getLocalizedText(lang, pl.name_ar, pl.name_fr, pl.name_en)}
                            </option>
                          ))}
                        </select>
                        <select
                          id="admin-overview-country"
                          aria-label={t.admin.filterByCountry}
                          value={overviewCountryFilter}
                          onChange={(e) => handleOverviewCountryChange(e.target.value)}
                          className="px-3 py-1.5 text-xs font-bold border border-neutral-300 rounded-xl bg-white text-[#111111] cursor-pointer"
                        >
                          <option value="all">🌍 {t.common.allCountries}</option>
                          {allCountries
                            .filter((c) => c.is_active)
                            .map((c) => (
                              <option key={c.code} value={c.code}>
                                {getCountryFlagEmoji(c.code)} {getLocalizedText(lang, c.name_ar, c.name_fr, c.name_en)} ({c.code})
                              </option>
                            ))}
                        </select>
                      </div>
                    </div>

                    {overview.filteredSummary && (
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-1">
                        <div className="rounded-xl bg-neutral-50 border border-neutral-100 p-3">
                          <p className="text-[11px] text-neutral-500">{t.admin.stores}</p>
                          <p className="text-lg font-extrabold text-[#111111] font-mono-num mt-0.5">
                            {overview.filteredSummary.stores_count}
                          </p>
                        </div>
                        <div className="rounded-xl bg-neutral-50 border border-neutral-100 p-3">
                          <p className="text-[11px] text-neutral-500">
                            {lang === 'ar' ? 'البائعون النشطون' : 'Active Sellers'}
                          </p>
                          <p className="text-lg font-extrabold text-[#111111] font-mono-num mt-0.5">
                            {overview.filteredSummary.active_sellers_count}
                          </p>
                        </div>
                        <div className="rounded-xl bg-neutral-50 border border-neutral-100 p-3">
                          <p className="text-[11px] text-neutral-500">{t.admin.products}</p>
                          <p className="text-lg font-extrabold text-[#111111] font-mono-num mt-0.5">
                            {overview.filteredSummary.products_count}
                          </p>
                        </div>
                        <div className="rounded-xl bg-neutral-50 border border-neutral-100 p-3">
                          <p className="text-[11px] text-neutral-500">{t.admin.orders}</p>
                          <p className="text-lg font-extrabold text-[#111111] font-mono-num mt-0.5">
                            {overview.filteredSummary.orders_count}
                          </p>
                        </div>
                        <div className="col-span-2 sm:col-span-1 rounded-xl bg-orange-50/60 border border-orange-200/70 p-3">
                          <p className="text-[11px] text-orange-800 font-medium">
                            {lang === 'ar' ? 'المبيعات' : 'Sales'}
                          </p>
                          <div className="mt-0.5 space-y-0.5 font-mono-num text-xs font-extrabold text-[#111111]">
                            {Object.keys(overview.filteredSummary.sales_by_currency || {}).length > 0 ? (
                              Object.entries(overview.filteredSummary.sales_by_currency).map(([cur, amt]) => (
                                <div key={cur}>{formatMoney(Number(amt || 0), cur, allCurrencies, lang)}</div>
                              ))
                            ) : (
                              <span>
                                {formatMoney(
                                  0,
                                  (overviewCountryFilter !== 'all' &&
                                    allCountries.find((c) => c.code === overviewCountryFilter)?.default_currency) ||
                                    defaultCur,
                                  allCurrencies,
                                  lang
                                )}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 8 Core Platform KPIs */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4" data-testid="admin-overview-core-kpis">
                    {[
                      { label: lang === 'ar' ? 'إجمالي المستخدمين' : 'Total Users', val: overview.kpis.totalUsers },
                      { label: lang === 'ar' ? 'المتاجر النشطة' : 'Active Stores', val: overview.kpis.activeStores ?? overview.kpis.totalStores },
                      { label: lang === 'ar' ? 'إجمالي المنتجات' : 'Total Products', val: overview.kpis.totalProducts },
                      { label: lang === 'ar' ? 'الطلبات المؤكدة' : 'Confirmed Orders', val: overview.kpis.confirmedOrders ?? overview.kpis.paidOrders ?? overview.kpis.totalOrders },
                      { label: lang === 'ar' ? 'المدفوعات المعلقة' : 'Pending Payments', val: overview.kpis.pendingPayments ?? overview.kpis.pendingBankTransfers },
                      { label: lang === 'ar' ? 'الاشتراكات النشطة' : 'Active Subscriptions', val: overview.kpis.activeSubscriptions },
                      {
                        label: lang === 'ar' ? 'عمولات المسوقين المستحقة' : 'Affiliate Commissions Due',
                        val: formatMoney(overview.kpis.affiliateCommissionsDue ?? overview.kpis.totalAffiliateCommissions ?? 0, defaultCur, allCurrencies, lang),
                      },
                      {
                        label: lang === 'ar' ? 'إعلانات العقارات والسيارات' : 'Real Estate & Auto Listings',
                        val: totalClassifiedListingsCount,
                      },
                    ].map((k, idx) => (
                      <div key={idx} className="bg-white rounded-2xl border border-neutral-200 p-4">
                        <p className="text-xs text-neutral-500">{k.label}</p>
                        <p className="text-xl font-extrabold text-[#111111] font-mono-num tabular-nums mt-1">{k.val}</p>
                      </div>
                    ))}
                  </div>

                  {/* Secondary Financial & Operational Summary */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                    {[
                      { label: lang === 'ar' ? 'اشتراكات منتهية' : 'Expired Subs', val: overview.kpis.expiredSubscriptions ?? 0 },
                      { label: 'MRR', val: formatMoney(overview.kpis.mrrEstimate || 0, defaultCur, allCurrencies, lang) },
                      {
                        label: lang === 'ar' ? 'عائدات الاشتراكات' : 'Sub Revenue',
                        val: formatMoney(overview.kpis.subscriptionRevenueMad || 0, defaultCur, allCurrencies, lang),
                      },
                      {
                        label: lang === 'ar' ? 'مبيعات المتجر الرسمي' : 'Official Store Sales',
                        val: formatMoney(overview.kpis.officialStoreSales || 0, defaultCur, allCurrencies, lang),
                      },
                      { label: lang === 'ar' ? 'المسوقون المعتمدون' : 'Active Affiliates', val: overview.kpis.activeAffiliates ?? 0 },
                      { label: lang === 'ar' ? 'سحوبات معلقة' : 'Pending Withdrawals', val: overview.kpis.pendingWithdrawals ?? 0 },
                    ].map((k, idx) => (
                      <div key={idx} className="bg-neutral-50 rounded-xl border border-neutral-200/80 p-3">
                        <p className="text-[11px] text-neutral-500">{k.label}</p>
                        <p className="text-sm font-extrabold text-[#111111] font-mono-num tabular-nums mt-0.5">{k.val}</p>
                      </div>
                    ))}
                  </div>

                  {/* Charts */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-3">
                      <h3 className="text-sm font-extrabold text-[#111111]">
                        {lang === 'ar' ? 'توزيع المتاجر حسب الدولة' : 'Stores by Country'}
                      </h3>
                      <div className="space-y-2.5">
                        {(overview.charts?.storesByCountry || []).map((row: { code: string; count: number }) => {
                          const max = Math.max(1, ...(overview.charts?.storesByCountry || []).map((x: any) => x.count));
                          const pct = Math.round((row.count / max) * 100);
                          return (
                            <div key={row.code} className="space-y-1">
                              <div className="flex justify-between text-xs font-mono-num">
                                <span className="font-bold text-[#111111]">
                                  {getCountryFlagEmoji(row.code)} {row.code}
                                </span>
                                <span className="text-neutral-500">{row.count}</span>
                              </div>
                              <div className="h-2 rounded bg-neutral-100 overflow-hidden">
                                <div className="h-full bg-[#FF5A1F]" style={{ width: `${pct}%` }} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-3">
                      <h3 className="text-sm font-extrabold text-[#111111]">
                        {lang === 'ar' ? 'حالة الطلبات' : 'Orders by Status'}
                      </h3>
                      <div className="space-y-2.5">
                        {Object.entries(overview.charts?.ordersByStatus || {}).map(([statusKey, val]) => {
                          const count = Number(val || 0);
                          const total = Math.max(1, overview.filteredSummary?.orders_count ?? overview.kpis.totalOrders ?? 1);
                          const pct = Math.round((count / total) * 100);
                          return (
                            <div key={statusKey} className="space-y-1">
                              <div className="flex justify-between text-xs font-mono-num">
                                <span className="font-bold text-[#111111] capitalize">{statusKey}</span>
                                <span className="text-neutral-500">{count}</span>
                              </div>
                              <div className="h-2 rounded bg-neutral-100 overflow-hidden">
                                <div className="h-full bg-[#111111]" style={{ width: `${pct}%` }} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Subscriptions by Plan + Recent Platform Activity */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-3">
                      <h3 className="text-sm font-extrabold text-[#111111]">
                        {lang === 'ar' ? 'توزيع الاشتراكات حسب الباقة' : 'Subscriptions by Plan'}
                      </h3>
                      <div className="space-y-2.5">
                        {(overview.charts?.subscriptionsByPlan || []).map((row: any) => (
                          <div key={row.plan_id} className="flex items-center justify-between text-xs p-2.5 rounded-xl bg-neutral-50 border border-neutral-100">
                            <span className="font-bold text-[#111111]">
                              {lang === 'ar' ? row.name_ar : row.name_en}
                            </span>
                            <span className="font-mono-num text-neutral-600">
                              {row.active_count} active · {formatMoney(row.revenue || 0, defaultCur, allCurrencies, lang)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-3">
                      <h3 className="text-sm font-extrabold text-[#111111]">
                        {lang === 'ar' ? 'أحدث الأنشطة على المنصة' : 'Recent Platform Activity'}
                      </h3>
                      <div className="space-y-2 max-h-56 overflow-y-auto">
                        {(overview.recentActivities || []).map((act: any) => (
                          <div key={act.id} className="flex items-start justify-between gap-2 text-xs pb-2 border-b border-neutral-100 last:border-0">
                            <div className="min-w-0">
                              <p className="font-bold text-[#111111] truncate">{act.title}</p>
                              <p className="text-[11px] text-neutral-500 truncate">{act.detail}</p>
                            </div>
                            <span className="text-[10px] font-mono-num text-neutral-400 shrink-0">
                              {String(act.created_at || '').slice(0, 10)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Country Analytics Table */}
                  {Array.isArray(overview.countryAnalytics) && overview.countryAnalytics.length > 0 && (
                    <div className="bg-white rounded-2xl border border-neutral-200 overflow-hidden">
                      <div className="px-5 py-4 border-b border-neutral-100 flex items-center justify-between gap-3">
                        <h3 className="text-sm font-extrabold text-[#111111]">{t.admin.analyticsByCountry}</h3>
                        {overviewCountryFilter !== 'all' && (
                          <button
                            type="button"
                            onClick={() => handleOverviewCountryChange('all')}
                            className="text-xs font-bold text-[#FF5A1F] hover:underline cursor-pointer"
                          >
                            {t.common.allCountries}
                          </button>
                        )}
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-start">
                          <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                            <tr>
                              <th className="p-3 text-start">{t.common.country}</th>
                              <th className="p-3 text-start">{t.admin.stores}</th>
                              <th className="p-3 text-start">
                                {lang === 'ar' ? 'البائعون النشطون' : 'Active Sellers'}
                              </th>
                              <th className="p-3 text-start">{t.admin.orders}</th>
                              <th className="p-3 text-start">{lang === 'ar' ? 'المبيعات' : 'Sales'}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-neutral-100">
                            {(overview.countryAnalytics as AdminCountryAnalyticsRow[]).map((row) => {
                              const countryObj = allCountries.find((c) => c.code === row.country_code);
                              const isSelectedRow = overviewCountryFilter === row.country_code;
                              const salesEntries = Object.entries(row.sales_by_currency || {});
                              return (
                                <tr
                                  key={row.country_code}
                                  className={isSelectedRow ? 'bg-orange-50/50' : 'hover:bg-neutral-50/70'}
                                >
                                  <td className="p-3 font-bold text-[#111111]">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleOverviewCountryChange(isSelectedRow ? 'all' : row.country_code)
                                      }
                                      className="inline-flex items-center gap-1.5 hover:text-[#FF5A1F] cursor-pointer text-start"
                                    >
                                      <span>{getCountryFlagEmoji(row.country_code)}</span>
                                      <span>
                                        {countryObj
                                          ? getLocalizedText(lang, countryObj.name_ar, countryObj.name_fr, countryObj.name_en)
                                          : row.country_code}
                                      </span>
                                      <span className="font-mono-num text-[11px] text-neutral-400">
                                        ({row.country_code})
                                      </span>
                                    </button>
                                  </td>
                                  <td className="p-3 font-mono-num font-semibold">{row.stores_count}</td>
                                  <td className="p-3 font-mono-num font-semibold">{row.active_sellers_count}</td>
                                  <td className="p-3 font-mono-num font-semibold">{row.orders_count}</td>
                                  <td className="p-3 font-mono-num font-bold text-[#111111]">
                                    {salesEntries.length > 0
                                      ? salesEntries
                                          .map(([cur, amt]) => formatMoney(Number(amt || 0), cur, allCurrencies, lang))
                                          .join(' · ')
                                      : formatMoney(0, countryObj?.default_currency || defaultCur, allCurrencies, lang)}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="bg-white rounded-2xl border border-neutral-200 p-5 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs text-neutral-500">{t.admin.bankTransfers}</p>
                        <p className="text-base font-bold text-[#111111] mt-1 font-mono-num">
                          {overview.kpis.pendingBankTransfers} {lang === 'ar' ? 'معلق' : 'pending'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSection('subscriptions');
                          setSubscriptionsSubTab('transfers');
                        }}
                        className="px-3.5 py-2 rounded-xl bg-[#FF5A1F] text-white text-xs font-bold cursor-pointer"
                      >
                        {lang === 'ar' ? 'مراجعة' : 'Review'}
                      </button>
                    </div>

                    <div className="bg-white rounded-2xl border border-neutral-200 p-5 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs text-neutral-500">{t.admin.reports}</p>
                        <p className="text-base font-bold text-[#111111] mt-1 font-mono-num">
                          {openReportsCount} {lang === 'ar' ? 'بلاغ مفتوح' : 'open'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSection('settings');
                          setSettingsSubTab('reports');
                        }}
                        className="px-3.5 py-2 rounded-xl bg-[#111111] text-white text-xs font-bold cursor-pointer"
                      >
                        {lang === 'ar' ? 'معالجة' : 'Moderate'}
                      </button>
                    </div>

                    <div className="bg-white rounded-2xl border border-neutral-200 p-5 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs text-neutral-500">{t.admin.listings}</p>
                        <p className="text-base font-bold text-[#111111] mt-1 font-mono-num">
                          {adminListings.immobilier.length} {lang === 'ar' ? 'عقار' : 'RE'} · {adminListings.auto.length}{' '}
                          {lang === 'ar' ? 'سيارة' : 'Auto'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSection('listings')}
                        className="px-3.5 py-2 rounded-xl bg-[#111111] text-white text-xs font-bold cursor-pointer"
                      >
                        {lang === 'ar' ? 'إدارة' : 'Manage'}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* 2. USERS (+ Customers + Create User) */}
              {section === 'users' && (
                <div className="space-y-4">
                  <div className="bg-white rounded-2xl border border-neutral-200 p-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => setUsersSubTab('users')}
                        className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                          usersSubTab === 'users' ? 'bg-[#111111] text-white' : 'text-neutral-700 hover:bg-neutral-100'
                        }`}
                      >
                        {t.admin.users} ({users.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setUsersSubTab('customers')}
                        className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                          usersSubTab === 'customers' ? 'bg-[#111111] text-white' : 'text-neutral-700 hover:bg-neutral-100'
                        }`}
                      >
                        {lang === 'ar' ? 'العملاء' : 'Customers'}
                      </button>
                    </div>
                    {usersSubTab === 'users' && (
                      <button
                        type="button"
                        data-testid="admin-toggle-create-user-btn"
                        onClick={() => setCreateUserOpen((v) => !v)}
                        className="px-3.5 py-2 rounded-xl bg-[#FF5A1F] hover:bg-orange-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'إنشاء مستخدم جديد' : 'Create User'}</span>
                      </button>
                    )}
                  </div>

                  {usersSubTab === 'customers' ? (
                    <AdminMasterModules
                      section="customers"
                      allCountries={allCountries}
                      allCurrencies={allCurrencies}
                      categories={categories}
                      allProducts={products}
                      onRefreshParent={loadAllAdminData}
                    />
                  ) : (
                    <>
                      {createUserOpen && (
                        <form
                          data-testid="admin-create-user-form"
                          onSubmit={async (e) => {
                            e.preventDefault();
                            setCreatingUser(true);
                            try {
                              await apiFetch('/api/admin/users', {
                                method: 'POST',
                                body: JSON.stringify({
                                  full_name: newUserFullName,
                                  email: newUserEmail,
                                  password: newUserPassword,
                                  phone: newUserPhone,
                                  role: newUserRole,
                                  is_merchant: newUserIsMerchant || newUserRole === 'MERCHANT' || newUserRole === 'SELLER',
                                  is_admin: newUserIsAdmin || newUserRole === 'SUPER_ADMIN',
                                  country_code: newUserCountry,
                                  city: newUserCity,
                                }),
                              });
                              setNewUserFullName('');
                              setNewUserEmail('');
                              setNewUserPassword('');
                              setNewUserPhone('');
                              setNewUserCity('');
                              setCreateUserOpen(false);
                              pushToast(lang === 'ar' ? 'تم إنشاء الحساب بنجاح' : 'User account created', 'success');
                              await loadAllAdminData();
                            } catch (err: any) {
                              pushToast(err.message, 'error');
                            } finally {
                              setCreatingUser(false);
                            }
                          }}
                          className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-3"
                        >
                          <h3 className="text-sm font-extrabold text-[#111111]">
                            {lang === 'ar' ? 'إنشاء حساب مستخدم جديد' : 'Create New Platform Account'}
                          </h3>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                            <input
                              type="text"
                              required
                              placeholder={lang === 'ar' ? 'الاسم الكامل' : 'Full Name'}
                              value={newUserFullName}
                              onChange={(e) => setNewUserFullName(e.target.value)}
                              data-testid="admin-new-user-name"
                              className="px-3 py-2 border border-neutral-300 rounded-xl"
                            />
                            <input
                              type="email"
                              required
                              dir="ltr"
                              placeholder="email@domain.com"
                              value={newUserEmail}
                              onChange={(e) => setNewUserEmail(e.target.value)}
                              data-testid="admin-new-user-email"
                              className="px-3 py-2 border border-neutral-300 rounded-xl font-code"
                            />
                            <input
                              type="password"
                              required
                              minLength={6}
                              placeholder={lang === 'ar' ? 'كلمة المرور (6+)' : 'Password (min 6)'}
                              value={newUserPassword}
                              onChange={(e) => setNewUserPassword(e.target.value)}
                              data-testid="admin-new-user-password"
                              className="px-3 py-2 border border-neutral-300 rounded-xl"
                            />
                            <input
                              type="text"
                              dir="ltr"
                              placeholder="+2126..."
                              value={newUserPhone}
                              onChange={(e) => setNewUserPhone(e.target.value)}
                              className="px-3 py-2 border border-neutral-300 rounded-xl font-code"
                            />
                            <select
                              value={newUserRole}
                              onChange={(e) => {
                                const r = e.target.value as UserRole;
                                setNewUserRole(r);
                                if (r === 'MERCHANT') setNewUserIsMerchant(true);
                                if (r === 'SUPER_ADMIN') setNewUserIsAdmin(true);
                              }}
                              data-testid="admin-new-user-role"
                              className="px-3 py-2 border border-neutral-300 rounded-xl bg-white font-semibold"
                            >
                              <option value="CUSTOMER">CUSTOMER</option>
                              <option value="MERCHANT">MERCHANT</option>
                              <option value="AFFILIATE">AFFILIATE</option>
                              <option value="EMPLOYEE">EMPLOYEE</option>
                              <option value="SUPER_ADMIN">ADMIN / SUPER_ADMIN</option>
                            </select>
                            <div className="grid grid-cols-2 gap-2">
                              <select
                                value={newUserCountry}
                                onChange={(e) => setNewUserCountry(e.target.value)}
                                className="px-2.5 py-2 border border-neutral-300 rounded-xl bg-white"
                              >
                                {allCountries.map((c) => (
                                  <option key={c.code} value={c.code}>
                                    {c.code}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="text"
                                placeholder={lang === 'ar' ? 'المدينة' : 'City'}
                                value={newUserCity}
                                onChange={(e) => setNewUserCity(e.target.value)}
                                className="px-2.5 py-2 border border-neutral-300 rounded-xl"
                              />
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-4 text-xs pt-1">
                            <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold">
                              <input
                                type="checkbox"
                                checked={newUserIsMerchant}
                                onChange={(e) => setNewUserIsMerchant(e.target.checked)}
                              />
                              <span>{lang === 'ar' ? 'صلاحية التاجر (is_merchant)' : 'Merchant Role (is_merchant)'}</span>
                            </label>
                            <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold">
                              <input
                                type="checkbox"
                                checked={newUserIsAdmin}
                                onChange={(e) => setNewUserIsAdmin(e.target.checked)}
                              />
                              <span>{lang === 'ar' ? 'صلاحية الإدارة (is_admin)' : 'Admin Role (is_admin)'}</span>
                            </label>
                          </div>
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setCreateUserOpen(false)}
                              className="px-4 py-2 rounded-xl border border-neutral-200 text-xs font-semibold cursor-pointer"
                            >
                              {t.common.cancel}
                            </button>
                            <button
                              type="submit"
                              disabled={creatingUser}
                              data-testid="admin-create-user-submit"
                              className="px-5 py-2 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                            >
                              {creatingUser ? t.common.loading : t.common.create}
                            </button>
                          </div>
                        </form>
                      )}

                      <div className="relative max-w-md">
                        <Search className="w-4 h-4 text-neutral-400 absolute top-1/2 -translate-y-1/2 start-3" />
                        <input
                          type="search"
                          value={userSearch}
                          onChange={(e) => setUserSearch(e.target.value)}
                          placeholder={t.common.searchPlaceholder}
                          className="w-full ps-9 pe-3 py-2 text-xs bg-white border border-neutral-200 rounded-xl"
                        />
                      </div>
                      <div className="bg-white rounded-2xl border border-neutral-200 overflow-x-auto">
                        <table className="w-full text-xs text-start">
                          <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                            <tr>
                              <th className="p-3 text-start">{lang === 'ar' ? 'الاسم' : 'Name'}</th>
                              <th className="p-3 text-start">Email</th>
                              <th className="p-3 text-start">{lang === 'ar' ? 'الدولة' : 'Country'}</th>
                              <th className="p-3 text-start">{lang === 'ar' ? 'الدور الرئيسي' : 'Role'}</th>
                              <th className="p-3 text-start">{lang === 'ar' ? 'الصلاحيات المتعددة' : 'Multi-Role'}</th>
                              <th className="p-3 text-start">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-neutral-100">
                            {filteredUsers.map((u) => {
                              const merchantFlag = isMerchantUser(u);
                              const adminFlag = isAdminUser(u);
                              return (
                                <tr key={u.id}>
                                  <td className="p-3 font-bold">{u.full_name}</td>
                                  <td className="p-3 font-mono-num">{u.email}</td>
                                  <td className="p-3 font-mono-num">{u.country_code}</td>
                                  <td className="p-3 font-mono-num">
                                    <span className="px-2 py-0.5 rounded bg-neutral-100 font-bold">
                                      {u.role === 'SELLER' ? 'MERCHANT' : u.role}
                                    </span>
                                  </td>
                                  <td className="p-3">
                                    <div className="flex flex-wrap items-center gap-3">
                                      <label className="inline-flex items-center gap-1 cursor-pointer">
                                        <input
                                          type="checkbox"
                                          checked={merchantFlag}
                                          onChange={async (e) => {
                                            try {
                                              await apiFetch(`/api/admin/users/${u.id}`, {
                                                method: 'PATCH',
                                                body: JSON.stringify({ is_merchant: e.target.checked }),
                                              });
                                              loadAllAdminData();
                                            } catch (err: any) {
                                              pushToast(err.message, 'error');
                                            }
                                          }}
                                        />
                                        <span>MERCHANT</span>
                                      </label>
                                      <label className="inline-flex items-center gap-1 cursor-pointer">
                                        <input
                                          type="checkbox"
                                          checked={adminFlag}
                                          disabled={u.id === user.id}
                                          onChange={async (e) => {
                                            try {
                                              await apiFetch(`/api/admin/users/${u.id}`, {
                                                method: 'PATCH',
                                                body: JSON.stringify({ is_admin: e.target.checked }),
                                              });
                                              loadAllAdminData();
                                            } catch (err: any) {
                                              pushToast(err.message, 'error');
                                            }
                                          }}
                                        />
                                        <span>ADMIN</span>
                                      </label>
                                    </div>
                                  </td>
                                  <td className="p-3">
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        try {
                                          await apiFetch(`/api/admin/users/${u.id}`, {
                                            method: 'PATCH',
                                            body: JSON.stringify({ is_suspended: !u.is_suspended }),
                                          });
                                          loadAllAdminData();
                                        } catch (err: any) {
                                          pushToast(err.message, 'error');
                                        }
                                      }}
                                      className={`px-2.5 py-1 rounded font-semibold cursor-pointer ${
                                        u.is_suspended ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'
                                      }`}
                                    >
                                      {u.is_suspended ? 'Suspended' : 'Active'}
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* 3. STORES, PRODUCTS & ORDERS (UNIFIED) */}
              {section === 'stores' && (
                <div className="space-y-4">
                  <div className="bg-white rounded-2xl border border-neutral-200 p-2 flex flex-wrap gap-1.5">
                    {[
                      { id: 'stores' as const, label: `${t.admin.stores} (${stores.length})` },
                      { id: 'official_store' as const, label: lang === 'ar' ? 'المتجر الرسمي' : 'Official Store' },
                      { id: 'products' as const, label: `${t.admin.products} (${products.length})` },
                      { id: 'best_sellers' as const, label: t.admin.bestSellers },
                      { id: 'featured' as const, label: lang === 'ar' ? 'المنتجات المختارة' : 'Featured' },
                      { id: 'orders' as const, label: `${t.admin.orders} (${orders.length})` },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        data-testid={`admin-stores-subtab-${tab.id}`}
                        onClick={() => setStoresSubTab(tab.id)}
                        className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                          storesSubTab === tab.id ? 'bg-[#111111] text-white' : 'text-neutral-700 hover:bg-neutral-100'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {storesSubTab === 'official_store' && (
                    <AdminMasterModules
                      section="official_store"
                      allCountries={allCountries}
                      allCurrencies={allCurrencies}
                      categories={categories}
                      allProducts={products}
                      onRefreshParent={loadAllAdminData}
                    />
                  )}

                  {storesSubTab === 'featured' && (
                    <AdminMasterModules
                      section="featured"
                      allCountries={allCountries}
                      allCurrencies={allCurrencies}
                      categories={categories}
                      allProducts={products}
                      onRefreshParent={loadAllAdminData}
                    />
                  )}

                  {storesSubTab === 'stores' && (
                    <>
                      <div className="relative max-w-md">
                        <Search className="w-4 h-4 text-neutral-400 absolute top-1/2 -translate-y-1/2 start-3" />
                        <input
                          type="search"
                          value={storeSearch}
                          onChange={(e) => setStoreSearch(e.target.value)}
                          placeholder={t.common.searchPlaceholder}
                          className="w-full ps-9 pe-3 py-2 text-xs bg-white border border-neutral-200 rounded-xl"
                        />
                      </div>

                      <div className="bg-white rounded-2xl border border-neutral-200 overflow-x-auto">
                        <table className="w-full text-xs text-start">
                          <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                            <tr>
                              <th className="p-3 text-start">Store</th>
                              <th className="p-3 text-start">Slug / Owner</th>
                              <th className="p-3 text-start">Location</th>
                              <th className="p-3 text-start">Verified</th>
                              <th className="p-3 text-start">Status</th>
                              <th className="p-3 text-start">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-neutral-100">
                            {filteredStores.map((s) => (
                              <tr key={s.id} className={s.is_official ? 'bg-orange-50/40' : 'hover:bg-neutral-50'}>
                                <td className="p-3">
                                  <div className="flex items-center gap-2">
                                    <p className="font-bold text-[#111111]">{s.name}</p>
                                    {s.is_official && (
                                      <span className="text-[10px] font-extrabold text-[#FF5A1F]">OFFICIAL</span>
                                    )}
                                  </div>
                                  <p className="text-[11px] text-neutral-500 font-mono-num">
                                    {s.currency_code} · {s.products_count || 0} prod · {s.stories_count || 0} stories
                                    {(s.reports_count || 0) > 0 && (
                                      <span className="text-red-600 font-bold"> · {s.reports_count} reports</span>
                                    )}
                                  </p>
                                </td>
                                <td className="p-3">
                                  <p dir="ltr" className="font-code text-[#FF5A1F] font-semibold text-start">
                                    /store/{s.slug || s.id}
                                  </p>
                                  <p className="text-[11px] text-neutral-500 font-mono-num">{s.owner?.email || '—'}</p>
                                </td>
                                <td className="p-3">{[s.city, s.country_code].filter(Boolean).join(', ')}</td>
                                <td className="p-3">
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await apiFetch(`/api/admin/stores/${s.id}`, {
                                        method: 'PATCH',
                                        body: JSON.stringify({ is_verified: !s.is_verified }),
                                      });
                                      loadAllAdminData();
                                    }}
                                    className={`px-2.5 py-1 rounded font-semibold cursor-pointer ${
                                      s.is_verified ? 'bg-emerald-100 text-emerald-800' : 'bg-neutral-100 text-neutral-600'
                                    }`}
                                  >
                                    {s.is_verified ? 'Verified' : 'Unverified'}
                                  </button>
                                </td>
                                <td className="p-3">
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await apiFetch(`/api/admin/stores/${s.id}`, {
                                        method: 'PATCH',
                                        body: JSON.stringify({ is_active: !s.is_active }),
                                      });
                                      bumpDataVersion();
                                      loadAllAdminData();
                                    }}
                                    className={`px-2.5 py-1 rounded font-semibold cursor-pointer ${
                                      s.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-700'
                                    }`}
                                  >
                                    {s.is_active ? 'Active' : 'Suspended'}
                                  </button>
                                </td>
                                <td className="p-3">
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => handleCopyAdminStoreUrl(s)}
                                      title={t.common.copyStoreLink}
                                      aria-label={`Copy URL for ${s.name}`}
                                      className="p-1.5 rounded-lg border border-neutral-200 hover:border-[#FF5A1F] cursor-pointer"
                                    >
                                      {copiedStoreId === s.id ? (
                                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                                      ) : (
                                        <Copy className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => navigate('stores', { storeId: s.slug || s.id })}
                                      title={t.common.openStore}
                                      aria-label={`Open ${s.name}`}
                                      className="p-1.5 rounded-lg border border-neutral-200 hover:border-[#FF5A1F] cursor-pointer"
                                    >
                                      <ExternalLink className="w-3.5 h-3.5 text-[#FF5A1F]" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingStore(s);
                                        setEditStoreName(s.name);
                                        setEditStoreSlug(s.slug || s.username);
                                        setEditStoreCountry(s.country_code);
                                        setEditStoreCity(s.city);
                                      }}
                                      aria-label={`Edit ${s.name}`}
                                      className="p-1.5 rounded-lg border border-neutral-200 hover:bg-neutral-100 cursor-pointer"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}

                  {storesSubTab === 'products' && (
                    <>
                      <div className="relative max-w-md">
                        <Search className="w-4 h-4 text-neutral-400 absolute top-1/2 -translate-y-1/2 start-3" />
                        <input
                          type="search"
                          value={productSearch}
                          onChange={(e) => setProductSearch(e.target.value)}
                          placeholder={t.common.searchPlaceholder}
                          className="w-full ps-9 pe-3 py-2 text-xs bg-white border border-neutral-200 rounded-xl"
                        />
                      </div>
                      <div className="bg-white rounded-2xl border border-neutral-200 overflow-x-auto">
                        <table className="w-full text-xs text-start">
                          <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                            <tr>
                              <th className="p-3 text-start">Product</th>
                              <th className="p-3 text-start">Store</th>
                              <th className="p-3 text-start">Price</th>
                              <th className="p-3 text-start">Stock</th>
                              <th className="p-3 text-start">Status</th>
                              <th className="p-3 text-start">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-neutral-100">
                            {filteredProducts.map((p) => (
                              <tr key={p.id}>
                                <td className="p-3">
                                  <div className="flex items-center gap-2.5">
                                    <div className="w-10 h-10 rounded-lg overflow-hidden bg-neutral-100 shrink-0">
                                      <ProductImage src={p.images[0]} alt={p.title_ar} className="w-full h-full object-cover" />
                                    </div>
                                    <span className="font-bold text-[#111111]">
                                      {getLocalizedText(lang, p.title_ar, p.title_fr, p.title_en)}
                                    </span>
                                  </div>
                                </td>
                                <td className="p-3">{p.store?.name || '—'}</td>
                                <td className="p-3 font-mono-num font-bold">
                                  {formatMoney(p.price_mad, p.currency_code || defaultCur, allCurrencies, lang)}
                                </td>
                                <td className="p-3 font-mono-num">{p.stock}</td>
                                <td className="p-3">
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await apiFetch(`/api/admin/products/${p.id}`, {
                                        method: 'PATCH',
                                        body: JSON.stringify({ is_active: !p.is_active }),
                                      });
                                      bumpDataVersion();
                                      loadAllAdminData();
                                    }}
                                    className={`px-2.5 py-1 rounded font-semibold cursor-pointer ${
                                      p.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-neutral-200 text-neutral-700'
                                    }`}
                                  >
                                    {p.is_active ? 'Active' : 'Hidden'}
                                  </button>
                                </td>
                                <td className="p-3">
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await apiFetch(`/api/admin/products/${p.id}`, { method: 'DELETE' });
                                      bumpDataVersion();
                                      loadAllAdminData();
                                    }}
                                    aria-label={`Delete ${p.title_ar}`}
                                    className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}

                  {storesSubTab === 'best_sellers' && (
                    <div className="space-y-4" data-testid="admin-best-sellers-panel">
                      <div className="bg-white rounded-2xl border border-neutral-200 p-4 flex flex-wrap items-end justify-between gap-3">
                        <div>
                          <h2 className="text-base font-extrabold text-[#111111]">{t.admin.bestSellers}</h2>
                          <p className="text-xs text-neutral-500 mt-0.5">
                            {lang === 'ar'
                              ? 'تحليلات المنتجات الأكثر مبيعاً بناءً على الطلبات المؤكدة والمشحونة والمُسلّمة فقط'
                              : 'Top products ranked strictly by confirmed, shipped, and delivered units'}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <select
                            value={bestSellersCountry}
                            onChange={(e) => {
                              const next = e.target.value;
                              setBestSellersCountry(next);
                              loadBestSellers({ country: next });
                            }}
                            className="px-2.5 py-1.5 border border-neutral-300 rounded-xl bg-white"
                          >
                            <option value="ALL">{t.common.allCountries}</option>
                            {allCountries.filter((c) => c.is_active).map((c) => (
                              <option key={c.code} value={c.code}>
                                {c.code} — {getLocalizedText(lang, c.name_ar, c.name_fr, c.name_en)}
                              </option>
                            ))}
                          </select>
                          <input
                            type="date"
                            value={bestSellersFrom}
                            onChange={(e) => {
                              setBestSellersFrom(e.target.value);
                              loadBestSellers({ from: e.target.value });
                            }}
                            className="px-2.5 py-1.5 border border-neutral-300 rounded-xl bg-white"
                          />
                          <input
                            type="date"
                            value={bestSellersTo}
                            onChange={(e) => {
                              setBestSellersTo(e.target.value);
                              loadBestSellers({ to: e.target.value });
                            }}
                            className="px-2.5 py-1.5 border border-neutral-300 rounded-xl bg-white"
                          />
                        </div>
                      </div>

                      {bestSellersLoading ? (
                        <div className="bg-white rounded-2xl border border-neutral-200 p-10 text-center text-xs text-neutral-500">
                          {t.common.loading}
                        </div>
                      ) : (
                        <>
                          {(bestSellersData?.storeBreakdown || []).length > 0 && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                              {(bestSellersData?.storeBreakdown || []).slice(0, 6).map((st: any) => (
                                <div key={st.store_id} className="bg-white rounded-2xl border border-neutral-200 p-4 flex items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="text-xs font-extrabold text-[#111111] truncate">{st.store_name}</p>
                                    <p className="text-[11px] font-mono-num text-neutral-500 mt-0.5 tabular-nums">
                                      {st.units_sold} {lang === 'ar' ? 'وحدة' : 'units'} · {st.orders_count} {lang === 'ar' ? 'طلب' : 'orders'}
                                    </p>
                                  </div>
                                  <span className="text-xs font-extrabold font-mono-num tabular-nums text-[#FF5A1F]">
                                    {formatMoney(st.revenue, st.currency_code || defaultCur, allCurrencies, lang)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}

                          <div className="bg-white rounded-2xl border border-neutral-200 overflow-x-auto">
                            <table className="w-full text-xs text-start" data-testid="admin-best-sellers-table">
                              <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                                <tr>
                                  <th className="p-3 text-start">#</th>
                                  <th className="p-3 text-start">{lang === 'ar' ? 'المنتج' : 'Product'}</th>
                                  <th className="p-3 text-start">{lang === 'ar' ? 'المتجر' : 'Store'}</th>
                                  <th className="p-3 text-start">{lang === 'ar' ? 'الوحدات المباعة' : 'Units Sold'}</th>
                                  <th className="p-3 text-start">{lang === 'ar' ? 'الطلبات المؤكدة' : 'Confirmed Orders'}</th>
                                  <th className="p-3 text-start">{lang === 'ar' ? 'الإيرادات' : 'Revenue'}</th>
                                  <th className="p-3 text-start">{lang === 'ar' ? 'تمييز' : 'Feature'}</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-neutral-100">
                                {(bestSellersData?.bestSellers || []).map((row: any, idx: number) => (
                                  <tr key={row.product.id}>
                                    <td className="p-3 font-mono-num tabular-nums font-bold text-[#FF5A1F]">#{idx + 1}</td>
                                    <td className="p-3">
                                      <div className="flex items-center gap-2.5">
                                        <div className="w-9 h-9 rounded-lg overflow-hidden bg-neutral-100 shrink-0">
                                          <ProductImage src={row.product.images?.[0]} alt={row.product.title_ar} className="w-full h-full object-cover" />
                                        </div>
                                        <span className="font-bold text-[#111111]">
                                          {getLocalizedText(lang, row.product.title_ar, row.product.title_fr, row.product.title_en)}
                                        </span>
                                      </div>
                                    </td>
                                    <td className="p-3">{row.store?.name || '—'}</td>
                                    <td className="p-3 font-mono-num tabular-nums font-extrabold text-[#111111]">{row.units_sold}</td>
                                    <td className="p-3 font-mono-num tabular-nums">{row.confirmed_orders_count}</td>
                                    <td className="p-3 font-mono-num tabular-nums font-bold">
                                      {formatMoney(row.revenue, row.currency_code || defaultCur, allCurrencies, lang)}
                                    </td>
                                    <td className="p-3">
                                      {row.is_featured ? (
                                        <span className="text-[11px] font-bold text-emerald-700">
                                          {lang === 'ar' ? 'مختار' : 'Featured'}
                                        </span>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={async () => {
                                            try {
                                              await apiFetch('/api/admin/featured-products', {
                                                method: 'POST',
                                                body: JSON.stringify({
                                                  product_id: row.product.id,
                                                  promo_title_ar: row.product.title_ar,
                                                  promo_title_en: row.product.title_en || row.product.title_ar,
                                                  priority: idx + 1,
                                                  target_countries: ['ALL'],
                                                  is_active: true,
                                                }),
                                              });
                                              pushToast(lang === 'ar' ? 'تمت إضافة المنتج للمختارات' : 'Product featured', 'success');
                                              bumpDataVersion();
                                              await loadBestSellers();
                                            } catch (err: any) {
                                              pushToast(err.message, 'error');
                                            }
                                          }}
                                          className="px-2.5 py-1 rounded-lg bg-[#111111] hover:bg-[#FF5A1F] text-white font-bold whitespace-nowrap cursor-pointer"
                                        >
                                          {lang === 'ar' ? 'تمييز' : 'Feature'}
                                        </button>
                                      )}
                                    </td>
                                  </tr>
                                ))}
                                {(bestSellersData?.bestSellers || []).length === 0 && (
                                  <tr>
                                    <td colSpan={7} className="p-8 text-center text-neutral-500">
                                      {t.common.noResults}
                                    </td>
                                  </tr>
                                )}
                              </tbody>
                            </table>
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  {storesSubTab === 'orders' && (
                    <div className="bg-white rounded-2xl border border-neutral-200 overflow-x-auto">
                      <table className="w-full text-xs text-start">
                        <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                          <tr>
                            <th className="p-3 text-start">ID</th>
                            <th className="p-3 text-start">Customer</th>
                            <th className="p-3 text-start">Store</th>
                            <th className="p-3 text-start">Total</th>
                            <th className="p-3 text-start">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100">
                          {orders.map((o) => (
                            <tr key={o.id}>
                              <td className="p-3 font-mono-num">{o.id.slice(0, 8)}</td>
                              <td className="p-3">
                                <p className="font-bold">{o.customer_name}</p>
                                <p className="text-[11px] text-neutral-500">
                                  {[o.shipping_city, o.shipping_country].filter(Boolean).join(', ')}
                                </p>
                              </td>
                              <td className="p-3">
                                {o.store?.name ||
                                  o.archived_store_label ||
                                  (lang === 'ar' ? 'متجر غير متاح' : 'Unavailable Store')}
                              </td>
                              <td className="p-3 font-mono-num font-bold">
                                {formatMoney(o.total_mad, o.currency_code || defaultCur, allCurrencies, lang)}
                              </td>
                              <td className="p-3">
                                <select
                                  value={o.status}
                                  onChange={async (e) => {
                                    try {
                                      await apiFetch(`/api/admin/orders/${o.id}`, {
                                        method: 'PATCH',
                                        body: JSON.stringify({ status: e.target.value }),
                                      });
                                      loadAllAdminData();
                                    } catch (err: any) {
                                      pushToast(err.message, 'error');
                                    }
                                  }}
                                  className="px-2 py-1 border border-neutral-300 rounded-lg bg-white text-xs"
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
                          {orders.length === 0 && (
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
                </div>
              )}

              {/* 4. REAL ESTATE (IMMOBILIER) & AUTO LISTINGS MODERATION */}
              {section === 'listings' && (
                <div className="space-y-4" data-testid="admin-listings-section">
                  <div className="bg-white rounded-2xl border border-neutral-200 p-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-extrabold text-[#111111] flex items-center gap-2">
                        <Building2 className="w-4 h-4 text-[#FF5A1F]" />
                        <span>{t.admin.listings}</span>
                      </h2>
                      <p className="text-xs text-neutral-500 mt-0.5">
                        {lang === 'ar'
                          ? 'مراجعة وتفعيل وتمييز وحذف إعلانات العقارات (Immobilier) والسيارات (Auto).'
                          : 'Moderate, feature, activate, or remove BAZAROOO Immobilier and Auto classifieds.'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          { id: 'all', label: `${lang === 'ar' ? 'الكل' : 'All'} (${totalClassifiedListingsCount})` },
                          { id: 'immobilier', label: `Immobilier (${adminListings.immobilier.length})` },
                          { id: 'auto', label: `Auto (${adminListings.auto.length})` },
                        ] as const
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setListingsFilter(f.id)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                            listingsFilter === f.id
                              ? 'bg-[#111111] text-white border-[#111111]'
                              : 'bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-50'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="bg-white rounded-2xl border border-neutral-200 overflow-x-auto">
                    <table className="w-full text-xs text-start" data-testid="admin-listings-table">
                      <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                        <tr>
                          <th className="p-3 text-start">{lang === 'ar' ? 'القسم' : 'Section'}</th>
                          <th className="p-3 text-start">{lang === 'ar' ? 'الإعلان' : 'Listing'}</th>
                          <th className="p-3 text-start">{lang === 'ar' ? 'الموقع' : 'Location'}</th>
                          <th className="p-3 text-start">{lang === 'ar' ? 'السعر' : 'Price'}</th>
                          <th className="p-3 text-start">{lang === 'ar' ? 'مميز' : 'Featured'}</th>
                          <th className="p-3 text-start">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                          <th className="p-3 text-start">{lang === 'ar' ? 'إجراء' : 'Action'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100">
                        {[
                          ...(listingsFilter === 'all' || listingsFilter === 'immobilier'
                            ? adminListings.immobilier.map((item) => ({ kind: 'immobilier' as const, item }))
                            : []),
                          ...(listingsFilter === 'all' || listingsFilter === 'auto'
                            ? adminListings.auto.map((item) => ({ kind: 'auto' as const, item }))
                            : []),
                        ].map(({ kind, item }) => (
                          <tr key={`${kind}-${item.id}`} data-testid={`admin-listing-row-${item.id}`}>
                            <td className="p-3">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                  kind === 'immobilier'
                                    ? 'bg-orange-50 text-[#FF5A1F]'
                                    : 'bg-sky-50 text-sky-700'
                                }`}
                              >
                                {kind === 'immobilier' ? <Building2 className="w-3 h-3" /> : <Car className="w-3 h-3" />}
                                <span>{kind === 'immobilier' ? 'Immobilier' : 'Auto'}</span>
                              </span>
                            </td>
                            <td className="p-3">
                              <p className="font-bold text-[#111111]">
                                {getLocalizedText(lang, item.title_ar, item.title_fr, item.title_en)}
                              </p>
                              <p className="text-[11px] text-neutral-500">
                                {item.owner?.full_name || item.owner?.email || item.contact_phone}
                              </p>
                            </td>
                            <td className="p-3">
                              {getCountryFlagEmoji(item.country_code)} {item.city}, {item.country_code}
                            </td>
                            <td className="p-3 font-mono-num font-bold">
                              {formatMoney(item.price, item.currency_code || defaultCur, allCurrencies, lang)}
                            </td>
                            <td className="p-3">
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await apiFetch(`/api/admin/listings/${kind}/${item.id}`, {
                                      method: 'PATCH',
                                      body: JSON.stringify({ is_featured: !item.is_featured }),
                                    });
                                    await loadAllAdminData();
                                  } catch (err: any) {
                                    pushToast(err.message, 'error');
                                  }
                                }}
                                className={`px-2 py-1 rounded text-[11px] font-bold cursor-pointer ${
                                  item.is_featured ? 'bg-amber-100 text-amber-800' : 'bg-neutral-100 text-neutral-600'
                                }`}
                              >
                                {item.is_featured ? '★ Featured' : 'Standard'}
                              </button>
                            </td>
                            <td className="p-3">
                              <select
                                value={item.status}
                                onChange={async (e) => {
                                  try {
                                    await apiFetch(`/api/admin/listings/${kind}/${item.id}`, {
                                      method: 'PATCH',
                                      body: JSON.stringify({ status: e.target.value }),
                                    });
                                    await loadAllAdminData();
                                    pushToast(lang === 'ar' ? 'تم تحديث حالة الإعلان' : 'Listing updated', 'success');
                                  } catch (err: any) {
                                    pushToast(err.message, 'error');
                                  }
                                }}
                                className="px-2 py-1 border border-neutral-300 rounded-lg bg-white text-xs"
                              >
                                <option value="active">active</option>
                                <option value="pending">pending</option>
                                <option value="hidden">hidden</option>
                                <option value="sold">sold</option>
                                {kind === 'immobilier' && <option value="rented">rented</option>}
                              </select>
                            </td>
                            <td className="p-3">
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await apiFetch(`/api/admin/listings/${kind}/${item.id}`, { method: 'DELETE' });
                                    await loadAllAdminData();
                                    pushToast(lang === 'ar' ? 'تم حذف الإعلان' : 'Listing deleted', 'success');
                                  } catch (err: any) {
                                    pushToast(err.message, 'error');
                                  }
                                }}
                                aria-label={`Delete listing ${item.id}`}
                                className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </td>
                          </tr>
                        ))}
                        {totalClassifiedListingsCount === 0 && (
                          <tr>
                            <td colSpan={7} className="p-8 text-center text-neutral-500">
                              {t.common.noResults}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* 5. SUBSCRIPTIONS, PLANS, BANK TRANSFERS, PAYMENTS & BANKS (UNIFIED) */}
              {section === 'subscriptions' && (
                <div className="space-y-6">
                  <div className="flex flex-wrap items-center gap-2 border-b border-neutral-200 pb-3">
                    {[
                      { id: 'subscriptions' as const, label: `${lang === 'ar' ? 'الاشتراكات' : 'Subscriptions'} (${subscriptions.length})` },
                      { id: 'plans' as const, label: t.admin.plans },
                      {
                        id: 'transfers' as const,
                        label: `${t.admin.bankTransfers}${pendingTransfersCount > 0 ? ` (${pendingTransfersCount})` : ''}`,
                      },
                      { id: 'payments' as const, label: lang === 'ar' ? 'سجل المدفوعات' : 'Payments History' },
                      { id: 'banks' as const, label: t.admin.banks },
                    ].map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        data-testid={`admin-subscriptions-subtab-${st.id}`}
                        onClick={() => {
                          setSelectedTransfer(null);
                          setSubscriptionsSubTab(st.id);
                        }}
                        className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                          subscriptionsSubTab === st.id
                            ? 'bg-[#111111] text-white'
                            : 'bg-white border border-neutral-200 text-neutral-700 hover:bg-neutral-100'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>

                  {subscriptionsSubTab === 'subscriptions' && (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(['all', 'Active', 'Expired', 'Pending', 'Rejected', 'Cancelled'] as const).map((st) => {
                          const count =
                            st === 'all' ? subscriptions.length : subscriptions.filter((s) => s.status === st).length;
                          return (
                            <button
                              key={st}
                              type="button"
                              data-testid={`admin-sub-filter-${st}`}
                              onClick={() => setSubStatusFilter(st)}
                              className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                                subStatusFilter === st
                                  ? 'bg-[#111111] text-white border-[#111111]'
                                  : 'bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-50'
                              }`}
                            >
                              {st === 'all' ? (lang === 'ar' ? 'الكل' : 'All') : st} ({count})
                            </button>
                          );
                        })}
                      </div>

                      <div className="bg-white rounded-2xl border border-neutral-200 overflow-x-auto">
                        <table className="w-full text-xs text-start" data-testid="admin-subscriptions-table">
                          <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                            <tr>
                              <th className="p-3 text-start">{lang === 'ar' ? 'التاجر / المتجر' : 'Merchant / Store'}</th>
                              <th className="p-3 text-start">{lang === 'ar' ? 'الباقة' : 'Plan'}</th>
                              <th className="p-3 text-start">{lang === 'ar' ? 'الدفع' : 'Method'}</th>
                              <th className="p-3 text-start">{lang === 'ar' ? 'الانتهاء' : 'Expires'}</th>
                              <th className="p-3 text-start">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                              <th className="p-3 text-start">{lang === 'ar' ? 'سجل التجديد' : 'Renewals'}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-neutral-100">
                            {subscriptions
                              .filter((sub) => (subStatusFilter === 'all' ? true : sub.status === subStatusFilter))
                              .map((sub) => {
                                const history = sub.renewal_history || [];
                                const isExpanded = Boolean(expandedSubHistory[sub.id]);
                                return (
                                  <React.Fragment key={sub.id}>
                                    <tr data-testid={`admin-sub-row-${sub.id}`}>
                                      <td className="p-3">
                                        <p className="font-bold">{sub.store?.name || sub.seller?.full_name || '—'}</p>
                                        <p className="text-[11px] text-neutral-500 font-mono-num">
                                          {sub.seller?.email || sub.seller_id}
                                        </p>
                                      </td>
                                      <td className="p-3 font-semibold">{sub.plan?.name_en || sub.plan_id}</td>
                                      <td className="p-3 font-mono-num">{sub.payment_method}</td>
                                      <td className="p-3 font-mono-num">
                                        {sub.expires_at ? sub.expires_at.slice(0, 10) : '—'}
                                      </td>
                                      <td className="p-3">
                                        <select
                                          value={sub.status}
                                          onChange={async (e) => {
                                            await apiFetch(`/api/admin/subscriptions/${sub.id}`, {
                                              method: 'PATCH',
                                              body: JSON.stringify({ status: e.target.value }),
                                            });
                                            loadAllAdminData();
                                          }}
                                          className="px-2 py-1 border border-neutral-300 rounded-lg bg-white text-xs font-mono-num"
                                        >
                                          <option value="Pending">Pending</option>
                                          <option value="Active">Active</option>
                                          <option value="Rejected">Rejected</option>
                                          <option value="Expired">Expired</option>
                                          <option value="Cancelled">Cancelled</option>
                                        </select>
                                      </td>
                                      <td className="p-3">
                                        <button
                                          type="button"
                                          data-testid={`admin-sub-history-btn-${sub.id}`}
                                          onClick={() =>
                                            setExpandedSubHistory((prev) => ({
                                              ...prev,
                                              [sub.id]: !prev[sub.id],
                                            }))
                                          }
                                          className="px-2.5 py-1 rounded-lg border border-neutral-200 hover:bg-neutral-50 font-mono-num text-[11px] font-semibold cursor-pointer"
                                        >
                                          {lang === 'ar'
                                            ? `السجل (${history.length})`
                                            : `History (${history.length})`}
                                        </button>
                                      </td>
                                    </tr>
                                    {isExpanded && (
                                      <tr className="bg-neutral-50/80">
                                        <td colSpan={6} className="p-3">
                                          {history.length > 0 ? (
                                            <div className="space-y-1.5">
                                              <p className="text-[11px] font-bold text-[#111111]">
                                                {lang === 'ar' ? 'سجل التفعيلات والتجديدات' : 'Activation & Renewal Log'}
                                              </p>
                                              <div className="overflow-x-auto bg-white rounded-xl border border-neutral-200">
                                                <table className="w-full text-[11px] text-start">
                                                  <thead className="bg-neutral-50 text-neutral-500 border-b border-neutral-200">
                                                    <tr>
                                                      <th className="p-2 text-start">{lang === 'ar' ? 'التاريخ' : 'Date'}</th>
                                                      <th className="p-2 text-start">{lang === 'ar' ? 'الانتقال' : 'Transition'}</th>
                                                      <th className="p-2 text-start">{lang === 'ar' ? 'الانتهاء الجديد' : 'New Expiry'}</th>
                                                      <th className="p-2 text-start">{lang === 'ar' ? 'المبلغ' : 'Amount'}</th>
                                                      <th className="p-2 text-start">{lang === 'ar' ? 'المرجع' : 'Transaction'}</th>
                                                    </tr>
                                                  </thead>
                                                  <tbody className="divide-y divide-neutral-100">
                                                    {history.map((h, idx) => (
                                                      <tr key={`${h.payment_id}-${idx}`}>
                                                        <td className="p-2 font-mono-num">{h.renewed_at.slice(0, 16).replace('T', ' ')}</td>
                                                        <td className="p-2 font-mono-num">
                                                          {h.previous_status} → <strong className="text-emerald-700">Active</strong>
                                                        </td>
                                                        <td className="p-2 font-mono-num">{(h.new_expires_at || '').slice(0, 10) || '—'}</td>
                                                        <td className="p-2 font-mono-num font-bold">
                                                          {formatMoney(h.amount, h.currency, allCurrencies, lang)}
                                                        </td>
                                                        <td className="p-2 font-mono-num">{h.transaction_id || h.payment_id.slice(0, 8)}</td>
                                                      </tr>
                                                    ))}
                                                  </tbody>
                                                </table>
                                              </div>
                                            </div>
                                          ) : (
                                            <p className="text-[11px] text-neutral-500">
                                              {lang === 'ar' ? 'لا يوجد سجل تجديدات مسجل بعد.' : 'No renewal history recorded yet.'}
                                            </p>
                                          )}
                                        </td>
                                      </tr>
                                    )}
                                  </React.Fragment>
                                );
                              })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {subscriptionsSubTab === 'plans' && (
                    <div className="space-y-4">
                      <h3 className="text-base font-extrabold text-[#111111]">{t.admin.plans}</h3>
                      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                        {(bootstrap?.plans || []).map((plan) => {
                          const isEditing = editingPlanId === plan.id;
                          const planCur = plan.currency_code || defaultCur;
                          return (
                            <div key={plan.id} className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-4">
                              <div className="flex items-center justify-between">
                                <h4 className="text-base font-extrabold">
                                  {getLocalizedText(lang, plan.name_ar, plan.name_fr, plan.name_en)}
                                </h4>
                                <span className="font-mono-num text-xs font-bold text-[#FF5A1F]">{plan.code}</span>
                              </div>

                              {isEditing ? (
                                <div className="space-y-3 text-xs">
                                  <div className="grid grid-cols-2 gap-2">
                                    <div>
                                      <label className="block text-neutral-500 mb-1">
                                        {lang === 'ar' ? 'السعر الشهري' : 'Monthly Price'}
                                      </label>
                                      <input
                                        type="number"
                                        step="0.01"
                                        value={planPriceEdit}
                                        onChange={(e) => setPlanPriceEdit(e.target.value)}
                                        className="w-full px-3 py-2 border border-neutral-300 rounded-xl font-mono-num"
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-neutral-500 mb-1">
                                        {lang === 'ar' ? 'السعر السنوي' : 'Annual Price'}
                                      </label>
                                      <input
                                        type="number"
                                        step="0.01"
                                        value={planAnnualPriceEdit}
                                        onChange={(e) => setPlanAnnualPriceEdit(e.target.value)}
                                        className="w-full px-3 py-2 border border-neutral-300 rounded-xl font-mono-num"
                                      />
                                    </div>
                                  </div>
                                  <div className="grid grid-cols-3 gap-2">
                                    <div>
                                      <label className="block text-neutral-500 mb-1">Currency</label>
                                      <select
                                        value={planCurrencyEdit}
                                        onChange={(e) => setPlanCurrencyEdit(e.target.value)}
                                        className="w-full px-2 py-2 border border-neutral-300 rounded-xl bg-white font-mono-num"
                                      >
                                        {allCurrencies.map((c) => (
                                          <option key={c.code} value={c.code}>
                                            {c.code}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                    <div>
                                      <label className="block text-neutral-500 mb-1">
                                        {lang === 'ar' ? 'المدة (يوم)' : 'Duration (d)'}
                                      </label>
                                      <input
                                        type="number"
                                        value={planDaysEdit}
                                        onChange={(e) => setPlanDaysEdit(e.target.value)}
                                        className="w-full px-2.5 py-2 border border-neutral-300 rounded-xl font-mono-num"
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-neutral-500 mb-1">
                                        {lang === 'ar' ? 'التجربة (يوم)' : 'Trial (d)'}
                                      </label>
                                      <input
                                        type="number"
                                        min={0}
                                        max={90}
                                        value={planTrialDaysEdit}
                                        onChange={(e) => setPlanTrialDaysEdit(e.target.value)}
                                        className="w-full px-2.5 py-2 border border-neutral-300 rounded-xl font-mono-num"
                                      />
                                    </div>
                                  </div>
                                  <div>
                                    <label className="block text-neutral-500 mb-1">Max Products</label>
                                    <input
                                      type="number"
                                      value={planMaxProdEdit}
                                      onChange={(e) => setPlanMaxProdEdit(e.target.value)}
                                      className="w-full px-3 py-2 border border-neutral-300 rounded-xl font-mono-num"
                                    />
                                  </div>

                                  {/* Per-Country Pricing Editor */}
                                  <div className="pt-2 border-t border-neutral-100 space-y-2">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="font-bold text-[#111111]">
                                        {lang === 'ar' ? 'التسعير حسب الدولة' : 'Per-Country Pricing'}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const unused =
                                            allCountries.find(
                                              (c) => !planCountryPricingEdit.some((cp) => cp.country_code === c.code)
                                            ) || allCountries[0];
                                          if (!unused) return;
                                          setPlanCountryPricingEdit((prev) => [
                                            ...prev,
                                            {
                                              country_code: unused.code,
                                              currency_code: unused.default_currency || planCurrencyEdit,
                                              monthly_price: Number(planPriceEdit) || 0,
                                              annual_price: Number(planAnnualPriceEdit) || 0,
                                              trial_days: Number(planTrialDaysEdit) || 0,
                                              is_active: true,
                                            },
                                          ]);
                                        }}
                                        className="px-2 py-1 rounded-lg bg-orange-50 text-[#FF5A1F] text-[11px] font-bold cursor-pointer"
                                      >
                                        + {lang === 'ar' ? 'إضافة دولة' : 'Add Country'}
                                      </button>
                                    </div>
                                    <div className="space-y-2 max-h-56 overflow-y-auto">
                                      {planCountryPricingEdit.map((cp, idx) => (
                                        <div key={`${cp.country_code}-${idx}`} className="p-2 rounded-xl bg-neutral-50 border border-neutral-200 space-y-1.5">
                                          <div className="grid grid-cols-3 gap-1.5">
                                            <select
                                              value={cp.country_code}
                                              onChange={(e) => {
                                                const nextCode = e.target.value;
                                                const found = allCountries.find((c) => c.code === nextCode);
                                                setPlanCountryPricingEdit((prev) =>
                                                  prev.map((x, i) =>
                                                    i === idx
                                                      ? {
                                                          ...x,
                                                          country_code: nextCode,
                                                          currency_code: found?.default_currency || x.currency_code,
                                                        }
                                                      : x
                                                  )
                                                );
                                              }}
                                              className="px-2 py-1 border border-neutral-300 rounded-lg bg-white text-[11px]"
                                            >
                                              {allCountries.map((c) => (
                                                <option key={c.code} value={c.code}>
                                                  {c.code}
                                                </option>
                                              ))}
                                            </select>
                                            <select
                                              value={cp.currency_code}
                                              onChange={(e) =>
                                                setPlanCountryPricingEdit((prev) =>
                                                  prev.map((x, i) => (i === idx ? { ...x, currency_code: e.target.value } : x))
                                                )
                                              }
                                              className="px-2 py-1 border border-neutral-300 rounded-lg bg-white text-[11px] font-mono-num"
                                            >
                                              {allCurrencies.map((c) => (
                                                <option key={c.code} value={c.code}>
                                                  {c.code}
                                                </option>
                                              ))}
                                            </select>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setPlanCountryPricingEdit((prev) => prev.filter((_, i) => i !== idx))
                                              }
                                              className="text-red-600 text-[11px] font-semibold cursor-pointer text-end"
                                            >
                                              {t.common.delete}
                                            </button>
                                          </div>
                                          <div className="grid grid-cols-3 gap-1.5">
                                            <input
                                              type="number"
                                              step="0.01"
                                              placeholder="Monthly"
                                              value={cp.monthly_price}
                                              onChange={(e) =>
                                                setPlanCountryPricingEdit((prev) =>
                                                  prev.map((x, i) =>
                                                    i === idx ? { ...x, monthly_price: Number(e.target.value) } : x
                                                  )
                                                )
                                              }
                                              className="px-2 py-1 border border-neutral-300 rounded-lg bg-white font-mono-num text-[11px]"
                                            />
                                            <input
                                              type="number"
                                              step="0.01"
                                              placeholder="Annual"
                                              value={cp.annual_price}
                                              onChange={(e) =>
                                                setPlanCountryPricingEdit((prev) =>
                                                  prev.map((x, i) =>
                                                    i === idx ? { ...x, annual_price: Number(e.target.value) } : x
                                                  )
                                                )
                                              }
                                              className="px-2 py-1 border border-neutral-300 rounded-lg bg-white font-mono-num text-[11px]"
                                            />
                                            <input
                                              type="number"
                                              min={0}
                                              placeholder="Trial d"
                                              value={cp.trial_days ?? 0}
                                              onChange={(e) =>
                                                setPlanCountryPricingEdit((prev) =>
                                                  prev.map((x, i) =>
                                                    i === idx ? { ...x, trial_days: Number(e.target.value) } : x
                                                  )
                                                )
                                              }
                                              className="px-2 py-1 border border-neutral-300 rounded-lg bg-white font-mono-num text-[11px]"
                                            />
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </div>

                                  <div className="flex gap-2">
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        await apiFetch(`/api/admin/plans/${plan.id}`, {
                                          method: 'PUT',
                                          body: JSON.stringify({
                                            price_mad: Number(planPriceEdit),
                                            annual_price_mad: Number(planAnnualPriceEdit),
                                            currency_code: planCurrencyEdit,
                                            duration_days: Number(planDaysEdit),
                                            trial_days: Number(planTrialDaysEdit) || 0,
                                            max_products: Number(planMaxProdEdit),
                                            country_pricing: planCountryPricingEdit,
                                          }),
                                        });
                                        setEditingPlanId(null);
                                        await refreshBootstrap();
                                        pushToast(lang === 'ar' ? 'تم تحديث الباقة' : 'Plan updated', 'success');
                                      }}
                                      className="flex-1 py-2 rounded-xl bg-[#FF5A1F] text-white text-xs font-bold cursor-pointer"
                                    >
                                      {t.common.save}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingPlanId(null)}
                                      className="px-3 py-2 rounded-xl border border-neutral-200 text-xs font-semibold cursor-pointer"
                                    >
                                      {t.common.cancel}
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <>
                                  <div>
                                    <p className="text-xl font-extrabold font-mono-num">
                                      {formatMoney(plan.price_mad, planCur, allCurrencies, lang)} / {plan.duration_days}d
                                    </p>
                                    <p className="text-xs text-neutral-500 font-mono-num mt-0.5">
                                      {lang === 'ar' ? 'سنوي:' : 'Annual:'}{' '}
                                      {formatMoney(plan.annual_price_mad ?? plan.price_mad * 10, planCur, allCurrencies, lang)} / 365d
                                    </p>
                                    {(plan.trial_days ?? 0) > 0 && (
                                      <span className="inline-block mt-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                                        {plan.trial_days}d {lang === 'ar' ? 'تجربة مجانية' : 'free trial'}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs text-neutral-500 font-mono-num">
                                    Max products: {plan.max_products} · Video: {plan.allow_video ? 'Yes' : 'No'} · Countries: {(plan.country_pricing || []).length}
                                  </p>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingPlanId(plan.id);
                                      setPlanPriceEdit(String(plan.price_mad));
                                      setPlanAnnualPriceEdit(String(plan.annual_price_mad ?? plan.price_mad * 10));
                                      setPlanCurrencyEdit(planCur);
                                      setPlanDaysEdit(String(plan.duration_days));
                                      setPlanTrialDaysEdit(String(plan.trial_days ?? 14));
                                      setPlanMaxProdEdit(String(plan.max_products));
                                      setPlanCountryPricingEdit(
                                        Array.isArray(plan.country_pricing) ? [...plan.country_pricing] : []
                                      );
                                    }}
                                    className="w-full py-2 rounded-xl border border-neutral-200 text-xs font-semibold hover:bg-neutral-100 cursor-pointer"
                                  >
                                    {t.common.edit}
                                  </button>
                                </>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {subscriptionsSubTab === 'payments' && (
                    <div className="space-y-4">
                      {refundingPaymentId && (
                        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs font-bold text-amber-900">
                              {lang === 'ar'
                                ? 'استرجاع مبلغ أو تسجيل نزاع مالي (سيتم عكس أي عمولة تابعة تلقائياً)'
                                : 'Refund / Chargeback Payment (automatically reverses linked affiliate commission)'}
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                setRefundingPaymentId(null);
                                setRefundReason('');
                              }}
                              className="text-xs font-semibold text-neutral-600 hover:text-black cursor-pointer"
                            >
                              {t.common.cancel}
                            </button>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              value={refundTargetStatus}
                              onChange={(e) => setRefundTargetStatus(e.target.value as 'refunded' | 'disputed')}
                              className="px-3 py-2 text-xs border border-amber-300 rounded-xl bg-white font-semibold"
                            >
                              <option value="refunded">{lang === 'ar' ? 'استرجاع (Refunded)' : 'Refunded'}</option>
                              <option value="disputed">{lang === 'ar' ? 'نزاع بنكي (Disputed)' : 'Disputed / Chargeback'}</option>
                            </select>
                            <input
                              type="text"
                              value={refundReason}
                              onChange={(e) => setRefundReason(e.target.value)}
                              placeholder={lang === 'ar' ? 'سبب الاسترجاع أو النزاع...' : 'Refund or chargeback reason...'}
                              className="flex-1 min-w-[200px] px-3 py-2 text-xs border border-amber-300 rounded-xl bg-white"
                            />
                            <button
                              type="button"
                              data-testid="confirm-payment-refund-btn"
                              onClick={async () => {
                                try {
                                  await apiFetch(`/api/admin/payments/${refundingPaymentId}/refund`, {
                                    method: 'POST',
                                    body: JSON.stringify({
                                      status: refundTargetStatus,
                                      reason: refundReason.trim() || undefined,
                                    }),
                                  });
                                  setRefundingPaymentId(null);
                                  setRefundReason('');
                                  await loadAllAdminData();
                                  pushToast(
                                    lang === 'ar'
                                      ? 'تم تنفيذ الاسترجاع وعكس العمولة المرتبطة'
                                      : 'Payment refunded and commission reversed',
                                    'success'
                                  );
                                } catch (err: any) {
                                  pushToast(err.message, 'error');
                                }
                              }}
                              className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
                            >
                              {lang === 'ar' ? 'تأكيد الاسترجاع' : 'Confirm Refund'}
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="bg-white rounded-2xl border border-neutral-200 overflow-x-auto">
                        <table className="w-full text-xs text-start">
                          <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                            <tr>
                              <th className="p-3 text-start">Transaction</th>
                              <th className="p-3 text-start">Seller</th>
                              <th className="p-3 text-start">Provider</th>
                              <th className="p-3 text-start">Amount</th>
                              <th className="p-3 text-start">Status</th>
                              <th className="p-3 text-start">{lang === 'ar' ? 'إجراء' : 'Action'}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-neutral-100">
                            {payments.map((p) => (
                              <tr key={p.id}>
                                <td className="p-3 font-mono-num">{p.transaction_id || p.id.slice(0, 8)}</td>
                                <td className="p-3">{p.seller?.email || p.seller_id}</td>
                                <td className="p-3 font-mono-num">{p.provider}</td>
                                <td className="p-3 font-mono-num font-bold">
                                  {formatMoney(p.amount, p.currency || defaultCur, allCurrencies, lang)}
                                </td>
                                <td className="p-3 font-mono-num">
                                  <span
                                    className={`px-2 py-0.5 rounded-md font-semibold ${
                                      p.status === 'completed'
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : p.status === 'refunded' || p.status === 'disputed'
                                          ? 'bg-red-100 text-red-700'
                                          : 'bg-neutral-100 text-neutral-700'
                                    }`}
                                  >
                                    {p.status}
                                  </span>
                                </td>
                                <td className="p-3">
                                  {p.status === 'completed' ? (
                                    <button
                                      type="button"
                                      data-testid={`refund-payment-${p.id}`}
                                      onClick={() => {
                                        setRefundingPaymentId(p.id);
                                        setRefundTargetStatus('refunded');
                                        setRefundReason('');
                                      }}
                                      className="px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 font-semibold cursor-pointer"
                                    >
                                      {lang === 'ar' ? 'استرجاع / عكس' : 'Refund / Reverse'}
                                    </button>
                                  ) : (
                                    <span className="text-neutral-400">—</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {subscriptionsSubTab === 'transfers' && !selectedTransfer && (
                <div className="space-y-4">
                  <h2 className="text-lg font-bold text-[#111111]">
                    {lang === 'ar' ? 'الاشتراكات ← التحويلات البنكية' : 'Subscriptions → Bank Transfers'}
                  </h2>

                  <div className="bg-white rounded-2xl border border-neutral-200 overflow-x-auto">
                    <table className="w-full text-xs text-start">
                      <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                        <tr>
                          <th className="p-3 text-start">{lang === 'ar' ? 'البائع / المتجر' : 'Seller / Store'}</th>
                          <th className="p-3 text-start">{lang === 'ar' ? 'الباقة' : 'Plan'}</th>
                          <th className="p-3 text-start">{lang === 'ar' ? 'المبلغ' : 'Amount'}</th>
                          <th className="p-3 text-start">{lang === 'ar' ? 'المرجع' : 'Reference'}</th>
                          <th className="p-3 text-start">{lang === 'ar' ? 'الوصل' : 'Proof'}</th>
                          <th className="p-3 text-start">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                          <th className="p-3 text-start">{lang === 'ar' ? 'إجراء' : 'Action'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100">
                        {transfers.map((tr) => (
                          <tr key={tr.id} className="hover:bg-neutral-50">
                            <td className="p-3">
                              <p className="font-bold text-[#111111]">{tr.store?.name || tr.seller?.full_name || '—'}</p>
                              <p className="text-[11px] text-neutral-500 font-mono-num">{tr.seller?.email || '—'}</p>
                            </td>
                            <td className="p-3 font-semibold">{tr.plan?.name_en || tr.plan_id}</td>
                            <td className="p-3 font-mono-num font-bold">
                              {formatMoney(
                                tr.transfer_amount,
                                tr.currency_code || tr.plan?.currency_code || defaultCur,
                                allCurrencies,
                                lang
                              )}
                            </td>
                            <td className="p-3 font-mono-num">{tr.transfer_reference}</td>
                            <td className="p-3">
                              {tr.proof_mime.startsWith('image/') ? (
                                <img
                                  src={`/api/files/payment-proofs/${encodeURIComponent(tr.proof_path)}`}
                                  alt={tr.proof_filename}
                                  className="w-10 h-10 object-cover rounded border border-neutral-200"
                                />
                              ) : (
                                <span className="font-mono-num text-[11px] text-[#FF5A1F]">PDF</span>
                              )}
                            </td>
                            <td className="p-3">
                              <span
                                className={`px-2 py-0.5 rounded font-mono-num font-bold ${
                                  tr.status === 'Approved'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : tr.status === 'Rejected'
                                      ? 'bg-red-100 text-red-800'
                                      : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {tr.status}
                              </span>
                            </td>
                            <td className="p-3">
                              <button
                                type="button"
                                onClick={() => openTransferDetails(tr)}
                                className="px-3 py-1.5 rounded-lg bg-[#111111] hover:bg-[#FF5A1F] text-white font-semibold flex items-center gap-1 cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>{lang === 'ar' ? 'تحقق' : 'Inspect'}</span>
                              </button>
                            </td>
                          </tr>
                        ))}
                        {transfers.length === 0 && (
                          <tr>
                            <td colSpan={7} className="p-8 text-center text-neutral-500">
                              {t.common.noResults}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

                  {subscriptionsSubTab === 'transfers' && selectedTransfer && (
                <div className="space-y-6">
                  <button
                    type="button"
                    onClick={() => setSelectedTransfer(null)}
                    className="inline-flex items-center gap-2 text-sm font-semibold text-neutral-600 hover:text-[#111111] cursor-pointer"
                  >
                    <BackIcon className="w-4 h-4" />
                    <span>{t.admin.bankTransfers}</span>
                  </button>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-5 space-y-4">
                      <div className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-2.5">
                        <h3 className="text-sm font-extrabold text-[#111111]">
                          A. {lang === 'ar' ? 'بيانات البائع' : 'Seller Details'}
                        </h3>
                        <dl className="text-xs space-y-1.5 text-neutral-600">
                          <div className="flex justify-between gap-3">
                            <dt>{lang === 'ar' ? 'الاسم:' : 'Name:'}</dt>
                            <dd className="font-bold text-[#111111]">{selectedTransfer.seller?.full_name || '—'}</dd>
                          </div>
                          <div className="flex justify-between gap-3">
                            <dt>{lang === 'ar' ? 'المتجر:' : 'Store:'}</dt>
                            <dd className="font-bold text-[#111111]">{selectedTransfer.store?.name || '—'}</dd>
                          </div>
                          <div className="flex justify-between gap-3">
                            <dt>Email:</dt>
                            <dd dir="ltr" className="font-code text-[#111111]">{selectedTransfer.seller?.email}</dd>
                          </div>
                        </dl>
                      </div>

                      <div className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-2.5">
                        <h3 className="text-sm font-extrabold text-[#111111]">
                          B. {lang === 'ar' ? 'تفاصيل الاشتراك والتحويل' : 'Subscription & Transfer'}
                        </h3>
                        <dl className="text-xs space-y-1.5 text-neutral-600">
                          <div className="flex justify-between gap-3">
                            <dt>{lang === 'ar' ? 'الباقة:' : 'Plan:'}</dt>
                            <dd className="font-bold text-[#111111]">{selectedTransfer.plan?.name_en || selectedTransfer.plan_id}</dd>
                          </div>
                          <div className="flex justify-between gap-3">
                            <dt>{lang === 'ar' ? 'المبلغ المحول:' : 'Amount:'}</dt>
                            <dd className="font-mono-num font-bold text-[#FF5A1F]">
                              {formatMoney(
                                selectedTransfer.transfer_amount,
                                selectedTransfer.currency_code || selectedTransfer.plan?.currency_code || defaultCur,
                                allCurrencies,
                                lang
                              )}
                            </dd>
                          </div>
                          <div className="flex justify-between gap-3">
                            <dt>{lang === 'ar' ? 'البنك المرسل:' : 'Sending Bank:'}</dt>
                            <dd className="font-bold text-[#111111]">{selectedTransfer.sending_bank}</dd>
                          </div>
                          <div className="flex justify-between gap-3">
                            <dt>{lang === 'ar' ? 'مرجع التحويل:' : 'Reference:'}</dt>
                            <dd dir="ltr" className="font-code font-bold text-[#111111]">{selectedTransfer.transfer_reference}</dd>
                          </div>
                        </dl>
                      </div>

                      <div className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-3">
                        <h3 className="text-sm font-extrabold text-[#111111]">
                          C. {lang === 'ar' ? 'إجراءات الإدارة' : 'Admin Actions'}
                        </h3>
                        <textarea
                          rows={2}
                          value={adminNote}
                          onChange={(e) => setAdminNote(e.target.value)}
                          placeholder={lang === 'ar' ? 'ملاحظة داخلية' : 'Internal Admin Note'}
                          className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                        />
                        <input
                          type="text"
                          value={rejectionReason}
                          onChange={(e) => setRejectionReason(e.target.value)}
                          placeholder={lang === 'ar' ? 'سبب الرفض (مطلوب عند الرفض)' : 'Rejection Reason (required if rejecting)'}
                          className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                        />

                        <div className="flex flex-col gap-2 pt-1">
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={handleApproveTransfer}
                            className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            <span>{t.admin.approvePayment}</span>
                          </button>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={handleRejectTransfer}
                            className="w-full py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <XCircle className="w-4 h-4" />
                            <span>{t.admin.rejectPayment}</span>
                          </button>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={handleRequestNewProof}
                            className="w-full py-2.5 rounded-xl border border-neutral-300 bg-white hover:bg-neutral-50 text-[#111111] text-xs font-bold cursor-pointer"
                          >
                            {t.admin.requestNewProof}
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="lg:col-span-7 bg-white rounded-2xl border border-neutral-200 p-5 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-neutral-100">
                        <div>
                          <h3 className="text-sm font-extrabold text-[#111111]">
                            D. {lang === 'ar' ? 'إثبات الدفع (الوصل)' : 'Payment Proof'}
                          </h3>
                          <p className="text-xs text-neutral-500 font-mono-num mt-0.5">
                            {selectedTransfer.proof_filename} · {selectedTransfer.created_at.slice(0, 16).replace('T', ' ')}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setZoomedProof((z) => !z)}
                            className="px-3 py-1.5 rounded-lg border border-neutral-200 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            {zoomedProof ? <ZoomOut className="w-3.5 h-3.5" /> : <ZoomIn className="w-3.5 h-3.5" />}
                            <span>{zoomedProof ? '100%' : lang === 'ar' ? 'تكبير' : 'Zoom'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleDownloadProof}
                            disabled={downloadingProof}
                            className="px-3 py-1.5 rounded-lg bg-[#111111] text-white text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>{downloadingProof ? '...' : lang === 'ar' ? 'تحميل' : 'Download'}</span>
                          </button>
                        </div>
                      </div>

                      <div className="bg-neutral-50 rounded-xl border border-neutral-200 p-4 overflow-auto min-h-[280px] max-h-[640px] flex items-center justify-center">
                        {selectedTransfer.proof_mime === 'application/pdf' ? (
                          <iframe
                            title="Payment Proof PDF"
                            src={proofBlobUrl || `/api/files/payment-proofs/${encodeURIComponent(selectedTransfer.proof_path)}`}
                            className="w-full h-[540px] rounded-lg"
                          />
                        ) : (
                          <img
                            src={proofBlobUrl || `/api/files/payment-proofs/${encodeURIComponent(selectedTransfer.proof_path)}`}
                            alt={selectedTransfer.proof_filename}
                            className={`rounded-lg transition-transform duration-200 border border-neutral-200 bg-white ${
                              zoomedProof ? 'scale-150 origin-top' : 'max-w-full max-h-[540px] object-contain'
                            }`}
                          />
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

                  {subscriptionsSubTab === 'banks' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <form
                    onSubmit={handleSaveBank}
                    className="lg:col-span-5 bg-white rounded-2xl border border-neutral-200 p-5 space-y-3 h-fit"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="text-base font-bold text-[#111111] flex items-center gap-2">
                        <Landmark className="w-4 h-4 text-[#FF5A1F]" />
                        <span>
                          {editingBankId
                            ? lang === 'ar' ? 'تعديل الحساب البنكي' : 'Edit Bank Account'
                            : lang === 'ar' ? 'إضافة حساب بنكي جديد' : 'Add Bank Account'}
                        </span>
                      </h3>
                      {editingBankId && (
                        <button
                          type="button"
                          onClick={resetBankForm}
                          className="text-xs text-neutral-500 hover:text-[#111111] cursor-pointer"
                        >
                          {t.common.cancel}
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        required
                        placeholder={lang === 'ar' ? 'اسم البنك' : 'Bank Name'}
                        value={bankName}
                        onChange={(e) => setBankName(e.target.value)}
                        className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                      />
                      <input
                        type="text"
                        placeholder="Code (CIH, ENBD)"
                        value={bankCode}
                        onChange={(e) => setBankCode(e.target.value)}
                        className="px-3 py-2 text-xs border border-neutral-300 rounded-xl font-mono-num"
                      />
                    </div>
                    <input
                      type="text"
                      required
                      placeholder="Account Holder Name"
                      value={bankHolder}
                      onChange={(e) => setBankHolder(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={bankCountry}
                        onChange={(e) => setBankCountry(e.target.value)}
                        className="px-3 py-2 text-xs border border-neutral-300 rounded-xl bg-white"
                      >
                        {allCountries.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.code} — {getLocalizedText(lang, c.name_ar, c.name_fr, c.name_en)}
                          </option>
                        ))}
                      </select>
                      <select
                        value={bankCurrency}
                        onChange={(e) => setBankCurrency(e.target.value)}
                        className="px-3 py-2 text-xs border border-neutral-300 rounded-xl bg-white font-mono-num"
                      >
                        {allCurrencies.map((cur) => (
                          <option key={cur.code} value={cur.code}>
                            {cur.code}
                          </option>
                        ))}
                      </select>
                    </div>
                    <input
                      type="text"
                      placeholder="RIB (optional if IBAN set)"
                      value={bankRib}
                      onChange={(e) => setBankRib(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl font-code"
                    />
                    <input
                      type="text"
                      placeholder="IBAN"
                      value={bankIban}
                      onChange={(e) => setBankIban(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl font-code"
                    />
                    <input
                      type="text"
                      placeholder="SWIFT / BIC"
                      value={bankSwift}
                      onChange={(e) => setBankSwift(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl font-code"
                    />
                    <input
                      type="text"
                      placeholder={lang === 'ar' ? 'تعليمات الدفع (AR)' : 'Payment Instructions (AR)'}
                      value={bankInstrAr}
                      onChange={(e) => setBankInstrAr(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                    />
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="text"
                        placeholder="Instructions (EN)"
                        value={bankInstrEn}
                        onChange={(e) => setBankInstrEn(e.target.value)}
                        className="col-span-2 px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                      />
                      <input
                        type="number"
                        min={1}
                        placeholder="Order"
                        value={bankSortOrder}
                        onChange={(e) => setBankSortOrder(e.target.value)}
                        className="px-3 py-2 text-xs border border-neutral-300 rounded-xl font-mono-num"
                      />
                    </div>
                    <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200 space-y-2">
                      <div className="flex items-center gap-3">
                        <BankIconBadge bank={{ bank_name: bankName || 'Bank', logo_url: bankLogo }} size="lg" />
                        <label className="flex-1 px-3 py-2 rounded-xl border border-neutral-300 bg-white hover:border-[#FF5A1F] text-xs font-semibold text-center cursor-pointer">
                          <span>{uploadingBankLogo ? t.common.loading : lang === 'ar' ? 'رفع شعار البنك' : 'Upload Logo'}</span>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp,image/svg+xml"
                            className="sr-only"
                            onChange={async (e) => {
                              const f = e.target.files?.[0];
                              if (!f) return;
                              setUploadingBankLogo(true);
                              try {
                                const fd = new FormData();
                                fd.append('file', f);
                                const res = await apiFetch<{ url: string }>('/api/upload/bank-logo', {
                                  method: 'POST',
                                  body: fd,
                                });
                                setBankLogo(res.url);
                              } catch (err: any) {
                                pushToast(err.message, 'error');
                              } finally {
                                setUploadingBankLogo(false);
                                e.target.value = '';
                              }
                            }}
                          />
                        </label>
                      </div>
                    </div>
                    <button
                      type="submit"
                      className="w-full py-2.5 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>{editingBankId ? t.common.save : t.common.create}</span>
                    </button>
                  </form>

                  <div className="lg:col-span-7 space-y-3">
                    {banks.map((bank) => {
                      const isRevealed = Boolean(revealedBankIds[bank.id]);
                      const maskedPrimary = maskAccountNumber(bank.iban || bank.rib);
                      return (
                        <div key={bank.id} className="bg-white rounded-2xl border border-neutral-200 p-4 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <BankIconBadge bank={bank} />
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-[#111111]">
                                  {bank.bank_name}{' '}
                                  <span className="text-xs font-mono-num text-neutral-400">
                                    · {bank.country_code} · {bank.currency_code}
                                  </span>
                                </p>
                                <p className="text-xs text-neutral-500">{bank.account_holder}</p>
                                <p dir="ltr" className="text-xs font-code text-neutral-600 mt-0.5 text-start">
                                  {maskedPrimary}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setRevealedBankIds((p) => ({ ...p, [bank.id]: !p[bank.id] }))}
                                className="px-2.5 py-1.5 rounded-lg border border-neutral-200 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                              >
                                {isRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                <span>{isRevealed ? 'Hide' : 'Details'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingBankId(bank.id);
                                  setBankName(bank.bank_name);
                                  setBankCode(bank.bank_code);
                                  setBankHolder(bank.account_holder);
                                  setBankRib(bank.rib);
                                  setBankIban(bank.iban);
                                  setBankSwift(bank.swift_bic);
                                  setBankCountry(bank.country_code);
                                  setBankCurrency(bank.currency_code);
                                  setBankInstrAr(bank.instructions_ar);
                                  setBankInstrEn(bank.instructions_en);
                                  setBankLogo(bank.logo_url);
                                  setBankSortOrder(String(bank.sort_order));
                                }}
                                className="p-2 rounded-lg border border-neutral-200 hover:bg-neutral-50 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await apiFetch(`/api/admin/banks/${bank.id}`, {
                                    method: 'PUT',
                                    body: JSON.stringify({ is_active: !bank.is_active }),
                                  });
                                  await refreshBootstrap();
                                  await loadAllAdminData();
                                }}
                                className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                                  bank.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-neutral-200 text-neutral-700'
                                }`}
                              >
                                {bank.is_active ? 'Active' : 'Off'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteBank(bank)}
                                className="p-2 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>

                          {isRevealed && (
                            <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200 text-xs space-y-1">
                              {bank.rib && <p dir="ltr" className="font-code text-start">RIB: {bank.rib}</p>}
                              {bank.iban && <p dir="ltr" className="font-code text-start">IBAN: {bank.iban}</p>}
                              {bank.swift_bic && <p dir="ltr" className="font-code text-start">SWIFT: {bank.swift_bic}</p>}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
                  )}
                </div>
              )}

              {/* 7. EMPLOYEES & PERMISSIONS */}
              {section === 'employees' && (
                <AdminMasterModules
                  section="employees"
                  allCountries={allCountries}
                  allCurrencies={allCurrencies}
                  categories={categories}
                  allProducts={products}
                  onRefreshParent={loadAllAdminData}
                />
              )}

              {/* 9. CATEGORIES */}
              {section === 'categories' && (
                <AdminMasterModules
                  section="categories"
                  allCountries={allCountries}
                  allCurrencies={allCurrencies}
                  categories={categories}
                  allProducts={products}
                  onRefreshParent={loadAllAdminData}
                />
              )}

              {/* 8. COUNTRIES & CURRENCIES (MARKETS) */}
              {section === 'markets' && (
                <div className="space-y-8">
                  <div className="bg-white rounded-2xl border border-neutral-200 p-5 flex flex-wrap items-end justify-between gap-4">
                    <div>
                      <p className="text-xs font-mono-num text-[#FF5A1F] font-semibold">ADMIN → GLOBAL MARKETS</p>
                      <h2 className="text-lg font-extrabold text-[#111111] flex items-center gap-2 mt-0.5">
                        <Globe className="w-5 h-5 text-[#FF5A1F]" />
                        <span>{t.admin.globalMarkets}</span>
                      </h2>
                    </div>

                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        try {
                          await apiFetch('/api/admin/settings', {
                            method: 'PUT',
                            body: JSON.stringify({
                              default_country_code: defaultCountryEdit,
                              default_currency: defaultCurrencyEdit,
                            }),
                          });
                          await refreshBootstrap();
                          await loadAllAdminData();
                          pushToast(lang === 'ar' ? 'تم حفظ السوق الافتراضي' : 'Default market saved', 'success');
                        } catch (err: any) {
                          pushToast(err.message, 'error');
                        }
                      }}
                      className="flex flex-wrap items-end gap-3"
                    >
                      <select
                        value={defaultCountryEdit}
                        onChange={(e) => setDefaultCountryEdit(e.target.value)}
                        className="px-3 py-2 text-xs border border-neutral-300 rounded-xl bg-white"
                      >
                        {markets.countries
                          .filter((c) => c.is_active)
                          .map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.code} — {getLocalizedText(lang, c.name_ar, c.name_fr, c.name_en)}
                            </option>
                          ))}
                      </select>
                      <select
                        value={defaultCurrencyEdit}
                        onChange={(e) => setDefaultCurrencyEdit(e.target.value)}
                        className="px-3 py-2 text-xs border border-neutral-300 rounded-xl bg-white font-mono-num"
                      >
                        {markets.currencies
                          .filter((c) => c.is_active)
                          .map((cur) => (
                            <option key={cur.code} value={cur.code}>
                              {cur.code}
                            </option>
                          ))}
                      </select>
                      <button type="submit" className="px-4 py-2 rounded-xl bg-[#FF5A1F] text-white text-xs font-bold cursor-pointer">
                        {t.common.save}
                      </button>
                    </form>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <form
                      onSubmit={handleCreateCountry}
                      className="lg:col-span-4 bg-white rounded-2xl border border-neutral-200 p-5 space-y-3 h-fit"
                    >
                      <h3 className="text-sm font-extrabold text-[#111111] flex items-center gap-2">
                        <Plus className="w-4 h-4 text-[#FF5A1F]" />
                        <span>{lang === 'ar' ? 'إضافة دولة جديدة' : 'Add Country'}</span>
                      </h3>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          required
                          maxLength={3}
                          placeholder="ISO (EG, DE)"
                          value={newCountryCode}
                          onChange={(e) => setNewCountryCode(e.target.value.toUpperCase())}
                          className="px-3 py-2 text-xs border border-neutral-300 rounded-xl font-code"
                        />
                        <input
                          type="text"
                          placeholder="Prefix (20)"
                          value={newCountryPrefix}
                          onChange={(e) => setNewCountryPrefix(e.target.value)}
                          className="px-3 py-2 text-xs border border-neutral-300 rounded-xl font-mono-num"
                        />
                      </div>
                      <input
                        type="text"
                        required
                        placeholder="Country Name (EN)"
                        value={newCountryNameEn}
                        onChange={(e) => setNewCountryNameEn(e.target.value)}
                        className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          placeholder="الاسم بالعربية"
                          value={newCountryNameAr}
                          onChange={(e) => setNewCountryNameAr(e.target.value)}
                          className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                        />
                        <input
                          type="text"
                          placeholder="Nom (FR)"
                          value={newCountryNameFr}
                          onChange={(e) => setNewCountryNameFr(e.target.value)}
                          className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                        />
                      </div>
                      <select
                        value={newCountryCurrency}
                        onChange={(e) => setNewCountryCurrency(e.target.value)}
                        className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl bg-white font-mono-num"
                      >
                        {allCurrencies.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.code} ({c.symbol_en})
                          </option>
                        ))}
                      </select>
                      <div className="flex flex-wrap gap-3 text-xs">
                        {(['bank_transfer', 'paypal', 'cod'] as const).map((m) => (
                          <label key={m} className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={newCountryMethods.includes(m)}
                              onChange={(e) =>
                                setNewCountryMethods((prev) =>
                                  e.target.checked ? [...prev, m] : prev.filter((x) => x !== m)
                                )
                              }
                            />
                            <span className="font-mono-num">{m}</span>
                          </label>
                        ))}
                      </div>
                      <div className="flex items-center gap-4 text-xs">
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={newCountryDelivery}
                            onChange={(e) => setNewCountryDelivery(e.target.checked)}
                          />
                          <span>{lang === 'ar' ? 'التوصيل متاح' : 'Delivery'}</span>
                        </label>
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={newCountryMarketEnabled}
                            onChange={(e) => setNewCountryMarketEnabled(e.target.checked)}
                          />
                          <span>{lang === 'ar' ? 'السوق مفعل' : 'Marketplace'}</span>
                        </label>
                      </div>
                      <button
                        type="submit"
                        className="w-full py-2.5 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-bold cursor-pointer"
                      >
                        {t.common.create}
                      </button>
                    </form>

                    <div className="lg:col-span-8 bg-white rounded-2xl border border-neutral-200 overflow-x-auto">
                      <table className="w-full text-xs text-start">
                        <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                          <tr>
                            <th className="p-3 text-start">Order</th>
                            <th className="p-3 text-start">Country</th>
                            <th className="p-3 text-start">Currency</th>
                            <th className="p-3 text-start">Status</th>
                            <th className="p-3 text-start">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100">
                          {markets.countries.map((c) => {
                            const isEd = editingCountryId === c.id;
                            return (
                              <tr key={c.id}>
                                <td className="p-3">
                                  <div className="flex items-center gap-1 font-mono-num">
                                    <button
                                      type="button"
                                      onClick={() => handleMoveCountryOrder(c, -1)}
                                      className="p-1 rounded hover:bg-neutral-100 cursor-pointer"
                                    >
                                      <ArrowUp className="w-3 h-3" />
                                    </button>
                                    <span>{c.sort_order}</span>
                                    <button
                                      type="button"
                                      onClick={() => handleMoveCountryOrder(c, 1)}
                                      className="p-1 rounded hover:bg-neutral-100 cursor-pointer"
                                    >
                                      <ArrowDown className="w-3 h-3" />
                                    </button>
                                  </div>
                                </td>
                                <td className="p-3">
                                  {isEd ? (
                                    <div className="space-y-1">
                                      <input
                                        type="text"
                                        value={editCountryNameEn}
                                        onChange={(e) => setEditCountryNameEn(e.target.value)}
                                        className="w-full px-2 py-1 border rounded text-xs"
                                      />
                                      <input
                                        type="text"
                                        value={editCountryNameAr}
                                        onChange={(e) => setEditCountryNameAr(e.target.value)}
                                        className="w-full px-2 py-1 border rounded text-xs"
                                      />
                                    </div>
                                  ) : (
                                    <p className="font-bold text-[#111111]">
                                      {c.code} · {getLocalizedText(lang, c.name_ar, c.name_fr, c.name_en)}
                                    </p>
                                  )}
                                </td>
                                <td className="p-3 font-mono-num font-bold">
                                  {isEd ? (
                                    <select
                                      value={editCountryCurrency}
                                      onChange={(e) => setEditCountryCurrency(e.target.value)}
                                      className="px-2 py-1 border rounded text-xs"
                                    >
                                      {allCurrencies.map((cur) => (
                                        <option key={cur.code} value={cur.code}>
                                          {cur.code}
                                        </option>
                                      ))}
                                    </select>
                                  ) : (
                                    c.default_currency
                                  )}
                                </td>
                                <td className="p-3">
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await apiFetch(`/api/admin/markets/countries/${c.id}`, {
                                        method: 'PUT',
                                        body: JSON.stringify({ is_active: !c.is_active }),
                                      });
                                      await refreshBootstrap();
                                      await loadAllAdminData();
                                    }}
                                    className={`px-2 py-0.5 rounded font-semibold cursor-pointer ${
                                      c.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-neutral-200 text-neutral-700'
                                    }`}
                                  >
                                    {c.is_active ? 'Active' : 'Off'}
                                  </button>
                                </td>
                                <td className="p-3">
                                  <div className="flex items-center gap-1">
                                    {isEd ? (
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          await apiFetch(`/api/admin/markets/countries/${c.id}`, {
                                            method: 'PUT',
                                            body: JSON.stringify({
                                              name_en: editCountryNameEn,
                                              name_ar: editCountryNameAr,
                                              default_currency: editCountryCurrency,
                                            }),
                                          });
                                          setEditingCountryId(null);
                                          await refreshBootstrap();
                                          await loadAllAdminData();
                                        }}
                                        className="px-2 py-1 rounded bg-[#FF5A1F] text-white font-bold cursor-pointer"
                                      >
                                        {t.common.save}
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingCountryId(c.id);
                                          setEditCountryNameEn(c.name_en);
                                          setEditCountryNameAr(c.name_ar);
                                          setEditCountryCurrency(c.default_currency);
                                        }}
                                        className="p-1.5 rounded hover:bg-neutral-100 cursor-pointer"
                                      >
                                        <Pencil className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteCountry(c)}
                                      className="p-1.5 rounded text-red-600 hover:bg-red-50 cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Regions & Cities */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-4">
                      <h3 className="text-sm font-extrabold text-[#111111] flex items-center gap-2">
                        <MapPin className="w-4 h-4 text-[#FF5A1F]" />
                        <span>{lang === 'ar' ? 'المناطق / الجهات' : 'Regions'}</span>
                      </h3>
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          await apiFetch('/api/admin/markets/regions', {
                            method: 'POST',
                            body: JSON.stringify({
                              country_code: newRegionCountry,
                              name_ar: newRegionNameAr || newRegionNameEn,
                              name_fr: newRegionNameEn,
                              name_en: newRegionNameEn,
                            }),
                          });
                          setNewRegionNameAr('');
                          setNewRegionNameEn('');
                          await refreshBootstrap();
                          await loadAllAdminData();
                        }}
                        className="grid grid-cols-3 gap-2"
                      >
                        <select
                          value={newRegionCountry}
                          onChange={(e) => setNewRegionCountry(e.target.value)}
                          className="px-2 py-2 text-xs border border-neutral-300 rounded-xl bg-white"
                        >
                          {markets.countries.map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.code}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          required
                          placeholder="Region (EN)"
                          value={newRegionNameEn}
                          onChange={(e) => setNewRegionNameEn(e.target.value)}
                          className="px-2.5 py-2 text-xs border border-neutral-300 rounded-xl"
                        />
                        <button type="submit" className="px-3 py-2 rounded-xl bg-[#111111] text-white text-xs font-bold cursor-pointer">
                          + {t.common.create}
                        </button>
                      </form>
                      <div className="max-h-44 overflow-y-auto divide-y divide-neutral-100 text-xs">
                        {markets.regions.map((r) => (
                          <div key={r.id} className="py-2 flex items-center justify-between">
                            <span>
                              <span className="font-mono-num font-bold text-[#FF5A1F]">{r.country_code}</span> ·{' '}
                              {getLocalizedText(lang, r.name_ar, r.name_fr, r.name_en)}
                            </span>
                            <button
                              type="button"
                              onClick={async () => {
                                await apiFetch(`/api/admin/markets/regions/${r.id}`, { method: 'DELETE' });
                                await refreshBootstrap();
                                await loadAllAdminData();
                              }}
                              className="text-red-600 hover:underline cursor-pointer"
                            >
                              {t.common.delete}
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-4">
                      <h3 className="text-sm font-extrabold text-[#111111] flex items-center gap-2">
                        <MapPin className="w-4 h-4 text-[#FF5A1F]" />
                        <span>{lang === 'ar' ? 'المدن' : 'Cities'}</span>
                      </h3>
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          await apiFetch('/api/admin/markets/cities', {
                            method: 'POST',
                            body: JSON.stringify({
                              country_code: newCityCountry,
                              region_id: newCityRegionId || null,
                              name_ar: newCityNameAr || newCityNameEn,
                              name_fr: newCityNameEn,
                              name_en: newCityNameEn,
                            }),
                          });
                          setNewCityNameAr('');
                          setNewCityNameEn('');
                          await refreshBootstrap();
                          await loadAllAdminData();
                        }}
                        className="grid grid-cols-4 gap-2"
                      >
                        <select
                          value={newCityCountry}
                          onChange={(e) => setNewCityCountry(e.target.value)}
                          className="px-2 py-2 text-xs border border-neutral-300 rounded-xl bg-white"
                        >
                          {markets.countries.map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.code}
                            </option>
                          ))}
                        </select>
                        <select
                          value={newCityRegionId}
                          onChange={(e) => setNewCityRegionId(e.target.value)}
                          className="px-2 py-2 text-xs border border-neutral-300 rounded-xl bg-white"
                        >
                          <option value="">Region</option>
                          {markets.regions
                            .filter((r) => r.country_code === newCityCountry)
                            .map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name_en}
                              </option>
                            ))}
                        </select>
                        <input
                          type="text"
                          required
                          placeholder="City (EN)"
                          value={newCityNameEn}
                          onChange={(e) => setNewCityNameEn(e.target.value)}
                          className="px-2.5 py-2 text-xs border border-neutral-300 rounded-xl"
                        />
                        <button type="submit" className="px-3 py-2 rounded-xl bg-[#111111] text-white text-xs font-bold cursor-pointer">
                          + {t.common.create}
                        </button>
                      </form>
                      <div className="max-h-44 overflow-y-auto divide-y divide-neutral-100 text-xs">
                        {markets.cities.map((ct) => (
                          <div key={ct.id} className="py-2 flex items-center justify-between">
                            <span>
                              <span className="font-mono-num font-bold text-[#FF5A1F]">{ct.country_code}</span> ·{' '}
                              {getLocalizedText(lang, ct.name_ar, ct.name_fr, ct.name_en)}
                            </span>
                            <button
                              type="button"
                              onClick={async () => {
                                await apiFetch(`/api/admin/markets/cities/${ct.id}`, { method: 'DELETE' });
                                await refreshBootstrap();
                                await loadAllAdminData();
                              }}
                              className="text-red-600 hover:underline cursor-pointer"
                            >
                              {t.common.delete}
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Currencies */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        try {
                          await apiFetch('/api/admin/markets/currencies', {
                            method: 'POST',
                            body: JSON.stringify({
                              code: newCurCode,
                              symbol: newCurSymbol,
                              symbol_en: newCurSymbolEn || newCurSymbol,
                              name_ar: newCurNameAr || newCurCode,
                              name_fr: newCurNameEn || newCurCode,
                              name_en: newCurNameEn || newCurCode,
                              decimal_places: Number(newCurDecimals) || 2,
                            }),
                          });
                          setNewCurCode('');
                          setNewCurSymbol('');
                          setNewCurSymbolEn('');
                          setNewCurNameAr('');
                          setNewCurNameEn('');
                          await refreshBootstrap();
                          await loadAllAdminData();
                          pushToast(lang === 'ar' ? 'تمت إضافة العملة' : 'Currency added', 'success');
                        } catch (err: any) {
                          pushToast(err.message, 'error');
                        }
                      }}
                      className="lg:col-span-4 bg-white rounded-2xl border border-neutral-200 p-5 space-y-3 h-fit"
                    >
                      <h3 className="text-sm font-extrabold text-[#111111] flex items-center gap-2">
                        <Coins className="w-4 h-4 text-[#FF5A1F]" />
                        <span>{lang === 'ar' ? 'إضافة عملة جديدة' : 'Add Currency'}</span>
                      </h3>
                      <div className="grid grid-cols-3 gap-2">
                        <input
                          type="text"
                          required
                          maxLength={5}
                          placeholder="Code (CHF)"
                          value={newCurCode}
                          onChange={(e) => setNewCurCode(e.target.value.toUpperCase())}
                          className="px-2.5 py-2 text-xs border border-neutral-300 rounded-xl font-code"
                        />
                        <input
                          type="text"
                          required
                          placeholder="Symbol AR"
                          value={newCurSymbol}
                          onChange={(e) => setNewCurSymbol(e.target.value)}
                          className="px-2.5 py-2 text-xs border border-neutral-300 rounded-xl"
                        />
                        <input
                          type="text"
                          placeholder="Symbol EN"
                          value={newCurSymbolEn}
                          onChange={(e) => setNewCurSymbolEn(e.target.value)}
                          className="px-2.5 py-2 text-xs border border-neutral-300 rounded-xl"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          placeholder="Name (EN)"
                          value={newCurNameEn}
                          onChange={(e) => setNewCurNameEn(e.target.value)}
                          className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                        />
                        <input
                          type="text"
                          placeholder="الاسم بالعربية"
                          value={newCurNameAr}
                          onChange={(e) => setNewCurNameAr(e.target.value)}
                          className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                        />
                      </div>
                      <input
                        type="number"
                        min={0}
                        max={4}
                        placeholder="Decimals (2)"
                        value={newCurDecimals}
                        onChange={(e) => setNewCurDecimals(e.target.value)}
                        className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl font-mono-num"
                      />
                      <button
                        type="submit"
                        className="w-full py-2.5 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-bold cursor-pointer"
                      >
                        {t.common.create}
                      </button>
                    </form>

                    <div className="lg:col-span-8 bg-white rounded-2xl border border-neutral-200 p-5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                        {markets.currencies.map((cur) => (
                          <div
                            key={cur.id}
                            className="p-3.5 rounded-xl border border-neutral-200 flex items-center justify-between gap-2"
                          >
                            <div>
                              <p className="text-sm font-extrabold font-mono-num text-[#111111]">
                                {cur.code} · {cur.symbol} / {cur.symbol_en}
                              </p>
                              <p className="text-xs text-neutral-500">
                                {getLocalizedText(lang, cur.name_ar, cur.name_fr, cur.name_en)}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={async () => {
                                await apiFetch(`/api/admin/markets/currencies/${cur.id}`, {
                                  method: 'PUT',
                                  body: JSON.stringify({ is_active: !cur.is_active }),
                                });
                                await refreshBootstrap();
                                await loadAllAdminData();
                              }}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                                cur.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-neutral-200 text-neutral-700'
                              }`}
                            >
                              {cur.is_active ? 'Active' : 'Off'}
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* 10. SETTINGS & SYSTEM ADMINISTRATION (UNIFIED) */}
              {section === 'settings' && (
                <div className="space-y-6">
                  <div className="flex flex-wrap items-center gap-1.5 border-b border-neutral-200 pb-3">
                    {[
                      { id: 'general' as const, label: lang === 'ar' ? 'عام والأقسام والتكاملات' : 'General, Sections & Integrations' },
                      { id: 'media' as const, label: `${t.admin.videos} & ${t.admin.stories}` },
                      { id: 'notifications' as const, label: lang === 'ar' ? 'الإشعارات' : 'Notifications' },
                      { id: 'reports' as const, label: `${t.admin.reports}${openReportsCount > 0 ? ` (${openReportsCount})` : ''}` },
                      { id: 'audit' as const, label: t.admin.auditLogs },
                    ].map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        data-testid={`admin-settings-subtab-${st.id}`}
                        onClick={() => setSettingsSubTab(st.id)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                          settingsSubTab === st.id
                            ? 'bg-[#111111] text-white'
                            : 'bg-white border border-neutral-200 text-neutral-700 hover:bg-neutral-100'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>

                  {settingsSubTab === 'notifications' && (
                    <AdminMasterModules
                      section="notifications"
                      allCountries={allCountries}
                      allCurrencies={allCurrencies}
                      categories={categories}
                      allProducts={products}
                      onRefreshParent={loadAllAdminData}
                    />
                  )}

                  {settingsSubTab === 'media' && (
                    <div className="space-y-6">
                      <div className="space-y-3">
                        <h3 className="text-sm font-extrabold text-[#111111] flex items-center gap-2">
                          <Film className="w-4 h-4 text-[#FF5A1F]" />
                          <span>{t.admin.videos}</span>
                        </h3>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          {videos.map((v) => (
                            <div key={v.id} className="bg-white rounded-2xl border border-neutral-200 p-4 space-y-3">
                              <div className="flex items-start justify-between gap-3">
                                <div className="flex items-center gap-2 min-w-0">
                                  <Film className="w-4 h-4 text-[#FF5A1F] shrink-0" />
                                  <div className="min-w-0">
                                    <p className="text-sm font-bold truncate">{v.title_ar}</p>
                                    <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                      <span className="text-xs text-neutral-500 font-mono-num">
                                        {v.store?.name || (lang === 'ar' ? 'متجر غير متاح' : 'Store')}
                                      </span>
                                      {v.media_kind === 'reel' && (
                                        <span className="px-1.5 py-0.5 rounded bg-[#FF5A1F] text-white text-[10px] font-bold">
                                          REEL
                                        </span>
                                      )}
                                      {v.r2_key && (
                                        <span className="px-1.5 py-0.5 rounded bg-neutral-900 text-white text-[10px] font-bold">
                                          R2
                                        </span>
                                      )}
                                      {v.stream_uid && (
                                        <span className="px-1.5 py-0.5 rounded bg-sky-600 text-white text-[10px] font-bold">
                                          STREAM
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setReplaceVideoId(v.id);
                                      setReplaceVideoUrl(v.video_url || '');
                                    }}
                                    className="px-2.5 py-1 rounded-lg border border-neutral-200 text-xs font-semibold cursor-pointer"
                                  >
                                    {lang === 'ar' ? 'استبدال' : 'Replace'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await apiFetch(`/api/admin/videos/${v.id}`, { method: 'DELETE' });
                                      bumpDataVersion();
                                      loadAllAdminData();
                                    }}
                                    aria-label="Delete video"
                                    className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              </div>

                              {replaceVideoId === v.id && (
                                <div className="pt-2 border-t border-neutral-100 flex gap-2">
                                  <input
                                    type="url"
                                    placeholder="https://...mp4"
                                    value={replaceVideoUrl}
                                    onChange={(e) => setReplaceVideoUrl(e.target.value)}
                                    className="flex-1 px-3 py-1.5 text-xs border border-neutral-300 rounded-lg"
                                  />
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await apiFetch(`/api/admin/videos/${v.id}`, {
                                        method: 'PATCH',
                                        body: JSON.stringify({ video_url: replaceVideoUrl }),
                                      });
                                      setReplaceVideoId(null);
                                      bumpDataVersion();
                                      loadAllAdminData();
                                    }}
                                    className="px-3 py-1.5 rounded-lg bg-[#111111] text-white text-xs font-semibold cursor-pointer"
                                  >
                                    {t.common.save}
                                  </button>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-3">
                        <h3 className="text-sm font-extrabold text-[#111111] flex items-center gap-2">
                          <Sparkles className="w-4 h-4 text-[#FF5A1F]" />
                          <span>{t.admin.stories}</span>
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                          {stories.map((st) => (
                            <div
                              key={st.id}
                              className="bg-white rounded-2xl border border-neutral-200 overflow-hidden flex flex-col"
                            >
                              <div className="relative h-44 bg-black">
                                {st.media_type === 'video' && st.media_url ? (
                                  <video src={st.media_url} muted playsInline className="w-full h-full object-cover" />
                                ) : (
                                  <ProductImage
                                    src={st.media_url}
                                    alt={st.caption || 'Story'}
                                    className="w-full h-full object-cover"
                                  />
                                )}
                                <span
                                  className={`absolute top-2 start-2 px-2 py-0.5 rounded text-[10px] font-bold text-white ${
                                    st.is_suspended
                                      ? 'bg-red-600'
                                      : st.is_expired
                                        ? 'bg-neutral-700'
                                        : 'bg-emerald-600'
                                  }`}
                                >
                                  {st.is_suspended ? t.stories.suspended : st.is_expired ? t.stories.expired : 'Active'}
                                </span>
                                <div className="absolute top-2 end-2 flex items-center gap-1">
                                  {(st as any).r2_key && (
                                    <span className="px-1.5 py-0.5 rounded bg-neutral-900/90 text-white text-[10px] font-bold">
                                      R2
                                    </span>
                                  )}
                                  {(st as any).stream_uid && (
                                    <span className="px-1.5 py-0.5 rounded bg-sky-600 text-white text-[10px] font-bold">
                                      STREAM
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className="p-4 space-y-2.5 flex-1 flex flex-col justify-between">
                                <div>
                                  <p className="text-xs font-extrabold text-[#111111]">{st.store?.name || st.store_id}</p>
                                  <p className="text-xs text-neutral-600 line-clamp-2 mt-0.5">
                                    {st.caption || (lang === 'ar' ? 'بدون نص' : 'No caption')}
                                  </p>
                                  <p className="text-[11px] font-mono-num text-neutral-400 mt-1">
                                    {st.views_count} {t.stories.viewsCount} · {st.created_at.slice(0, 10)}
                                  </p>
                                </div>
                                <div className="flex items-center justify-between gap-2 pt-2 border-t border-neutral-100">
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await apiFetch(`/api/admin/stories/${st.id}`, {
                                        method: 'PATCH',
                                        body: JSON.stringify({ is_suspended: !st.is_suspended }),
                                      });
                                      bumpDataVersion();
                                      loadAllAdminData();
                                    }}
                                    className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                                      st.is_suspended ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                                    }`}
                                  >
                                    {st.is_suspended
                                      ? lang === 'ar' ? 'استعادة' : 'Restore'
                                      : lang === 'ar' ? 'تعليق' : 'Suspend'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await apiFetch(`/api/admin/stories/${st.id}`, { method: 'DELETE' });
                                      bumpDataVersion();
                                      loadAllAdminData();
                                    }}
                                    aria-label="Delete story"
                                    className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          ))}
                          {stories.length === 0 && (
                            <div className="col-span-full bg-white rounded-2xl border border-neutral-200 p-10 text-center text-sm text-neutral-500">
                              {t.common.noResults}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {settingsSubTab === 'reports' && (
                    <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2">
                    {(['all', 'open', 'reviewing', 'resolved', 'dismissed'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setReportFilter(st)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer capitalize ${
                          reportFilter === st
                            ? 'bg-[#111111] text-white border-[#111111]'
                            : 'bg-white text-neutral-700 border-neutral-200'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-3">
                    {filteredReports.map((rep) => (
                      <div key={rep.id} className="bg-white rounded-2xl border border-neutral-200 p-4 space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-mono-num text-[#FF5A1F] font-bold uppercase">
                              {rep.target_type} · {rep.target_label || rep.target_id}
                            </p>
                            <p className="text-sm font-bold text-[#111111] mt-0.5">{rep.reason}</p>
                            {rep.details && <p className="text-xs text-neutral-600 mt-1">{rep.details}</p>}
                            <p className="text-[11px] text-neutral-400 font-mono-num mt-1">
                              {rep.reporter_email || 'Guest'} · {rep.created_at.slice(0, 16).replace('T', ' ')}
                            </p>
                          </div>
                          <span
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-mono-num font-bold uppercase ${
                              rep.status === 'open'
                                ? 'bg-red-100 text-red-700'
                                : rep.status === 'reviewing'
                                  ? 'bg-amber-100 text-amber-800'
                                  : rep.status === 'resolved'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-neutral-200 text-neutral-700'
                            }`}
                          >
                            {rep.status}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-neutral-100">
                          <input
                            type="text"
                            placeholder={lang === 'ar' ? 'ملاحظة الإدارة...' : 'Admin note...'}
                            value={reportNotes[rep.id] ?? rep.admin_note ?? ''}
                            onChange={(e) => setReportNotes((prev) => ({ ...prev, [rep.id]: e.target.value }))}
                            className="flex-1 min-w-[180px] px-3 py-1.5 text-xs border border-neutral-300 rounded-lg"
                          />
                          {(['reviewing', 'resolved', 'dismissed'] as ReportStatus[]).map((nextSt) => (
                            <button
                              key={nextSt}
                              type="button"
                              onClick={async () => {
                                await apiFetch(`/api/admin/reports/${rep.id}`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({
                                    status: nextSt,
                                    admin_note: reportNotes[rep.id] ?? rep.admin_note ?? '',
                                  }),
                                });
                                loadAllAdminData();
                                pushToast(`Report marked ${nextSt}`, 'success');
                              }}
                              className="px-3 py-1.5 rounded-lg bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-semibold capitalize cursor-pointer"
                            >
                              {nextSt}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                    {filteredReports.length === 0 && (
                      <div className="bg-white rounded-2xl border border-neutral-200 p-10 text-center text-sm text-neutral-500">
                        {t.common.noResults}
                      </div>
                    )}
                  </div>
                  </div>
                  )}

                  {settingsSubTab === 'general' && (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          try {
                            await apiFetch('/api/admin/settings', {
                              method: 'PUT',
                              body: JSON.stringify({
                                platform_name: platformNameEdit,
                                default_language: defaultLangEdit,
                                default_country_code: defaultCountryEdit,
                                default_currency: defaultCurrencyEdit,
                                support_whatsapp: supportWhatsappEdit,
                                low_stock_threshold: Number(lowStockThresholdEdit),
                                story_duration_hours: Number(storyDurationEdit),
                                story_max_video_seconds: Number(storyMaxSecEdit),
                                story_max_file_mb: Number(storyMaxMbEdit),
                                affiliate_min_withdrawal: Number(affMinWithdrawalEdit),
                                affiliate_referral_validity_days: Number(affValidityDaysEdit),
                                enabled_sections: {
                                  market: enabledSectionsEdit.market,
                                  immobilier: enabledSectionsEdit.immobilier,
                                  auto: enabledSectionsEdit.auto,
                                  business: false,
                                },
                              }),
                            });
                            await refreshBootstrap();
                            await loadAllAdminData();
                            pushToast(lang === 'ar' ? 'تم حفظ إعدادات المنصة' : 'Platform settings saved', 'success');
                          } catch (err: any) {
                            pushToast(err.message, 'error');
                          }
                        }}
                        className="lg:col-span-6 bg-white rounded-2xl border border-neutral-200 p-5 md:p-6 space-y-4 h-fit"
                      >
                        <h2 className="text-base font-bold text-[#111111]">{t.admin.settings}</h2>
                        <div>
                          <label className="block text-xs font-medium text-neutral-600 mb-1">
                            {lang === 'ar' ? 'اسم المنصة' : 'Platform Name'}
                          </label>
                          <input
                            type="text"
                            required
                            value={platformNameEdit}
                            onChange={(e) => setPlatformNameEdit(e.target.value)}
                            className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-xl"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-neutral-600 mb-1">
                            {lang === 'ar' ? 'اللغة الافتراضية' : 'Default Language'}
                          </label>
                          <select
                            value={defaultLangEdit}
                            onChange={(e) => setDefaultLangEdit(e.target.value as Language)}
                            className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-xl bg-white"
                          >
                            <option value="ar">العربية (RTL)</option>
                            <option value="fr">Français</option>
                            <option value="en">English</option>
                          </select>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-xs font-medium text-neutral-600 mb-1">
                              {lang === 'ar' ? 'الدولة الافتراضية' : 'Default Country'}
                            </label>
                            <select
                              value={defaultCountryEdit}
                              onChange={(e) => setDefaultCountryEdit(e.target.value)}
                              className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-xl bg-white"
                            >
                              {allCountries.map((c) => (
                                <option key={c.code} value={c.code}>
                                  {c.code}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-neutral-600 mb-1">
                              {lang === 'ar' ? 'العملة الافتراضية' : 'Default Currency'}
                            </label>
                            <select
                              value={defaultCurrencyEdit}
                              onChange={(e) => setDefaultCurrencyEdit(e.target.value)}
                              className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-xl bg-white font-mono-num"
                            >
                              {allCurrencies.map((c) => (
                                <option key={c.code} value={c.code}>
                                  {c.code}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-neutral-600 mb-1">
                            {lang === 'ar' ? 'واتساب الدعم' : 'Support WhatsApp'}
                          </label>
                          <input
                            type="text"
                            dir="ltr"
                            required
                            value={supportWhatsappEdit}
                            onChange={(e) => setSupportWhatsappEdit(e.target.value)}
                            className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-xl font-code text-start"
                          />
                        </div>

                        <div>
                          <label htmlFor="admin-low-stock-threshold" className="block text-xs font-medium text-neutral-600 mb-1">
                            {t.admin.lowStockThreshold}
                          </label>
                          <input
                            id="admin-low-stock-threshold"
                            type="number"
                            min={1}
                            max={500}
                            required
                            value={lowStockThresholdEdit}
                            onChange={(e) => setLowStockThresholdEdit(e.target.value)}
                            className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-xl font-mono-num"
                          />
                        </div>

                        {/* Story Limits Settings */}
                        <div className="pt-3 border-t border-neutral-100 space-y-2.5">
                          <p className="text-xs font-bold text-[#FF5A1F]">
                            {lang === 'ar' ? 'إعدادات القصص (Stories)' : 'Story Settings'}
                          </p>
                          <div className="grid grid-cols-3 gap-2">
                            <div>
                              <label className="block text-[11px] text-neutral-500 mb-1">
                                {lang === 'ar' ? 'مدة القصة (ساعة)' : 'Duration (h)'}
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={168}
                                value={storyDurationEdit}
                                onChange={(e) => setStoryDurationEdit(e.target.value)}
                                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl font-mono-num"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-neutral-500 mb-1">
                                {lang === 'ar' ? 'أقصى فيديو (ث)' : 'Max Video (s)'}
                              </label>
                              <input
                                type="number"
                                min={5}
                                max={120}
                                value={storyMaxSecEdit}
                                onChange={(e) => setStoryMaxSecEdit(e.target.value)}
                                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl font-mono-num"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-neutral-500 mb-1">
                                {lang === 'ar' ? 'أقصى حجم (MB)' : 'Max Size (MB)'}
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={50}
                                value={storyMaxMbEdit}
                                onChange={(e) => setStoryMaxMbEdit(e.target.value)}
                                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl font-mono-num"
                              />
                            </div>
                          </div>
                        </div>

                        {/* Affiliate Program Limits */}
                        <div className="pt-3 border-t border-neutral-100 space-y-2.5" data-testid="admin-affiliate-settings-panel">
                          <p className="text-xs font-bold text-[#FF5A1F]">
                            {lang === 'ar' ? 'إعدادات برنامج الإحالة (Affiliate)' : 'Affiliate Program Limits'}
                          </p>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label htmlFor="admin-aff-min-withdrawal" className="block text-[11px] text-neutral-500 mb-1">
                                {t.affiliatePortal.minWithdrawalLabel} ({defaultCurrencyEdit})
                              </label>
                              <input
                                id="admin-aff-min-withdrawal"
                                data-testid="admin-aff-min-withdrawal"
                                type="number"
                                min={1}
                                max={50000}
                                value={affMinWithdrawalEdit}
                                onChange={(e) => setAffMinWithdrawalEdit(e.target.value)}
                                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl font-mono-num"
                              />
                            </div>
                            <div>
                              <label htmlFor="admin-aff-validity-days" className="block text-[11px] text-neutral-500 mb-1">
                                {t.affiliatePortal.validityDaysLabel} ({t.affiliatePortal.daysUnit})
                              </label>
                              <input
                                id="admin-aff-validity-days"
                                data-testid="admin-aff-validity-days"
                                type="number"
                                min={1}
                                max={3650}
                                value={affValidityDaysEdit}
                                onChange={(e) => setAffValidityDaysEdit(e.target.value)}
                                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl font-mono-num"
                              />
                            </div>
                          </div>
                        </div>

                        {/* Active Platform Sections Controls */}
                        <div className="pt-3 border-t border-neutral-100 space-y-2.5" data-testid="admin-enabled-sections-panel">
                          <p className="text-xs font-bold text-[#FF5A1F]">
                            {lang === 'ar' ? 'الأقسام المفعلة في المنصة' : 'Enabled Platform Sections'}
                          </p>
                          {(
                            [
                              {
                                key: 'market' as const,
                                label: lang === 'ar' ? 'BAZAROOO Market — السوق الإلكتروني والمنتجات' : 'BAZAROOO Market — Marketplace & Stores',
                              },
                              {
                                key: 'immobilier' as const,
                                label: lang === 'ar' ? 'BAZAROOO Immobilier — العقارات' : 'BAZAROOO Immobilier — Real Estate',
                              },
                              {
                                key: 'auto' as const,
                                label: lang === 'ar' ? 'BAZAROOO Auto — السيارات' : 'BAZAROOO Auto — Vehicles',
                              },
                            ] as const
                          ).map((sec) => (
                            <label
                              key={sec.key}
                              className="flex items-center justify-between gap-3 text-xs font-semibold text-[#111111] cursor-pointer"
                            >
                              <span>{sec.label}</span>
                              <input
                                type="checkbox"
                                data-testid={`toggle-section-${sec.key}`}
                                checked={enabledSectionsEdit[sec.key]}
                                onChange={(e) =>
                                  setEnabledSectionsEdit((prev) => ({
                                    ...prev,
                                    [sec.key]: e.target.checked,
                                    business: false,
                                  }))
                                }
                                className="w-4 h-4 accent-[#FF5A1F]"
                              />
                            </label>
                          ))}
                          <p className="text-[11px] text-neutral-400">
                            {lang === 'ar'
                              ? 'قسم BAZAROOO Business (الجملة والموردين) محفوظ داخلياً كقسم مستقبلي غير ظاهر حالياً.'
                              : 'BAZAROOO Business (wholesale/suppliers) stays structurally reserved & hidden for future release.'}
                          </p>
                        </div>

                        <button
                          type="submit"
                          data-testid="admin-save-settings-btn"
                          className="w-full py-2.5 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-bold cursor-pointer"
                        >
                          {t.common.save}
                        </button>
                      </form>

                      <div className="lg:col-span-6 space-y-6">
                        {/* Live Integration & Cloudflare Connectivity Panel */}
                        <div
                          data-testid="admin-live-integrations-card"
                          className="bg-white rounded-2xl border border-neutral-200 p-5 md:p-6 space-y-4"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2">
                              <Wifi className="w-4 h-4 text-[#FF5A1F]" />
                              <h2 className="text-base font-bold text-[#111111]">
                                {lang === 'ar' ? 'حالة الربط الحي وCloudflare' : 'Live Integrations & Cloudflare'}
                              </h2>
                            </div>
                            <button
                              type="button"
                              onClick={handleTestIntegrations}
                              disabled={checkingIntegrations}
                              data-testid="test-live-integrations-btn"
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                            >
                              <RefreshCw className={`w-3.5 h-3.5 ${checkingIntegrations ? 'animate-spin' : ''}`} />
                              <span>{lang === 'ar' ? 'اختبار الاتصال' : 'Test Live Connections'}</span>
                            </button>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                            {[
                              {
                                key: 'r2',
                                label: 'Cloudflare R2',
                                item: integrationStatus?.r2,
                              },
                              {
                                key: 'stream',
                                label: 'Cloudflare Stream',
                                item: integrationStatus?.stream,
                              },
                              {
                                key: 'supabase',
                                label: 'Supabase',
                                item: integrationStatus?.supabase,
                              },
                              {
                                key: 'paypal',
                                label: 'PayPal',
                                item: integrationStatus?.paypal,
                              },
                              {
                                key: 'google',
                                label: 'Google OAuth',
                                item: integrationStatus?.google,
                              },
                            ].map(({ key, label, item }) => {
                              const configured = Boolean(item?.configured);
                              const connected = item?.connected !== undefined ? Boolean(item.connected) : configured;
                              return (
                                <div
                                  key={key}
                                  data-testid={`integration-status-${key}`}
                                  className="p-3 rounded-xl border border-neutral-200 bg-neutral-50 space-y-1"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-bold text-[#111111]">{label}</span>
                                    <span
                                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                        configured && connected
                                          ? 'bg-emerald-100 text-emerald-800'
                                          : configured
                                            ? 'bg-amber-100 text-amber-800'
                                            : 'bg-neutral-200 text-neutral-700'
                                      }`}
                                    >
                                      {configured && connected
                                        ? lang === 'ar' ? 'متصل' : 'Connected'
                                        : configured
                                          ? lang === 'ar' ? 'مهيأ (تحقق)' : 'Configured (Unreachable)'
                                          : lang === 'ar' ? 'غير مضبوط' : 'Not Configured'}
                                    </span>
                                  </div>
                                  <p dir="ltr" className="text-[11px] text-neutral-500 leading-snug break-words text-start">
                                    {item?.detail ||
                                      (item?.mode
                                        ? `Mode: ${item.mode}${item.callbackUrl ? ` · ${item.callbackUrl}` : ''}`
                                        : lang === 'ar'
                                          ? 'انقر لاختبار الاتصال'
                                          : 'Click Test Live Connections')}
                                  </p>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {settingsSubTab === 'audit' && (
                    <div className="space-y-6">
                      <div className="bg-white rounded-2xl border border-neutral-200 overflow-x-auto">
                        <table className="w-full text-xs text-start">
                          <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                            <tr>
                              <th className="p-3 text-start">Timestamp</th>
                              <th className="p-3 text-start">Admin</th>
                              <th className="p-3 text-start">Action</th>
                              <th className="p-3 text-start">Target</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-neutral-100">
                            {auditLogs.map((log) => (
                              <tr key={log.id}>
                                <td className="p-3 font-mono-num">{log.created_at.slice(0, 19).replace('T', ' ')}</td>
                                <td className="p-3 font-mono-num">{log.admin_email}</td>
                                <td className="p-3 font-mono-num font-bold">{log.action}</td>
                                <td className="p-3 font-mono-num">
                                  {log.target_type} {log.target_id ? `(${log.target_id.slice(0, 8)})` : ''}
                                </td>
                              </tr>
                            ))}
                            {auditLogs.length === 0 && (
                              <tr>
                                <td colSpan={4} className="p-8 text-center text-neutral-500">
                                  {t.common.noResults}
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* 7. AFFILIATE SUBSCRIPTION COMMISSION RULES, APPROVALS & LEDGER */}
              {section === 'affiliate' && (
                <div className="space-y-6" data-testid="admin-affiliate-section">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-extrabold text-[#111111]">{t.admin.affiliate}</h2>
                      <p className="text-xs text-neutral-500 mt-0.5">
                        {lang === 'ar'
                          ? 'إعدادات العمولات على اشتراكات البائعين فقط، سجل العمولات، طلبات السحب، واعتماد حسابات المسوقين'
                          : 'Configure subscription-only merchant recruitment commissions, review ledger records, and approve affiliate accounts'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => loadAffiliateOverview()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-neutral-200 bg-white text-xs font-semibold hover:bg-neutral-50 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      {lang === 'ar' ? 'تحديث' : 'Refresh'}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 border-b border-neutral-200 pb-3">
                    <button
                      type="button"
                      data-testid="admin-affiliate-subtab-rules_ledger"
                      onClick={() => setAffiliateSubTab('rules_ledger')}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                        affiliateSubTab === 'rules_ledger'
                          ? 'bg-[#111111] text-white'
                          : 'bg-white border border-neutral-200 text-neutral-700 hover:bg-neutral-100'
                      }`}
                    >
                      {lang === 'ar' ? 'القواعد والعمولات والسحوبات' : 'Rules, Ledger & Payouts'}
                    </button>
                    <button
                      type="button"
                      data-testid="admin-affiliate-subtab-approvals"
                      onClick={() => setAffiliateSubTab('approvals')}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                        affiliateSubTab === 'approvals'
                          ? 'bg-[#111111] text-white'
                          : 'bg-white border border-neutral-200 text-neutral-700 hover:bg-neutral-100'
                      }`}
                    >
                      {lang === 'ar' ? 'اعتماد وإدارة المسوقين' : 'Affiliate Accounts & Approvals'}
                    </button>
                  </div>

                  {affiliateSubTab === 'approvals' ? (
                    <AdminMasterModules
                      section="affiliates"
                      allCountries={allCountries}
                      allCurrencies={allCurrencies}
                      categories={categories}
                      allProducts={products}
                      onRefreshParent={loadAllAdminData}
                    />
                  ) : (
                    <>
                  {/* Financial KPIs */}
                  <div
                    className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
                    data-testid="admin-affiliate-financials"
                  >
                    <div className="bg-white rounded-2xl border border-neutral-200 p-4">
                      <p className="text-[11px] font-semibold text-neutral-500">
                        {lang === 'ar' ? 'إجمالي مصاريف العمولات' : 'Total Commission Expenses'}
                      </p>
                      <p className="text-xl font-extrabold font-mono-num text-[#111111] mt-1">
                        {formatMoney(
                          affOverview?.financials.totalCommissionExpenses || 0,
                          affOverview?.financials.currency || defaultCur,
                          allCurrencies,
                          lang
                        )}
                      </p>
                    </div>
                    <div className="bg-white rounded-2xl border border-neutral-200 p-4">
                      <p className="text-[11px] font-semibold text-neutral-500">
                        {lang === 'ar' ? 'مصاريف هذا الشهر' : 'This Month Expenses'}
                      </p>
                      <p className="text-xl font-extrabold font-mono-num text-[#FF5A1F] mt-1">
                        {formatMoney(
                          affOverview?.financials.thisMonthCommissionExpenses || 0,
                          affOverview?.financials.currency || defaultCur,
                          allCurrencies,
                          lang
                        )}
                      </p>
                    </div>
                    <div className="bg-white rounded-2xl border border-neutral-200 p-4">
                      <p className="text-[11px] font-semibold text-neutral-500">
                        {lang === 'ar' ? 'الأرصدة المستحقة للمسوقين' : 'Outstanding Affiliate Balances'}
                      </p>
                      <p className="text-xl font-extrabold font-mono-num text-emerald-700 mt-1">
                        {formatMoney(
                          affOverview?.financials.outstandingAffiliateBalances || 0,
                          affOverview?.financials.currency || defaultCur,
                          allCurrencies,
                          lang
                        )}
                      </p>
                    </div>
                    <div className="bg-white rounded-2xl border border-neutral-200 p-4">
                      <p className="text-[11px] font-semibold text-neutral-500">
                        {lang === 'ar' ? 'طلبات السحب المعلقة' : 'Pending Withdrawals'}
                      </p>
                      <p className="text-xl font-extrabold font-mono-num text-amber-700 mt-1">
                        {formatMoney(
                          affOverview?.financials.pendingWithdrawalsAmount || 0,
                          affOverview?.financials.currency || defaultCur,
                          allCurrencies,
                          lang
                        )}
                        <span className="text-xs font-normal text-neutral-500 ms-1.5">
                          ({affOverview?.financials.pendingWithdrawalsCount || 0})
                        </span>
                      </p>
                    </div>
                  </div>

                  {/* Commission Rules Configuration (Subscription-Only) */}
                  <div className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-neutral-100">
                      <div>
                        <h3 className="text-sm font-extrabold text-[#111111]">
                          {lang === 'ar' ? 'قواعد عمولات اشتراكات البائعين' : 'Merchant Subscription Commission Rules'}
                        </h3>
                        <p className="text-[11px] text-neutral-500 mt-0.5">
                          {lang === 'ar'
                            ? 'تحتسب العمولات حصراً من اشتراكات المتاجر الجديدة (والتجديدات عند تفعيل خيار التجديد).'
                            : 'Commissions apply exclusively to merchant subscriptions (and renewals when Apply to Renewals is enabled).'}
                        </p>
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-start" data-testid="affiliate-rules-table">
                        <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                          <tr>
                            <th className="p-3 text-start">{lang === 'ar' ? 'الباقة' : 'Subscription Plan'}</th>
                            <th className="p-3 text-start">{lang === 'ar' ? 'الدورة' : 'Interval'}</th>
                            <th className="p-3 text-start">{lang === 'ar' ? 'النوع' : 'Type'}</th>
                            <th className="p-3 text-start">{lang === 'ar' ? 'القيمة' : 'Value'}</th>
                            <th className="p-3 text-start">{lang === 'ar' ? 'العملة' : 'Currency'}</th>
                            <th className="p-3 text-start">{lang === 'ar' ? 'التجديدات' : 'Renewals'}</th>
                            <th className="p-3 text-start">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                            <th className="p-3 text-start">{lang === 'ar' ? 'إجراء' : 'Action'}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100">
                          {(affOverview?.rules || []).map((rule) => {
                            const isEditingRule = editingRuleId === rule.id;
                            const targetLabel = rule.plan
                              ? getLocalizedText(lang, rule.plan.name_ar, rule.plan.name_fr, rule.plan.name_en)
                              : rule.plan_id;
                            const appliesRenewals = rule.apply_to_renewals !== false;
                            return (
                              <tr key={rule.id} data-testid={`affiliate-rule-row-${rule.id}`}>
                                <td className="p-3 font-bold text-[#111111]">
                                  <span>{targetLabel}</span>
                                  {rule.plan?.code && (
                                    <span className="inline-block ms-2 px-1.5 py-0.5 rounded bg-orange-50 text-[10px] font-mono-num font-bold text-[#FF5A1F]">
                                      {rule.plan.code}
                                    </span>
                                  )}
                                </td>
                                <td className="p-3 font-mono-num">
                                  {isEditingRule ? (
                                    <select
                                      value={editRuleInterval}
                                      onChange={(e) => setEditRuleInterval(e.target.value as BillingInterval | 'all')}
                                      className="px-2 py-1 border border-neutral-300 rounded-lg bg-white"
                                    >
                                      <option value="monthly">monthly</option>
                                      <option value="annual">annual</option>
                                      <option value="all">all</option>
                                    </select>
                                  ) : (
                                    rule.billing_interval
                                  )}
                                </td>
                                <td className="p-3 font-mono-num">
                                  {isEditingRule ? (
                                    <select
                                      value={editRuleType}
                                      onChange={(e) => setEditRuleType(e.target.value as CommissionRuleType)}
                                      className="px-2 py-1 border border-neutral-300 rounded-lg bg-white"
                                    >
                                      <option value="fixed">fixed</option>
                                      <option value="percentage">percentage</option>
                                    </select>
                                  ) : (
                                    rule.commission_type
                                  )}
                                </td>
                                <td className="p-3 font-mono-num font-bold">
                                  {isEditingRule ? (
                                    <input
                                      type="number"
                                      step="0.01"
                                      min="0"
                                      value={editRuleValue}
                                      onChange={(e) => setEditRuleValue(e.target.value)}
                                      className="w-24 px-2 py-1 border border-neutral-300 rounded-lg font-mono-num"
                                      data-testid={`edit-rule-value-${rule.id}`}
                                    />
                                  ) : rule.commission_type === 'percentage' ? (
                                    `${rule.commission_value}%`
                                  ) : (
                                    `${rule.commission_value} ${rule.currency_code}`
                                  )}
                                </td>
                                <td className="p-3 font-mono-num">
                                  {isEditingRule ? (
                                    <select
                                      value={editRuleCurrency}
                                      onChange={(e) => setEditRuleCurrency(e.target.value)}
                                      className="px-2 py-1 border border-neutral-300 rounded-lg bg-white"
                                    >
                                      {allCurrencies.map((c) => (
                                        <option key={c.code} value={c.code}>
                                          {c.code}
                                        </option>
                                      ))}
                                    </select>
                                  ) : (
                                    rule.currency_code
                                  )}
                                </td>
                                <td className="p-3">
                                  {isEditingRule ? (
                                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        data-testid={`edit-rule-renewals-${rule.id}`}
                                        checked={editRuleApplyRenewals}
                                        onChange={(e) => setEditRuleApplyRenewals(e.target.checked)}
                                      />
                                      <span>{editRuleApplyRenewals ? (lang === 'ar' ? 'تشمل التجديد' : 'Yes') : (lang === 'ar' ? 'أول دفع فقط' : 'First Only')}</span>
                                    </label>
                                  ) : (
                                    <button
                                      type="button"
                                      data-testid={`toggle-rule-renewals-${rule.id}`}
                                      onClick={async () => {
                                        try {
                                          await apiFetch(`/api/admin/affiliate/rules/${rule.id}`, {
                                            method: 'PUT',
                                            body: JSON.stringify({ apply_to_renewals: !appliesRenewals }),
                                          });
                                          await loadAffiliateOverview();
                                          pushToast(
                                            lang === 'ar' ? 'تم تحديث قاعدة التجديدات' : 'Renewal setting updated',
                                            'success'
                                          );
                                        } catch (err: any) {
                                          pushToast(err.message, 'error');
                                        }
                                      }}
                                      className={`px-2 py-0.5 rounded-lg font-semibold cursor-pointer ${
                                        appliesRenewals
                                          ? 'bg-orange-100 text-[#FF5A1F]'
                                          : 'bg-neutral-100 text-neutral-700'
                                      }`}
                                    >
                                      {appliesRenewals
                                        ? lang === 'ar' ? 'أول دفع + تجديد' : 'First + Renewals'
                                        : lang === 'ar' ? 'أول دفع فقط' : 'First Payment Only'}
                                    </button>
                                  )}
                                </td>
                                <td className="p-3">
                                  {isEditingRule ? (
                                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={editRuleActive}
                                        onChange={(e) => setEditRuleActive(e.target.checked)}
                                      />
                                      <span>{editRuleActive ? 'Active' : 'Paused'}</span>
                                    </label>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        try {
                                          await apiFetch(`/api/admin/affiliate/rules/${rule.id}`, {
                                            method: 'PUT',
                                            body: JSON.stringify({ is_active: !rule.is_active }),
                                          });
                                          await loadAffiliateOverview();
                                          pushToast(lang === 'ar' ? 'تم تحديث حالة القاعدة' : 'Rule status updated', 'success');
                                        } catch (err: any) {
                                          pushToast(err.message, 'error');
                                        }
                                      }}
                                      className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                                        rule.is_active
                                          ? 'bg-emerald-100 text-emerald-800'
                                          : 'bg-neutral-200 text-neutral-700'
                                      }`}
                                    >
                                      {rule.is_active ? (lang === 'ar' ? 'مفعلة' : 'Active') : lang === 'ar' ? 'معطلة' : 'Paused'}
                                    </button>
                                  )}
                                </td>
                                <td className="p-3">
                                  {isEditingRule ? (
                                    <div className="flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        data-testid={`save-rule-edit-${rule.id}`}
                                        onClick={async () => {
                                          try {
                                            await apiFetch(`/api/admin/affiliate/rules/${rule.id}`, {
                                              method: 'PUT',
                                              body: JSON.stringify({
                                                billing_interval: editRuleInterval,
                                                commission_type: editRuleType,
                                                commission_value: Number(editRuleValue),
                                                currency_code: editRuleCurrency,
                                                apply_to_renewals: editRuleApplyRenewals,
                                                is_active: editRuleActive,
                                              }),
                                            });
                                            setEditingRuleId(null);
                                            await loadAffiliateOverview();
                                            pushToast(lang === 'ar' ? 'تم حفظ قاعدة العمولة' : 'Commission rule updated', 'success');
                                          } catch (err: any) {
                                            pushToast(err.message, 'error');
                                          }
                                        }}
                                        className="px-2.5 py-1 rounded-lg bg-[#FF5A1F] text-white font-bold cursor-pointer"
                                      >
                                        {t.common.save}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setEditingRuleId(null)}
                                        className="px-2.5 py-1 rounded-lg border border-neutral-200 font-semibold cursor-pointer"
                                      >
                                        {t.common.cancel}
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      data-testid={`edit-rule-btn-${rule.id}`}
                                      onClick={() => {
                                        setEditingRuleId(rule.id);
                                        setEditRuleInterval(rule.billing_interval);
                                        setEditRuleType(rule.commission_type);
                                        setEditRuleValue(String(rule.commission_value));
                                        setEditRuleCurrency(rule.currency_code);
                                        setEditRuleApplyRenewals(rule.apply_to_renewals !== false);
                                        setEditRuleActive(rule.is_active);
                                      }}
                                      className="px-2.5 py-1 rounded-lg border border-neutral-200 hover:bg-neutral-50 font-semibold cursor-pointer"
                                    >
                                      {t.common.edit}
                                    </button>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Add / Upsert Subscription Rule Form */}
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        setSavingRule(true);
                        try {
                          const targetPlanId = newRulePlanId || bootstrap?.plans?.[0]?.id || '';
                          await apiFetch('/api/admin/affiliate/rules', {
                            method: 'POST',
                            body: JSON.stringify({
                              scope: 'subscription',
                              plan_id: targetPlanId,
                              billing_interval: newRuleInterval,
                              commission_type: newRuleType,
                              commission_value: Number(newRuleValue),
                              currency_code: newRuleCurrency,
                              apply_to_renewals: newRuleApplyRenewals,
                              is_active: newRuleActive,
                            }),
                          });
                          await loadAffiliateOverview();
                          pushToast(lang === 'ar' ? 'تم حفظ قاعدة العمولة' : 'Commission rule saved', 'success');
                        } catch (err: any) {
                          pushToast(err.message, 'error');
                        } finally {
                          setSavingRule(false);
                        }
                      }}
                      className="pt-4 border-t border-neutral-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end text-xs"
                    >
                      <div className="lg:col-span-3">
                        <label className="block text-neutral-500 mb-1">{lang === 'ar' ? 'الباقة' : 'Subscription Plan'}</label>
                        <select
                          value={newRulePlanId || bootstrap?.plans?.[0]?.id || ''}
                          onChange={(e) => setNewRulePlanId(e.target.value)}
                          className="w-full px-3 py-2 border border-neutral-300 rounded-xl bg-white"
                        >
                          {(bootstrap?.plans || []).map((p) => (
                            <option key={p.id} value={p.id}>
                              {getLocalizedText(lang, p.name_ar, p.name_fr, p.name_en)}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="lg:col-span-2">
                        <label className="block text-neutral-500 mb-1">{lang === 'ar' ? 'الدورة' : 'Interval'}</label>
                        <select
                          value={newRuleInterval}
                          onChange={(e) => setNewRuleInterval(e.target.value as BillingInterval | 'all')}
                          className="w-full px-3 py-2 border border-neutral-300 rounded-xl bg-white"
                        >
                          <option value="monthly">{lang === 'ar' ? 'شهري' : 'Monthly'}</option>
                          <option value="annual">{lang === 'ar' ? 'سنوي' : 'Annual'}</option>
                          <option value="all">{lang === 'ar' ? 'الكل' : 'All'}</option>
                        </select>
                      </div>
                      <div className="lg:col-span-2">
                        <label className="block text-neutral-500 mb-1">{lang === 'ar' ? 'نوع العمولة' : 'Type'}</label>
                        <select
                          value={newRuleType}
                          onChange={(e) => setNewRuleType(e.target.value as CommissionRuleType)}
                          className="w-full px-3 py-2 border border-neutral-300 rounded-xl bg-white"
                        >
                          <option value="fixed">{lang === 'ar' ? 'مبلغ ثابت' : 'Fixed Amount'}</option>
                          <option value="percentage">{lang === 'ar' ? 'نسبة مئوية (%)' : 'Percentage (%)'}</option>
                        </select>
                      </div>
                      <div className="lg:col-span-1">
                        <label className="block text-neutral-500 mb-1">{lang === 'ar' ? 'القيمة' : 'Value'}</label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          required
                          value={newRuleValue}
                          onChange={(e) => setNewRuleValue(e.target.value)}
                          className="w-full px-2.5 py-2 border border-neutral-300 rounded-xl font-mono-num"
                        />
                      </div>
                      <div className="lg:col-span-1">
                        <label className="block text-neutral-500 mb-1">{lang === 'ar' ? 'العملة' : 'Currency'}</label>
                        <select
                          value={newRuleCurrency}
                          onChange={(e) => setNewRuleCurrency(e.target.value)}
                          className="w-full px-2 py-2 border border-neutral-300 rounded-xl bg-white font-mono-num"
                        >
                          {allCurrencies.map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.code}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="lg:col-span-2 pb-2">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-[#111111]">
                          <input
                            type="checkbox"
                            data-testid="new-rule-apply-renewals"
                            checked={newRuleApplyRenewals}
                            onChange={(e) => setNewRuleApplyRenewals(e.target.checked)}
                          />
                          <span>{lang === 'ar' ? 'تطبق على التجديدات' : 'Apply to renewals'}</span>
                        </label>
                      </div>
                      <div className="lg:col-span-1">
                        <button
                          type="submit"
                          disabled={savingRule}
                          data-testid="save-affiliate-rule-btn"
                          className="w-full py-2 px-3 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
                        >
                          {lang === 'ar' ? 'حفظ' : 'Save'}
                        </button>
                      </div>
                    </form>
                  </div>

                  {/* Commissions Ledger */}
                  <div className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h3 className="text-sm font-extrabold text-[#111111]">
                        {lang === 'ar' ? 'سجل العمولات المتكررة' : 'Recurring Commissions Ledger'}
                      </h3>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <input
                          type="search"
                          value={affQuery}
                          onChange={(e) => setAffQuery(e.target.value)}
                          placeholder={lang === 'ar' ? 'بحث بالمسوق أو البائع...' : 'Search affiliate or seller...'}
                          className="px-3 py-1.5 border border-neutral-300 rounded-xl"
                        />
                        <select
                          value={affCountryFilter}
                          onChange={(e) => setAffCountryFilter(e.target.value)}
                          className="px-2.5 py-1.5 border border-neutral-300 rounded-xl bg-white"
                        >
                          <option value="all">{lang === 'ar' ? 'كل الدول' : 'All Countries'}</option>
                          {allCountries.map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.code} — {c.name_en}
                            </option>
                          ))}
                        </select>
                        <select
                          value={affPlanFilter}
                          onChange={(e) => setAffPlanFilter(e.target.value)}
                          className="px-2.5 py-1.5 border border-neutral-300 rounded-xl bg-white"
                        >
                          <option value="all">{lang === 'ar' ? 'كل الباقات' : 'All Plans'}</option>
                          {(bootstrap?.plans || []).map((p) => (
                            <option key={p.id} value={p.id}>
                              {getLocalizedText(lang, p.name_ar, p.name_fr, p.name_en)}
                            </option>
                          ))}
                        </select>
                        <select
                          value={affStatusFilter}
                          onChange={(e) => setAffStatusFilter(e.target.value)}
                          className="px-2.5 py-1.5 border border-neutral-300 rounded-xl bg-white"
                        >
                          <option value="all">{lang === 'ar' ? 'كل الحالات' : 'All Statuses'}</option>
                          <option value="pending">pending</option>
                          <option value="approved">approved</option>
                          <option value="paid">paid</option>
                          <option value="rejected">rejected</option>
                          <option value="reversed">reversed</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => loadAffiliateOverview()}
                          className="px-3 py-1.5 rounded-xl bg-[#111111] text-white font-semibold cursor-pointer"
                        >
                          {lang === 'ar' ? 'تصفية' : 'Filter'}
                        </button>
                      </div>
                    </div>

                    {rejectingCommissionId && (
                      <div className="p-3 bg-red-50 border border-red-200 rounded-xl flex flex-wrap items-center gap-2 text-xs">
                        <input
                          type="text"
                          value={commissionRejectReason}
                          onChange={(e) => setCommissionRejectReason(e.target.value)}
                          placeholder={lang === 'ar' ? 'سبب رفض العمولة (مطلوب)...' : 'Rejection reason (required)...'}
                          className="flex-1 min-w-[200px] px-3 py-1.5 border border-red-300 rounded-lg bg-white"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            if (!commissionRejectReason.trim()) {
                              pushToast(lang === 'ar' ? 'يرجى كتابة سبب الرفض' : 'Rejection reason is required', 'error');
                              return;
                            }
                            try {
                              await apiFetch(`/api/admin/affiliate/commissions/${rejectingCommissionId}`, {
                                method: 'PATCH',
                                body: JSON.stringify({
                                  status: 'rejected',
                                  rejection_reason: commissionRejectReason.trim(),
                                }),
                              });
                              setRejectingCommissionId(null);
                              setCommissionRejectReason('');
                              await loadAffiliateOverview();
                              await loadAllAdminData();
                              pushToast(lang === 'ar' ? 'تم رفض العمولة' : 'Commission rejected', 'success');
                            } catch (err: any) {
                              pushToast(err.message, 'error');
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-bold cursor-pointer"
                        >
                          {lang === 'ar' ? 'تأكيد الرفض' : 'Confirm Reject'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRejectingCommissionId(null);
                            setCommissionRejectReason('');
                          }}
                          className="px-3 py-1.5 rounded-lg border border-neutral-200 bg-white font-semibold cursor-pointer"
                        >
                          {t.common.cancel}
                        </button>
                      </div>
                    )}

                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-start" data-testid="admin-commissions-table">
                        <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                          <tr>
                            <th className="p-3 text-start">{lang === 'ar' ? 'التاريخ' : 'Date'}</th>
                            <th className="p-3 text-start">{lang === 'ar' ? 'المسوق' : 'Affiliate'}</th>
                            <th className="p-3 text-start">{lang === 'ar' ? 'البائع' : 'Seller'}</th>
                            <th className="p-3 text-start">{lang === 'ar' ? 'الباقة' : 'Plan'}</th>
                            <th className="p-3 text-start">{lang === 'ar' ? 'التجديد' : 'Renewal #'}</th>
                            <th className="p-3 text-start">{lang === 'ar' ? 'الدفع' : 'Payment'}</th>
                            <th className="p-3 text-start">{lang === 'ar' ? 'العمولة' : 'Commission'}</th>
                            <th className="p-3 text-start">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                            <th className="p-3 text-start">{lang === 'ar' ? 'إجراء' : 'Action'}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100">
                          {(affOverview?.commissions || []).map((c) => {
                            const isReversal = Boolean(c.reversal_of_commission_id) || c.status === 'reversed';
                            return (
                              <tr key={c.id} data-testid={`admin-commission-row-${c.id}`}>
                                <td className="p-3 font-mono-num whitespace-nowrap">
                                  {(c.payment_date || c.created_at).slice(0, 10)}
                                </td>
                                <td className="p-3">
                                  <p className="font-bold text-[#111111]">{c.affiliate_name}</p>
                                  <p className="text-[11px] text-neutral-500">{c.affiliate_email}</p>
                                </td>
                                <td className="p-3">
                                  <p className="font-semibold text-[#111111]">{c.seller_name}</p>
                                  <p className="text-[11px] text-neutral-500">
                                    {c.seller_email} {c.seller_country ? `· ${c.seller_country}` : ''}
                                  </p>
                                </td>
                                <td className="p-3">
                                  <p className="font-semibold">{c.plan_name}</p>
                                  <p className="text-[11px] font-mono-num text-neutral-500">
                                    {c.billing_interval}
                                  </p>
                                </td>
                                <td className="p-3 font-mono-num">
                                  <span
                                    className={`px-2 py-0.5 rounded-md font-bold ${
                                      c.renewal_number >= 2
                                        ? 'bg-orange-100 text-[#FF5A1F]'
                                        : 'bg-neutral-100 text-neutral-700'
                                    }`}
                                  >
                                    #{c.renewal_number}
                                  </span>
                                </td>
                                <td className="p-3 font-mono-num whitespace-nowrap">
                                  {formatMoney(c.payment_amount, c.payment_currency, allCurrencies, lang)}
                                </td>
                                <td className="p-3 font-mono-num font-bold whitespace-nowrap">
                                  <span
                                    className={
                                      c.commission_amount < 0
                                        ? 'text-red-600'
                                        : c.status === 'reversed'
                                          ? 'line-through text-neutral-400'
                                          : 'text-emerald-700'
                                    }
                                  >
                                    {c.commission_amount > 0 ? '+' : ''}
                                    {formatMoney(c.commission_amount, c.commission_currency, allCurrencies, lang)}
                                  </span>
                                  <p className="text-[10px] font-normal text-neutral-500">
                                    {c.commission_type_snapshot === 'percentage'
                                      ? `${c.commission_rate_snapshot}%`
                                      : `fixed ${c.commission_rate_snapshot}`}
                                  </p>
                                </td>
                                <td className="p-3">
                                  <span
                                    className={`px-2 py-0.5 rounded-md font-semibold ${
                                      c.status === 'approved' || c.status === 'paid'
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : c.status === 'pending'
                                          ? 'bg-amber-100 text-amber-800'
                                          : 'bg-red-100 text-red-700'
                                    }`}
                                  >
                                    {c.status}
                                  </span>
                                  {c.rejection_reason && (
                                    <p className="text-[10px] text-red-600 mt-0.5 max-w-[160px]">{c.rejection_reason}</p>
                                  )}
                                </td>
                                <td className="p-3">
                                  {!isReversal ? (
                                    <div className="flex flex-wrap gap-1.5">
                                      {c.status !== 'approved' && c.status !== 'paid' && (
                                        <button
                                          type="button"
                                          data-testid={`approve-commission-${c.id}`}
                                          onClick={async () => {
                                            try {
                                              await apiFetch(`/api/admin/affiliate/commissions/${c.id}`, {
                                                method: 'PATCH',
                                                body: JSON.stringify({ status: 'approved' }),
                                              });
                                              await loadAffiliateOverview();
                                              await loadAllAdminData();
                                              pushToast(lang === 'ar' ? 'تمت الموافقة على العمولة' : 'Commission approved', 'success');
                                            } catch (err: any) {
                                              pushToast(err.message, 'error');
                                            }
                                          }}
                                          className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                                        >
                                          {lang === 'ar' ? 'موافقة' : 'Approve'}
                                        </button>
                                      )}
                                      {c.status !== 'rejected' && (
                                        <button
                                          type="button"
                                          data-testid={`reject-commission-${c.id}`}
                                          onClick={() => {
                                            setRejectingCommissionId(c.id);
                                            setCommissionRejectReason('');
                                          }}
                                          className="px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 font-semibold cursor-pointer"
                                        >
                                          {lang === 'ar' ? 'رفض' : 'Reject'}
                                        </button>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="text-neutral-400">—</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                          {(affOverview?.commissions || []).length === 0 && (
                            <tr>
                              <td colSpan={9} className="p-8 text-center text-neutral-500">
                                {t.common.noResults}
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Affiliate Withdrawal Requests */}
                  <div className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-4">
                    <h3 className="text-sm font-extrabold text-[#111111]">
                      {lang === 'ar' ? 'طلبات سحب أرباح المسوقين' : 'Affiliate Withdrawal Requests'}
                    </h3>

                    {rejectingWithdrawalId && (
                      <div className="p-3 bg-red-50 border border-red-200 rounded-xl flex flex-wrap items-center gap-2 text-xs">
                        <input
                          type="text"
                          value={withdrawalRejectReason}
                          onChange={(e) => setWithdrawalRejectReason(e.target.value)}
                          placeholder={lang === 'ar' ? 'سبب رفض طلب السحب (مطلوب)...' : 'Withdrawal rejection reason (required)...'}
                          className="flex-1 min-w-[200px] px-3 py-1.5 border border-red-300 rounded-lg bg-white"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            if (!withdrawalRejectReason.trim()) {
                              pushToast(lang === 'ar' ? 'يرجى كتابة سبب الرفض' : 'Rejection reason is required', 'error');
                              return;
                            }
                            try {
                              await apiFetch(`/api/admin/affiliate/withdrawals/${rejectingWithdrawalId}`, {
                                method: 'PATCH',
                                body: JSON.stringify({
                                  status: 'rejected',
                                  rejection_reason: withdrawalRejectReason.trim(),
                                }),
                              });
                              setRejectingWithdrawalId(null);
                              setWithdrawalRejectReason('');
                              await loadAffiliateOverview();
                              await loadAllAdminData();
                              pushToast(lang === 'ar' ? 'تم رفض طلب السحب' : 'Withdrawal rejected', 'success');
                            } catch (err: any) {
                              pushToast(err.message, 'error');
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-bold cursor-pointer"
                        >
                          {lang === 'ar' ? 'تأكيد الرفض' : 'Confirm Reject'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRejectingWithdrawalId(null);
                            setWithdrawalRejectReason('');
                          }}
                          className="px-3 py-1.5 rounded-lg border border-neutral-200 bg-white font-semibold cursor-pointer"
                        >
                          {t.common.cancel}
                        </button>
                      </div>
                    )}

                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-start" data-testid="admin-withdrawals-table">
                        <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                          <tr>
                            <th className="p-3 text-start">{lang === 'ar' ? 'التاريخ' : 'Date'}</th>
                            <th className="p-3 text-start">{lang === 'ar' ? 'المسوق' : 'Affiliate'}</th>
                            <th className="p-3 text-start">{lang === 'ar' ? 'المبلغ' : 'Amount'}</th>
                            <th className="p-3 text-start">{lang === 'ar' ? 'الطريقة والتفاصيل' : 'Method & Details'}</th>
                            <th className="p-3 text-start">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                            <th className="p-3 text-start">{lang === 'ar' ? 'إجراء' : 'Action'}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100">
                          {(affOverview?.withdrawals || []).map((w) => (
                            <tr key={w.id} data-testid={`admin-withdrawal-row-${w.id}`}>
                              <td className="p-3 font-mono-num whitespace-nowrap">{w.created_at.slice(0, 10)}</td>
                              <td className="p-3">
                                <p className="font-bold text-[#111111]">{w.affiliate_name}</p>
                                <p className="text-[11px] text-neutral-500">{w.affiliate_email}</p>
                              </td>
                              <td className="p-3 font-mono-num font-bold whitespace-nowrap">
                                {formatMoney(w.amount, w.currency_code, allCurrencies, lang)}
                              </td>
                              <td className="p-3">
                                <p className="font-semibold">{w.payout_method}</p>
                                <p className="text-[11px] text-neutral-500">{w.payout_details}</p>
                              </td>
                              <td className="p-3">
                                <span
                                  className={`px-2 py-0.5 rounded-md font-semibold ${
                                    w.status === 'paid'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : w.status === 'approved'
                                        ? 'bg-sky-100 text-sky-800'
                                        : w.status === 'pending'
                                          ? 'bg-amber-100 text-amber-800'
                                          : 'bg-red-100 text-red-700'
                                  }`}
                                >
                                  {w.status}
                                </span>
                                {w.rejection_reason && (
                                  <p className="text-[10px] text-red-600 mt-0.5">{w.rejection_reason}</p>
                                )}
                              </td>
                              <td className="p-3">
                                {w.status !== 'paid' && w.status !== 'rejected' ? (
                                  <div className="flex flex-wrap gap-1.5">
                                    {w.status === 'pending' && (
                                      <button
                                        type="button"
                                        data-testid={`approve-withdrawal-${w.id}`}
                                        onClick={async () => {
                                          try {
                                            await apiFetch(`/api/admin/affiliate/withdrawals/${w.id}`, {
                                              method: 'PATCH',
                                              body: JSON.stringify({ status: 'approved' }),
                                            });
                                            await loadAffiliateOverview();
                                            await loadAllAdminData();
                                            pushToast(lang === 'ar' ? 'تمت الموافقة على السحب' : 'Withdrawal approved', 'success');
                                          } catch (err: any) {
                                            pushToast(err.message, 'error');
                                          }
                                        }}
                                        className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-bold cursor-pointer"
                                      >
                                        {lang === 'ar' ? 'موافقة' : 'Approve'}
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      data-testid={`pay-withdrawal-${w.id}`}
                                      onClick={async () => {
                                        try {
                                          await apiFetch(`/api/admin/affiliate/withdrawals/${w.id}`, {
                                            method: 'PATCH',
                                            body: JSON.stringify({ status: 'paid' }),
                                          });
                                          await loadAffiliateOverview();
                                          await loadAllAdminData();
                                          pushToast(lang === 'ar' ? 'تم تعليم السحب كمدفوع' : 'Withdrawal marked paid', 'success');
                                        } catch (err: any) {
                                          pushToast(err.message, 'error');
                                        }
                                      }}
                                      className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                                    >
                                      {lang === 'ar' ? 'تم الدفع' : 'Mark Paid'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setRejectingWithdrawalId(w.id);
                                        setWithdrawalRejectReason('');
                                      }}
                                      className="px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 font-semibold cursor-pointer"
                                    >
                                      {lang === 'ar' ? 'رفض' : 'Reject'}
                                    </button>
                                  </div>
                                ) : (
                                  <span className="text-neutral-400">—</span>
                                )}
                              </td>
                            </tr>
                          ))}
                          {(affOverview?.withdrawals || []).length === 0 && (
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
                    </>
                  )}
                </div>
              )}

            </>
          )}
        </div>
      </div>

      {/* Edit Store Modal (Admin) */}
      {editingStore && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setEditingStore(null)}
        >
          <form
            onSubmit={handleSaveEditedStore}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 border border-neutral-200 shadow-2xl"
          >
            <h3 className="text-lg font-extrabold text-[#111111]">
              {lang === 'ar' ? 'تعديل بيانات المتجر' : 'Edit Store'}
            </h3>
            <div>
              <label className="block text-xs font-medium text-neutral-600 mb-1">
                {lang === 'ar' ? 'اسم المتجر' : 'Store Name'}
              </label>
              <input
                type="text"
                required
                value={editStoreName}
                onChange={(e) => setEditStoreName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-600 mb-1">
                URL Slug (/store/...)
              </label>
              <input
                type="text"
                required
                dir="ltr"
                value={editStoreSlug}
                onChange={(e) => setEditStoreSlug(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl font-code"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-neutral-600 mb-1">{t.common.country}</label>
                <select
                  value={editStoreCountry}
                  onChange={(e) => setEditStoreCountry(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl bg-white"
                >
                  {allCountries.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} — {c.name_en}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-600 mb-1">{t.product.city}</label>
                <input
                  type="text"
                  value={editStoreCity}
                  onChange={(e) => setEditStoreCity(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingStore(null)}
                className="px-4 py-2 rounded-xl border border-neutral-200 text-xs font-semibold cursor-pointer"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-[#FF5A1F] text-white text-xs font-bold cursor-pointer"
              >
                {t.common.save}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
