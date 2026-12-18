import test from 'node:test';
import assert from 'node:assert/strict';
import {
  attributeSellerToAffiliate,
  calculateCommissionAmount,
  computeAdminAffiliateFinancials,
  computeAffiliateDashboardStats,
  computeSubscriptionPlanCharge,
  filterAffiliateCommissions,
  processPaymentReversalCommission,
  processVerifiedPaymentCommission,
  resolveAffiliateByReferralCode,
  resolveCommissionRule,
  validateWithdrawalRequest,
} from './affiliateRules';
import type {
  AffiliateCommissionRecord,
  AffiliateCommissionRule,
  AffiliateWithdrawalRequest,
  Creator,
  Payment,
  Profile,
  SellerAffiliateAttribution,
  Subscription,
  SubscriptionPlan,
} from './types';

const nowIso = '2026-11-26T12:00:00.000Z';

const samplePlans: Record<string, SubscriptionPlan> = {
  starter: {
    id: 'plan-starter',
    code: 'STARTER',
    name_ar: 'البداية',
    name_fr: 'Starter',
    name_en: 'Starter',
    tagline_ar: '',
    tagline_fr: '',
    tagline_en: '',
    price_mad: 49,
    annual_price_mad: 490,
    currency_code: 'MAD',
    duration_days: 30,
    max_products: 20,
    allow_video: false,
    priority_visibility: false,
    promo_tools: false,
    features_ar: [],
    features_fr: [],
    features_en: [],
    sort_order: 1,
    is_active: true,
    updated_at: nowIso,
  },
  pro: {
    id: 'plan-pro',
    code: 'PRO',
    name_ar: 'الاحترافية',
    name_fr: 'Pro',
    name_en: 'Pro',
    tagline_ar: '',
    tagline_fr: '',
    tagline_en: '',
    price_mad: 99,
    annual_price_mad: 990,
    currency_code: 'MAD',
    duration_days: 30,
    max_products: 100,
    allow_video: true,
    priority_visibility: true,
    promo_tools: false,
    features_ar: [],
    features_fr: [],
    features_en: [],
    sort_order: 2,
    is_active: true,
    updated_at: nowIso,
  },
  business: {
    id: 'plan-business',
    code: 'BUSINESS',
    name_ar: 'الأعمال',
    name_fr: 'Business',
    name_en: 'Business',
    tagline_ar: '',
    tagline_fr: '',
    tagline_en: '',
    price_mad: 199,
    annual_price_mad: 1990,
    currency_code: 'MAD',
    duration_days: 30,
    max_products: 1000,
    allow_video: true,
    priority_visibility: true,
    promo_tools: true,
    features_ar: [],
    features_fr: [],
    features_en: [],
    sort_order: 3,
    is_active: true,
    updated_at: nowIso,
  },
};

function buildDefaultRules(): AffiliateCommissionRule[] {
  return [
    {
      id: 'rule-starter-monthly',
      plan_id: 'plan-starter',
      billing_interval: 'monthly',
      commission_type: 'fixed',
      commission_value: 10,
      currency_code: 'MAD',
      is_active: true,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: 'rule-pro-monthly',
      plan_id: 'plan-pro',
      billing_interval: 'monthly',
      commission_type: 'fixed',
      commission_value: 20,
      currency_code: 'MAD',
      is_active: true,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: 'rule-pro-annual',
      plan_id: 'plan-pro',
      billing_interval: 'annual',
      commission_type: 'percentage',
      commission_value: 15,
      currency_code: 'MAD',
      is_active: true,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: 'rule-business-monthly',
      plan_id: 'plan-business',
      billing_interval: 'monthly',
      commission_type: 'fixed',
      commission_value: 40,
      currency_code: 'MAD',
      is_active: true,
      created_at: nowIso,
      updated_at: nowIso,
    },
  ];
}

test('Scenario 1, 2, 3, 8, 9: 1st subscription + 2nd & 3rd renewals + admin rule update keeps history immutable', () => {
  const attributions: SellerAffiliateAttribution[] = [];
  const attrRes = attributeSellerToAffiliate(attributions, {
    id: 'attr-1',
    sellerId: 'seller-1',
    affiliateId: 'aff-1',
    creatorId: 'cr-1',
    referralCode: 'ZAYD-REF',
    nowIso,
  });
  assert.equal(attrRes.created, true);
  assert.ok(attrRes.attribution);
  attributions.push(attrRes.attribution!);

  // Sticky single attribution: second referral attempt does not reassign
  const secondAttr = attributeSellerToAffiliate(attributions, {
    id: 'attr-2',
    sellerId: 'seller-1',
    affiliateId: 'aff-2',
    creatorId: 'cr-2',
    referralCode: 'LINA-REF',
    nowIso,
  });
  assert.equal(secondAttr.created, false);
  assert.equal(secondAttr.reason, 'ALREADY_ATTRIBUTED');
  assert.equal(secondAttr.attribution?.affiliate_id, 'aff-1');

  const rules = buildDefaultRules();
  const commissions: AffiliateCommissionRecord[] = [];
  const sub1: Subscription = {
    id: 'sub-1',
    seller_id: 'seller-1',
    store_id: 'store-1',
    plan_id: 'plan-pro',
    billing_interval: 'monthly',
    status: 'Active',
    payment_method: 'bank_transfer',
    starts_at: nowIso,
    expires_at: '2026-12-26T12:00:00.000Z',
    is_demo: false,
    created_at: nowIso,
    updated_at: nowIso,
  };

  // 1st subscription payment -> renewal_number = 1, 20 DH
  const p1: Payment = {
    id: 'pay-1',
    subscription_id: 'sub-1',
    seller_id: 'seller-1',
    plan_id: 'plan-pro',
    billing_interval: 'monthly',
    provider: 'bank_transfer',
    transaction_id: 'TX-1',
    amount: 99,
    currency: 'MAD',
    status: 'completed',
    paid_at: '2026-11-01T10:00:00.000Z',
    is_demo: false,
    created_at: '2026-11-01T10:00:00.000Z',
  };
  const r1 = processVerifiedPaymentCommission({
    commissionId: 'comm-1',
    payment: p1,
    subscription: sub1,
    plan: samplePlans.pro,
    attributions,
    rules,
    existingCommissions: commissions,
    nowIso: '2026-11-01T10:00:00.000Z',
  });
  assert.equal(r1.created, true);
  assert.equal(r1.commission?.renewal_number, 1);
  assert.equal(r1.commission?.commission_amount, 20);
  commissions.push(r1.commission!);

  // 2nd renewal -> renewal_number = 2, 20 DH
  const p2: Payment = {
    ...p1,
    id: 'pay-2',
    transaction_id: 'TX-2',
    paid_at: '2026-11-15T10:00:00.000Z',
    created_at: '2026-11-15T10:00:00.000Z',
  };
  const r2 = processVerifiedPaymentCommission({
    commissionId: 'comm-2',
    payment: p2,
    subscription: sub1,
    plan: samplePlans.pro,
    attributions,
    rules,
    existingCommissions: commissions,
    nowIso: '2026-11-15T10:00:00.000Z',
  });
  assert.equal(r2.created, true);
  assert.equal(r2.commission?.renewal_number, 2);
  assert.equal(r2.commission?.commission_amount, 20);
  commissions.push(r2.commission!);

  // Scenario 8: Admin changes Pro monthly commission from 20 DH -> 35 DH
  const proRule = rules.find((r) => r.id === 'rule-pro-monthly')!;
  proRule.commission_value = 35;
  proRule.updated_at = '2026-11-20T00:00:00.000Z';

  // Scenario 9: Existing commission history stays immutable at 20 DH!
  assert.equal(commissions[0].commission_amount, 20);
  assert.equal(commissions[1].commission_amount, 20);

  // Scenario 3: 3rd renewal uses new 35 DH rule and sets renewal_number = 3
  const p3: Payment = {
    ...p1,
    id: 'pay-3',
    transaction_id: 'TX-3',
    paid_at: '2026-11-25T10:00:00.000Z',
    created_at: '2026-11-25T10:00:00.000Z',
  };
  const r3 = processVerifiedPaymentCommission({
    commissionId: 'comm-3',
    payment: p3,
    subscription: sub1,
    plan: samplePlans.pro,
    attributions,
    rules,
    existingCommissions: commissions,
    nowIso: '2026-11-25T10:00:00.000Z',
  });
  assert.equal(r3.created, true);
  assert.equal(r3.commission?.renewal_number, 3);
  assert.equal(r3.commission?.commission_amount, 35);
  commissions.push(r3.commission!);

  // Scenario 9 re-check after 3rd renewal
  assert.equal(commissions[0].commission_amount, 20);
  assert.equal(commissions[1].commission_amount, 20);
  assert.equal(commissions[2].commission_amount, 35);
});

test('Scenario 4 & 5 & 7: Failed/pending payment, duplicate transaction, and cancelled subscription generate NO commission', () => {
  const attributions: SellerAffiliateAttribution[] = [
    {
      id: 'attr-1',
      seller_id: 'seller-1',
      affiliate_id: 'aff-1',
      creator_id: 'cr-1',
      referral_code: 'ZAYD',
      is_demo: false,
      attributed_at: nowIso,
      updated_at: nowIso,
    },
  ];
  const rules = buildDefaultRules();
  const commissions: AffiliateCommissionRecord[] = [];
  const activeSub: Subscription = {
    id: 'sub-1',
    seller_id: 'seller-1',
    store_id: 'store-1',
    plan_id: 'plan-starter',
    billing_interval: 'monthly',
    status: 'Active',
    payment_method: 'paypal',
    starts_at: nowIso,
    expires_at: '2026-12-26T12:00:00.000Z',
    is_demo: false,
    created_at: nowIso,
    updated_at: nowIso,
  };

  // Scenario 4: failed and pending payments generate NO commission
  for (const badStatus of ['failed', 'pending', 'cancelled'] as const) {
    const res = processVerifiedPaymentCommission({
      commissionId: `comm-${badStatus}`,
      payment: {
        id: `pay-${badStatus}`,
        subscription_id: 'sub-1',
        seller_id: 'seller-1',
        plan_id: 'plan-starter',
        billing_interval: 'monthly',
        transaction_id: `TX-${badStatus}`,
        amount: 49,
        currency: 'MAD',
        status: badStatus,
        paid_at: null,
        is_demo: false,
        created_at: nowIso,
      },
      subscription: activeSub,
      plan: samplePlans.starter,
      attributions,
      rules,
      existingCommissions: commissions,
      nowIso,
    });
    assert.equal(res.created, false);
    assert.equal(res.reason, 'PAYMENT_NOT_COMPLETED');
  }

  // Valid first payment succeeds
  const validPayment: Payment = {
    id: 'pay-ok-1',
    subscription_id: 'sub-1',
    seller_id: 'seller-1',
    plan_id: 'plan-starter',
    billing_interval: 'monthly',
    provider: 'bank_transfer',
    transaction_id: 'TX-UNIQUE-900',
    amount: 49,
    currency: 'MAD',
    status: 'completed',
    paid_at: nowIso,
    is_demo: false,
    created_at: nowIso,
  };
  const firstRes = processVerifiedPaymentCommission({
    commissionId: 'comm-ok-1',
    payment: validPayment,
    subscription: activeSub,
    plan: samplePlans.starter,
    attributions,
    rules,
    existingCommissions: commissions,
    nowIso,
  });
  assert.equal(firstRes.created, true);
  commissions.push(firstRes.commission!);

  // Scenario 5: Duplicate payment event (same transaction_id, even with new payment row id) generates NO duplicate
  const dupRes = processVerifiedPaymentCommission({
    commissionId: 'comm-dup',
    payment: { ...validPayment, id: 'pay-webhook-replay' },
    subscription: activeSub,
    plan: samplePlans.starter,
    attributions,
    rules,
    existingCommissions: commissions,
    nowIso,
  });
  assert.equal(dupRes.created, false);
  assert.equal(dupRes.reason, 'DUPLICATE_PAYMENT_EVENT');

  // Scenario 7: Cancelled subscription stops future commissions
  const cancelledSub: Subscription = { ...activeSub, status: 'Cancelled' };
  const afterCancelRes = processVerifiedPaymentCommission({
    commissionId: 'comm-after-cancel',
    payment: { ...validPayment, id: 'pay-2', transaction_id: 'TX-AFTER-CANCEL' },
    subscription: cancelledSub,
    plan: samplePlans.starter,
    attributions,
    rules,
    existingCommissions: commissions,
    nowIso,
  });
  assert.equal(afterCancelRes.created, false);
  assert.equal(afterCancelRes.reason, 'SUBSCRIPTION_INACTIVE_OR_CANCELLED');
});

test('Scenario 6 & 10: Refund creates commission reversal & Affiliate dashboard totals reflect net earnings + withdrawals', () => {
  const attributions: SellerAffiliateAttribution[] = [
    {
      id: 'attr-1',
      seller_id: 'seller-1',
      affiliate_id: 'aff-1',
      creator_id: 'cr-1',
      referral_code: 'ZAYD',
      is_demo: false,
      attributed_at: nowIso,
      updated_at: nowIso,
    },
  ];
  const rules = buildDefaultRules();
  const commissions: AffiliateCommissionRecord[] = [];
  const sub1: Subscription = {
    id: 'sub-1',
    seller_id: 'seller-1',
    store_id: 'store-1',
    plan_id: 'plan-business',
    billing_interval: 'monthly',
    status: 'Active',
    payment_method: 'paypal',
    starts_at: nowIso,
    expires_at: '2026-12-26T12:00:00.000Z',
    is_demo: false,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const p1: Payment = {
    id: 'pay-b1',
    subscription_id: 'sub-1',
    seller_id: 'seller-1',
    plan_id: 'plan-business',
    billing_interval: 'monthly',
    provider: 'paypal',
    transaction_id: 'TX-B1',
    amount: 199,
    currency: 'MAD',
    status: 'completed',
    paid_at: '2026-11-05T10:00:00.000Z',
    is_demo: false,
    created_at: '2026-11-05T10:00:00.000Z',
  };
  const p2: Payment = {
    ...p1,
    id: 'pay-b2',
    transaction_id: 'TX-B2',
    paid_at: '2026-11-20T10:00:00.000Z',
    created_at: '2026-11-20T10:00:00.000Z',
  };

  const c1 = processVerifiedPaymentCommission({
    commissionId: 'comm-b1',
    payment: p1,
    subscription: sub1,
    plan: samplePlans.business,
    attributions,
    rules,
    existingCommissions: commissions,
    nowIso: '2026-11-05T10:00:00.000Z',
  }).commission!;
  c1.status = 'approved';
  commissions.push(c1);

  const c2 = processVerifiedPaymentCommission({
    commissionId: 'comm-b2',
    payment: p2,
    subscription: sub1,
    plan: samplePlans.business,
    attributions,
    rules,
    existingCommissions: commissions,
    nowIso: '2026-11-20T10:00:00.000Z',
  }).commission!;
  commissions.push(c2);

  // Refund p2 -> creates -40 MAD reversal and marks c2 reversed
  const rev = processPaymentReversalCommission({
    reversalId: 'rev-b2',
    payment: { ...p2, status: 'refunded' },
    existingCommissions: commissions,
    nowIso: '2026-11-22T10:00:00.000Z',
    reason: 'Customer requested refund',
  });
  assert.equal(rev.created, true);
  assert.equal(rev.reversal?.commission_amount, -40);
  assert.equal(rev.reversal?.reversal_of_commission_id, 'comm-b2');
  assert.equal(c2.status, 'reversed');
  commissions.push(rev.reversal!);

  // Duplicate refund attempt does not double-reverse
  const dupRev = processPaymentReversalCommission({
    reversalId: 'rev-b2-dup',
    payment: { ...p2, status: 'refunded' },
    existingCommissions: commissions,
    nowIso: '2026-11-22T12:00:00.000Z',
  });
  assert.equal(dupRev.created, false);
  assert.equal(dupRev.reason, 'ALREADY_REVERSED');

  const withdrawals: AffiliateWithdrawalRequest[] = [
    {
      id: 'wd-1',
      affiliate_id: 'aff-1',
      creator_id: 'cr-1',
      amount: 15,
      currency_code: 'MAD',
      payout_method: 'bank_transfer',
      payout_details: 'RIB 1234',
      status: 'paid',
      admin_note: null,
      rejection_reason: null,
      reviewed_by: 'admin-1',
      reviewed_at: nowIso,
      paid_at: nowIso,
      is_demo: false,
      created_at: nowIso,
      updated_at: nowIso,
    },
  ];

  const stats = computeAffiliateDashboardStats({
    affiliateId: 'aff-1',
    commissions,
    withdrawals,
    attributions,
    subscriptions: [sub1],
    nowDate: new Date('2026-11-26T12:00:00.000Z'),
  });

  assert.equal(stats.totalLifetimeEarnings, 40);
  assert.equal(stats.earningsThisMonth, 40);
  assert.equal(stats.approvedCommissions, 40);
  assert.equal(stats.pendingCommissions, 0);
  assert.equal(stats.totalPaidWithdrawals, 15);
  assert.equal(stats.availableBalance, 25);
  assert.equal(stats.activeReferredSellers, 1);
  assert.equal(stats.successfulRenewals, 0);

  const adminFin = computeAdminAffiliateFinancials({
    commissions,
    withdrawals,
    nowDate: new Date('2026-11-26T12:00:00.000Z'),
  });
  assert.equal(adminFin.totalCommissionExpenses, 40);
  assert.equal(adminFin.outstandingAffiliateBalances, 25);
});

test('Percentage rules, annual plans, referral code resolution, self-referral guard, and filtering', () => {
  const rules = buildDefaultRules();
  const annualCharge = computeSubscriptionPlanCharge(samplePlans.pro, 'annual');
  assert.equal(annualCharge.amount, 990);
  assert.equal(annualCharge.durationDays, 365);

  const annualRule = resolveCommissionRule(rules, 'plan-pro', 'annual');
  assert.ok(annualRule);
  assert.equal(annualRule?.commission_type, 'percentage');
  assert.equal(calculateCommissionAmount(annualCharge.amount, annualRule!), 148.5);

  const profiles: Array<Pick<Profile, 'id' | 'role' | 'is_suspended' | 'referral_code'>> = [
    { id: 'u-cr-1', role: 'AFFILIATE', is_suspended: false, referral_code: 'ZAYD-REF' },
    { id: 'u-cr-pending', role: 'AFFILIATE', is_suspended: false, referral_code: 'PEND-REF' },
    { id: 'u-sell-1', role: 'SELLER', is_suspended: false, referral_code: 'SHOULD-IGNORE' },
  ];
  const creators: Array<Pick<Creator, 'id' | 'user_id' | 'username' | 'handle' | 'referral_code'>> = [
    { id: 'cr-1', user_id: 'u-cr-1', username: 'zayd-tech', handle: '@zayd_tech', referral_code: 'ZAYD-REF' },
  ];
  const affProfiles = [
    { user_id: 'u-cr-1', approval_status: 'approved' as const },
    { user_id: 'u-cr-pending', approval_status: 'pending' as const },
  ];

  const resolved = resolveAffiliateByReferralCode(profiles, creators, 'zayd-ref', affProfiles);
  assert.equal(resolved?.affiliateId, 'u-cr-1');
  assert.equal(resolved?.creatorId, 'cr-1');
  assert.equal(resolveAffiliateByReferralCode(profiles, creators, 'PEND-REF', affProfiles), null);
  assert.equal(resolveAffiliateByReferralCode(profiles, creators, 'SHOULD-IGNORE', affProfiles), null);

  const selfRef = attributeSellerToAffiliate([], {
    id: 'a-self',
    sellerId: 'u-cr-1',
    affiliateId: 'u-cr-1',
    creatorId: 'cr-1',
    referralCode: 'ZAYD-REF',
    nowIso,
  });
  assert.equal(selfRef.created, false);
  assert.equal(selfRef.reason, 'SELF_REFERRAL');

  const filtered = filterAffiliateCommissions(
    [
      {
        id: '1',
        affiliate_id: 'a',
        creator_id: 'c',
        seller_id: 's',
        subscription_id: 'sub',
        payment_id: 'p1',
        payment_transaction_id: 't1',
        plan_id: 'plan-pro',
        plan_code: 'PRO',
        plan_name: 'Pro',
        billing_interval: 'monthly',
        payment_amount: 99,
        payment_currency: 'MAD',
        commission_type_snapshot: 'fixed',
        commission_rate_snapshot: 20,
        commission_amount: 20,
        commission_currency: 'MAD',
        payment_date: '2026-10-15T10:00:00.000Z',
        renewal_number: 1,
        status: 'approved',
        rejection_reason: null,
        reversal_of_commission_id: null,
        is_demo: false,
        created_at: '2026-10-15T10:00:00.000Z',
        updated_at: '2026-10-15T10:00:00.000Z',
      },
      {
        id: '2',
        affiliate_id: 'a',
        creator_id: 'c',
        seller_id: 's',
        subscription_id: 'sub',
        payment_id: 'p2',
        payment_transaction_id: 't2',
        plan_id: 'plan-starter',
        plan_code: 'STARTER',
        plan_name: 'Starter',
        billing_interval: 'monthly',
        payment_amount: 49,
        payment_currency: 'MAD',
        commission_type_snapshot: 'fixed',
        commission_rate_snapshot: 10,
        commission_amount: 10,
        commission_currency: 'MAD',
        payment_date: '2026-11-20T10:00:00.000Z',
        renewal_number: 2,
        status: 'pending',
        rejection_reason: null,
        reversal_of_commission_id: null,
        is_demo: false,
        created_at: '2026-11-20T10:00:00.000Z',
        updated_at: '2026-11-20T10:00:00.000Z',
      },
    ],
    { from: '2026-11-01', to: '2026-11-30', planId: 'plan-starter' }
  );
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, '2');
});

test('Subscription-only affiliate rules: apply_to_renewals=false pays only first subscription payment and skips renewals; product rules ignored', () => {
  const attributions: SellerAffiliateAttribution[] = [
    {
      id: 'attr-first-only',
      seller_id: 'seller-first-only',
      affiliate_id: 'aff-1',
      creator_id: null,
      referral_code: 'ZAYD-REF',
      is_demo: false,
      attributed_at: nowIso,
      updated_at: nowIso,
    },
  ];
  const rules: AffiliateCommissionRule[] = [
    {
      id: 'rule-legacy-prod-ignored',
      scope: 'product',
      plan_id: '',
      product_id: 'ALL',
      billing_interval: 'all',
      commission_type: 'percentage',
      commission_value: 20,
      currency_code: 'MAD',
      is_active: true,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: 'rule-pro-first-only',
      scope: 'subscription',
      plan_id: 'plan-pro',
      billing_interval: 'monthly',
      commission_type: 'fixed',
      commission_value: 25,
      currency_code: 'MAD',
      apply_to_renewals: false,
      is_active: true,
      created_at: nowIso,
      updated_at: nowIso,
    },
  ];

  // Legacy product rule must never match subscription resolution
  assert.equal(resolveCommissionRule(rules, 'plan-pro', 'monthly')?.id, 'rule-pro-first-only');

  const sub: Subscription = {
    id: 'sub-fo-1',
    seller_id: 'seller-first-only',
    store_id: 'store-fo-1',
    plan_id: 'plan-pro',
    billing_interval: 'monthly',
    status: 'Active',
    payment_method: 'paypal',
    starts_at: nowIso,
    expires_at: '2026-12-26T12:00:00.000Z',
    is_demo: false,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const commissions: AffiliateCommissionRecord[] = [];
  const p1: Payment = {
    id: 'pay-fo-1',
    subscription_id: 'sub-fo-1',
    seller_id: 'seller-first-only',
    plan_id: 'plan-pro',
    billing_interval: 'monthly',
    provider: 'paypal',
    transaction_id: 'TX-FO-1',
    amount: 99,
    currency: 'MAD',
    status: 'completed',
    paid_at: '2026-11-01T10:00:00.000Z',
    is_demo: false,
    created_at: '2026-11-01T10:00:00.000Z',
  };
  const firstRes = processVerifiedPaymentCommission({
    commissionId: 'comm-fo-1',
    payment: p1,
    subscription: sub,
    plan: samplePlans.pro,
    attributions,
    rules,
    existingCommissions: commissions,
    nowIso,
  });
  assert.equal(firstRes.created, true);
  assert.equal(firstRes.commission?.renewal_number, 1);
  assert.equal(firstRes.commission?.commission_amount, 25);
  commissions.push(firstRes.commission!);

  const p2: Payment = {
    ...p1,
    id: 'pay-fo-2',
    transaction_id: 'TX-FO-2',
    paid_at: '2026-12-01T10:00:00.000Z',
    created_at: '2026-12-01T10:00:00.000Z',
  };
  const renewalRes = processVerifiedPaymentCommission({
    commissionId: 'comm-fo-2',
    payment: p2,
    subscription: sub,
    plan: samplePlans.pro,
    attributions,
    rules,
    existingCommissions: commissions,
    nowIso,
  });
  assert.equal(renewalRes.created, false);
  assert.equal(renewalRes.reason, 'RENEWALS_EXCLUDED_BY_RULE');

  // Trial subscription / payment NEVER generates a commission
  const trialRes = processVerifiedPaymentCommission({
    commissionId: 'comm-trial-skip',
    payment: { ...p1, id: 'pay-trial', transaction_id: 'TX-TRIAL', is_trial: true },
    subscription: { ...sub, is_trial: true },
    plan: samplePlans.pro,
    attributions,
    rules,
    existingCommissions: [],
    nowIso,
  });
  assert.equal(trialRes.created, false);
  assert.equal(trialRes.reason, 'TRIAL_SUBSCRIPTION_NO_COMMISSION');
});

test('Open Affiliate Program allows Customer & Merchant referrals, enforces validity window & min withdrawal', () => {
  const profiles: Array<Pick<Profile, 'id' | 'role' | 'is_suspended' | 'referral_code'>> = [
    { id: 'cust-1', role: 'CUSTOMER', is_suspended: false, referral_code: 'CUST-99' },
    { id: 'merch-1', role: 'SELLER', is_suspended: false, referral_code: 'MERCH-88' },
    { id: 'cust-unjoined', role: 'CUSTOMER', is_suspended: false, referral_code: 'NOT-JOINED' },
    { id: 'cust-suspended', role: 'CUSTOMER', is_suspended: false, referral_code: 'SUSP-77' },
  ];
  const affiliateProfiles = [
    { user_id: 'cust-1', approval_status: 'approved' as const },
    { user_id: 'merch-1', approval_status: 'approved' as const },
    { user_id: 'cust-suspended', approval_status: 'suspended' as const },
  ];

  assert.equal(resolveAffiliateByReferralCode(profiles, [], 'CUST-99', affiliateProfiles)?.affiliateId, 'cust-1');
  assert.equal(resolveAffiliateByReferralCode(profiles, [], 'MERCH-88', affiliateProfiles)?.affiliateId, 'merch-1');
  assert.equal(resolveAffiliateByReferralCode(profiles, [], 'NOT-JOINED', affiliateProfiles), null);
  assert.equal(resolveAffiliateByReferralCode(profiles, [], 'SUSP-77', affiliateProfiles), null);

  // Referral validity window (e.g. 30 days) blocks expired referral payments
  const oldAttr: SellerAffiliateAttribution[] = [
    {
      id: 'attr-old',
      seller_id: 'seller-exp',
      affiliate_id: 'cust-1',
      creator_id: null,
      referral_code: 'CUST-99',
      is_demo: false,
      attributed_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
    },
  ];
  const rules = buildDefaultRules();
  const sub: Subscription = {
    id: 'sub-exp',
    seller_id: 'seller-exp',
    store_id: 'store-exp',
    plan_id: 'plan-pro',
    billing_interval: 'monthly',
    status: 'Active',
    payment_method: 'paypal',
    starts_at: '2026-01-01T00:00:00.000Z',
    expires_at: '2026-12-30T00:00:00.000Z',
    is_demo: false,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };
  const expiredRes = processVerifiedPaymentCommission({
    commissionId: 'comm-exp',
    payment: {
      id: 'pay-exp',
      subscription_id: 'sub-exp',
      seller_id: 'seller-exp',
      plan_id: 'plan-pro',
      billing_interval: 'monthly',
      transaction_id: 'TX-EXP',
      amount: 99,
      currency: 'MAD',
      status: 'completed',
      paid_at: '2026-06-01T00:00:00.000Z',
      is_demo: false,
      created_at: '2026-06-01T00:00:00.000Z',
    },
    subscription: sub,
    plan: samplePlans.pro,
    attributions: oldAttr,
    rules,
    existingCommissions: [],
    affiliateProfiles,
    referralValidityDays: 30,
    nowIso: '2026-06-01T00:00:00.000Z',
  });
  assert.equal(expiredRes.created, false);
  assert.equal(expiredRes.reason, 'REFERRAL_EXPIRED');

  // Min withdrawal enforcement
  assert.deepEqual(
    validateWithdrawalRequest({ amount: 50, availableBalance: 300, minWithdrawalAmount: 100, isApproved: true }),
    { valid: false, errorCode: 'BELOW_MINIMUM' }
  );
  assert.deepEqual(
    validateWithdrawalRequest({ amount: 350, availableBalance: 300, minWithdrawalAmount: 100, isApproved: true }),
    { valid: false, errorCode: 'INSUFFICIENT_BALANCE' }
  );
  assert.deepEqual(
    validateWithdrawalRequest({ amount: 150, availableBalance: 300, minWithdrawalAmount: 100, isApproved: true }),
    { valid: true }
  );
});
