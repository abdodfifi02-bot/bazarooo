import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Check,
  Coins,
  Copy,
  MousePointerClick,
  RefreshCw,
  Share2,
  Store as StoreIcon,
  Users,
  Wallet,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import { getLocalizedText } from '../lib/i18n';
import {
  formatMoney,
  getCountryFlagEmoji,
} from '../shared/rules';
import { validateWithdrawalRequest } from '../shared/affiliateRules';
import type {
  AffiliateCommissionRecord,
  AffiliateCommissionRule,
  AffiliateProfile,
  AffiliateWithdrawalRequest,
  Profile,
  SellerAffiliateAttribution,
  SubscriptionPlan,
} from '../shared/types';

interface AffiliateSummaryPayload {
  primaryCurrency: string;
  totalLifetimeEarnings: number;
  earningsThisMonth: number;
  pendingCommissions: number;
  approvedCommissions: number;
  rejectedCommissions: number;
  reversedCommissions: number;
  availableBalance: number;
  totalPaidWithdrawals: number;
  pendingWithdrawals: number;
  activeReferredSellers: number;
  totalReferredSellers: number;
  successfulRenewals: number;
  totalVerifiedPayments: number;
  byCurrency?: Record<string, { availableBalance: number; pendingCommissions: number }>;
}

interface EnrichedAffiliateCommission extends AffiliateCommissionRecord {
  seller_name?: string;
  seller_email?: string;
  seller_country?: string;
}

interface EnrichedAttribution extends SellerAffiliateAttribution {
  seller_name?: string;
  seller_email?: string;
  store_name?: string | null;
  subscription_status?: string | null;
  plan_name?: string | null;
}

interface AffiliateOverviewPayload {
  isEnrolled?: boolean;
  referralCode: string;
  affiliateProfile: AffiliateProfile | null;
  isApproved: boolean;
  clicksCount: number;
  minWithdrawalAmount?: number;
  referralValidityDays?: number;
  summary: AffiliateSummaryPayload;
  rules: Array<AffiliateCommissionRule & { plan: SubscriptionPlan | null }>;
  commissions: EnrichedAffiliateCommission[];
  attributions: EnrichedAttribution[];
  withdrawals: AffiliateWithdrawalRequest[];
}

type PortalTab = 'overview' | 'commissions' | 'withdrawals';

export function AffiliatePortalView() {
  const { user, setUser, lang, t, bootstrap, navigate, pushToast, dataVersion } = useApp();
  const [portalTab, setPortalTab] = useState<PortalTab>('overview');
  const [overview, setOverview] = useState<AffiliateOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Commission filters
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [planFilter, setPlanFilter] = useState('all');

  // Payout settings & Withdrawal form
  const [payoutMethod, setPayoutMethod] = useState('bank_transfer');
  const [payoutDetails, setPayoutDetails] = useState('');
  const [payoutPhone, setPayoutPhone] = useState('');
  const [payoutCountry, setPayoutCountry] = useState('MA');
  const [savingPayout, setSavingPayout] = useState(false);

  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawMethod, setWithdrawMethod] = useState('bank_transfer');
  const [withdrawDetails, setWithdrawDetails] = useState('');
  const [submittingWithdrawal, setSubmittingWithdrawal] = useState(false);

  const currencies = bootstrap?.currencies || [];
  const countries = bootstrap?.countries || [];
  const defaultCur = bootstrap?.settings?.default_currency || 'MAD';
  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  const loadOverview = useCallback(async () => {
    if (!user) {
      setOverview(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const q = new URLSearchParams();
      if (fromDate) q.set('from', fromDate);
      if (toDate) q.set('to', toDate);
      if (statusFilter && statusFilter !== 'all') q.set('status', statusFilter);
      if (planFilter && planFilter !== 'all') q.set('plan_id', planFilter);
      const res = await apiFetch<AffiliateOverviewPayload>(
        `/api/affiliate/overview${q.toString() ? `?${q.toString()}` : ''}`
      );
      setOverview(res);
      if (res.affiliateProfile) {
        setPayoutMethod(res.affiliateProfile.payout_method || 'bank_transfer');
        setPayoutDetails(res.affiliateProfile.payout_details || '');
        setPayoutPhone(res.affiliateProfile.phone || user?.phone || '');
        setPayoutCountry(res.affiliateProfile.country_code || user?.country_code || 'MA');
        setWithdrawMethod((prev) => prev || res.affiliateProfile?.payout_method || 'bank_transfer');
        setWithdrawDetails((prev) => prev || res.affiliateProfile?.payout_details || '');
      }
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [user, fromDate, toDate, statusFilter, planFilter, pushToast]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview, dataVersion]);

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-5" data-testid="affiliate-auth-required">
        <div className="w-14 h-14 rounded-2xl bg-[#111111] text-[#FF5A1F] flex items-center justify-center mx-auto">
          <Award className="w-7 h-7" />
        </div>
        <h1 className="text-2xl font-extrabold text-[#111111]">
          {t.affiliatePortal.openTitle}
        </h1>
        <p className="text-sm text-neutral-600 leading-relaxed">
          {t.affiliatePortal.openSubtitle}
        </p>
        <p className="text-xs text-neutral-500 bg-neutral-100 rounded-xl px-4 py-2.5">
          {t.affiliatePortal.subscriptionOnlyNotice}
        </p>
        <button
          type="button"
          onClick={() => navigate('auth')}
          className="px-6 py-3 rounded-xl bg-[#FF5A1F] hover:bg-orange-600 text-white text-sm font-bold cursor-pointer"
        >
          {t.nav.login} / {lang === 'ar' ? 'إنشاء حساب' : lang === 'fr' ? 'Créer un compte' : 'Create Account'}
        </button>
      </div>
    );
  }

  const handleJoinAffiliate = async () => {
    setJoining(true);
    try {
      const res = await apiFetch<{ user: Profile; referralCode: string; affiliateProfile: AffiliateProfile }>(
        '/api/affiliate/join',
        { method: 'POST', body: JSON.stringify({}) }
      );
      setUser(res.user, undefined, { affiliateProfile: res.affiliateProfile });
      pushToast(
        lang === 'ar'
          ? 'تم تفعيل حسابك في برنامج الإحالة بنجاح'
          : lang === 'fr'
            ? 'Votre accès au programme d’affiliation est activé'
            : 'Your Affiliate Program access is now active!',
        'success'
      );
      await loadOverview();
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setJoining(false);
    }
  };

  const minWithdrawalAmount = overview?.minWithdrawalAmount ?? bootstrap?.settings?.affiliate_min_withdrawal ?? 100;
  const referralValidityDays = overview?.referralValidityDays ?? bootstrap?.settings?.affiliate_referral_validity_days ?? 365;

  if (!loading && overview && overview.isEnrolled === false) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-12 pb-24 lg:pb-16" data-testid="affiliate-join-card">
        <div className="bg-white rounded-3xl border border-neutral-200 p-6 md:p-8 space-y-6 shadow-xs">
          <div className="flex items-start gap-4">
            <div className="w-14 h-14 rounded-2xl bg-[#111111] text-[#FF5A1F] flex items-center justify-center shrink-0">
              <Award className="w-7 h-7" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-xl md:text-2xl font-extrabold text-[#111111]">
                {t.affiliatePortal.openTitle}
              </h1>
              <p className="text-sm text-neutral-600 leading-relaxed">
                {t.affiliatePortal.openSubtitle}
              </p>
            </div>
          </div>

          <div className="rounded-2xl bg-orange-50 border border-orange-200 p-4 text-xs text-orange-950 space-y-2 leading-relaxed">
            <p className="font-bold flex items-center gap-1.5">
              <Coins className="w-4 h-4 text-[#FF5A1F]" />
              <span>{t.affiliatePortal.subscriptionOnlyNotice}</span>
            </p>
            <div className="flex flex-wrap gap-4 pt-1 text-[11px] font-semibold">
              <span>
                {t.affiliatePortal.minWithdrawalLabel}:{' '}
                <strong className="font-mono-num">
                  {formatMoney(minWithdrawalAmount, defaultCur, currencies, lang)}
                </strong>
              </span>
              <span>
                {t.affiliatePortal.validityDaysLabel}:{' '}
                <strong className="font-mono-num">
                  {referralValidityDays} {t.affiliatePortal.daysUnit}
                </strong>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={joining}
              onClick={handleJoinAffiliate}
              data-testid="affiliate-join-btn"
              className="px-6 py-3 rounded-xl bg-[#FF5A1F] hover:bg-orange-600 disabled:opacity-60 text-white text-sm font-bold cursor-pointer"
            >
              {joining ? t.common.loading : t.affiliatePortal.joinBtn}
            </button>
            <button
              type="button"
              onClick={() => navigate('profile')}
              className="px-4 py-3 rounded-xl border border-neutral-200 hover:border-neutral-300 text-xs font-bold text-neutral-700 cursor-pointer"
            >
              {t.nav.account}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const copyText = async (text: string, key: string, toastMessage?: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      pushToast(toastMessage || t.share.copiedToast, 'success');
      setTimeout(() => setCopiedKey(null), 2200);
    } catch {
      pushToast(text, 'info');
    }
  };

  const handleSavePayoutSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPayout(true);
    try {
      await apiFetch('/api/affiliate/payout-settings', {
        method: 'PUT',
        body: JSON.stringify({
          payout_method: payoutMethod,
          payout_details: payoutDetails,
          phone: payoutPhone,
          country_code: payoutCountry,
        }),
      });
      pushToast(lang === 'ar' ? 'تم حفظ إعدادات الدفع بنجاح' : 'Payout settings saved', 'success');
      await loadOverview();
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setSavingPayout(false);
    }
  };

  const handleRequestWithdrawal = async (e: React.FormEvent) => {
    e.preventDefault();
    const cur = overview?.summary.primaryCurrency || defaultCur;
    const wdCheck = validateWithdrawalRequest({
      amount: Number(withdrawAmount),
      availableBalance: overview?.summary.availableBalance || 0,
      minWithdrawalAmount,
      isApproved: Boolean(overview?.isApproved),
    });
    if (!wdCheck.valid) {
      const msg =
        wdCheck.errorCode === 'BELOW_MINIMUM'
          ? lang === 'ar'
            ? `الحد الأدنى للسحب هو ${minWithdrawalAmount} ${cur}`
            : `Minimum withdrawal amount is ${minWithdrawalAmount} ${cur}`
          : wdCheck.errorCode === 'INSUFFICIENT_BALANCE'
            ? lang === 'ar'
              ? 'المبلغ المطلوب يتجاوز الرصيد المتاح للسحب'
              : 'Requested amount exceeds available balance'
            : lang === 'ar'
              ? 'أدخل مبلغاً صحيحاً للسحب'
              : 'Enter a valid withdrawal amount';
      pushToast(msg, 'error');
      return;
    }
    setSubmittingWithdrawal(true);
    try {
      await apiFetch('/api/affiliate/withdrawals', {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(withdrawAmount),
          currency_code: cur,
          payout_method: withdrawMethod,
          payout_details: withdrawDetails,
        }),
      });
      setWithdrawAmount('');
      pushToast(
        lang === 'ar' ? 'تم إرسال طلب السحب للمراجعة' : 'Withdrawal request submitted',
        'success'
      );
      await loadOverview();
    } catch (err: any) {
      pushToast(err.message, 'error');
    } finally {
      setSubmittingWithdrawal(false);
    }
  };

  const summary = overview?.summary;
  const primaryCur = summary?.primaryCurrency || defaultCur;
  const approvalStatus = overview?.affiliateProfile?.approval_status || 'pending';
  const isApproved = overview ? overview.isApproved : true;
  const referralCode = overview?.referralCode || '';
  const personalRefUrl = referralCode ? `${origin}/?ref=${encodeURIComponent(referralCode)}&page=register` : '';
  const inviteShareMessage =
    lang === 'ar'
      ? `افتح متجرك الإلكتروني الاحترافي على منصة BAZAROOO وابدأ البيع بالفيديو القصير عالمياً:\n${personalRefUrl}`
      : lang === 'fr'
        ? `Lancez votre boutique en ligne sur BAZAROOO et vendez par vidéo courte :\n${personalRefUrl}`
        : `Launch your online store on BAZAROOO and reach customers worldwide:\n${personalRefUrl}`;

  return (
    <div className="max-w-7xl mx-auto px-4 md:px-6 py-8 pb-24 lg:pb-16 space-y-6" data-testid="affiliate-portal-view">
      {/* Dark Branded Partner Header */}
      <section className="bg-[#111111] text-white rounded-3xl p-6 md:p-7 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-xs font-bold text-[#FF5A1F]">
              <Award className="w-4 h-4" />
              <span>BAZAROOO AFFILIATE</span>
            </div>
            <h1 className="text-2xl md:text-3xl font-extrabold">
              {lang === 'ar'
                ? 'تسويق منصة بازارو واستقطاب التجار'
                : lang === 'fr'
                  ? 'BAZAROOO AFFILIATE — Recrutement de Vendeurs'
                  : 'BAZAROOO AFFILIATE — Platform Merchant Referral'}
            </h1>
            <p className="text-xs md:text-sm text-neutral-300 max-w-2xl">
              {lang === 'ar'
                ? 'شارك رابط الإحالة الفريد الخاص بك مع التجار وأصحاب المتاجر. تحصل على عمولتك تلقائياً عند تأكيد اشتراك التاجر في المنصة.'
                : lang === 'fr'
                  ? 'Partagez votre lien de parrainage unique avec les commerçants. Vous recevez une commission dès confirmation de leur abonnement BAZAROOO.'
                  : 'Share your unique platform referral link with merchants. Commissions are awarded automatically when referred sellers confirm a BAZAROOO subscription plan.'}
            </p>
          </div>

          <button
            type="button"
            onClick={loadOverview}
            className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'تحديث' : 'Refresh'}</span>
          </button>
        </div>

        {/* Approval Status Banner */}
        {overview && !isApproved && (
          <div
            data-testid="affiliate-approval-banner"
            className={`rounded-2xl p-4 border flex items-start gap-3 text-xs ${
              approvalStatus === 'rejected' || approvalStatus === 'suspended'
                ? 'bg-red-950/60 border-red-500/40 text-red-100'
                : 'bg-amber-950/60 border-amber-500/40 text-amber-100'
            }`}
          >
            <AlertTriangle className="w-5 h-5 text-[#FF5A1F] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold text-sm">
                {approvalStatus === 'rejected'
                  ? lang === 'ar'
                    ? 'حساب المسوّق مرفوض حالياً'
                    : 'Affiliate Application Rejected'
                  : approvalStatus === 'suspended'
                    ? lang === 'ar'
                      ? 'تم تعليق حساب المسوّق مؤقتاً'
                      : 'Affiliate Account Suspended'
                    : lang === 'ar'
                      ? 'حسابك قيد المراجعة من الإدارة'
                      : 'Your affiliate account is pending Admin approval'}
              </p>
              <p className="text-neutral-300">
                {lang === 'ar'
                  ? 'تُحتسب العمولات وتُفتح طلبات السحب بعد اعتماد حسابك من طرف إدارة BAZAROOO.'
                  : 'Referral commission attribution and withdrawals become active once Admin approves your account.'}
              </p>
              {overview.affiliateProfile?.rejection_reason && (
                <p className="font-semibold text-red-200">
                  {lang === 'ar' ? 'السبب:' : 'Reason:'} {overview.affiliateProfile.rejection_reason}
                </p>
              )}
            </div>
          </div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3" data-testid="affiliate-kpis">
          <div className="rounded-2xl bg-white/5 border border-white/10 p-3.5">
            <p className="text-[11px] text-neutral-400 flex items-center gap-1">
              <MousePointerClick className="w-3.5 h-3.5 text-[#FF5A1F]" />
              <span>{lang === 'ar' ? 'نقرات الرابط' : 'Link Clicks'}</span>
            </p>
            <p className="text-xl font-extrabold font-mono-num mt-1 tabular-nums">
              {(overview?.clicksCount || 0).toLocaleString()}
            </p>
          </div>
          <div className="rounded-2xl bg-white/5 border border-white/10 p-3.5">
            <p className="text-[11px] text-neutral-400 flex items-center gap-1">
              <Users className="w-3.5 h-3.5 text-[#FF5A1F]" />
              <span>{lang === 'ar' ? 'التجار المسجلون' : 'Referred Sellers'}</span>
            </p>
            <p className="text-xl font-extrabold font-mono-num mt-1 tabular-nums">
              {(summary?.totalReferredSellers || 0).toLocaleString()}
            </p>
          </div>
          <div className="rounded-2xl bg-white/5 border border-white/10 p-3.5">
            <p className="text-[11px] text-neutral-400 flex items-center gap-1">
              <StoreIcon className="w-3.5 h-3.5 text-[#FF5A1F]" />
              <span>{lang === 'ar' ? 'اشتراكات نشطة' : 'Active Subs'}</span>
            </p>
            <p className="text-xl font-extrabold font-mono-num mt-1 tabular-nums">
              {(summary?.activeReferredSellers || 0).toLocaleString()}
            </p>
          </div>
          <div className="rounded-2xl bg-white/5 border border-white/10 p-3.5">
            <p className="text-[11px] text-neutral-400">
              {lang === 'ar' ? 'عمولات قيد الانتظار' : 'Pending'}
            </p>
            <p className="text-lg font-extrabold font-mono-num text-amber-300 mt-1 truncate tabular-nums">
              {formatMoney(summary?.pendingCommissions || 0, primaryCur, currencies, lang)}
            </p>
          </div>
          <div className="rounded-2xl bg-white/5 border border-white/10 p-3.5">
            <p className="text-[11px] text-neutral-400">
              {lang === 'ar' ? 'العمولات المؤكدة' : 'Approved'}
            </p>
            <p className="text-lg font-extrabold font-mono-num text-emerald-400 mt-1 truncate tabular-nums">
              {formatMoney(summary?.approvedCommissions || 0, primaryCur, currencies, lang)}
            </p>
          </div>
          <div className="rounded-2xl bg-[#FF5A1F] text-white p-3.5">
            <p className="text-[11px] text-orange-100 flex items-center gap-1">
              <Wallet className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'الرصيد المتاح للسحب' : 'Available'}</span>
            </p>
            <p className="text-lg font-extrabold font-mono-num mt-1 truncate tabular-nums" data-testid="affiliate-available-balance">
              {formatMoney(summary?.availableBalance || 0, primaryCur, currencies, lang)}
            </p>
          </div>
        </div>

        {/* Secondary Financial Summary Strip */}
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 border-t border-white/10 text-xs text-neutral-300">
          <span>
            {lang === 'ar' ? 'إجمالي الأرباح:' : 'Lifetime:'}{' '}
            <strong className="font-mono-num text-white tabular-nums">
              {formatMoney(summary?.totalLifetimeEarnings || 0, primaryCur, currencies, lang)}
            </strong>
          </span>
          <span>
            {lang === 'ar' ? 'أرباح هذا الشهر:' : 'This Month:'}{' '}
            <strong className="font-mono-num text-white tabular-nums">
              {formatMoney(summary?.earningsThisMonth || 0, primaryCur, currencies, lang)}
            </strong>
          </span>
          <span>
            {lang === 'ar' ? 'المرفوضة / المعكوسة:' : 'Rejected/Reversed:'}{' '}
            <strong className="font-mono-num text-red-300 tabular-nums">
              {formatMoney(
                (summary?.rejectedCommissions || 0) + (summary?.reversedCommissions || 0),
                primaryCur,
                currencies,
                lang
              )}
            </strong>
          </span>
          <span>
            {lang === 'ar' ? 'المسحوبات المدفوعة:' : 'Paid Withdrawals:'}{' '}
            <strong className="font-mono-num text-emerald-300 tabular-nums">
              {formatMoney(summary?.totalPaidWithdrawals || 0, primaryCur, currencies, lang)}
            </strong>
          </span>
          <span>
            {lang === 'ar' ? 'تجديدات الاشتراكات:' : 'Renewals Credited:'}{' '}
            <strong className="font-mono-num text-white tabular-nums">
              {summary?.successfulRenewals || 0}
            </strong>
          </span>
          <span>
            {t.affiliatePortal.minWithdrawalLabel}:{' '}
            <strong className="font-mono-num text-white tabular-nums">
              {formatMoney(minWithdrawalAmount, primaryCur, currencies, lang)}
            </strong>
          </span>
          <span>
            {t.affiliatePortal.validityDaysLabel}:{' '}
            <strong className="font-mono-num text-white tabular-nums">
              {referralValidityDays} {t.affiliatePortal.daysUnit}
            </strong>
          </span>
        </div>
      </section>

      {/* Portal Navigation Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 border-b border-neutral-200">
        {[
          {
            id: 'overview' as const,
            label: lang === 'ar' ? 'رابط الإحالة والتجار المسجلون' : 'Referral Link & Merchants',
            icon: StoreIcon,
          },
          {
            id: 'commissions' as const,
            label: lang === 'ar' ? `عمولات الاشتراكات (${overview?.commissions.length || 0})` : `Commissions (${overview?.commissions.length || 0})`,
            icon: Coins,
          },
          {
            id: 'withdrawals' as const,
            label: lang === 'ar' ? `السحب وإعدادات الدفع (${overview?.withdrawals.length || 0})` : `Payouts & Withdrawals`,
            icon: Wallet,
          },
        ].map((item) => {
          const Icon = item.icon;
          const active = portalTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`affiliate-tab-${item.id}`}
              onClick={() => setPortalTab(item.id)}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                active
                  ? 'bg-[#111111] text-white'
                  : 'bg-white border border-neutral-200 text-neutral-700 hover:bg-neutral-100'
              }`}
            >
              <Icon className={`w-4 h-4 ${active ? 'text-[#FF5A1F]' : 'text-neutral-500'}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: PLATFORM REFERRAL LINK, COMMISSION RULES & REFERRED MERCHANTS */}
      {portalTab === 'overview' && (
        <section className="space-y-6">
          {/* Unique Merchant Referral Link Card */}
          <div className="bg-white rounded-2xl border border-neutral-200 p-5 md:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold text-[#111111]">
                  {lang === 'ar' ? 'رابط دعوة التجار الخاص بك' : 'Your Platform Merchant Referral Link'}
                </h2>
                <p className="text-xs text-neutral-500 mt-0.5">
                  {lang === 'ar'
                    ? 'أي تاجر يسجل عبر هذا الرابط ويؤكد اشتراكه في إحدى باقات BAZAROOO يُربط تلقائياً بحسابك.'
                    : 'Any merchant who signs up through this link and confirms a BAZAROOO subscription plan is automatically attributed to you.'}
                </p>
              </div>
              {referralCode && (
                <span dir="ltr" className="text-xs font-code font-bold text-[#FF5A1F]">
                  CODE: {referralCode}
                </span>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                readOnly
                dir="ltr"
                value={personalRefUrl}
                data-testid="affiliate-platform-referral-url"
                className="flex-1 px-3.5 py-2.5 text-xs font-code bg-neutral-50 border border-neutral-300 rounded-xl text-[#111111]"
              />
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={!personalRefUrl}
                  onClick={() => copyText(personalRefUrl, 'main-ref')}
                  data-testid="copy-platform-referral-btn"
                  className="px-4 py-2.5 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  {copiedKey === 'main-ref' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedKey === 'main-ref' ? t.common.copied : t.common.copy}</span>
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(inviteShareMessage)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>WhatsApp</span>
                </a>
                <a
                  href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(personalRefUrl)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <span>Facebook</span>
                </a>
              </div>
            </div>
          </div>

          {/* Subscription Commission Rules configured by Admin */}
          <div className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-3">
            <h2 className="text-base font-extrabold text-[#111111]">
              {lang === 'ar' ? 'جدول عمولات اشتراكات الباقات' : 'Subscription Commission Rates'}
            </h2>
            {(overview?.rules || []).length === 0 ? (
              <p className="text-xs text-neutral-500">
                {lang === 'ar' ? 'لم تُضف قواعد عمولات نشطة حالياً.' : 'No active subscription commission rules configured yet.'}
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {(overview?.rules || []).map((r) => (
                  <div
                    key={r.id}
                    className="p-4 rounded-xl border border-neutral-200 bg-neutral-50 flex flex-col justify-between gap-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-extrabold text-[#111111]">
                        {r.plan
                          ? getLocalizedText(lang, r.plan.name_ar, r.plan.name_fr, r.plan.name_en)
                          : r.plan_id === 'ALL'
                            ? lang === 'ar'
                              ? 'جميع الباقات'
                              : 'All Plans'
                            : r.plan_id}
                      </p>
                      <span className="text-sm font-extrabold font-mono-num text-[#FF5A1F] tabular-nums">
                        {r.commission_type === 'percentage'
                          ? `${r.commission_value}%`
                          : formatMoney(r.commission_value, r.currency_code, currencies, lang)}
                      </span>
                    </div>
                    <p className="text-xs text-neutral-600">
                      {r.billing_interval === 'annual'
                        ? lang === 'ar'
                          ? 'اشتراك سنوي'
                          : 'Annual Billing'
                        : lang === 'ar'
                          ? 'اشتراك شهري'
                          : 'Monthly Billing'}{' '}
                      ·{' '}
                      {r.apply_to_renewals !== false
                        ? lang === 'ar'
                          ? 'يشمل الدفعة الأولى والتجديدات'
                          : 'First payment & renewals'
                        : lang === 'ar'
                          ? 'الدفعة الأولى فقط'
                          : 'First payment only'}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Registered Merchants Table */}
          <div className="bg-white rounded-2xl border border-neutral-200 overflow-x-auto">
            <div className="p-4 border-b border-neutral-200 flex items-center justify-between gap-2">
              <h2 className="text-base font-extrabold text-[#111111]">
                {lang === 'ar' ? 'التجار المسجلون عبر رابطك' : 'Merchants Registered via Your Link'} (
                {(overview?.attributions || []).length})
              </h2>
            </div>
            <table className="w-full text-xs text-start" data-testid="affiliate-merchants-table">
              <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                <tr>
                  <th className="p-3.5 text-start">{lang === 'ar' ? 'التاجر' : 'Merchant'}</th>
                  <th className="p-3.5 text-start">{lang === 'ar' ? 'المتجر' : 'Store'}</th>
                  <th className="p-3.5 text-start">{lang === 'ar' ? 'الباقة' : 'Plan'}</th>
                  <th className="p-3.5 text-start">{lang === 'ar' ? 'حالة الاشتراك' : 'Subscription'}</th>
                  <th className="p-3.5 text-start">{lang === 'ar' ? 'تاريخ التسجيل' : 'Joined'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {(overview?.attributions || []).map((attr) => (
                  <tr key={attr.id}>
                    <td className="p-3.5">
                      <p className="font-bold text-[#111111]">{attr.seller_name || '—'}</p>
                      {attr.seller_email && (
                        <p className="text-[11px] text-neutral-500 font-mono-num">{attr.seller_email}</p>
                      )}
                    </td>
                    <td className="p-3.5 font-semibold text-[#111111]">{attr.store_name || '—'}</td>
                    <td className="p-3.5 font-mono-num">{attr.plan_name || '—'}</td>
                    <td className="p-3.5 font-semibold">
                      <span
                        className={
                          attr.subscription_status === 'Active'
                            ? 'text-emerald-700'
                            : attr.subscription_status === 'Expired'
                              ? 'text-amber-700'
                              : 'text-neutral-600'
                        }
                      >
                        {attr.subscription_status || (lang === 'ar' ? 'بدون اشتراك' : 'None')}
                      </span>
                    </td>
                    <td className="p-3.5 font-mono-num text-neutral-500">
                      {(attr.attributed_at || '').slice(0, 10)}
                    </td>
                  </tr>
                ))}
                {(overview?.attributions || []).length === 0 && (
                  <tr>
                    <td colSpan={5} className="p-10 text-center text-neutral-500">
                      {loading
                        ? t.common.loading
                        : lang === 'ar'
                          ? 'لم يسجل أي تاجر عبر رابطك بعد. شارك رابطك أعلاه مع التجار الجدد.'
                          : 'No merchants registered via your link yet.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 2: SUBSCRIPTION COMMISSIONS LEDGER */}
      {portalTab === 'commissions' && (
        <section className="space-y-6">
          <div className="bg-white rounded-2xl border border-neutral-200 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <h2 className="text-sm font-extrabold text-[#111111]">
                {lang === 'ar' ? 'سجل عمولات الاشتراكات' : 'Subscription Commissions History'}
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="px-2.5 py-1.5 border border-neutral-300 rounded-xl"
                />
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="px-2.5 py-1.5 border border-neutral-300 rounded-xl"
                />
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="px-2.5 py-1.5 border border-neutral-300 rounded-xl bg-white"
                >
                  <option value="all">{lang === 'ar' ? 'كل الحالات' : 'All Statuses'}</option>
                  <option value="pending">pending</option>
                  <option value="approved">approved</option>
                  <option value="paid">paid</option>
                  <option value="rejected">rejected</option>
                  <option value="reversed">reversed</option>
                </select>
                <select
                  value={planFilter}
                  onChange={(e) => setPlanFilter(e.target.value)}
                  className="px-2.5 py-1.5 border border-neutral-300 rounded-xl bg-white"
                >
                  <option value="all">{lang === 'ar' ? 'كل الباقات' : 'All Plans'}</option>
                  {(bootstrap?.plans || []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {getLocalizedText(lang, p.name_ar, p.name_fr, p.name_en)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-start" data-testid="affiliate-commissions-table">
                <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                  <tr>
                    <th className="p-3 text-start">{lang === 'ar' ? 'التاريخ' : 'Date'}</th>
                    <th className="p-3 text-start">{lang === 'ar' ? 'الدفعة' : 'Payment'}</th>
                    <th className="p-3 text-start">{lang === 'ar' ? 'الباقة والتاجر' : 'Plan & Merchant'}</th>
                    <th className="p-3 text-start">{lang === 'ar' ? 'قيمة الاشتراك' : 'Sub Amount'}</th>
                    <th className="p-3 text-start">{lang === 'ar' ? 'العمولة' : 'Commission'}</th>
                    <th className="p-3 text-start">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {(overview?.commissions || []).map((c) => (
                    <tr key={c.id}>
                      <td className="p-3 font-mono-num whitespace-nowrap tabular-nums">
                        {(c.payment_date || c.created_at).slice(0, 10)}
                      </td>
                      <td className="p-3 font-mono-num font-semibold text-neutral-700">
                        {c.renewal_number && c.renewal_number > 1
                          ? `${lang === 'ar' ? 'تجديد' : 'Renewal'} #${c.renewal_number}`
                          : lang === 'ar'
                            ? 'الدفعة الأولى'
                            : 'First Payment'}
                      </td>
                      <td className="p-3">
                        <p className="font-bold text-[#111111]">{c.plan_name || '—'}</p>
                        {c.seller_name && (
                          <p className="text-[11px] text-neutral-500">{c.seller_name}</p>
                        )}
                      </td>
                      <td className="p-3 font-mono-num tabular-nums">
                        {formatMoney(c.payment_amount, c.payment_currency, currencies, lang)}
                      </td>
                      <td className="p-3 font-mono-num font-bold tabular-nums">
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
                          {formatMoney(c.commission_amount, c.commission_currency, currencies, lang)}
                        </span>
                      </td>
                      <td className="p-3 font-semibold">
                        <span
                          className={
                            c.status === 'approved' || c.status === 'paid'
                              ? 'text-emerald-700'
                              : c.status === 'pending'
                                ? 'text-amber-700'
                                : 'text-red-600'
                          }
                        >
                          {c.status}
                        </span>
                        {c.rejection_reason && (
                          <p className="text-[10px] text-red-600 mt-0.5">{c.rejection_reason}</p>
                        )}
                      </td>
                    </tr>
                  ))}
                  {(overview?.commissions || []).length === 0 && (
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
        </section>
      )}

      {/* TAB 3: PAYOUT SETTINGS & WITHDRAWALS */}
      {portalTab === 'withdrawals' && (
        <section className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleSavePayoutSettings}
              className="lg:col-span-5 bg-white rounded-2xl border border-neutral-200 p-5 space-y-3 h-fit"
            >
              <h2 className="text-base font-extrabold text-[#111111]">
                {lang === 'ar' ? 'إعدادات استلام الأرباح' : 'Payout Settings'}
              </h2>
              <div>
                <label className="block text-xs font-medium text-neutral-600 mb-1">
                  {lang === 'ar' ? 'طريقة الدفع' : 'Payout Method'}
                </label>
                <select
                  value={payoutMethod}
                  onChange={(e) => setPayoutMethod(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl bg-white"
                >
                  <option value="bank_transfer">{lang === 'ar' ? 'تحويل بنكي (RIB / IBAN)' : 'Bank Transfer'}</option>
                  <option value="paypal">PayPal</option>
                  <option value="wise">Wise</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-600 mb-1">
                  {lang === 'ar' ? 'تفاصيل الحساب البنكي أو PayPal' : 'Account / Wallet Details'}
                </label>
                <input
                  type="text"
                  required
                  value={payoutDetails}
                  onChange={(e) => setPayoutDetails(e.target.value)}
                  placeholder="RIB / IBAN / PayPal email"
                  className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-neutral-600 mb-1">{t.common.country}</label>
                  <select
                    value={payoutCountry}
                    onChange={(e) => setPayoutCountry(e.target.value)}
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
                    {t.product.customerPhone}
                  </label>
                  <input
                    type="tel"
                    dir="ltr"
                    value={payoutPhone}
                    onChange={(e) => setPayoutPhone(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl font-mono-num"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={savingPayout}
                className="w-full py-2.5 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-bold cursor-pointer"
              >
                {savingPayout ? t.common.loading : t.common.save}
              </button>
            </form>

            <form
              onSubmit={handleRequestWithdrawal}
              className="lg:col-span-7 bg-white rounded-2xl border border-neutral-200 p-5 space-y-4 h-fit"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-extrabold text-[#111111]">
                  {lang === 'ar' ? 'تقديم طلب سحب الأرباح' : 'Request Earnings Withdrawal'}
                </h2>
                <div className="flex items-center gap-3 text-xs font-mono-num tabular-nums">
                  <span className="text-neutral-500">
                    {t.affiliatePortal.minWithdrawalLabel}:{' '}
                    <strong className="text-[#111111]">
                      {formatMoney(minWithdrawalAmount, primaryCur, currencies, lang)}
                    </strong>
                  </span>
                  <span className="font-bold text-emerald-700">
                    {lang === 'ar' ? 'المتاح:' : 'Available:'}{' '}
                    {formatMoney(summary?.availableBalance || 0, primaryCur, currencies, lang)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-600 mb-1">
                    {lang === 'ar' ? `المبلغ (${primaryCur})` : `Amount (${primaryCur})`}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={minWithdrawalAmount}
                    required
                    value={withdrawAmount}
                    onChange={(e) => setWithdrawAmount(e.target.value)}
                    data-testid="affiliate-withdraw-amount"
                    className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-600 mb-1">
                    {lang === 'ar' ? 'الطريقة' : 'Method'}
                  </label>
                  <select
                    value={withdrawMethod}
                    onChange={(e) => setWithdrawMethod(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl bg-white"
                  >
                    <option value="bank_transfer">{lang === 'ar' ? 'تحويل بنكي' : 'Bank Transfer'}</option>
                    <option value="paypal">PayPal</option>
                    <option value="wise">Wise</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-600 mb-1">
                  {lang === 'ar' ? 'بيانات التحويل (RIB / IBAN / Email)' : 'Transfer Destination Details'}
                </label>
                <input
                  type="text"
                  required
                  value={withdrawDetails}
                  onChange={(e) => setWithdrawDetails(e.target.value)}
                  data-testid="affiliate-withdraw-details"
                  className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl"
                />
              </div>
              <button
                type="submit"
                disabled={!isApproved || submittingWithdrawal || (summary?.availableBalance || 0) <= 0}
                data-testid="affiliate-withdraw-submit"
                className="w-full py-2.5 rounded-xl bg-[#FF5A1F] hover:bg-orange-600 disabled:opacity-50 text-white text-sm font-bold cursor-pointer"
              >
                {submittingWithdrawal
                  ? t.common.loading
                  : lang === 'ar'
                    ? 'إرسال طلب السحب'
                    : 'Submit Withdrawal Request'}
              </button>
            </form>
          </div>

          <div className="bg-white rounded-2xl border border-neutral-200 overflow-x-auto">
            <table className="w-full text-xs text-start" data-testid="affiliate-withdrawals-table">
              <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                <tr>
                  <th className="p-3.5 text-start">{lang === 'ar' ? 'التاريخ' : 'Date'}</th>
                  <th className="p-3.5 text-start">{lang === 'ar' ? 'المبلغ' : 'Amount'}</th>
                  <th className="p-3.5 text-start">{lang === 'ar' ? 'الطريقة والتفاصيل' : 'Method & Details'}</th>
                  <th className="p-3.5 text-start">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                  <th className="p-3.5 text-start">{lang === 'ar' ? 'ملاحظات' : 'Notes'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {(overview?.withdrawals || []).map((w) => (
                  <tr key={w.id}>
                    <td className="p-3.5 font-mono-num whitespace-nowrap">{w.created_at.slice(0, 10)}</td>
                    <td className="p-3.5 font-mono-num font-bold tabular-nums">
                      {formatMoney(w.amount, w.currency_code, currencies, lang)}
                    </td>
                    <td className="p-3.5">
                      <span className="font-semibold">{w.payout_method}</span> ·{' '}
                      <span className="font-code text-neutral-600">{w.payout_details}</span>
                    </td>
                    <td className="p-3.5 font-semibold">
                      <span
                        className={
                          w.status === 'paid' || w.status === 'approved'
                            ? 'text-emerald-700'
                            : w.status === 'pending'
                              ? 'text-amber-700'
                              : 'text-red-600'
                        }
                      >
                        {w.status}
                      </span>
                    </td>
                    <td className="p-3.5 text-neutral-600">
                      {w.rejection_reason || w.admin_note || '—'}
                    </td>
                  </tr>
                ))}
                {(overview?.withdrawals || []).length === 0 && (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-neutral-500">
                      {t.common.noResults}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
