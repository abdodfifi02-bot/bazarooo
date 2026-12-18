import type {
  AffiliateCommissionRecord,
  AffiliateCommissionRule,
  AffiliateProfile,
  AffiliateWithdrawalRequest,
  BillingInterval,
  Creator,
  Payment,
  Profile,
  SellerAffiliateAttribution,
  Subscription,
  SubscriptionPlan,
} from './types';
import { isAffiliateRole, isSuperAdminRole } from './rbac';

export function roundMoney(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 100) / 100;
}

export function normalizeReferralCode(raw: string | null | undefined): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/^@+/, '')
    .replace(/[^A-Z0-9_-]/g, '');
}

export function computeSubscriptionPlanCharge(
  plan: Pick<SubscriptionPlan, 'price_mad' | 'annual_price_mad' | 'duration_days' | 'is_active'>,
  billingInterval: BillingInterval = 'monthly'
): { amount: number; durationDays: number; billingInterval: BillingInterval } {
  if (!plan.is_active) {
    throw new Error('Subscription plan is inactive');
  }
  if (!Number.isFinite(plan.price_mad) || plan.price_mad <= 0) {
    throw new Error('Invalid subscription plan price');
  }
  if (billingInterval === 'annual') {
    const annualAmount =
      Number.isFinite(plan.annual_price_mad) && (plan.annual_price_mad as number) > 0
        ? roundMoney(plan.annual_price_mad as number)
        : roundMoney(plan.price_mad * 10);
    return {
      amount: annualAmount,
      durationDays: 365,
      billingInterval: 'annual',
    };
  }
  return {
    amount: roundMoney(plan.price_mad),
    durationDays: Math.max(1, Math.floor(plan.duration_days || 30)),
    billingInterval: 'monthly',
  };
}

export function resolveAffiliateByReferralCode(
  profiles: Array<Pick<Profile, 'id' | 'role' | 'is_suspended' | 'referral_code'>>,
  creators: Array<Pick<Creator, 'id' | 'user_id' | 'username' | 'handle' | 'referral_code'>> = [],
  rawCode: string | null | undefined,
  affiliateProfiles?: Array<Pick<AffiliateProfile, 'user_id' | 'approval_status'>>
): { affiliateId: string; creatorId: string | null; affiliateLinkId: string | null; referralCode: string } | null {
  const norm = normalizeReferralCode(rawCode);
  if (!norm) return null;

  const isEligibleAffiliate = (prof: Pick<Profile, 'id' | 'role' | 'is_suspended'>): boolean => {
    if (prof.is_suspended) return false;
    if (isSuperAdminRole(prof.role)) return true;
    const affProf = affiliateProfiles?.find((ap) => ap.user_id === prof.id);
    if (affProf) {
      return affProf.approval_status === 'approved';
    }
    // Legacy affiliate roles without an explicit AffiliateProfile record remain eligible unless suspended;
    // Customer/Merchant users become eligible once enrolled (creating an approved AffiliateProfile).
    return isAffiliateRole(prof.role);
  };

  // Resolve platform referral codes from approved affiliate participants (any role) or SUPER_ADMIN
  for (const p of profiles) {
    if (!isEligibleAffiliate(p)) continue;
    if (normalizeReferralCode(p.referral_code) === norm) {
      const cr = creators.find((c) => c.user_id === p.id) || null;
      return {
        affiliateId: p.id,
        creatorId: cr?.id || null,
        affiliateLinkId: null,
        referralCode: norm,
      };
    }
  }

  return null;
}

export function attributeSellerToAffiliate(
  existingAttributions: SellerAffiliateAttribution[],
  params: {
    id: string;
    sellerId: string;
    affiliateId: string;
    creatorId: string | null;
    referralCode: string;
    isDemo?: boolean;
    nowIso: string;
  }
): {
  created: boolean;
  attribution: SellerAffiliateAttribution | null;
  reason?: 'SELF_REFERRAL' | 'ALREADY_ATTRIBUTED';
} {
  if (!params.sellerId || !params.affiliateId || params.sellerId === params.affiliateId) {
    return { created: false, attribution: null, reason: 'SELF_REFERRAL' };
  }
  const existing = existingAttributions.find((a) => a.seller_id === params.sellerId);
  if (existing) {
    // Sticky original attribution: never reassign a seller to another affiliate
    return { created: false, attribution: existing, reason: 'ALREADY_ATTRIBUTED' };
  }
  const record: SellerAffiliateAttribution = {
    id: params.id,
    seller_id: params.sellerId,
    affiliate_id: params.affiliateId,
    creator_id: params.creatorId,
    referral_code: normalizeReferralCode(params.referralCode) || params.referralCode,
    is_demo: Boolean(params.isDemo),
    attributed_at: params.nowIso,
    updated_at: params.nowIso,
  };
  return { created: true, attribution: record };
}

export function resolveCommissionRule(
  rules: AffiliateCommissionRule[],
  planId: string,
  billingInterval: BillingInterval = 'monthly'
): AffiliateCommissionRule | null {
  const subRules = rules.filter((r) => (!r.scope || r.scope === 'subscription') && Boolean(r.plan_id));
  const exact = subRules.find(
    (r) => r.plan_id === planId && r.billing_interval === billingInterval && r.is_active
  );
  if (exact) return exact;
  const fallback = subRules.find(
    (r) => r.plan_id === planId && r.billing_interval === 'all' && r.is_active
  );
  return fallback || null;
}

export function calculateCommissionAmount(
  paymentAmount: number,
  rule: Pick<AffiliateCommissionRule, 'commission_type' | 'commission_value' | 'is_active'>
): number {
  if (!rule.is_active) return 0;
  if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) return 0;
  if (!Number.isFinite(rule.commission_value) || rule.commission_value <= 0) return 0;

  if (rule.commission_type === 'percentage') {
    const pct = Math.min(100, Math.max(0, rule.commission_value));
    return roundMoney((paymentAmount * pct) / 100);
  }
  return roundMoney(rule.commission_value);
}

export function processVerifiedPaymentCommission(params: {
  commissionId: string;
  payment: Pick<
    Payment,
    | 'id'
    | 'subscription_id'
    | 'seller_id'
    | 'plan_id'
    | 'billing_interval'
    | 'is_trial'
    | 'transaction_id'
    | 'amount'
    | 'currency'
    | 'status'
    | 'paid_at'
    | 'is_demo'
    | 'created_at'
  >;
  subscription: Pick<Subscription, 'id' | 'status' | 'billing_interval' | 'is_trial'>;
  plan: Pick<SubscriptionPlan, 'id' | 'code' | 'name_en' | 'name_ar'>;
  attributions: SellerAffiliateAttribution[];
  rules: AffiliateCommissionRule[];
  existingCommissions: AffiliateCommissionRecord[];
  affiliateProfiles?: Array<Pick<AffiliateProfile, 'user_id' | 'approval_status'>>;
  referralValidityDays?: number;
  nowIso: string;
}): {
  created: boolean;
  commission: AffiliateCommissionRecord | null;
  reason?:
    | 'TRIAL_SUBSCRIPTION_NO_COMMISSION'
    | 'PAYMENT_NOT_COMPLETED'
    | 'SUBSCRIPTION_INACTIVE_OR_CANCELLED'
    | 'DUPLICATE_PAYMENT_EVENT'
    | 'NO_AFFILIATE_ATTRIBUTION'
    | 'AFFILIATE_NOT_ACTIVE'
    | 'REFERRAL_EXPIRED'
    | 'NO_ACTIVE_RULE'
    | 'RENEWALS_EXCLUDED_BY_RULE'
    | 'ZERO_COMMISSION';
} {
  const {
    payment,
    subscription,
    plan,
    attributions,
    rules,
    existingCommissions,
    affiliateProfiles,
    referralValidityDays,
    nowIso,
  } = params;

  if (payment.is_trial || subscription.is_trial) {
    return { created: false, commission: null, reason: 'TRIAL_SUBSCRIPTION_NO_COMMISSION' };
  }

  if (payment.status !== 'completed' || !Number.isFinite(payment.amount) || payment.amount <= 0) {
    return { created: false, commission: null, reason: 'PAYMENT_NOT_COMPLETED' };
  }

  if (subscription.status === 'Cancelled' || subscription.status === 'Rejected') {
    return { created: false, commission: null, reason: 'SUBSCRIPTION_INACTIVE_OR_CANCELLED' };
  }

  const txId = String(payment.transaction_id || '').trim() || payment.id;
  const duplicate = existingCommissions.some(
    (c) =>
      !c.reversal_of_commission_id &&
      (c.payment_id === payment.id ||
        (Boolean(payment.transaction_id) && c.payment_transaction_id === txId))
  );
  if (duplicate) {
    return { created: false, commission: null, reason: 'DUPLICATE_PAYMENT_EVENT' };
  }

  const attribution = attributions.find((a) => a.seller_id === payment.seller_id);
  if (!attribution || attribution.affiliate_id === payment.seller_id) {
    return { created: false, commission: null, reason: 'NO_AFFILIATE_ATTRIBUTION' };
  }

  if (affiliateProfiles) {
    const affProf = affiliateProfiles.find((ap) => ap.user_id === attribution.affiliate_id);
    if (affProf && affProf.approval_status !== 'approved') {
      return { created: false, commission: null, reason: 'AFFILIATE_NOT_ACTIVE' };
    }
  }

  if (Number.isFinite(referralValidityDays) && (referralValidityDays as number) > 0) {
    const attrMs = Date.parse(attribution.attributed_at);
    const payMs = Date.parse(payment.paid_at || payment.created_at || nowIso);
    if (Number.isFinite(attrMs) && Number.isFinite(payMs)) {
      const elapsedDays = (payMs - attrMs) / (1000 * 60 * 60 * 24);
      if (elapsedDays > (referralValidityDays as number)) {
        return { created: false, commission: null, reason: 'REFERRAL_EXPIRED' };
      }
    }
  }

  const interval: BillingInterval =
    payment.billing_interval || subscription.billing_interval || 'monthly';
  const rule = resolveCommissionRule(rules, payment.plan_id, interval);
  if (!rule) {
    return { created: false, commission: null, reason: 'NO_ACTIVE_RULE' };
  }

  const priorSellerAffiliatePayments = existingCommissions.filter(
    (c) =>
      c.seller_id === payment.seller_id &&
      c.affiliate_id === attribution.affiliate_id &&
      !c.reversal_of_commission_id &&
      c.commission_amount > 0 &&
      (!c.source_type || c.source_type === 'subscription')
  );
  const renewalNumber = priorSellerAffiliatePayments.length + 1;

  const duplicateRenewalForSub = existingCommissions.some(
    (c) =>
      !c.reversal_of_commission_id &&
      c.subscription_id === payment.subscription_id &&
      c.renewal_number === renewalNumber &&
      c.status !== 'reversed' &&
      c.status !== 'rejected' &&
      c.commission_amount > 0
  );
  if (duplicateRenewalForSub) {
    return { created: false, commission: null, reason: 'DUPLICATE_PAYMENT_EVENT' };
  }

  if (renewalNumber >= 2 && rule.apply_to_renewals === false) {
    return { created: false, commission: null, reason: 'RENEWALS_EXCLUDED_BY_RULE' };
  }

  const commissionAmount = calculateCommissionAmount(payment.amount, rule);
  if (commissionAmount <= 0) {
    return { created: false, commission: null, reason: 'ZERO_COMMISSION' };
  }

  const commission: AffiliateCommissionRecord = {
    id: params.commissionId,
    source_type: 'subscription',
    affiliate_id: attribution.affiliate_id,
    creator_id: attribution.creator_id,
    seller_id: payment.seller_id,
    subscription_id: payment.subscription_id,
    payment_id: payment.id,
    payment_transaction_id: txId,
    plan_id: payment.plan_id,
    plan_code: plan.code,
    plan_name: plan.name_en || plan.name_ar || plan.code,
    billing_interval: interval,
    payment_amount: roundMoney(payment.amount),
    payment_currency: (payment.currency || 'MAD').toUpperCase(),
    commission_type_snapshot: rule.commission_type,
    commission_rate_snapshot: rule.commission_value,
    commission_amount: commissionAmount,
    commission_currency: (rule.currency_code || payment.currency || 'MAD').toUpperCase(),
    payment_date: payment.paid_at || payment.created_at || nowIso,
    renewal_number: renewalNumber,
    status: 'pending',
    rejection_reason: null,
    reversal_of_commission_id: null,
    is_demo: Boolean(payment.is_demo),
    created_at: nowIso,
    updated_at: nowIso,
  };

  return { created: true, commission };
}

export function processPaymentReversalCommission(params: {
  reversalId: string;
  payment: Pick<Payment, 'id' | 'transaction_id' | 'status'>;
  existingCommissions: AffiliateCommissionRecord[];
  nowIso: string;
  reason?: string;
}): {
  created: boolean;
  reversal: AffiliateCommissionRecord | null;
  originalCommissionId: string | null;
  reason?: 'PAYMENT_NOT_REFUNDED' | 'NO_ORIGINAL_COMMISSION' | 'ALREADY_REVERSED';
} {
  const { payment, existingCommissions, nowIso } = params;
  if (payment.status !== 'refunded' && payment.status !== 'disputed') {
    return {
      created: false,
      reversal: null,
      originalCommissionId: null,
      reason: 'PAYMENT_NOT_REFUNDED',
    };
  }

  const original = existingCommissions.find(
    (c) =>
      !c.reversal_of_commission_id &&
      c.commission_amount > 0 &&
      (c.payment_id === payment.id ||
        (Boolean(payment.transaction_id) && c.payment_transaction_id === payment.transaction_id))
  );
  if (!original) {
    return {
      created: false,
      reversal: null,
      originalCommissionId: null,
      reason: 'NO_ORIGINAL_COMMISSION',
    };
  }

  const alreadyReversed = existingCommissions.some(
    (c) => c.reversal_of_commission_id === original.id
  );
  if (alreadyReversed || original.status === 'reversed') {
    return {
      created: false,
      reversal: null,
      originalCommissionId: original.id,
      reason: 'ALREADY_REVERSED',
    };
  }

  original.status = 'reversed';
  original.rejection_reason =
    params.reason ||
    (payment.status === 'disputed' ? 'Payment disputed / chargeback' : 'Payment refunded');
  original.updated_at = nowIso;

  const reversal: AffiliateCommissionRecord = {
    id: params.reversalId,
    affiliate_id: original.affiliate_id,
    creator_id: original.creator_id,
    seller_id: original.seller_id,
    subscription_id: original.subscription_id,
    payment_id: original.payment_id,
    payment_transaction_id: `${original.payment_transaction_id}-REV`,
    plan_id: original.plan_id,
    plan_code: original.plan_code,
    plan_name: original.plan_name,
    billing_interval: original.billing_interval,
    payment_amount: -Math.abs(original.payment_amount),
    payment_currency: original.payment_currency,
    commission_type_snapshot: original.commission_type_snapshot,
    commission_rate_snapshot: original.commission_rate_snapshot,
    commission_amount: -Math.abs(original.commission_amount),
    commission_currency: original.commission_currency,
    payment_date: nowIso,
    renewal_number: original.renewal_number,
    status: 'reversed',
    rejection_reason: original.rejection_reason,
    reversal_of_commission_id: original.id,
    is_demo: original.is_demo,
    created_at: nowIso,
    updated_at: nowIso,
  };

  return {
    created: true,
    reversal,
    originalCommissionId: original.id,
  };
}

export interface AffiliateDashboardSummary {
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
  referredOrdersCount: number;
  totalOrderSales: number;
  byCurrency: Record<
    string,
    {
      lifetimeEarnings: number;
      thisMonthEarnings: number;
      pending: number;
      approved: number;
      availableBalance: number;
      paidWithdrawals: number;
    }
  >;
}

export function computeAffiliateDashboardStats(params: {
  affiliateId: string;
  commissions: AffiliateCommissionRecord[];
  withdrawals: AffiliateWithdrawalRequest[];
  attributions: SellerAffiliateAttribution[];
  subscriptions: Subscription[];
  nowDate?: Date;
  defaultCurrency?: string;
}): AffiliateDashboardSummary {
  const now = params.nowDate || new Date();
  const monthPrefix = now.toISOString().slice(0, 7);
  const myCommissions = params.commissions.filter((c) => c.affiliate_id === params.affiliateId);
  const myWithdrawals = params.withdrawals.filter((w) => w.affiliate_id === params.affiliateId);
  const myAttributions = params.attributions.filter((a) => a.affiliate_id === params.affiliateId);

  const primaryCurrency = (
    myCommissions[0]?.commission_currency ||
    params.defaultCurrency ||
    'MAD'
  ).toUpperCase();

  let totalLifetimeEarnings = 0;
  let earningsThisMonth = 0;
  let pendingCommissions = 0;
  let approvedCommissions = 0;
  let rejectedCommissions = 0;
  let reversedCommissions = 0;
  let successfulRenewals = 0;
  let totalVerifiedPayments = 0;
  let referredOrdersCount = 0;
  let totalOrderSales = 0;

  const byCurrency: AffiliateDashboardSummary['byCurrency'] = {};
  const ensureCur = (cur: string) => {
    const code = (cur || primaryCurrency).toUpperCase();
    if (!byCurrency[code]) {
      byCurrency[code] = {
        lifetimeEarnings: 0,
        thisMonthEarnings: 0,
        pending: 0,
        approved: 0,
        availableBalance: 0,
        paidWithdrawals: 0,
      };
    }
    return byCurrency[code];
  };

  for (const c of myCommissions) {
    if (c.commission_amount <= 0 || c.reversal_of_commission_id) continue;
    const amt = roundMoney(c.commission_amount);
    if (c.status === 'rejected') {
      rejectedCommissions = roundMoney(rejectedCommissions + amt);
      continue;
    }
    if (c.status === 'reversed') {
      reversedCommissions = roundMoney(reversedCommissions + amt);
      continue;
    }

    const bucket = ensureCur(c.commission_currency);
    if (c.source_type === 'order' || c.source_type === 'campaign' || c.order_id) {
      referredOrdersCount += 1;
      totalOrderSales = roundMoney(totalOrderSales + Number(c.sale_amount ?? c.payment_amount ?? 0));
    } else {
      totalVerifiedPayments += 1;
      if (c.renewal_number >= 2) successfulRenewals += 1;
    }

    totalLifetimeEarnings = roundMoney(totalLifetimeEarnings + amt);
    bucket.lifetimeEarnings = roundMoney(bucket.lifetimeEarnings + amt);

    if ((c.payment_date || c.created_at).slice(0, 7) === monthPrefix) {
      earningsThisMonth = roundMoney(earningsThisMonth + amt);
      bucket.thisMonthEarnings = roundMoney(bucket.thisMonthEarnings + amt);
    }

    if (c.status === 'pending') {
      pendingCommissions = roundMoney(pendingCommissions + amt);
      bucket.pending = roundMoney(bucket.pending + amt);
    } else if (c.status === 'approved' || c.status === 'paid') {
      approvedCommissions = roundMoney(approvedCommissions + amt);
      bucket.approved = roundMoney(bucket.approved + amt);
    }
  }

  let totalPaidWithdrawals = 0;
  let pendingWithdrawals = 0;
  let reservedWithdrawals = 0;
  const reservedByCur: Record<string, number> = {};

  for (const w of myWithdrawals) {
    if (w.status === 'rejected') continue;
    const cur = (w.currency_code || primaryCurrency).toUpperCase();
    const bucket = ensureCur(cur);
    const amt = roundMoney(w.amount);
    reservedWithdrawals = roundMoney(reservedWithdrawals + amt);
    reservedByCur[cur] = roundMoney((reservedByCur[cur] || 0) + amt);
    if (w.status === 'paid') {
      totalPaidWithdrawals = roundMoney(totalPaidWithdrawals + amt);
      bucket.paidWithdrawals = roundMoney(bucket.paidWithdrawals + amt);
    } else if (w.status === 'pending' || w.status === 'approved') {
      pendingWithdrawals = roundMoney(pendingWithdrawals + amt);
    }
  }

  for (const [code, bucket] of Object.entries(byCurrency)) {
    bucket.availableBalance = Math.max(0, roundMoney(bucket.approved - (reservedByCur[code] || 0)));
  }

  const availableBalance = Math.max(0, roundMoney(approvedCommissions - reservedWithdrawals));

  const referredSellerIds = new Set(myAttributions.map((a) => a.seller_id));
  const activeReferredSellerIds = new Set(
    params.subscriptions
      .filter((s) => s.status === 'Active' && referredSellerIds.has(s.seller_id))
      .map((s) => s.seller_id)
  );

  return {
    primaryCurrency,
    totalLifetimeEarnings,
    earningsThisMonth,
    pendingCommissions,
    approvedCommissions,
    rejectedCommissions,
    reversedCommissions,
    availableBalance,
    totalPaidWithdrawals,
    pendingWithdrawals,
    activeReferredSellers: activeReferredSellerIds.size,
    totalReferredSellers: referredSellerIds.size,
    successfulRenewals,
    totalVerifiedPayments,
    referredOrdersCount,
    totalOrderSales,
    byCurrency,
  };
}

export function filterAffiliateCommissions(
  commissions: AffiliateCommissionRecord[],
  filters: {
    from?: string;
    to?: string;
    planId?: string;
    status?: string;
  }
): AffiliateCommissionRecord[] {
  return commissions.filter((c) => {
    if (filters.planId && filters.planId !== 'all' && c.plan_id !== filters.planId) {
      return false;
    }
    if (filters.status && filters.status !== 'all' && c.status !== filters.status) {
      return false;
    }
    const day = (c.payment_date || c.created_at).slice(0, 10);
    if (filters.from && day < filters.from) return false;
    if (filters.to && day > filters.to) return false;
    return true;
  });
}

export function computeAdminAffiliateFinancials(params: {
  commissions: AffiliateCommissionRecord[];
  withdrawals: AffiliateWithdrawalRequest[];
  nowDate?: Date;
  defaultCurrency?: string;
}): {
  currency: string;
  totalCommissionExpenses: number;
  thisMonthCommissionExpenses: number;
  outstandingAffiliateBalances: number;
  pendingCommissionsAmount: number;
  totalPaidWithdrawals: number;
  pendingWithdrawalsCount: number;
  pendingWithdrawalsAmount: number;
  expensesByCurrency: Record<string, number>;
} {
  const now = params.nowDate || new Date();
  const monthPrefix = now.toISOString().slice(0, 7);
  const currency = (params.defaultCurrency || 'MAD').toUpperCase();

  let totalCommissionExpenses = 0;
  let thisMonthCommissionExpenses = 0;
  let approvedTotal = 0;
  let pendingCommissionsAmount = 0;
  const expensesByCurrency: Record<string, number> = {};

  for (const c of params.commissions) {
    if (c.commission_amount <= 0 || c.reversal_of_commission_id) continue;
    if (c.status === 'rejected' || c.status === 'reversed') continue;
    const amt = roundMoney(c.commission_amount);
    const cur = (c.commission_currency || currency).toUpperCase();
    totalCommissionExpenses = roundMoney(totalCommissionExpenses + amt);
    expensesByCurrency[cur] = roundMoney((expensesByCurrency[cur] || 0) + amt);
    if ((c.payment_date || c.created_at).slice(0, 7) === monthPrefix) {
      thisMonthCommissionExpenses = roundMoney(thisMonthCommissionExpenses + amt);
    }
    if (c.status === 'pending') {
      pendingCommissionsAmount = roundMoney(pendingCommissionsAmount + amt);
    } else if (c.status === 'approved' || c.status === 'paid') {
      approvedTotal = roundMoney(approvedTotal + amt);
    }
  }

  let totalPaidWithdrawals = 0;
  let reservedWithdrawals = 0;
  let pendingWithdrawalsCount = 0;
  let pendingWithdrawalsAmount = 0;

  for (const w of params.withdrawals) {
    if (w.status === 'rejected') continue;
    const amt = roundMoney(w.amount);
    reservedWithdrawals = roundMoney(reservedWithdrawals + amt);
    if (w.status === 'paid') {
      totalPaidWithdrawals = roundMoney(totalPaidWithdrawals + amt);
    } else if (w.status === 'pending' || w.status === 'approved') {
      pendingWithdrawalsCount += 1;
      pendingWithdrawalsAmount = roundMoney(pendingWithdrawalsAmount + amt);
    }
  }

  const outstandingAffiliateBalances = Math.max(
    0,
    roundMoney(approvedTotal + pendingCommissionsAmount - totalPaidWithdrawals)
  );

  return {
    currency,
    totalCommissionExpenses,
    thisMonthCommissionExpenses,
    outstandingAffiliateBalances,
    pendingCommissionsAmount,
    totalPaidWithdrawals,
    pendingWithdrawalsCount,
    pendingWithdrawalsAmount,
    expensesByCurrency,
  };
}

export function validateWithdrawalRequest(params: {
  amount: number;
  availableBalance: number;
  minWithdrawalAmount?: number;
  isApproved: boolean;
}): {
  valid: boolean;
  errorCode?: 'NOT_APPROVED' | 'INVALID_AMOUNT' | 'BELOW_MINIMUM' | 'INSUFFICIENT_BALANCE';
} {
  if (!params.isApproved) {
    return { valid: false, errorCode: 'NOT_APPROVED' };
  }
  const amount = roundMoney(params.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { valid: false, errorCode: 'INVALID_AMOUNT' };
  }
  const minAmt = Math.max(0, roundMoney(params.minWithdrawalAmount ?? 0));
  if (minAmt > 0 && amount < minAmt) {
    return { valid: false, errorCode: 'BELOW_MINIMUM' };
  }
  if (amount > roundMoney(params.availableBalance)) {
    return { valid: false, errorCode: 'INSUFFICIENT_BALANCE' };
  }
  return { valid: true };
}

