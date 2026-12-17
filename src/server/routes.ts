import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Router } from 'express';
import multer from 'multer';
import {
  calculateDiscountedPrice,
  calculateSubscriptionDates,
  canSellerPublishProduct,
  canSellerPublishVideo,
  canTransitionBankTransferStatus,
  canTransitionWithdrawalStatus,
  computeAdminCountryAnalytics,
  computeBestSellingProducts,
  computeOrderStockTransition,
  computeRatingStats,
  computeSellerSalesByCountry,
  computeShareAnalytics,
  computeStoryExpiry,
  computeSubscriptionAmountFromPlan,
  excludeOwnStores,
  filterGlobalProducts,
  filterGlobalStores,
  findDuplicateProduct,
  formatMoney,
  generateUniqueStoreSlug,
  isProductPubliclyAvailable,
  isRapidDuplicateOrder,
  isStoreSubscriptionActive,
  isStoryActive,
  isValidUploadFile,
  normalizeCategoryId,
  paginateArray,
  parseNonNegativeInt,
  resolvePlanPricingForCountry,
  resolveStoreSlugLookup,
  sanitizeSafeUrl,
  searchStoresByNameOnly,
  sortStoresWithOfficialFirst,
  toMaskedBankAccount,
  validateBankTransferInput,
  validateProductAttributesForCategory,
  validateStoreSlug,
} from '../shared/rules.ts';
import {
  parseAdminAllowlist,
  resolveGoogleIdentityAction,
  sanitizeGoogleSignupRole,
} from '../shared/authRules.ts';
import {
  attributeSellerToAffiliate,
  computeAdminAffiliateFinancials,
  computeAffiliateDashboardStats,
  computeSubscriptionPlanCharge,
  filterAffiliateCommissions,
  normalizeReferralCode,
  processPaymentReversalCommission,
  processVerifiedPaymentCommission,
  resolveAffiliateByReferralCode,
  roundMoney,
  validateWithdrawalRequest,
} from '../shared/affiliateRules.ts';
import type {
  AffiliateCommissionRecord,
  AffiliateCommissionRule,
  AffiliateCommissionStatus,
  AffiliateWithdrawalRequest,
  AffiliateWithdrawalStatus,
  BankAccount,
  BillingInterval,
  City,
  CommissionRuleType,
  Country,
  Currency,
  Language,
  Order,
  Payment,
  Product,
  ProductReview,
  ProductVideo,
  Profile,
  Region,
  Report,
  ReportStatus,
  ReportTargetType,
  ShareEvent,
  SharePlatform,
  ShareTargetType,
  StoreReview,
  Story,
  Subscription,
  SubscriptionPlan,
  UserRole,
} from '../shared/types.ts';
import {
  applyProductStockUpdate,
  getUserRoles,
  isAdminUser,
  isAffiliateRole,
  isEmployeeRole,
  isMerchantUser,
  isOfficialMediaPubliclyVisible,
  isProductPubliclyVisible,
  isSuperAdminRole,
  hasEmployeePermission,
  normalizeRole,
  resolveProductStatus,
  sanitizePublicReelPayload,
} from '../shared/rbac.ts';
import {
  type AuthedRequest,
  attachAuthUser,
  clearSessionCookie,
  hasClaimedAdmin,
  hashPassword,
  isEnvAdminPasscodeConfigured,
  recordActorAudit,
  requireAuth,
  requirePermission,
  requireRole,
  requireSuperAdmin,
  setSessionCookie,
  signSessionToken,
  verifyAdminPasscode,
  verifyPassword,
} from './auth.ts';
import {
  buildProviderGoogleAuthUrl,
  getGoogleAuthConfigStatus,
  verifyOAuthState,
  verifySupabaseTokenForGoogleIdentity,
} from './googleAuth.ts';
import { registerMasterPlatformRoutes } from './masterRoutes.ts';
import { registerMediaAndIntegrationRoutes } from './mediaRoutes.ts';
import { registerOfficialTeamRoutes } from './officialTeamRoutes.ts';
import { registerListingsRoutes } from './listingsRoutes.ts';
import {
  capturePayPalOrder,
  createPayPalOrder,
  getPayPalConfigStatus,
  verifyPayPalWebhookSignature,
} from './paypal.ts';
import {
  addAuditLog,
  addNotification,
  BANK_LOGOS_DIR,
  getDb,
  PAYMENT_PROOFS_DIR,
  PRODUCT_IMAGES_DIR,
  PRODUCT_VIDEOS_DIR,
  saveDb,
  type SelloraDatabase,
  STORE_ASSETS_DIR,
  STORE_COVER_IMAGES_DIR,
  STORE_PROFILE_IMAGES_DIR,
  STORE_STORIES_DIR,
} from './store.ts';
import {
  createOrderAtomic,
  isAtomicCommerceEnabled,
  isSupabasePersistenceEnabled,
  listPublicProducts,
  listPublicStores,
  SupabaseRepositoryError,
} from './supabaseRepository.ts';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

function saveSafeUploadFile(
  baseDir: string,
  file: Express.Multer.File,
  allowedMimes: string[],
  maxBytes: number
): { filename: string; publicPath: string } {
  const check = isValidUploadFile(file.mimetype, file.size, allowedMimes, maxBytes);
  if (!check.valid) {
    throw new Error(check.reason || 'INVALID_FILE');
  }
  const extMap: Record<string, string> = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/svg+xml': '.svg',
    'application/pdf': '.pdf',
    'video/mp4': '.mp4',
    'video/webm': '.webm',
    'video/quicktime': '.mov',
  };
  const ext = extMap[file.mimetype] || '.bin';
  const filename = `${crypto.randomUUID()}${ext}`;
  const resolved = path.resolve(baseDir, filename);
  if (!resolved.startsWith(path.resolve(baseDir) + path.sep)) {
    throw new Error('INVALID_FILE_PATH');
  }
  fs.writeFileSync(resolved, file.buffer);
  const folderName = path.basename(baseDir);
  return { filename, publicPath: `/uploads/${folderName}/${filename}` };
}

function attachProductRating(db: SelloraDatabase, product: Product) {
  const stats = computeRatingStats((db.product_reviews || []).filter((r) => r.product_id === product.id));
  return {
    ...product,
    rating_avg: stats.rating_avg,
    rating_count: stats.rating_count,
  };
}

function getLatestSellerSubscription(sellerId: string) {
  const db = getDb();
  const nowMs = Date.now();
  const subs = db.subscriptions
    .filter((s) => s.seller_id === sellerId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const active =
    subs.find(
      (s) =>
        s.status === 'Active' &&
        (!s.expires_at || (Number.isFinite(Date.parse(s.expires_at)) && Date.parse(s.expires_at) > nowMs))
    ) ||
    subs[0] ||
    null;
  const plan = active
    ? db.subscription_plans.find((p) => p.id === active.plan_id) || null
    : null;
  return { subscription: active, plan, history: subs };
}

function recordSubscriptionActivationAndRenewal(
  sub: Subscription,
  plan: SubscriptionPlan,
  payment: Payment,
  startsAt: string,
  expiresAt: string,
  interval: BillingInterval
) {
  const prevStatus = sub.status;
  const prevExpiresAt = sub.expires_at ?? null;
  sub.status = 'Active';
  sub.billing_interval = interval;
  sub.starts_at = startsAt;
  sub.expires_at = expiresAt;
  sub.expired_at = null;
  sub.updated_at = startsAt;
  if (!Array.isArray(sub.renewal_history)) {
    sub.renewal_history = [];
  }
  if (!sub.renewal_history.some((r) => r.payment_id === payment.id)) {
    sub.renewal_history.unshift({
      renewed_at: startsAt,
      previous_status: prevStatus,
      previous_expires_at: prevExpiresAt,
      new_expires_at: expiresAt,
      payment_id: payment.id,
      transaction_id: payment.transaction_id || payment.id,
      amount: payment.amount,
      currency: payment.currency || plan.currency_code || 'MAD',
      billing_interval: interval,
      plan_id: plan.id,
    });
  }
}

function generateUniqueReferralCode(db: ReturnType<typeof getDb>, seed: string): string {
  const base = normalizeReferralCode(seed).slice(0, 14) || `AFF${crypto.randomUUID().slice(0, 5).toUpperCase()}`;
  let candidate = base;
  let n = 2;
  while (db.profiles.some((p) => normalizeReferralCode(p.referral_code) === candidate)) {
    candidate = `${base}-${n++}`;
  }
  return candidate;
}

function ensureUserReferralCode(db: ReturnType<typeof getDb>, user: Profile): string {
  const existing = normalizeReferralCode(user.referral_code);
  if (existing) {
    if (!user.referral_code) user.referral_code = existing;
    return existing;
  }
  const code = generateUniqueReferralCode(db, user.full_name || user.email.split('@')[0]);
  user.referral_code = code;
  return code;
}

function syncProductInlineVideo(
  db: ReturnType<typeof getDb>,
  product: Product,
  videoUrl: string | null | undefined,
  ts: string
) {
  const cleanUrl = typeof videoUrl === 'string' && videoUrl.trim() ? videoUrl.trim() : null;
  product.video_url = cleanUrl;
  const existingVideo = db.product_videos.find((v) => v.product_id === product.id);
  if (cleanUrl) {
    if (existingVideo) {
      existingVideo.video_url = cleanUrl;
      existingVideo.poster_url = product.images[0] || existingVideo.poster_url;
      existingVideo.title_ar = product.title_ar;
      existingVideo.title_fr = product.title_fr;
      existingVideo.title_en = product.title_en;
      existingVideo.is_active = product.is_active;
      existingVideo.updated_at = ts;
    } else {
      db.product_videos.unshift({
        id: crypto.randomUUID(),
        product_id: product.id,
        store_id: product.store_id,
        creator_id: null,
        title_ar: product.title_ar,
        title_fr: product.title_fr,
        title_en: product.title_en,
        video_url: cleanUrl,
        poster_url: product.images[0] || '/src/assets/images/product_wireless_headphones_1795556958128.jpg',
        duration_seconds: 15,
        likes_count: 0,
        comments_count: 0,
        saves_count: 0,
        views_count: 0,
        affiliate_code: null,
        is_active: true,
        is_demo: false,
        created_at: ts,
        updated_at: ts,
      });
    }
  } else if (existingVideo && !existingVideo.is_demo) {
    existingVideo.is_active = false;
    existingVideo.video_url = null;
    existingVideo.updated_at = ts;
  }
}

function applyOrderStatusAndInventoryTransition(
  db: ReturnType<typeof getDb>,
  order: Order,
  nextStatus: Order['status'],
  ts: string,
  reason?: string
): { ok: true } | { ok: false; error: string; code: string } {
  const wasDeducted = Boolean(order.stock_deducted);
  for (const item of order.items || []) {
    const { delta } = computeOrderStockTransition({
      nextStatus,
      stockDeducted: wasDeducted,
      quantity: item.quantity,
    });
    if (delta < 0) {
      const prod = db.products.find((p) => p.id === item.product_id);
      if (!prod || prod.stock + delta < 0) {
        return {
          ok: false,
          error: 'Insufficient stock to confirm or reactivate this order',
          code: 'INSUFFICIENT_STOCK',
        };
      }
    }
  }

  let nextDeducted = wasDeducted;
  const store = db.stores.find((s) => s.id === order.store_id) || null;
  const threshold = db.platform_settings.low_stock_threshold ?? 5;

  for (const item of order.items || []) {
    const trans = computeOrderStockTransition({
      nextStatus,
      stockDeducted: wasDeducted,
      quantity: item.quantity,
    });
    nextDeducted = trans.nextStockDeducted;
    if (trans.delta !== 0) {
      const prod = db.products.find((p) => p.id === item.product_id);
      if (prod) {
        const stockUpdate = applyProductStockUpdate(prod, prod.stock + trans.delta);
        prod.stock = stockUpdate.stock;
        prod.is_active = stockUpdate.is_active;
        prod.status = stockUpdate.status;
        prod.updated_at = ts;

        if (trans.delta < 0 && store) {
          if (prod.stock === 0) {
            addNotification(db, {
              userId: store.owner_id,
              title_ar: 'نفاد مخزون منتج',
              title_fr: 'Rupture de stock',
              title_en: 'Product out of stock',
              body_ar: `نفدت الكمية المتوفرة من ${prod.title_ar} وتم إخفاؤه تلقائياً عن القوائم العامة.`,
              body_fr: `${prod.title_fr} est en rupture de stock et masqué automatiquement.`,
              body_en: `${prod.title_en} is out of stock and hidden from public browse lists.`,
              type: 'stock_alert',
              is_demo: false,
            });
          } else if (prod.stock <= threshold) {
            addNotification(db, {
              userId: store.owner_id,
              title_ar: 'تنبيه: مخزون منخفض',
              title_fr: 'Alerte : stock faible',
              title_en: 'Low stock alert',
              body_ar: `تبقى ${prod.stock} فقط من ${prod.title_ar}.`,
              body_fr: `Il ne reste que ${prod.stock} unités de ${prod.title_fr}.`,
              body_en: `Only ${prod.stock} units left for ${prod.title_en}.`,
              type: 'stock_alert',
              is_demo: false,
            });
          }
        }
      }
    }
  }

  order.stock_deducted = nextDeducted;
  order.status = nextStatus;
  order.updated_at = ts;

  return { ok: true };
}

function applySellerReferralAttribution(
  db: ReturnType<typeof getDb>,
  seller: Profile,
  rawReferralCode: unknown,
  nowIso: string
) {
  if (isAdminUser(seller) || typeof rawReferralCode !== 'string' || !rawReferralCode.trim()) {
    return;
  }
  const match = resolveAffiliateByReferralCode(
    db.profiles,
    db.creators,
    rawReferralCode,
    db.affiliate_profiles
  );
  if (!match) return;
  const result = attributeSellerToAffiliate(db.seller_affiliate_attributions, {
    id: crypto.randomUUID(),
    sellerId: seller.id,
    affiliateId: match.affiliateId,
    creatorId: match.creatorId,
    referralCode: match.referralCode,
    isDemo: seller.is_demo,
    nowIso,
  });
  if (result.created && result.attribution) {
    db.seller_affiliate_attributions.push(result.attribution);
    seller.referred_by_affiliate_id = match.affiliateId;
  }
}

function generateCommissionForCompletedPayment(
  db: ReturnType<typeof getDb>,
  payment: Payment,
  sub: Subscription,
  plan: SubscriptionPlan
) {
  if (sub.is_trial || payment.is_trial) {
    return { created: false, reason: 'TRIAL_SUBSCRIPTION_NO_COMMISSION' };
  }
  const priorPaymentsCount = db.payments.filter(
    (p) => p.seller_id === payment.seller_id && p.status === 'completed' && p.id !== payment.id
  ).length;
  payment.renewal_number = payment.renewal_number || priorPaymentsCount + 1;
  payment.is_renewal = payment.renewal_number >= 2;

  const nowIso = new Date().toISOString();
  const result = processVerifiedPaymentCommission({
    commissionId: crypto.randomUUID(),
    payment,
    subscription: sub,
    plan,
    attributions: db.seller_affiliate_attributions,
    rules: db.affiliate_commission_rules,
    existingCommissions: db.affiliate_commissions,
    affiliateProfiles: db.affiliate_profiles,
    referralValidityDays: db.platform_settings.affiliate_referral_validity_days ?? 365,
    nowIso,
  });

  if (result.created && result.commission) {
    payment.renewal_number = result.commission.renewal_number;
    payment.is_renewal = result.commission.renewal_number >= 2;
    db.affiliate_commissions.unshift(result.commission);
    addNotification(db, {
      userId: result.commission.affiliate_id,
      title_ar: 'عمولة اشتراك متكررة جديدة',
      title_fr: 'Nouvelle commission d’abonnement récurrente',
      title_en: 'New recurring affiliate commission',
      body_ar: `تم تسجيل عمولة بقيمة ${result.commission.commission_amount} ${result.commission.commission_currency} لباقة ${plan.name_ar} (دفعة #${result.commission.renewal_number}).`,
      body_fr: `Commission de ${result.commission.commission_amount} ${result.commission.commission_currency} enregistrée pour ${plan.name_fr} (paiement #${result.commission.renewal_number}).`,
      body_en: `Commission of ${result.commission.commission_amount} ${result.commission.commission_currency} recorded for ${plan.name_en} (payment #${result.commission.renewal_number}).`,
      type: 'affiliate_commission',
      is_demo: result.commission.is_demo,
    });
  }
  return result;
}

function reverseCommissionForPayment(
  db: ReturnType<typeof getDb>,
  payment: Payment,
  reason?: string
) {
  const result = processPaymentReversalCommission({
    reversalId: crypto.randomUUID(),
    payment,
    existingCommissions: db.affiliate_commissions,
    nowIso: new Date().toISOString(),
    reason,
  });
  if (result.created && result.reversal) {
    db.affiliate_commissions.unshift(result.reversal);
    addNotification(db, {
      userId: result.reversal.affiliate_id,
      title_ar: 'عكس عمولة اشتراك بسبب استرجاع الدفع',
      title_fr: 'Commission annulée suite à un remboursement',
      title_en: 'Affiliate commission reversed due to refund/dispute',
      body_ar: `تم عكس عمولة بقيمة ${Math.abs(result.reversal.commission_amount)} ${result.reversal.commission_currency} (${result.reversal.rejection_reason || ''}).`,
      body_fr: `Commission de ${Math.abs(result.reversal.commission_amount)} ${result.reversal.commission_currency} annulée.`,
      body_en: `Commission of ${Math.abs(result.reversal.commission_amount)} ${result.reversal.commission_currency} was reversed.`,
      type: 'affiliate_commission_reversed',
      is_demo: result.reversal.is_demo,
    });
  }
  return result;
}

export function createApiRouter(): Router {
  const router = express.Router();
  router.use(attachAuthUser);
  registerMasterPlatformRoutes(router);
  registerOfficialTeamRoutes(router);
  registerMediaAndIntegrationRoutes(router);
  registerListingsRoutes(router);

  // ---------------- AUTH ----------------
  router.get('/auth/admin-status', (_req, res) => {
    const db = getDb();
    res.json({
      envPasscodeConfigured: isEnvAdminPasscodeConfigured(),
      adminClaimed: hasClaimedAdmin(db),
    });
  });

  router.get('/auth/me', (req: AuthedRequest, res) => {
    const db = getDb();
    const user = req.authUser || null;
    const affiliateProfile = user
      ? db.affiliate_profiles.find((a) => a.user_id === user.id) || null
      : null;
    const myStore = user ? db.stores.find((s) => s.owner_id === user.id) || null : null;
    res.json({
      user,
      employeeProfile: req.employeeProfile || null,
      affiliateProfile,
      myStore,
    });
  });

  router.post('/auth/register', (req, res) => {
    const db = getDb();
    const {
      email,
      password,
      full_name,
      phone,
      role,
      country_code,
      city,
      preferred_lang,
      referral_code,
      payout_method,
      payout_details,
    } = req.body || {};

    if (!email || typeof email !== 'string' || !email.includes('@')) {
      res.status(400).json({ error: 'Valid email is required' });
      return;
    }
    if (!password || typeof password !== 'string' || password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters' });
      return;
    }
    if (!full_name || typeof full_name !== 'string' || full_name.trim().length < 2) {
      res.status(400).json({ error: 'Full name is required' });
      return;
    }

    const rawUpper = String(role || 'CUSTOMER').trim().toUpperCase();
    if (['ADMIN', 'SUPER_ADMIN', 'EMPLOYEE'].includes(rawUpper)) {
      res.status(403).json({ error: 'Restricted role cannot be created via public registration' });
      return;
    }
    const targetRole: UserRole =
      rawUpper === 'MERCHANT'
        ? 'MERCHANT'
        : rawUpper === 'SELLER'
          ? 'SELLER'
          : rawUpper === 'AFFILIATE' || rawUpper === 'CREATOR'
            ? 'AFFILIATE'
            : 'CUSTOMER';
    const normalizedEmail = email.trim().toLowerCase();

    if (db.profiles.some((p) => p.email.toLowerCase() === normalizedEmail)) {
      res.status(409).json({ error: 'An account with this email already exists' });
      return;
    }

    const defaultCountryCode = db.platform_settings.default_country_code || 'MA';
    const reqCountry = typeof country_code === 'string' && country_code.trim()
      ? country_code.trim().toUpperCase()
      : defaultCountryCode;
    const validCountry = db.countries.find((c) => c.code === reqCountry && c.is_active);
    const finalCountryCode = validCountry ? validCountry.code : defaultCountryCode;

    const ts = new Date().toISOString();
    const user: Profile = {
      id: crypto.randomUUID(),
      email: normalizedEmail,
      full_name: full_name.trim(),
      phone: typeof phone === 'string' ? phone.trim() : '',
      role: targetRole,
      roles: [targetRole],
      is_merchant: targetRole === 'MERCHANT' || targetRole === 'SELLER',
      is_admin: false,
      avatar_url: null,
      country_code: finalCountryCode,
      city: typeof city === 'string' && city.trim() ? city.trim() : '',
      preferred_lang: (['ar', 'fr', 'en'].includes(preferred_lang) ? preferred_lang : 'ar') as Language,
      is_suspended: false,
      is_demo: false,
      created_at: ts,
      updated_at: ts,
    };

    let affiliateProfile = null;
    if (targetRole === 'AFFILIATE') {
      const refCode = generateUniqueReferralCode(db, user.full_name || normalizedEmail.split('@')[0]);
      user.referral_code = refCode;
      db.profiles.push(user);
      db.credentials.push({
        user_id: user.id,
        password_hash: hashPassword(password),
      });
      affiliateProfile = {
        id: crypto.randomUUID(),
        user_id: user.id,
        approval_status: 'pending' as const,
        payout_method: typeof payout_method === 'string' && payout_method.trim() ? payout_method.trim() : 'bank_transfer',
        payout_details: typeof payout_details === 'string' ? payout_details.trim() : '',
        country_code: finalCountryCode,
        phone: user.phone,
        clicks_count: 0,
        rejection_reason: null,
        approved_by: null,
        approved_at: null,
        is_demo: false,
        created_at: ts,
        updated_at: ts,
      };
      db.affiliate_profiles.push(affiliateProfile);
      for (const admin of db.profiles.filter((p) => isSuperAdminRole(p.role) && !p.is_demo)) {
        addNotification(db, {
          userId: admin.id,
          title_ar: 'طلب انضمام مسوّق بالعمولة جديد',
          title_fr: 'Nouvelle demande d’affiliation',
          title_en: 'New affiliate partner application',
          body_ar: `تقدم ${user.full_name} (${user.email}) بطلب للانضمام إلى شبكة مسوقي BAZAROOO.`,
          body_fr: `${user.full_name} souhaite rejoindre le réseau affilié BAZAROOO.`,
          body_en: `${user.full_name} (${user.email}) applied to join the BAZAROOO Affiliate Network.`,
          type: 'affiliate_application',
          is_demo: false,
        });
      }
    } else {
      applySellerReferralAttribution(db, user, referral_code, ts);
      db.profiles.push(user);
      db.credentials.push({
        user_id: user.id,
        password_hash: hashPassword(password),
      });
    }

    addNotification(db, {
      userId: user.id,
      title_ar: 'مرحباً بك في BAZAROOO',
      title_fr: 'Bienvenue sur BAZAROOO',
      title_en: 'Welcome to BAZAROOO',
      body_ar:
        targetRole === 'AFFILIATE'
          ? 'تم استلام طلبك في برنامج المسوقين وهو قيد مراجعة الإدارة.'
          : 'تم إنشاء حسابك بنجاح. اكتشف المنتجات أو ابدأ البيع الآن.',
      body_fr: 'Votre compte a été créé avec succès.',
      body_en:
        targetRole === 'AFFILIATE'
          ? 'Your affiliate application has been received and is pending admin approval.'
          : 'Your account has been created successfully.',
      type: 'welcome',
      is_demo: false,
    });

    saveDb(db);
    const token = signSessionToken(user.id, user.role);
    setSessionCookie(res, token, req);
    res.status(201).json({ user, affiliateProfile, myStore: null, token });
  });

  router.post('/auth/login', (req, res) => {
    const db = getDb();
    const { email, password } = req.body || {};
    if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'Email and password are required' });
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = db.profiles.find((p) => p.email.toLowerCase() === normalizedEmail);
    if (!user) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }
    if (user.is_suspended) {
      res.status(403).json({ error: 'Account is suspended' });
      return;
    }

    const cred = db.credentials.find((c) => c.user_id === user.id);
    if (!cred || !verifyPassword(password, cred.password_hash)) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    const canonical = normalizeRole(user.role);
    if (user.role !== canonical) {
      user.role = canonical;
    }
    let employeeProfile = null;
    if (isEmployeeRole(canonical)) {
      const emp = db.employees.find((e) => e.user_id === user.id);
      if (!emp || emp.status !== 'active') {
        res.status(403).json({ error: 'Employee access is suspended or inactive' });
        return;
      }
      emp.last_active_at = new Date().toISOString();
      employeeProfile = emp;
      saveDb(db);
    }
    const affiliateProfile = db.affiliate_profiles.find((a) => a.user_id === user.id) || null;
    const myStore = db.stores.find((s) => s.owner_id === user.id) || null;

    const token = signSessionToken(user.id, user.role);
    setSessionCookie(res, token, req);
    res.json({ user, employeeProfile, affiliateProfile, myStore, token });
  });

  router.get('/auth/google/status', (req, res) => {
    res.json(getGoogleAuthConfigStatus(req));
  });

  router.get('/auth/google/url', (req, res) => {
    const rawRole = typeof req.query.role === 'string' ? req.query.role : 'CUSTOMER';
    const role = sanitizeGoogleSignupRole(rawRole);
    const rawLang = typeof req.query.lang === 'string' ? req.query.lang : 'ar';
    const lang: Language = rawLang === 'fr' || rawLang === 'en' ? rawLang : 'ar';
    const referralCode =
      typeof req.query.ref === 'string' && req.query.ref.trim() ? req.query.ref.trim() : undefined;
    const result = buildProviderGoogleAuthUrl({ req, role, lang, referralCode });
    if (!result.configured || !result.url) {
      res.status(503).json({
        configured: false,
        mode: result.mode,
        callbackUrl: result.callbackUrl,
        code: 'GOOGLE_OAUTH_NOT_CONFIGURED',
        error:
          'تسجيل الدخول عبر Google غير مفعّل بعد على الخادم. أضف بيانات SUPABASE_URL و SUPABASE_ANON_KEY أو GOOGLE_CLIENT_ID و GOOGLE_CLIENT_SECRET في إعدادات البيئة، مع إضافة رابط إعادة التوجيه المعتمد.',
      });
      return;
    }
    res.json(result);
  });

  router.post('/auth/google/supabase-complete', async (req, res) => {
    const { access_token, state, referral_code } = req.body || {};
    if (!access_token || typeof access_token !== 'string') {
      res.status(400).json({ error: 'Access token is required' });
      return;
    }
    const parsedState = typeof state === 'string' && state ? verifyOAuthState(state) : null;
    try {
      const identity = await verifySupabaseTokenForGoogleIdentity(access_token);
      const db = getDb();
      const nowIso = new Date().toISOString();
      const resolved = resolveGoogleIdentityAction({
        profiles: db.profiles,
        hasPasswordForUser: (userId) => db.credentials.some((c) => c.user_id === userId),
        identity,
        requestedRole: parsedState?.role || 'CUSTOMER',
        authorizedAdminEmails: parseAdminAllowlist(process.env.ADMIN_GOOGLE_EMAILS),
        defaultCountryCode: db.platform_settings.default_country_code || 'MA',
        preferredLang: parsedState?.lang || 'ar',
        generateId: () => crypto.randomUUID(),
        nowIso,
      });

      if (!resolved.ok) {
        res.status(resolved.status).json({ error: resolved.error });
        return;
      }

      if (resolved.action === 'created') {
        if (resolved.isNewAffiliate) {
          const refCode = generateUniqueReferralCode(
            db,
            resolved.user.full_name || resolved.user.email.split('@')[0]
          );
          resolved.user.referral_code = refCode;
          db.profiles.push(resolved.user);
          db.affiliate_profiles.push({
            id: crypto.randomUUID(),
            user_id: resolved.user.id,
            approval_status: 'pending',
            payout_method: 'bank_transfer',
            payout_details: '',
            country_code: resolved.user.country_code,
            phone: resolved.user.phone || '',
            clicks_count: 0,
            rejection_reason: null,
            approved_by: null,
            approved_at: null,
            is_demo: false,
            created_at: nowIso,
            updated_at: nowIso,
          });
        } else {
          applySellerReferralAttribution(
            db,
            resolved.user,
            parsedState?.referral_code || referral_code,
            nowIso
          );
          db.profiles.push(resolved.user);
        }
        addNotification(db, {
          userId: resolved.user.id,
          title_ar: 'مرحباً بك في BAZAROOO',
          title_fr: 'Bienvenue sur BAZAROOO',
          title_en: 'Welcome to BAZAROOO',
          body_ar: 'تم إنشاء حسابك عبر Google بنجاح.',
          body_fr: 'Votre compte Google a été connecté avec succès.',
          body_en: 'Your Google account is now connected to BAZAROOO.',
          type: 'welcome',
          is_demo: false,
        });
      } else {
        const idx = db.profiles.findIndex((p) => p.id === resolved.existingUserId);
        if (idx >= 0) db.profiles[idx] = resolved.user;
      }
      let employeeProfile = null;
      if (isEmployeeRole(resolved.user.role)) {
        const emp = db.employees.find((e) => e.user_id === resolved.user.id);
        if (!emp || emp.status !== 'active') {
          res.status(403).json({ error: 'Employee account is suspended or inactive' });
          return;
        }
        employeeProfile = emp;
      }
      const affiliateProfile = db.affiliate_profiles.find((a) => a.user_id === resolved.user.id) || null;
      const myStore = db.stores.find((s) => s.owner_id === resolved.user.id) || null;
      saveDb(db);
      const token = signSessionToken(resolved.user.id, resolved.user.role);
      setSessionCookie(res, token, req);
      res.json({ user: resolved.user, employeeProfile, affiliateProfile, myStore, token });
    } catch (err: any) {
      res.status(401).json({ error: err?.message || 'Failed to verify Google identity' });
    }
  });

  router.post('/auth/forgot-password', (req, res) => {
    const db = getDb();
    const { email } = req.body || {};
    if (!email || typeof email !== 'string' || !email.includes('@')) {
      res.status(400).json({ error: 'Valid email is required' });
      return;
    }
    const normalizedEmail = email.trim().toLowerCase();
    const user = db.profiles.find((p) => p.email.toLowerCase() === normalizedEmail);
    if (user && !user.is_suspended) {
      addNotification(db, {
        userId: user.id,
        title_ar: 'طلب استعادة كلمة المرور',
        title_fr: 'Demande de réinitialisation du mot de passe',
        title_en: 'Password reset requested',
        body_ar: 'تواصل مع دعم BAZAROOO أو استخدم الدخول عبر Google إذا كان حسابك مرتبطاً بـ Google.',
        body_fr: 'Contactez le support BAZAROOO ou connectez-vous via Google si votre compte est lié.',
        body_en: 'Contact BAZAROOO support or sign in with Google if your account is linked.',
        type: 'security',
        is_demo: false,
      });
      saveDb(db);
    }
    res.json({
      ok: true,
      message: 'إذا كان البريد الإلكتروني مسجلاً لدينا فستصلك تعليمات استعادة الوصول أو يمكنك المتابعة باستخدام Google.',
    });
  });

  router.post('/auth/admin-claim', (req, res) => {
    const db = getDb();
    if (isEnvAdminPasscodeConfigured()) {
      res.status(403).json({ error: 'ADMIN_PASSCODE is configured via environment variables' });
      return;
    }
    if (hasClaimedAdmin(db)) {
      res.status(409).json({ error: 'Admin account has already been claimed' });
      return;
    }
    const { email, password, full_name } = req.body || {};
    if (!email || typeof email !== 'string' || !email.includes('@')) {
      res.status(400).json({ error: 'Valid admin email is required' });
      return;
    }
    if (!password || typeof password !== 'string' || password.length < 8) {
      res.status(400).json({ error: 'Admin password must be at least 8 characters' });
      return;
    }
    const normalizedEmail = email.trim().toLowerCase();
    if (db.profiles.some((p) => p.email.toLowerCase() === normalizedEmail)) {
      res.status(409).json({ error: 'Email already exists' });
      return;
    }

    const ts = new Date().toISOString();
    const admin: Profile = {
      id: crypto.randomUUID(),
      email: normalizedEmail,
      full_name: typeof full_name === 'string' && full_name.trim() ? full_name.trim() : 'Platform Super Admin',
      phone: '',
      role: 'SUPER_ADMIN',
      avatar_url: null,
      country_code: db.platform_settings.default_country_code || 'MA',
      city: '',
      preferred_lang: 'ar',
      is_suspended: false,
      is_demo: false,
      created_at: ts,
      updated_at: ts,
    };
    db.profiles.push(admin);
    db.credentials.push({
      user_id: admin.id,
      password_hash: hashPassword(password),
    });
    addAuditLog(db, admin, 'ADMIN_CLAIMED', 'profile', admin.id, { email: admin.email });
    saveDb(db);

    const token = signSessionToken(admin.id, admin.role);
    setSessionCookie(res, token, req);
    res.status(201).json({ user: admin, token });
  });

  router.post('/auth/admin-passcode', (req, res) => {
    const db = getDb();
    if (!isEnvAdminPasscodeConfigured()) {
      res.status(400).json({ error: 'ADMIN_PASSCODE is not configured' });
      return;
    }
    const { passcode, email } = req.body || {};
    if (!passcode || typeof passcode !== 'string' || !verifyAdminPasscode(passcode)) {
      res.status(401).json({ error: 'Invalid admin passcode' });
      return;
    }
    const targetEmail =
      typeof email === 'string' && email.includes('@')
        ? email.trim().toLowerCase()
        : 'admin@bazarooo.com';
    let admin = db.profiles.find((p) => isSuperAdminRole(p.role) && !p.is_demo);
    if (!admin) {
      const ts = new Date().toISOString();
      admin = {
        id: crypto.randomUUID(),
        email: targetEmail,
        full_name: 'BAZAROOO Super Admin',
        phone: '',
        role: 'SUPER_ADMIN',
        avatar_url: null,
        country_code: db.platform_settings.default_country_code || 'MA',
        city: '',
        preferred_lang: 'ar',
        is_suspended: false,
        is_demo: false,
        created_at: ts,
        updated_at: ts,
      };
      db.profiles.push(admin);
      saveDb(db);
    }
    const token = signSessionToken(admin.id, admin.role);
    setSessionCookie(res, token, req);
    res.json({ user: admin, token });
  });

  router.post('/auth/logout', (req, res) => {
    clearSessionCookie(res, req);
    res.json({ ok: true });
  });

  router.put('/auth/profile', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const user = db.profiles.find((p) => p.id === req.authUser!.id);
    if (!user) {
      res.status(404).json({ error: 'Profile not found' });
      return;
    }
    const { full_name, phone, country_code, city, preferred_lang } = req.body || {};
    if (typeof full_name === 'string' && full_name.trim().length >= 2) {
      user.full_name = full_name.trim();
    }
    if (typeof phone === 'string') user.phone = phone.trim();
    if (typeof country_code === 'string' && country_code.trim()) {
      const c = db.countries.find((x) => x.code === country_code.trim().toUpperCase() && x.is_active);
      if (c) user.country_code = c.code;
    }
    if (typeof city === 'string') user.city = city.trim();
    if (['ar', 'fr', 'en'].includes(preferred_lang)) user.preferred_lang = preferred_lang;
    user.updated_at = new Date().toISOString();
    saveDb(db);
    res.json({ user });
  });

  // ---------------- BOOTSTRAP (STRICTLY MASKED BANKS + GLOBAL MARKETS) ----------------
  router.get('/bootstrap', (req, res) => {
    const db = getDb();
    res.json({
      settings: db.platform_settings,
      countries: db.countries.filter((c) => c.is_active).sort((a, b) => a.sort_order - b.sort_order),
      regions: db.regions.filter((r) => r.is_active).sort((a, b) => a.sort_order - b.sort_order),
      cities: db.cities.filter((c) => c.is_active).sort((a, b) => a.sort_order - b.sort_order),
      currencies: db.currencies.filter((c) => c.is_active).sort((a, b) => a.sort_order - b.sort_order),
      categories: db.categories.filter((c) => c.is_active).sort((a, b) => a.sort_order - b.sort_order),
      plans: db.subscription_plans.filter((p) => p.is_active).sort((a, b) => a.sort_order - b.sort_order),
      banks: db.bank_accounts
        .filter((b) => b.is_active)
        .sort((a, b) => a.sort_order - b.sort_order)
        .map(toMaskedBankAccount),
      paypalStatus: getPayPalConfigStatus(),
      googleAuthStatus: getGoogleAuthConfigStatus(req),
      supabaseConfigured: Boolean(
        process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_ANON_KEY?.trim()
      ),
    });
  });

  // ---------------- PRODUCTS ----------------
  router.get('/products', async (req: AuthedRequest, res) => {
    if (isSupabasePersistenceEnabled()) {
      try {
        const result = await listPublicProducts({
          q: typeof req.query.q === 'string' ? req.query.q : undefined,
          category: typeof req.query.category === 'string' ? req.query.category : undefined,
          storeId: typeof req.query.storeId === 'string' ? req.query.storeId : undefined,
          country: typeof req.query.country === 'string' ? req.query.country : undefined,
          currency: typeof req.query.currency === 'string' ? req.query.currency : undefined,
          discountOnly: req.query.discountOnly === 'true',
          inStockOnly: req.query.inStockOnly === 'true',
          sort: typeof req.query.sort === 'string' ? req.query.sort : undefined,
          limit: req.query.limit !== undefined ? Number(req.query.limit) : undefined,
          offset: req.query.offset !== undefined ? Number(req.query.offset) : 0,
          userId: req.authUser?.id || null,
        });
        res.json(result);
      } catch (error) {
        const status = error instanceof SupabaseRepositoryError ? error.status : 503;
        res.status(status).json({
          error: 'Supabase catalog is temporarily unavailable',
          code: 'SUPABASE_REPOSITORY_UNAVAILABLE',
        });
      }
      return;
    }

    const db = getDb();
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const category = typeof req.query.category === 'string' ? req.query.category : '';
    const storeId = typeof req.query.storeId === 'string' ? req.query.storeId : '';
    const country = typeof req.query.country === 'string' ? req.query.country : '';
    const currency = typeof req.query.currency === 'string' ? req.query.currency : '';
    const discountOnly = req.query.discountOnly === 'true';
    const inStockOnly = req.query.inStockOnly === 'true';
    const sort = typeof req.query.sort === 'string' ? req.query.sort : 'newest';

    const favSet = new Set(
      req.authUser
        ? db.product_favorites.filter((f) => f.user_id === req.authUser!.id).map((f) => f.product_id)
        : []
    );

    const countryMap = new Map(db.countries.map((c) => [c.code.toUpperCase(), c]));
    const storeMap = new Map(db.stores.map((s) => [s.id, s]));

    if (db.platform_settings.enabled_sections?.market === false) {
      res.json({ products: [], total: 0, hasMore: false, limit: 20, offset: 0 });
      return;
    }

    let items = db.products.filter((p) => {
      if (p.is_demo) return false;
      const store = storeMap.get(p.store_id);
      if (!store || !isStoreSubscriptionActive(store, db.subscriptions)) return false;
      if (!isProductPubliclyVisible(p, store, country)) return false;
      const c = countryMap.get((store?.country_code || '').toUpperCase());
      if (c && (!c.is_active || !c.marketplace_enabled)) return false;
      return true;
    });

    items = filterGlobalProducts(items, storeMap, {
      q,
      category,
      storeId,
      countryCode: country,
      currencyCode: currency,
      discountOnly,
      inStockOnly,
    });

    if (sort === 'price_asc') {
      items.sort(
        (a, b) =>
          calculateDiscountedPrice(a.price_mad, a.discount_percent) -
          calculateDiscountedPrice(b.price_mad, b.discount_percent)
      );
    } else if (sort === 'price_desc') {
      items.sort(
        (a, b) =>
          calculateDiscountedPrice(b.price_mad, b.discount_percent) -
          calculateDiscountedPrice(a.price_mad, a.discount_percent)
      );
    } else if (sort === 'popular') {
      items.sort((a, b) => b.favorites_count + b.views_count - (a.favorites_count + a.views_count));
    } else {
      items.sort((a, b) => b.created_at.localeCompare(a.created_at));
    }

    const enriched = items.map((p) => {
      const store = storeMap.get(p.store_id) || null;
      const cat = db.categories.find((c) => c.id === p.category_id) || null;
      const video = db.product_videos.find((v) => v.product_id === p.id && v.is_active) || null;
      const resolvedCurrency = p.currency_code || store?.currency_code || db.platform_settings.default_currency || 'MAD';
      return {
        ...attachProductRating(db, p),
        currency_code: resolvedCurrency,
        final_price_mad: calculateDiscountedPrice(p.price_mad, p.discount_percent),
        store,
        category: cat,
        has_video: Boolean(video),
        video_id: video?.id || null,
        is_favorited: favSet.has(p.id),
      };
    });

    const limitParam = req.query.limit !== undefined ? Number(req.query.limit) : undefined;
    const offsetParam = req.query.offset !== undefined ? Number(req.query.offset) : 0;
    const paged = paginateArray(enriched, limitParam, offsetParam);

    res.json({
      products: paged.items,
      total: paged.total,
      hasMore: paged.hasMore,
      limit: paged.limit,
      offset: paged.offset,
    });
  });

  // ---------------- BEST SELLING PRODUCTS (STRICTLY CONFIRMED / DELIVERED ORDERS) ----------------
  router.get('/products/best-sellers', (req: AuthedRequest, res) => {
    const db = getDb();
    const country = typeof req.query.country === 'string' ? req.query.country : '';
    const limit = Math.min(24, Math.max(1, Number(req.query.limit) || 12));
    const favSet = new Set(
      req.authUser
        ? db.product_favorites.filter((f) => f.user_id === req.authUser!.id).map((f) => f.product_id)
        : []
    );

    const rows = computeBestSellingProducts({
      orders: db.orders,
      products: db.products,
      stores: db.stores,
      subscriptions: db.subscriptions,
      countryCode: country,
      includeDemo: false,
      limit,
    });

    const products = rows.map((row) => {
      const resolvedCurrency =
        row.product.currency_code ||
        row.store?.currency_code ||
        db.platform_settings.default_currency ||
        'MAD';
      return {
        ...attachProductRating(db, row.product),
        currency_code: resolvedCurrency,
        final_price_mad: calculateDiscountedPrice(row.product.price_mad, row.product.discount_percent),
        store: row.store,
        category: db.categories.find((c) => c.id === row.product.category_id) || null,
        units_sold: row.units_sold,
        confirmed_orders_count: row.confirmed_orders_count,
        revenue: row.revenue,
        is_favorited: favSet.has(row.product.id),
      };
    });

    res.json({ products });
  });

  router.get('/products/:id', (req: AuthedRequest, res) => {
    const db = getDb();
    const product = db.products.find((p) => p.id === req.params.id);
    if (!product) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    const store = db.stores.find((s) => s.id === product.store_id) || null;
    const isPrivileged =
      Boolean(req.authUser && (isAdminUser(req.authUser) || store?.owner_id === req.authUser.id));
    const effectiveStatus = resolveProductStatus(product);
    if (
      !isPrivileged &&
      (!store ||
        !isStoreSubscriptionActive(store, db.subscriptions) ||
        effectiveStatus !== 'ACTIVE')
    ) {
      res.status(404).json({ error: 'Product not available' });
      return;
    }

    product.views_count += 1;
    if (store) store.visits_count += 1;
    saveDb(db);

    const category = db.categories.find((c) => c.id === product.category_id) || null;
    const videos = db.product_videos.filter((v) => v.product_id === product.id && v.is_active);
    const reviews = (db.product_reviews || [])
      .filter((r) => r.product_id === product.id)
      .sort((a, b) => (b.updated_at || b.created_at).localeCompare(a.updated_at || a.created_at));
    const ratingStats = computeRatingStats(reviews);
    const is_favorited = req.authUser
      ? db.product_favorites.some(
          (f) => f.user_id === req.authUser!.id && f.product_id === product.id
        )
      : false;

    res.json({
      product: {
        ...product,
        rating_avg: ratingStats.rating_avg,
        rating_count: ratingStats.rating_count,
        rating_breakdown: ratingStats.breakdown,
        reviews,
        status: effectiveStatus,
        final_price_mad: calculateDiscountedPrice(product.price_mad, product.discount_percent),
        store,
        category,
        videos,
        is_favorited,
      },
    });
  });

  router.get('/products/:id/reviews', (req, res) => {
    const db = getDb();
    const product = db.products.find((p) => p.id === req.params.id);
    if (!product) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    const reviews = (db.product_reviews || [])
      .filter((r) => r.product_id === product.id)
      .sort((a, b) => (b.updated_at || b.created_at).localeCompare(a.updated_at || a.created_at));
    const stats = computeRatingStats(reviews);
    res.json({
      reviews,
      rating_avg: stats.rating_avg,
      rating_count: stats.rating_count,
      rating_breakdown: stats.breakdown,
    });
  });

  router.post('/products/:id/reviews', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const product = db.products.find((p) => p.id === req.params.id);
    if (!product) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    const store = db.stores.find((s) => s.id === product.store_id);
    if (
      product.is_archived ||
      product.status === 'DRAFT' ||
      product.status === 'HIDDEN' ||
      !store ||
      !store.is_active
    ) {
      res.status(400).json({ error: 'Reviews are not allowed on unavailable products' });
      return;
    }
    const rawRating = Number(req.body?.rating);
    if (!Number.isFinite(rawRating) || rawRating < 1 || rawRating > 5) {
      res.status(400).json({ error: 'Rating between 1 and 5 stars is required' });
      return;
    }
    const ratingNum = Math.min(5, Math.max(1, Math.round(rawRating)));
    const comment = typeof req.body?.comment === 'string' ? req.body.comment.trim().slice(0, 600) : '';
    if (comment.length < 2) {
      res.status(400).json({ error: 'Review comment is required (at least 2 characters)' });
      return;
    }

    if (!Array.isArray(db.product_reviews)) db.product_reviews = [];
    const ts = new Date().toISOString();
    const existing = db.product_reviews.find(
      (r) => r.product_id === product.id && r.user_id === req.authUser!.id
    );
    let review: ProductReview;
    if (existing) {
      existing.rating = ratingNum;
      existing.comment = comment;
      existing.author_name = req.authUser!.full_name;
      existing.updated_at = ts;
      review = existing;
    } else {
      review = {
        id: crypto.randomUUID(),
        product_id: product.id,
        store_id: product.store_id,
        user_id: req.authUser!.id,
        author_name: req.authUser!.full_name,
        rating: ratingNum,
        comment,
        is_demo: false,
        created_at: ts,
        updated_at: ts,
      };
      db.product_reviews.unshift(review);
    }

    const reviews = db.product_reviews
      .filter((r) => r.product_id === product.id)
      .sort((a, b) => (b.updated_at || b.created_at).localeCompare(a.updated_at || a.created_at));
    const stats = computeRatingStats(reviews);
    product.rating_avg = stats.rating_avg;
    product.rating_count = stats.rating_count;
    product.updated_at = ts;
    saveDb(db);

    res.status(existing ? 200 : 201).json({
      review,
      reviews,
      rating_avg: stats.rating_avg,
      rating_count: stats.rating_count,
      rating_breakdown: stats.breakdown,
    });
  });

  router.post('/products/:id/favorite', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const product = db.products.find((p) => p.id === req.params.id);
    if (!product) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    const idx = db.product_favorites.findIndex(
      (f) => f.user_id === req.authUser!.id && f.product_id === product.id
    );
    let favorited: boolean;
    if (idx >= 0) {
      db.product_favorites.splice(idx, 1);
      product.favorites_count = Math.max(0, product.favorites_count - 1);
      favorited = false;
    } else {
      db.product_favorites.push({ user_id: req.authUser!.id, product_id: product.id });
      product.favorites_count += 1;
      favorited = true;
    }
    saveDb(db);
    res.json({ favorited, favorites_count: product.favorites_count });
  });

  router.get('/favorites', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const favIds = new Set(
      db.product_favorites.filter((f) => f.user_id === req.authUser!.id).map((f) => f.product_id)
    );
    const products = db.products
      .filter((p) => favIds.has(p.id))
      .map((p) => ({
        ...attachProductRating(db, p),
        final_price_mad: calculateDiscountedPrice(p.price_mad, p.discount_percent),
        store: db.stores.find((s) => s.id === p.store_id) || null,
        category: db.categories.find((c) => c.id === p.category_id) || null,
        is_favorited: true,
      }));
    res.json({ products });
  });

  // ---------------- VIDEO FEED ----------------
  router.get('/videos', (req: AuthedRequest, res) => {
    const db = getDb();
    const country = typeof req.query.country === 'string' ? req.query.country.trim().toUpperCase() : '';
    const storeMap = new Map(db.stores.map((s) => [s.id, s]));
    const productMap = new Map(db.products.map((p) => [p.id, p]));
    const profileMap = new Map(db.profiles.map((p) => [p.id, p]));

    const videos = db.product_videos.filter((v) => {
      if (!isOfficialMediaPubliclyVisible(v)) return false;
      if (v.is_demo) return false;
      const store = v.store_id ? storeMap.get(v.store_id) : undefined;
      const author = v.seller_id ? profileMap.get(v.seller_id) : undefined;

      if (v.store_id) {
        if (!store || !store.is_active) return false;
        // If linked to a product or published as a store video without being a standalone user reel, ensure store subscription active
        if (v.product_id && !isStoreSubscriptionActive(store, db.subscriptions)) return false;
        if ((v.media_kind || 'video') !== 'reel' && !isStoreSubscriptionActive(store, db.subscriptions)) return false;
      } else {
        if (author && author.is_suspended) return false;
      }

      if (v.product_id) {
        const product = productMap.get(v.product_id);
        if (!product || !store || !isProductPubliclyVisible(product, store, country)) return false;
      } else if (country && country !== 'ALL') {
        const itemCountry = (store?.country_code || author?.country_code || 'MA').toUpperCase();
        if (itemCountry !== country) return false;
      }
      return true;
    });

    const uid = req.authUser?.id;
    const likedSet = new Set(uid ? db.video_likes.filter((l) => l.user_id === uid).map((l) => l.video_id) : []);
    const savedSet = new Set(uid ? db.video_saves.filter((s) => s.user_id === uid).map((s) => s.video_id) : []);
    const storeFollowSet = new Set(uid ? db.store_follows.filter((f) => f.user_id === uid).map((f) => f.store_id) : []);

    const enriched = videos.map((v) => {
      const product = v.product_id ? productMap.get(v.product_id) || null : null;
      const store = v.store_id ? storeMap.get(v.store_id) || null : null;
      const author = v.seller_id ? profileMap.get(v.seller_id) || null : null;
      const category = product ? db.categories.find((c) => c.id === product.category_id) || null : null;
      const comments = db.video_comments.filter((c) => c.video_id === v.id);
      const safeVideo = sanitizePublicReelPayload(v, store);
      return {
        ...safeVideo,
        author_name: store?.name || author?.full_name || 'BAZAROOO Creator',
        creator: null,
        product: product
          ? {
              ...attachProductRating(db, product),
              final_price_mad: calculateDiscountedPrice(product.price_mad, product.discount_percent),
            }
          : null,
        store,
        category,
        comments,
        liked: likedSet.has(v.id),
        saved: savedSet.has(v.id),
        following_store: store ? storeFollowSet.has(store.id) : false,
        following_creator: false,
      };
    });

    const limitParam = req.query.limit !== undefined ? Number(req.query.limit) : undefined;
    const offsetParam = req.query.offset !== undefined ? Number(req.query.offset) : 0;
    const paged = paginateArray(enriched, limitParam, offsetParam);

    res.json({
      videos: paged.items,
      total: paged.total,
      hasMore: paged.hasMore,
      limit: paged.limit,
      offset: paged.offset,
    });
  });

  // Any authenticated user or merchant can publish a Reel (product link optional)
  router.post('/reels', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const uid = req.authUser!.id;
    const store = db.stores.find((s) => s.owner_id === uid) || null;
    const {
      product_id,
      title_ar,
      title_fr,
      title_en,
      description_ar,
      description_fr,
      description_en,
      video_url,
      poster_url,
      cover_url,
      r2_key,
      stream_uid,
      stream_status,
      playback_url,
      autoplay_default,
      sound_default,
    } = req.body || {};

    const cleanVideoUrl = sanitizeSafeUrl(video_url);
    const cleanPlaybackUrl = sanitizeSafeUrl(playback_url);
    const cleanStreamUid = typeof stream_uid === 'string' && stream_uid.trim() ? stream_uid.trim() : null;
    if (!cleanVideoUrl && !cleanPlaybackUrl && !cleanStreamUid) {
      res.status(400).json({ error: 'Valid Reel video upload or URL is required before publishing' });
      return;
    }

    let linkedProduct: Product | null = null;
    if (typeof product_id === 'string' && product_id.trim()) {
      if (!store) {
        res.status(403).json({ error: 'Only merchants with an active store can link store products to a Reel' });
        return;
      }
      linkedProduct = db.products.find((p) => p.id === product_id.trim() && p.store_id === store.id) || null;
      if (!linkedProduct) {
        res.status(404).json({ error: 'Linked product not found in your store' });
        return;
      }
    }

    const ts = new Date().toISOString();
    const cleanCover = sanitizeSafeUrl(cover_url);
    const cleanPosterInput = sanitizeSafeUrl(poster_url);
    const cleanPoster =
      cleanCover ||
      cleanPosterInput ||
      linkedProduct?.images[0] ||
      store?.logo_url ||
      req.authUser!.avatar_url ||
      '/src/assets/images/product_wireless_headphones_1795556958128.jpg';
    const fallbackTitle =
      (typeof title_ar === 'string' && title_ar.trim()) ||
      linkedProduct?.title_ar ||
      (typeof description_ar === 'string' && description_ar.trim().slice(0, 60)) ||
      store?.name ||
      req.authUser!.full_name ||
      'BAZAROOO Reel';

    const video: ProductVideo = {
      id: crypto.randomUUID(),
      product_id: linkedProduct ? linkedProduct.id : null,
      store_id: store ? store.id : null,
      seller_id: uid,
      author_name: store?.name || req.authUser!.full_name || 'BAZAROOO Creator',
      creator_id: null,
      media_kind: 'reel',
      title_ar: String(title_ar || fallbackTitle).trim(),
      title_fr: String(title_fr || title_ar || linkedProduct?.title_fr || fallbackTitle).trim(),
      title_en: String(title_en || title_ar || linkedProduct?.title_en || fallbackTitle).trim(),
      description_ar: typeof description_ar === 'string' ? description_ar.trim() : '',
      description_fr: typeof description_fr === 'string' ? description_fr.trim() : '',
      description_en: typeof description_en === 'string' ? description_en.trim() : '',
      video_url: cleanVideoUrl,
      poster_url: cleanPoster,
      cover_url: cleanCover || cleanPoster,
      r2_key: typeof r2_key === 'string' && r2_key.trim() ? r2_key.trim() : null,
      stream_uid: cleanStreamUid,
      stream_status: typeof stream_status === 'string' && stream_status.trim() ? stream_status.trim() : null,
      playback_url: cleanPlaybackUrl,
      autoplay_default: autoplay_default !== undefined ? Boolean(autoplay_default) : true,
      sound_default: sound_default !== undefined ? Boolean(sound_default) : false,
      duration_seconds: 15,
      likes_count: 0,
      comments_count: 0,
      saves_count: 0,
      shares_count: 0,
      views_count: 0,
      affiliate_code: null,
      is_active: true,
      is_demo: false,
      created_at: ts,
      updated_at: ts,
    };
    db.product_videos.unshift(video);
    saveDb(db);
    res.status(201).json({ video });
  });

  router.post('/videos/:id/like', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const video = db.product_videos.find((v) => v.id === req.params.id);
    if (!video) {
      res.status(404).json({ error: 'Video not found' });
      return;
    }
    const idx = db.video_likes.findIndex(
      (l) => l.user_id === req.authUser!.id && l.video_id === video.id
    );
    let liked: boolean;
    if (idx >= 0) {
      db.video_likes.splice(idx, 1);
      video.likes_count = Math.max(0, video.likes_count - 1);
      liked = false;
    } else {
      db.video_likes.push({ user_id: req.authUser!.id, video_id: video.id });
      video.likes_count += 1;
      liked = true;
    }
    saveDb(db);
    res.json({ liked, likes_count: video.likes_count });
  });

  router.post('/videos/:id/save', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const video = db.product_videos.find((v) => v.id === req.params.id);
    if (!video) {
      res.status(404).json({ error: 'Video not found' });
      return;
    }
    const idx = db.video_saves.findIndex(
      (s) => s.user_id === req.authUser!.id && s.video_id === video.id
    );
    let saved: boolean;
    if (idx >= 0) {
      db.video_saves.splice(idx, 1);
      video.saves_count = Math.max(0, video.saves_count - 1);
      saved = false;
    } else {
      db.video_saves.push({ user_id: req.authUser!.id, video_id: video.id });
      video.saves_count += 1;
      saved = true;
    }
    saveDb(db);
    res.json({ saved, saves_count: video.saves_count });
  });

  router.post('/videos/:id/comments', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const video = db.product_videos.find((v) => v.id === req.params.id);
    if (!video) {
      res.status(404).json({ error: 'Video not found' });
      return;
    }
    const { text } = req.body || {};
    if (!text || typeof text !== 'string' || !text.trim()) {
      res.status(400).json({ error: 'Comment text is required' });
      return;
    }
    const comment = {
      id: crypto.randomUUID(),
      video_id: video.id,
      user_id: req.authUser!.id,
      author_name: req.authUser!.full_name,
      text: text.trim().slice(0, 500),
      created_at: new Date().toISOString(),
    };
    db.video_comments.unshift(comment);
    video.comments_count += 1;
    saveDb(db);
    res.status(201).json({ comment, comments_count: video.comments_count });
  });

  router.post('/videos/:id/view', (req, res) => {
    const db = getDb();
    const video = db.product_videos.find((v) => v.id === req.params.id);
    if (video) {
      video.views_count += 1;
      saveDb(db);
    }
    res.json({ ok: true });
  });

  // ---------------- STORES ----------------
  router.get('/stores', async (req: AuthedRequest, res) => {
    if (isSupabasePersistenceEnabled()) {
      try {
        const result = await listPublicStores({
          q: typeof req.query.q === 'string' ? req.query.q : undefined,
          category: typeof req.query.category === 'string' ? req.query.category : undefined,
          country: typeof req.query.country === 'string' ? req.query.country : undefined,
          currency: typeof req.query.currency === 'string' ? req.query.currency : undefined,
          limit: req.query.limit !== undefined ? Number(req.query.limit) : undefined,
          offset: req.query.offset !== undefined ? Number(req.query.offset) : 0,
          userId: req.authUser?.id || null,
        });
        res.json(result);
      } catch (error) {
        const status = error instanceof SupabaseRepositoryError ? error.status : 503;
        res.status(status).json({
          error: 'Supabase catalog is temporarily unavailable',
          code: 'SUPABASE_REPOSITORY_UNAVAILABLE',
        });
      }
      return;
    }

    const db = getDb();
    const country = typeof req.query.country === 'string' ? req.query.country : '';
    const currency = typeof req.query.currency === 'string' ? req.query.currency : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const countryMap = new Map(db.countries.map((c) => [c.code.toUpperCase(), c]));

    let stores = db.stores.filter((s) => {
      if (!isStoreSubscriptionActive(s, db.subscriptions)) return false;
      if (s.is_demo) return false;
      const c = countryMap.get((s.country_code || '').toUpperCase());
      if (c && (!c.is_active || !c.marketplace_enabled)) return false;
      return true;
    });

    // Exclude logged-in user's own store from public directory browsing
    stores = excludeOwnStores(stores, req.authUser?.id);

    stores = filterGlobalStores(stores, {
      q: '',
      countryCode: country,
      currencyCode: currency,
    });

    if (category && category !== 'all') {
      stores = stores.filter(
        (s) =>
          s.category_id === category ||
          db.products.some(
            (p) => p.store_id === s.id && p.category_id === category && isProductPubliclyVisible(p, s)
          )
      );
    }

    if (q.trim()) {
      stores = searchStoresByNameOnly(stores, q);
    } else {
      stores = sortStoresWithOfficialFirst(stores);
    }

    const uid = req.authUser?.id;
    const followSet = new Set(uid ? db.store_follows.filter((f) => f.user_id === uid).map((f) => f.store_id) : []);

    const nowMs = Date.now();
    const activeStoriesByStore = new Map<string, number>();
    for (const st of db.stories || []) {
      if (isStoryActive(st, nowMs) && !st.is_demo) {
        activeStoriesByStore.set(st.store_id, (activeStoriesByStore.get(st.store_id) || 0) + 1);
      }
    }

    const enriched = stores.map((s) => ({
      ...s,
      country: countryMap.get((s.country_code || '').toUpperCase()) || null,
      products_count: db.products.filter((p) => p.store_id === s.id && isProductPubliclyVisible(p, s)).length,
      videos_count: db.product_videos.filter((v) => {
        if (v.store_id !== s.id || !v.is_active) return false;
        if (!v.product_id) return true;
        const prod = db.products.find((p) => p.id === v.product_id);
        return Boolean(prod && isProductPubliclyVisible(prod, s));
      }).length,
      active_stories_count: activeStoriesByStore.get(s.id) || 0,
      following: followSet.has(s.id),
    }));

    const limitParam = req.query.limit !== undefined ? Number(req.query.limit) : undefined;
    const offsetParam = req.query.offset !== undefined ? Number(req.query.offset) : 0;
    const paged = paginateArray(enriched, limitParam, offsetParam);

    res.json({
      stores: paged.items,
      total: paged.total,
      hasMore: paged.hasMore,
      limit: paged.limit,
      offset: paged.offset,
    });
  });

  router.get('/stores/check-username', (req: AuthedRequest, res) => {
    const db = getDb();
    const raw = typeof req.query.username === 'string' ? req.query.username : '';
    const storeId = typeof req.query.storeId === 'string' ? req.query.storeId : '';
    const validation = validateStoreSlug(raw);
    if (!validation.valid) {
      res.json({
        available: false,
        normalized: validation.normalized,
        reason: validation.reason,
      });
      return;
    }

    const taken = db.stores.some((s) => {
      if (storeId && s.id === storeId) return false;
      if (req.authUser && s.owner_id === req.authUser.id && !storeId) return false;
      if (s.slug.toLowerCase() === validation.normalized) return true;
      if (s.username.toLowerCase() === validation.normalized) return true;
      return (s.previous_slugs || []).some((p) => p.toLowerCase() === validation.normalized);
    });

    if (taken) {
      const takenSet = new Set<string>();
      for (const s of db.stores) {
        takenSet.add(s.slug.toLowerCase());
        takenSet.add(s.username.toLowerCase());
        for (const p of s.previous_slugs || []) takenSet.add(p.toLowerCase());
      }
      const suggestion = generateUniqueStoreSlug(validation.normalized, takenSet);
      res.json({
        available: false,
        normalized: validation.normalized,
        reason: 'TAKEN',
        suggestions: [suggestion],
      });
      return;
    }

    res.json({
      available: true,
      normalized: validation.normalized,
    });
  });

  router.get('/stores/:id', (req: AuthedRequest, res) => {
    const db = getDb();
    const activeStores = db.stores.filter((s) => isStoreSubscriptionActive(s, db.subscriptions));
    const lookup = resolveStoreSlugLookup(activeStores, req.params.id);
    const store = lookup.store;
    if (!store) {
      res.status(404).json({ error: 'Store not found or subscription expired' });
      return;
    }

    store.visits_count += 1;
    saveDb(db);

    const country = db.countries.find((c) => c.code === store.country_code) || null;
    const category = store.category_id
      ? db.categories.find((c) => c.id === store.category_id) || null
      : null;
    const uid = req.authUser?.id;
    const following = uid
      ? db.store_follows.some((f) => f.user_id === uid && f.store_id === store.id)
      : false;
    const favSet = new Set(
      uid ? db.product_favorites.filter((f) => f.user_id === uid).map((f) => f.product_id) : []
    );

    const products = db.products
      .filter((p) => p.store_id === store.id && isProductPubliclyVisible(p, store))
      .map((p) => ({
        ...attachProductRating(db, p),
        currency_code: p.currency_code || store.currency_code || 'MAD',
        final_price_mad: calculateDiscountedPrice(p.price_mad, p.discount_percent),
        category: db.categories.find((c) => c.id === p.category_id) || null,
        is_favorited: favSet.has(p.id),
      }));

    const videos = db.product_videos
      .filter((v) => {
        if (v.store_id !== store.id || !isOfficialMediaPubliclyVisible(v)) return false;
        if (!v.product_id) return true;
        const prod = db.products.find((p) => p.id === v.product_id);
        return Boolean(prod && isProductPubliclyVisible(prod, store));
      })
      .map((v) => ({
        ...sanitizePublicReelPayload(v, store),
        product: v.product_id ? db.products.find((p) => p.id === v.product_id) || null : null,
      }));

    const nowMs = Date.now();
    const stories = (db.stories || [])
      .filter((st) => st.store_id === store.id && isStoryActive(st, nowMs) && isOfficialMediaPubliclyVisible(st))
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((st) => {
        const { employee_id: _eid, updated_by_employee_id: _ueid, ...publicStory } = st;
        return {
          ...publicStory,
          product: st.product_id ? db.products.find((p) => p.id === st.product_id) || null : null,
        };
      });

    const reviews = db.store_reviews
      .filter((r) => r.store_id === store.id)
      .sort((a, b) => (b.updated_at || b.created_at).localeCompare(a.updated_at || a.created_at));
    const storeRatingStats = computeRatingStats(reviews);

    res.json({
      redirect_to_slug: lookup.redirectToSlug,
      matched_via: lookup.matchedVia,
      store: {
        ...store,
        rating_avg: reviews.length > 0 ? storeRatingStats.rating_avg : store.rating_avg,
        rating_count: reviews.length > 0 ? storeRatingStats.rating_count : store.rating_count,
        country,
        category,
        products_count: products.length,
        videos_count: videos.length,
        stories_count: stories.length,
        following,
      },
      products,
      videos,
      stories,
      reviews,
      rating_breakdown: storeRatingStats.breakdown,
    });
  });

  // ---------------- STORIES (PUBLIC FEED + VIEW TRACKING) ----------------
  router.get('/stories', (req: AuthedRequest, res) => {
    const db = getDb();
    const nowMs = Date.now();
    const uid = req.authUser?.id;
    const viewerKey = typeof req.query.viewerKey === 'string' ? req.query.viewerKey.trim() : '';

    const viewedStoryIds = new Set(
      (db.story_views || [])
        .filter((sv) => (uid && sv.viewer_id === uid) || (viewerKey && sv.viewer_key === viewerKey))
        .map((sv) => sv.story_id)
    );

    const storeMap = new Map(db.stores.map((s) => [s.id, s]));
    const activeStories = (db.stories || [])
      .filter((st) => {
        if (!isStoryActive(st, nowMs)) return false;
        if (!isOfficialMediaPubliclyVisible(st)) return false;
        if (st.is_demo) return false;
        const store = storeMap.get(st.store_id);
        return Boolean(store && isStoreSubscriptionActive(store, db.subscriptions, nowMs));
      })
      .sort((a, b) => a.created_at.localeCompare(b.created_at));

    const groupsMap = new Map<
      string,
      {
        store: any;
        stories: any[];
        hasUnviewed: boolean;
        latestAt: string;
      }
    >();

    for (const st of activeStories) {
      const store = storeMap.get(st.store_id)!;
      const product = st.product_id ? db.products.find((p) => p.id === st.product_id) || null : null;
      const viewed = viewedStoryIds.has(st.id);
      const { employee_id: _eid, updated_by_employee_id: _ueid, ...publicStory } = st;
      const enrichedStory = {
        ...publicStory,
        viewed,
        store,
        product: product
          ? {
              ...product,
              final_price_mad: calculateDiscountedPrice(product.price_mad, product.discount_percent),
            }
          : null,
      };
      const existingGroup = groupsMap.get(store.id);
      if (!existingGroup) {
        groupsMap.set(store.id, {
          store,
          stories: [enrichedStory],
          hasUnviewed: !viewed,
          latestAt: st.created_at,
        });
      } else {
        existingGroup.stories.push(enrichedStory);
        if (!viewed) existingGroup.hasUnviewed = true;
        if (st.created_at > existingGroup.latestAt) existingGroup.latestAt = st.created_at;
      }
    }

    const storeGroups = Array.from(groupsMap.values()).sort((a, b) => {
      if (a.hasUnviewed !== b.hasUnviewed) return a.hasUnviewed ? -1 : 1;
      return b.latestAt.localeCompare(a.latestAt);
    });

    res.json({
      storeGroups,
      stories: activeStories,
    });
  });

  router.post('/stories/:id/view', (req: AuthedRequest, res) => {
    const db = getDb();
    const story = (db.stories || []).find((st) => st.id === req.params.id);
    if (!story) {
      res.status(404).json({ error: 'Story not found' });
      return;
    }
    const uid = req.authUser?.id || null;
    const rawKey = typeof req.body?.viewerKey === 'string' && req.body.viewerKey.trim()
      ? req.body.viewerKey.trim().slice(0, 80)
      : uid
        ? `user:${uid}`
        : `anon:${req.ip || 'visitor'}`;
    const viewerKey = uid ? `user:${uid}` : rawKey;

    const already = (db.story_views || []).some(
      (sv) => sv.story_id === story.id && ((uid && sv.viewer_id === uid) || sv.viewer_key === viewerKey)
    );
    if (!already) {
      db.story_views.push({
        id: crypto.randomUUID(),
        story_id: story.id,
        viewer_id: uid,
        viewer_key: viewerKey,
        viewer_name: req.authUser?.full_name || null,
        viewed_at: new Date().toISOString(),
        is_demo: false,
      });
      story.views_count += 1;
      saveDb(db);
    }
    res.json({ ok: true, views_count: story.views_count });
  });

  // ---------------- CONTENT REPORTS (PUBLIC / USER) ----------------
  router.post('/reports', (req: AuthedRequest, res) => {
    const db = getDb();
    const { target_type, target_id, reason, details } = req.body || {};
    const validTargets: ReportTargetType[] = ['store', 'product', 'video', 'story'];
    if (!validTargets.includes(target_type) || !target_id || typeof target_id !== 'string') {
      res.status(400).json({ error: 'Valid target_type and target_id are required' });
      return;
    }
    if (!reason || typeof reason !== 'string' || reason.trim().length < 2) {
      res.status(400).json({ error: 'Report reason is required' });
      return;
    }

    const exists =
      (target_type === 'store' && db.stores.some((s) => s.id === target_id)) ||
      (target_type === 'product' && db.products.some((p) => p.id === target_id)) ||
      (target_type === 'video' && db.product_videos.some((v) => v.id === target_id)) ||
      (target_type === 'story' && (db.stories || []).some((st) => st.id === target_id));
    if (!exists) {
      res.status(404).json({ error: 'Reported target not found' });
      return;
    }

    const ts = new Date().toISOString();
    const report: Report = {
      id: crypto.randomUUID(),
      reporter_id: req.authUser?.id || null,
      reporter_email: req.authUser?.email || null,
      target_type,
      target_id,
      reason: reason.trim().slice(0, 120),
      details: typeof details === 'string' ? details.trim().slice(0, 600) : '',
      status: 'open',
      admin_note: null,
      reviewed_by: null,
      reviewed_at: null,
      is_demo: false,
      created_at: ts,
      updated_at: ts,
    };
    db.reports.unshift(report);
    saveDb(db);
    res.status(201).json({ report });
  });

  router.post('/stores/:id/reviews', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const store = db.stores.find((s) => s.id === req.params.id && s.is_active);
    if (!store) {
      res.status(404).json({ error: 'Store not found' });
      return;
    }
    const rawRating = Number(req.body?.rating);
    if (!Number.isFinite(rawRating) || rawRating < 1 || rawRating > 5) {
      res.status(400).json({ error: 'Rating between 1 and 5 stars is required' });
      return;
    }
    const ratingNum = Math.min(5, Math.max(1, Math.round(rawRating)));
    const comment = typeof req.body?.comment === 'string' ? req.body.comment.trim().slice(0, 600) : '';
    if (comment.length < 2) {
      res.status(400).json({ error: 'Review comment is required' });
      return;
    }

    const ts = new Date().toISOString();
    const existing = db.store_reviews.find(
      (r) => r.store_id === store.id && r.user_id === req.authUser!.id
    );
    let review: StoreReview;
    if (existing) {
      existing.rating = ratingNum;
      existing.comment = comment;
      existing.author_name = req.authUser!.full_name;
      existing.updated_at = ts;
      review = existing;
    } else {
      review = {
        id: crypto.randomUUID(),
        store_id: store.id,
        user_id: req.authUser!.id,
        author_name: req.authUser!.full_name,
        rating: ratingNum,
        comment,
        is_demo: false,
        created_at: ts,
        updated_at: ts,
      };
      db.store_reviews.unshift(review);
    }

    const storeReviews = db.store_reviews
      .filter((r) => r.store_id === store.id)
      .sort((a, b) => (b.updated_at || b.created_at).localeCompare(a.updated_at || a.created_at));
    const stats = computeRatingStats(storeReviews);
    store.rating_count = stats.rating_count;
    store.rating_avg = stats.rating_avg;
    store.updated_at = ts;
    saveDb(db);

    res.status(existing ? 200 : 201).json({
      review,
      reviews: storeReviews,
      rating_avg: store.rating_avg,
      rating_count: store.rating_count,
      rating_breakdown: stats.breakdown,
    });
  });

  router.post('/stores/:id/follow', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const store = db.stores.find((s) => s.id === req.params.id);
    if (!store) {
      res.status(404).json({ error: 'Store not found' });
      return;
    }
    const idx = db.store_follows.findIndex(
      (f) => f.user_id === req.authUser!.id && f.store_id === store.id
    );
    let following: boolean;
    if (idx >= 0) {
      db.store_follows.splice(idx, 1);
      store.followers_count = Math.max(0, store.followers_count - 1);
      following = false;
    } else {
      db.store_follows.push({ user_id: req.authUser!.id, store_id: store.id });
      store.followers_count += 1;
      following = true;
    }
    saveDb(db);
    res.json({ following, followers_count: store.followers_count });
  });

  // ---------------- SHARE TRACKING ----------------
  router.post('/shares', (req: AuthedRequest, res) => {
    const db = getDb();
    const { target_type, target_id, platform, country_code } = req.body || {};
    const validTypes: ShareTargetType[] = ['home', 'product', 'store', 'video', 'offer'];
    const validPlatforms: SharePlatform[] = [
      'whatsapp',
      'facebook',
      'messenger',
      'instagram',
      'tiktok',
      'telegram',
      'x',
      'copy_link',
      'native',
    ];
    if (!validTypes.includes(target_type) || !validPlatforms.includes(platform)) {
      res.status(400).json({ error: 'Invalid share target_type or platform' });
      return;
    }

    const targetIdStr = typeof target_id === 'string' && target_id.trim() ? target_id.trim() : 'home';
    let storeId: string | null = null;
    let productId: string | null = null;
    let videoId: string | null = null;

    if (target_type === 'product' || target_type === 'offer') {
      const p = db.products.find((x) => x.id === targetIdStr);
      if (p) {
        productId = p.id;
        storeId = p.store_id;
      }
    } else if (target_type === 'store') {
      const s = db.stores.find((x) => x.id === targetIdStr || x.username === targetIdStr);
      if (s) storeId = s.id;
    } else if (target_type === 'video') {
      const v = db.product_videos.find((x) => x.id === targetIdStr);
      if (v) {
        videoId = v.id;
        productId = v.product_id;
        storeId = v.store_id;
      }
    }

    const ev: ShareEvent = {
      id: crypto.randomUUID(),
      target_type,
      target_id: targetIdStr,
      store_id: storeId,
      product_id: productId,
      video_id: videoId,
      creator_id: null,
      platform,
      user_id: req.authUser?.id || null,
      country_code: typeof country_code === 'string' ? country_code.toUpperCase() : null,
      is_demo: false,
      created_at: new Date().toISOString(),
    };
    db.share_events.unshift(ev);
    saveDb(db);
    res.status(201).json({ shareEvent: ev });
  });

  // ---------------- ORDERS ----------------
  router.post('/orders', async (req: AuthedRequest, res) => {
    if (isAtomicCommerceEnabled()) {
      const body = req.body || {};
      const orderId = crypto.randomUUID();
      const itemId = crypto.randomUUID();
      const quantity = Math.max(1, Math.min(20, Math.floor(Number(body.quantity) || 1)));
      try {
        const result = await createOrderAtomic({
          orderId,
          itemId,
          customerId: req.authUser?.id || null,
          productId: String(body.product_id || ''),
          quantity,
          customerName: String(body.customer_name || '').trim(),
          customerPhone: String(body.customer_phone || '').trim(),
          shippingCountry: String(body.shipping_country || '').trim().toUpperCase(),
          shippingCity: String(body.shipping_city || '').trim(),
          shippingAddress: String(body.shipping_address || '').trim(),
          couponCode: typeof body.coupon_code === 'string' ? body.coupon_code : null,
        });
        res.status(201).json(result);
      } catch (error) {
        const status = error instanceof SupabaseRepositoryError ? error.status : 503;
        res.status(status).json({
          error: status >= 500 ? 'Supabase commerce is temporarily unavailable' : 'Order could not be created',
          code: status >= 500 ? 'SUPABASE_COMMERCE_UNAVAILABLE' : 'ORDER_CREATION_FAILED',
        });
      }
      return;
    }

    const db = getDb();
    const {
      product_id,
      quantity,
      customer_name,
      customer_phone,
      shipping_country,
      shipping_city,
      shipping_address,
      affiliate_code,
      affiliate_link_id,
      coupon_code,
    } = req.body || {};

    const product = db.products.find((p) => p.id === product_id);
    if (!product || !product.is_active) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    const store = db.stores.find((s) => s.id === product.store_id);
    if (!isProductPubliclyVisible(product, store)) {
      res.status(400).json({ error: 'This product is currently out of stock or unavailable', code: 'OUT_OF_STOCK' });
      return;
    }
    const qty = Math.max(1, Math.min(20, Math.floor(Number(quantity) || 1)));
    if (product.stock < qty) {
      res.status(400).json({ error: 'Insufficient stock', code: 'INSUFFICIENT_STOCK' });
      return;
    }
    if (!customer_name || !customer_phone || !shipping_city || !shipping_address) {
      res.status(400).json({ error: 'Customer name, phone, city, and address are required' });
      return;
    }
    if (
      isRapidDuplicateOrder(db.orders, {
        store_id: product.store_id,
        product_id: product.id,
        customer_phone: String(customer_phone),
        shipping_address: String(shipping_address),
        quantity: qty,
      })
    ) {
      res.status(409).json({
        error: 'Duplicate order detected; please wait a moment before submitting again',
        code: 'DUPLICATE_ORDER',
      });
      return;
    }

    const currencyCode = product.currency_code || store?.currency_code || db.platform_settings.default_currency || 'MAD';
    const orderCountry =
      typeof shipping_country === 'string' && shipping_country.trim()
        ? shipping_country.trim().toUpperCase()
        : store?.country_code || db.platform_settings.default_country_code || 'MA';

    if (
      Array.isArray(product.available_countries) &&
      product.available_countries.length > 0 &&
      !product.available_countries.includes('ALL') &&
      !product.available_countries.includes(orderCountry)
    ) {
      res.status(400).json({
        error: `This product is not available for delivery in ${orderCountry}`,
        code: 'COUNTRY_NOT_AVAILABLE',
      });
      return;
    }

    const unitPrice = calculateDiscountedPrice(product.price_mad, product.discount_percent);
    const subtotalAmount = Math.round(unitPrice * qty * 100) / 100;
    let discountAmount = 0;
    let appliedCouponCode: string | null = null;

    if (typeof coupon_code === 'string' && coupon_code.trim() && store) {
      const normCoupon = normalizeReferralCode(coupon_code);
      const coupon = (db.seller_discounts || []).find(
        (d) =>
          d.store_id === store.id &&
          d.code === normCoupon &&
          d.is_active &&
          (!d.expires_at || Date.parse(d.expires_at) > Date.now()) &&
          (d.max_uses === null || d.uses_count < d.max_uses)
      );
      if (coupon && subtotalAmount >= coupon.min_order_amount) {
        discountAmount =
          coupon.discount_type === 'percentage'
            ? roundMoney((subtotalAmount * Math.min(90, coupon.discount_value)) / 100)
            : roundMoney(Math.min(subtotalAmount, coupon.discount_value));
        coupon.uses_count += 1;
        coupon.updated_at = new Date().toISOString();
        appliedCouponCode = coupon.code;
      }
    }

    const totalAmount = Math.max(0, roundMoney(subtotalAmount - discountAmount));
    const ts = new Date().toISOString();
    const orderId = crypto.randomUUID();

    // Affiliates ONLY promote BAZAROOO merchant subscriptions — never individual product orders
    void affiliate_code;
    void affiliate_link_id;

    const order: Order = {
      id: orderId,
      customer_id: req.authUser?.id || null,
      store_id: product.store_id,
      is_official_store_order: Boolean(store?.is_official),
      customer_name: String(customer_name).trim(),
      customer_phone: String(customer_phone).trim(),
      shipping_country: orderCountry,
      shipping_city: String(shipping_city).trim(),
      shipping_address: String(shipping_address).trim(),
      coupon_code: appliedCouponCode,
      discount_amount: discountAmount,
      total_mad: totalAmount,
      currency_code: currencyCode,
      status: 'pending',
      stock_deducted: false,
      affiliate_code: null,
      affiliate_link_id: null,
      items: [
        {
          id: crypto.randomUUID(),
          order_id: orderId,
          product_id: product.id,
          quantity: qty,
          unit_price_mad: unitPrice,
        },
      ],
      is_demo: false,
      created_at: ts,
      updated_at: ts,
    };

    // Stock is NOT deducted while order is pending — it is deducted once upon confirmation/delivery.
    db.orders.unshift(order);

    if (store) {
      const formattedTotalAr = formatMoney(totalAmount, currencyCode, db.currencies, 'ar');
      const formattedTotalEn = formatMoney(totalAmount, currencyCode, db.currencies, 'en');
      addNotification(db, {
        userId: store.owner_id,
        title_ar: 'طلب جديد على متجرك',
        title_fr: 'Nouvelle commande reçue',
        title_en: 'New store order received',
        body_ar: `طلب جديد للمنتج ${product.title_ar} بقيمة ${formattedTotalAr}.`,
        body_fr: `Nouvelle commande pour ${product.title_fr} (${formattedTotalEn}).`,
        body_en: `New order for ${product.title_en} (${formattedTotalEn}).`,
        type: 'order',
        is_demo: false,
      });
    }

    saveDb(db);
    res.status(201).json({ order });
  });

  router.get('/orders/my', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const orders = db.orders
      .filter((o) => o.customer_id === req.authUser!.id)
      .map((o) => ({
        ...o,
        store: db.stores.find((s) => s.id === o.store_id) || null,
        items: o.items.map((it) => ({
          ...it,
          product: db.products.find((p) => p.id === it.product_id) || null,
        })),
      }));
    res.json({ orders });
  });

  // ---------------- FILE UPLOADS & PRIVATE PROOF ACCESS ----------------
  router.post(
    '/upload/product-image',
    requireRole('SELLER', 'ADMIN'),
    upload.single('file'),
    (req, res) => {
      if (!req.file) {
        res.status(400).json({ error: 'Image file is required' });
        return;
      }
      try {
        const saved = saveSafeUploadFile(
          PRODUCT_IMAGES_DIR,
          req.file,
          ['image/jpeg', 'image/png', 'image/webp'],
          10 * 1024 * 1024
        );
        res.json({ url: saved.publicPath, filename: saved.filename });
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    }
  );

  router.post(
    '/upload/product-video',
    requireRole('SELLER', 'ADMIN'),
    upload.single('file'),
    (req, res) => {
      if (!req.file) {
        res.status(400).json({ error: 'Video file is required' });
        return;
      }
      try {
        const saved = saveSafeUploadFile(
          PRODUCT_VIDEOS_DIR,
          req.file,
          ['video/mp4', 'video/webm', 'video/quicktime'],
          50 * 1024 * 1024
        );
        res.json({ url: saved.publicPath, filename: saved.filename });
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    }
  );

  router.post(
    '/upload/store-asset',
    requireRole('SELLER', 'ADMIN'),
    upload.single('file'),
    (req, res) => {
      if (!req.file) {
        res.status(400).json({ error: 'Image file is required' });
        return;
      }
      try {
        const saved = saveSafeUploadFile(
          STORE_ASSETS_DIR,
          req.file,
          ['image/jpeg', 'image/png', 'image/webp'],
          10 * 1024 * 1024
        );
        res.json({ url: saved.publicPath, filename: saved.filename });
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    }
  );

  router.post(
    '/upload/store-profile-image',
    requireRole('SELLER', 'ADMIN'),
    upload.single('file'),
    (req, res) => {
      if (!req.file) {
        res.status(400).json({ error: 'Profile image file is required' });
        return;
      }
      try {
        const saved = saveSafeUploadFile(
          STORE_PROFILE_IMAGES_DIR,
          req.file,
          ['image/jpeg', 'image/png', 'image/webp'],
          10 * 1024 * 1024
        );
        res.json({ url: saved.publicPath, filename: saved.filename });
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    }
  );

  router.post(
    '/upload/store-cover-image',
    requireRole('SELLER', 'ADMIN'),
    upload.single('file'),
    (req, res) => {
      if (!req.file) {
        res.status(400).json({ error: 'Cover image file is required' });
        return;
      }
      try {
        const saved = saveSafeUploadFile(
          STORE_COVER_IMAGES_DIR,
          req.file,
          ['image/jpeg', 'image/png', 'image/webp'],
          12 * 1024 * 1024
        );
        res.json({ url: saved.publicPath, filename: saved.filename });
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    }
  );

  router.post(
    '/upload/story-media',
    requireRole('SELLER', 'ADMIN'),
    upload.single('file'),
    (req, res) => {
      if (!req.file) {
        res.status(400).json({ error: 'Story media file is required' });
        return;
      }
      const db = getDb();
      const maxMb = db.platform_settings.story_max_file_mb || 15;
      try {
        const saved = saveSafeUploadFile(
          STORE_STORIES_DIR,
          req.file,
          ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime'],
          maxMb * 1024 * 1024
        );
        const mediaType = req.file.mimetype.startsWith('video/') ? 'video' : 'image';
        res.json({ url: saved.publicPath, filename: saved.filename, mediaType });
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    }
  );



  async function uploadToSupabaseStorageIfConfigured(
    folder: string,
    filename: string,
    file: Express.Multer.File
  ): Promise<string | null> {
    const rawSupa = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '') || '';
    const supabaseUrl = /^https?:\/\//i.test(rawSupa)
      ? rawSupa
      : /^[a-z0-9-]{12,40}$/i.test(rawSupa) && !rawSupa.includes('.')
        ? `https://${rawSupa}.supabase.co`
        : rawSupa;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'bazarooo-assets';
    if (!supabaseUrl || !serviceKey) return null;
    try {
      const objectPath = `${folder}/${filename}`;
      const resp = await fetch(`${supabaseUrl}/storage/v1/object/${bucket}/${objectPath}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${serviceKey}`,
          apikey: serviceKey,
          'Content-Type': file.mimetype,
          'x-upsert': 'true',
        },
        body: new Uint8Array(file.buffer),
      });
      if (!resp.ok) return null;
      return `${supabaseUrl}/storage/v1/object/public/${bucket}/${objectPath}`;
    } catch {
      return null;
    }
  }

  router.post(
    '/upload/bank-logo',
    requireSuperAdmin,
    upload.single('file'),
    async (req, res) => {
      if (!req.file) {
        res.status(400).json({ error: 'Logo file is required' });
        return;
      }
      try {
        const saved = saveSafeUploadFile(
          BANK_LOGOS_DIR,
          req.file,
          ['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml'],
          5 * 1024 * 1024
        );
        const supabasePublicUrl = await uploadToSupabaseStorageIfConfigured(
          'bank-logos',
          saved.filename,
          req.file
        );
        res.json({
          url: supabasePublicUrl || saved.publicPath,
          filename: saved.filename,
          storage: supabasePublicUrl ? 'supabase' : 'local',
        });
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    }
  );

  // Restricted payment proof download/preview endpoint: ONLY submitting seller, SUPER_ADMIN, or employee with review_bank_transfers
  router.get('/files/payment-proofs/:filename', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const filename = path.basename(req.params.filename);
    const resolved = path.resolve(PAYMENT_PROOFS_DIR, filename);
    if (!resolved.startsWith(path.resolve(PAYMENT_PROOFS_DIR) + path.sep)) {
      res.status(400).json({ error: 'Invalid proof path' });
      return;
    }

    const transfer = db.bank_transfer_requests.find((r) => r.proof_path === filename);
    if (!transfer) {
      res.status(404).json({ error: 'Payment proof not found' });
      return;
    }
    const canViewProof =
      hasEmployeePermission(req.authUser, req.employeeProfile, ['review_bank_transfers', 'view_payments']) ||
      transfer.seller_id === req.authUser!.id;
    if (!canViewProof) {
      res.status(403).json({ error: 'Access denied to this payment proof' });
      return;
    }
    if (!fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Proof file missing from storage' });
      return;
    }

    if (req.query.download === '1') {
      res.download(resolved, transfer.proof_filename);
      return;
    }
    res.type(transfer.proof_mime || 'application/octet-stream');
    res.sendFile(resolved);
  });

  // ---------------- SELLER WORKFLOWS ----------------
  // Restricted Bank Instructions Reveal Endpoint: ONLY when SELLER/ADMIN explicitly selects a bank
  router.get(
    '/seller/bank-accounts/:id/instructions',
    requireRole('SELLER', 'ADMIN'),
    (req, res) => {
      const db = getDb();
      const bank = db.bank_accounts.find((b) => b.id === req.params.id && b.is_active);
      if (!bank) {
        res.status(404).json({ error: 'Bank account not found or inactive' });
        return;
      }
      res.json({
        bank: {
          id: bank.id,
          bank_code: bank.bank_code,
          bank_name: bank.bank_name,
          logo_url: bank.logo_url,
          account_holder: bank.account_holder,
          country_code: bank.country_code,
          currency_code: bank.currency_code,
          rib: bank.rib,
          iban: bank.iban,
          swift_bic: bank.swift_bic,
          instructions_ar: bank.instructions_ar,
          instructions_fr: bank.instructions_fr,
          instructions_en: bank.instructions_en,
        },
      });
    }
  );

  router.get('/seller/overview', requireRole('SELLER', 'ADMIN'), (req: AuthedRequest, res) => {
    const db = getDb();
    const uid = req.authUser!.id;
    const store = db.stores.find((s) => s.owner_id === uid) || null;
    const { subscription, plan, history } = getLatestSellerSubscription(uid);
    const products = store
      ? db.products.filter((p) => p.store_id === store.id).map((p) => attachProductRating(db, p))
      : [];
    const videos = store ? db.product_videos.filter((v) => v.store_id === store.id) : [];
    const orders = store
      ? db.orders
          .filter((o) => o.store_id === store.id)
          .map((o) => ({
            ...o,
            items: o.items.map((it) => ({
              ...it,
              product: db.products.find((p) => p.id === it.product_id) || null,
            })),
          }))
      : [];
    const transferRequests = db.bank_transfer_requests
      .filter((t) => t.seller_id === uid)
      .map((t) => {
        const destBank = db.bank_accounts.find((b) => b.id === t.destination_bank_id) || null;
        return {
          ...t,
          plan: db.subscription_plans.find((p) => p.id === t.plan_id) || null,
          destination_bank: destBank ? toMaskedBankAccount(destBank) : null,
        };
      });
    const payments = db.payments
      .filter((p) => p.seller_id === uid)
      .map((p) => ({
        ...p,
        plan: db.subscription_plans.find((pl) => pl.id === p.plan_id) || null,
      }));

    const storeShareEvents = store
      ? db.share_events.filter(
          (e) => e.store_id === store.id || (e.target_type === 'store' && e.target_id === store.id)
        )
      : [];
    const shareAnalytics = computeShareAnalytics(storeShareEvents);

    const nowMs = Date.now();
    const stories = store
      ? (db.stories || [])
          .filter((st) => st.store_id === store.id)
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .map((st) => {
            const expMs = Date.parse(st.expires_at);
            const remainingMs = Math.max(0, expMs - nowMs);
            const viewers = (db.story_views || [])
              .filter((sv) => sv.story_id === st.id)
              .sort((a, b) => b.viewed_at.localeCompare(a.viewed_at))
              .slice(0, 40);
            return {
              ...st,
              is_expired: !Number.isFinite(expMs) || expMs <= nowMs,
              remaining_ms: remainingMs,
              product: st.product_id ? db.products.find((p) => p.id === st.product_id) || null : null,
              viewers,
            };
          })
      : [];

    const reviews = store
      ? db.store_reviews
          .filter((r) => r.store_id === store.id)
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
      : [];

    const followers = store
      ? db.store_follows
          .filter((f) => f.store_id === store.id)
          .map((f) => {
            const prof = db.profiles.find((p) => p.id === f.user_id);
            return prof
              ? {
                  id: prof.id,
                  full_name: prof.full_name,
                  country_code: prof.country_code,
                  city: prof.city,
                  avatar_url: prof.avatar_url,
                }
              : null;
          })
          .filter(Boolean)
      : [];

    const lowStockThreshold = db.platform_settings.low_stock_threshold ?? 5;
    const outOfStockCount = products.filter((p) => p.stock <= 0).length;
    const lowStockCount = products.filter((p) => p.stock > 0 && p.stock <= lowStockThreshold).length;
    const availableStockUnits = products.reduce((acc, p) => acc + Math.max(0, Number(p.stock || 0)), 0);
    const salesByCountry = computeSellerSalesByCountry(orders, store?.country_code || 'MA');

    const todayPrefix = new Date().toISOString().slice(0, 10);
    const todayOrdersCount = orders.filter((o) => String(o.created_at || '').startsWith(todayPrefix)).length;
    const pendingOrdersCount = orders.filter((o) => o.status === 'pending' || o.status === 'confirmed').length;
    const completedOrdersCount = orders.filter((o) => o.status === 'delivered').length;
    const totalRevenueByCurrency: Record<string, number> = {};
    for (const o of orders) {
      if (o.status === 'cancelled') continue;
      const cur = (o.currency_code || store?.currency_code || 'MAD').toUpperCase();
      totalRevenueByCurrency[cur] =
        Math.round(((totalRevenueByCurrency[cur] || 0) + Number(o.total_mad || 0)) * 100) / 100;
    }
    const discounts = store
      ? (db.seller_discounts || [])
          .filter((d) => d.store_id === store.id)
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
      : [];

    res.json({
      store,
      subscription,
      plan,
      subscriptionHistory: history,
      products,
      videos,
      stories,
      reviews,
      followers,
      orders,
      discounts,
      delivery_settings: store?.delivery_settings || null,
      payment_settings: store?.payment_settings || null,
      transferRequests,
      payments,
      shareAnalytics,
      salesByCountry,
      stockStats: {
        lowStockThreshold,
        outOfStockCount,
        lowStockCount,
        availableStockUnits,
      },
      metrics: {
        totalProducts: products.length,
        totalOrders: orders.length,
        todayOrdersCount,
        pendingOrdersCount,
        completedOrdersCount,
        availableStockUnits,
        totalRevenueByCurrency,
        videoViews: videos.reduce((acc, v) => acc + v.views_count, 0),
        storyViews: stories.reduce((acc, st) => acc + st.views_count, 0),
        activeStories: stories.filter((st) => isStoryActive(st, nowMs)).length,
        storeVisits: store?.visits_count || 0,
        followersCount: store?.followers_count || 0,
        favorites: products.reduce((acc, p) => acc + p.favorites_count, 0),
      },
    });
  });

  // Seller Stories Management
  router.get('/seller/stories', requireRole('SELLER', 'ADMIN'), (req: AuthedRequest, res) => {
    const db = getDb();
    const store = db.stores.find((s) => s.owner_id === req.authUser!.id);
    if (!store) {
      res.json({ stories: [] });
      return;
    }
    const nowMs = Date.now();
    const stories = (db.stories || [])
      .filter((st) => st.store_id === store.id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((st) => {
        const expMs = Date.parse(st.expires_at);
        return {
          ...st,
          is_expired: !Number.isFinite(expMs) || expMs <= nowMs,
          remaining_ms: Math.max(0, expMs - nowMs),
          product: st.product_id ? db.products.find((p) => p.id === st.product_id) || null : null,
          viewers: (db.story_views || [])
            .filter((sv) => sv.story_id === st.id)
            .sort((a, b) => b.viewed_at.localeCompare(a.viewed_at))
            .slice(0, 40),
        };
      });
    res.json({ stories });
  });

  router.post('/seller/stories', requireRole('SELLER', 'ADMIN'), (req: AuthedRequest, res) => {
    const db = getDb();
    const store = db.stores.find((s) => s.owner_id === req.authUser!.id);
    if (!store) {
      res.status(400).json({ error: 'Create your store before publishing a story' });
      return;
    }
    if (!isAdminUser(req.authUser!)) {
      const { subscription } = getLatestSellerSubscription(req.authUser!.id);
      if (!subscription || subscription.status !== 'Active') {
        res.status(403).json({
          error: 'An active subscription is required to publish stories.',
          code: 'SUBSCRIPTION_REQUIRED',
        });
        return;
      }
    }
    const {
      media_type,
      media_url,
      caption,
      product_id,
      duration_hours,
      r2_key,
      stream_uid,
      playback_url,
    } = req.body || {};
    const cleanStoryMediaUrl = sanitizeSafeUrl(media_url);
    const cleanStoryPlaybackUrl = sanitizeSafeUrl(playback_url);
    if (!cleanStoryMediaUrl) {
      res.status(400).json({ error: 'Valid Story image or video URL is required' });
      return;
    }
    let linkedProductId: string | null = null;
    if (typeof product_id === 'string' && product_id.trim()) {
      const prod = db.products.find((p) => p.id === product_id && p.store_id === store.id);
      if (!prod) {
        res.status(404).json({ error: 'Linked product not found in your store' });
        return;
      }
      linkedProductId = prod.id;
    }

    const now = new Date();
    const ts = now.toISOString();
    const requestedDuration = Number(duration_hours);
    const chosenDurationHours: 12 | 24 | 48 =
      requestedDuration === 12 ? 12 : requestedDuration === 48 ? 48 : 24;
    const finalHours = [12, 24, 48].includes(requestedDuration)
      ? chosenDurationHours
      : (db.platform_settings.story_duration_hours || 24);
    const story: Story = {
      id: crypto.randomUUID(),
      store_id: store.id,
      seller_id: req.authUser!.id,
      media_type: media_type === 'video' ? 'video' : 'image',
      media_url: cleanStoryMediaUrl,
      r2_key: typeof r2_key === 'string' && r2_key.trim() ? r2_key.trim() : null,
      stream_uid: typeof stream_uid === 'string' && stream_uid.trim() ? stream_uid.trim() : null,
      playback_url: cleanStoryPlaybackUrl,
      caption: typeof caption === 'string' ? caption.trim().slice(0, 240) : '',
      product_id: linkedProductId,
      duration_hours: chosenDurationHours,
      views_count: 0,
      expires_at: computeStoryExpiry(now, finalHours),
      is_active: true,
      is_suspended: false,
      is_demo: false,
      created_at: ts,
      updated_at: ts,
    };
    db.stories.unshift(story);
    saveDb(db);
    res.status(201).json({ story });
  });

  router.delete('/seller/stories/:id', requireRole('SELLER', 'ADMIN'), (req: AuthedRequest, res) => {
    const db = getDb();
    const idx = (db.stories || []).findIndex((st) => st.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: 'Story not found' });
      return;
    }
    const story = db.stories[idx];
    const store = db.stores.find((s) => s.id === story.store_id);
    if (!isSuperAdminRole(req.authUser!.role) && store?.owner_id !== req.authUser!.id) {
      res.status(403).json({ error: 'You do not own this story' });
      return;
    }
    db.stories.splice(idx, 1);
    db.story_views = (db.story_views || []).filter((sv) => sv.story_id !== story.id);
    saveDb(db);
    res.json({ ok: true });
  });

  router.post('/seller/store', requireRole('SELLER', 'ADMIN'), (req: AuthedRequest, res) => {
    const db = getDb();
    const uid = req.authUser!.id;
    const {
      name,
      username,
      slug,
      category_id,
      description,
      country_code,
      region,
      city,
      currency_code,
      whatsapp_phone,
      contact_email,
      social_links,
      logo_url,
      banner_url,
      banner_position,
      affiliate_enabled,
    } = req.body || {};
    if (!name || typeof name !== 'string' || name.trim().length < 2) {
      res.status(400).json({ error: 'Store name is required' });
      return;
    }
    if (!whatsapp_phone || typeof whatsapp_phone !== 'string' || whatsapp_phone.trim().length < 6) {
      res.status(400).json({ error: 'Valid WhatsApp number is required' });
      return;
    }

    const existing = db.stores.find((s) => s.owner_id === uid);
    const requestedCountryCode =
      typeof country_code === 'string' && country_code.trim()
        ? country_code.trim().toUpperCase()
        : existing?.country_code || db.platform_settings.default_country_code || 'MA';
    const validCountry = db.countries.find((c) => c.code === requestedCountryCode && c.is_active);
    if (!validCountry) {
      res.status(400).json({ error: 'Selected country is not enabled on this platform' });
      return;
    }

    const requestedCurrencyCode =
      typeof currency_code === 'string' && currency_code.trim()
        ? currency_code.trim().toUpperCase()
        : existing?.currency_code || validCountry.default_currency || db.platform_settings.default_currency || 'MAD';
    const validCurrency = db.currencies.find((c) => c.code === requestedCurrencyCode && c.is_active);
    if (!validCurrency) {
      res.status(400).json({ error: 'Selected currency is not enabled' });
      return;
    }

    const rawHandle = typeof slug === 'string' && slug.trim()
      ? slug
      : typeof username === 'string' && username.trim()
        ? username
        : '';

    let validatedSlug: string | null = null;
    if (rawHandle.trim()) {
      const check = validateStoreSlug(rawHandle);
      if (!check.valid) {
        res.status(400).json({
          error:
            check.reason === 'RESERVED'
              ? 'This store handle is reserved and cannot be used'
              : 'Store username/slug must be 3-40 lowercase letters, numbers, or hyphens',
          code: check.reason,
        });
        return;
      }
      const isConflict = db.stores.some((s) => {
        if (existing && s.id === existing.id) return false;
        if (s.slug.toLowerCase() === check.normalized) return true;
        if (s.username.toLowerCase() === check.normalized) return true;
        return (s.previous_slugs || []).some((p) => p.toLowerCase() === check.normalized);
      });
      if (isConflict) {
        res.status(409).json({ error: 'Store @username / URL slug is already taken' });
        return;
      }
      validatedSlug = check.normalized;
    }

    const safeSocial =
      social_links && typeof social_links === 'object'
        ? {
            instagram: sanitizeSafeUrl(social_links.instagram, { allowRelative: false, bareDomainPrefix: 'https://instagram.com/' }) || '',
            tiktok: sanitizeSafeUrl(social_links.tiktok, { allowRelative: false, bareDomainPrefix: 'https://tiktok.com/@' }) || '',
            facebook: sanitizeSafeUrl(social_links.facebook, { allowRelative: false, bareDomainPrefix: 'https://facebook.com/' }) || '',
            website: sanitizeSafeUrl(social_links.website, { allowRelative: false }) || '',
          }
        : undefined;

    const validBannerPos = ['top', 'center', 'bottom'].includes(banner_position) ? banner_position : undefined;
    const ts = new Date().toISOString();

    if (existing) {
      existing.name = name.trim();
      if (validatedSlug) {
        const oldSlug = existing.slug;
        if (oldSlug && oldSlug.toLowerCase() !== validatedSlug.toLowerCase()) {
          const prev = new Set((existing.previous_slugs || []).map((p) => p.toLowerCase()));
          prev.add(oldSlug.toLowerCase());
          prev.delete(validatedSlug.toLowerCase());
          existing.previous_slugs = Array.from(prev);
        }
        existing.slug = validatedSlug;
        existing.username = validatedSlug;
      }
      if (typeof category_id === 'string' && category_id.trim()) {
        existing.category_id = category_id.trim();
      }
      existing.description = typeof description === 'string' ? description.trim() : existing.description;
      existing.country_code = validCountry.code;
      if (typeof region === 'string') existing.region = region.trim();
      existing.city = typeof city === 'string' && city.trim() ? city.trim() : existing.city;
      existing.currency_code = validCurrency.code;
      existing.whatsapp_phone = whatsapp_phone.trim();
      if (typeof contact_email === 'string') existing.contact_email = contact_email.trim();
      if (safeSocial) existing.social_links = safeSocial;
      if (typeof logo_url === 'string' || logo_url === null) existing.logo_url = sanitizeSafeUrl(logo_url);
      if (typeof banner_url === 'string' || banner_url === null) existing.banner_url = sanitizeSafeUrl(banner_url);
      if (validBannerPos) existing.banner_position = validBannerPos;
      if (affiliate_enabled !== undefined) existing.affiliate_enabled = Boolean(affiliate_enabled);
      existing.updated_at = ts;
      saveDb(db);
      res.json({ store: existing });
      return;
    }

    const takenSlugs = new Set<string>();
    for (const s of db.stores) {
      takenSlugs.add(s.slug.toLowerCase());
      takenSlugs.add(s.username.toLowerCase());
      for (const p of s.previous_slugs || []) takenSlugs.add(p.toLowerCase());
    }
    const generatedSlug = validatedSlug || generateUniqueStoreSlug(name.trim(), takenSlugs);
    const store = {
      id: crypto.randomUUID(),
      owner_id: uid,
      name: name.trim(),
      slug: generatedSlug,
      previous_slugs: [],
      username: generatedSlug,
      category_id: typeof category_id === 'string' && category_id.trim() ? category_id.trim() : 'cat-other',
      description: typeof description === 'string' ? description.trim() : '',
      country_code: validCountry.code,
      region: typeof region === 'string' ? region.trim() : '',
      city: typeof city === 'string' && city.trim() ? city.trim() : '',
      currency_code: validCurrency.code,
      whatsapp_phone: whatsapp_phone.trim(),
      contact_email: typeof contact_email === 'string' ? contact_email.trim() : '',
      social_links: safeSocial || {},
      logo_url: sanitizeSafeUrl(logo_url),
      banner_url: sanitizeSafeUrl(banner_url),
      banner_position: validBannerPos || 'center',
      affiliate_enabled: affiliate_enabled === undefined ? true : Boolean(affiliate_enabled),
      is_verified: false,
      is_active: true,
      followers_count: 0,
      visits_count: 0,
      rating_avg: 0,
      rating_count: 0,
      is_demo: false,
      created_at: ts,
      updated_at: ts,
    };
    db.stores.unshift(store);
    saveDb(db);
    res.status(201).json({ store });
  });

  router.post('/seller/products', requireRole('SELLER', 'ADMIN'), (req: AuthedRequest, res) => {
    const db = getDb();
    const uid = req.authUser!.id;
    const store = db.stores.find((s) => s.owner_id === uid);
    if (!store) {
      res.status(400).json({ error: 'Create your store before adding products' });
      return;
    }

    const storeProducts = db.products.filter((p) => p.store_id === store.id);
    if (!isAdminUser(req.authUser!)) {
      const { subscription, plan } = getLatestSellerSubscription(uid);
      const check = canSellerPublishProduct(plan, storeProducts.length, subscription?.status || null);
      if (!check.allowed) {
        res.status(403).json({
          error:
            check.reason === 'PRODUCT_LIMIT_REACHED'
              ? 'You have reached your subscription product limit. Upgrade your plan.'
              : 'An active subscription is required to publish products.',
          code: check.reason,
        });
        return;
      }
    }

    const {
      category_id,
      sku,
      country_code,
      available_countries,
      title_ar,
      title_fr,
      title_en,
      description_ar,
      description_fr,
      description_en,
      price_mad,
      compare_at_price,
      currency_code,
      discount_percent,
      stock,
      is_active,
      status,
      auto_republish_on_restock,
      attributes,
      images,
      video_url,
    } = req.body || {};

    if (!title_ar || Number(price_mad) <= 0) {
      res.status(400).json({ error: 'Product title and valid price are required' });
      return;
    }

    const dupProduct = findDuplicateProduct(db.products, {
      store_id: store.id,
      title_ar: String(title_ar),
      title_en: typeof title_en === 'string' ? title_en : undefined,
      sku: typeof sku === 'string' ? sku : undefined,
    });
    if (dupProduct) {
      res.status(409).json({
        error: 'A product with the same title or SKU already exists in your store',
        code: 'DUPLICATE_PRODUCT',
      });
      return;
    }

    const reqCur =
      typeof currency_code === 'string' && currency_code.trim()
        ? currency_code.trim().toUpperCase()
        : store.currency_code || db.platform_settings.default_currency || 'MAD';
    const validCurrency = db.currencies.find((c) => c.code === reqCur && c.is_active);
    const finalCurrency = validCurrency ? validCurrency.code : store.currency_code || 'MAD';
    const reqCountry =
      typeof country_code === 'string' && country_code.trim()
        ? country_code.trim().toUpperCase()
        : store.country_code || db.platform_settings.default_country_code || 'MA';
    const parsedStock = parseNonNegativeInt(stock, 0);
    const resolvedCategoryId = normalizeCategoryId(category_id, db.categories, store.category_id || 'cat-other');
    const selectedCategory = db.categories.find((c) => c.id === resolvedCategoryId);
    const attrCheck = validateProductAttributesForCategory(
      attributes,
      selectedCategory?.attributes_schema || []
    );
    if (!attrCheck.valid) {
      res.status(400).json({
        error: 'Missing required category attributes',
        missingKeys: attrCheck.missingKeys,
      });
      return;
    }
    const parsedPrice = roundMoney(Number(price_mad));
    const parsedCompareAt = Number(compare_at_price) > parsedPrice ? roundMoney(Number(compare_at_price)) : null;
    const cleanImages = Array.isArray(images)
      ? images.map((u: unknown) => sanitizeSafeUrl(u)).filter((u): u is string => Boolean(u))
      : [];
    const requestedActive = is_active !== undefined ? Boolean(is_active) : status !== 'HIDDEN' && status !== 'DRAFT';
    const requestedStatus =
      status === 'DRAFT' || status === 'HIDDEN' || status === 'ACTIVE' || status === 'OUT_OF_STOCK'
        ? status
        : undefined;

    const ts = new Date().toISOString();
    const product: Product = {
      id: crypto.randomUUID(),
      store_id: store.id,
      category_id: resolvedCategoryId,
      sku: typeof sku === 'string' ? sku.trim() : '',
      country_code: reqCountry,
      available_countries: Array.isArray(available_countries)
        ? available_countries.map((c: unknown) => String(c || '').trim().toUpperCase()).filter(Boolean)
        : [reqCountry],
      title_ar: String(title_ar).trim(),
      title_fr: String(title_fr || title_ar).trim(),
      title_en: String(title_en || title_ar).trim(),
      description_ar: String(description_ar || '').trim(),
      description_fr: String(description_fr || description_ar || '').trim(),
      description_en: String(description_en || description_ar || '').trim(),
      price_mad: parsedPrice,
      compare_at_price: parsedCompareAt,
      currency_code: finalCurrency,
      discount_percent: Math.min(90, Math.max(0, Math.floor(Number(discount_percent) || 0))),
      stock: parsedStock,
      images: cleanImages.length > 0 ? cleanImages : ['/src/assets/images/product_home_organizer_1795556960157.jpg'],
      video_url: sanitizeSafeUrl(video_url),
      attributes: attrCheck.sanitized,
      is_active: requestedActive && parsedStock > 0,
      status: resolveProductStatus({
        stock: parsedStock,
        is_active: requestedActive,
        status: requestedStatus,
      }),
      auto_republish_on_restock: auto_republish_on_restock === undefined ? true : Boolean(auto_republish_on_restock),
      favorites_count: 0,
      views_count: 0,
      is_demo: false,
      created_at: ts,
      updated_at: ts,
    };

    db.products.unshift(product);
    if (product.video_url) {
      syncProductInlineVideo(db, product, product.video_url, ts);
    }
    saveDb(db);
    res.status(201).json({ product });
  });

  router.put('/seller/products/:id', requireRole('SELLER', 'ADMIN'), (req: AuthedRequest, res) => {
    const db = getDb();
    const product = db.products.find((p) => p.id === req.params.id);
    if (!product) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    const store = db.stores.find((s) => s.id === product.store_id);
    if (!isSuperAdminRole(req.authUser!.role) && store?.owner_id !== req.authUser!.id) {
      res.status(403).json({ error: 'You do not own this product' });
      return;
    }

    const {
      sku,
      country_code,
      available_countries,
      title_ar,
      title_fr,
      title_en,
      description_ar,
      description_fr,
      description_en,
      price_mad,
      compare_at_price,
      currency_code,
      discount_percent,
      stock,
      is_active,
      status,
      auto_republish_on_restock,
      category_id,
      attributes,
      images,
      video_url,
    } = req.body || {};

    const nextTitleAr = typeof title_ar === 'string' && title_ar.trim() ? title_ar.trim() : product.title_ar;
    const nextTitleEn = typeof title_en === 'string' && title_en.trim() ? title_en.trim() : product.title_en;
    const nextSku = typeof sku === 'string' ? sku.trim() : product.sku;
    const dupEdit = findDuplicateProduct(db.products, {
      store_id: product.store_id,
      title_ar: nextTitleAr,
      title_en: nextTitleEn,
      sku: nextSku,
      excludeProductId: product.id,
    });
    if (dupEdit) {
      res.status(409).json({
        error: 'Another product with the same title or SKU already exists in your store',
        code: 'DUPLICATE_PRODUCT',
      });
      return;
    }

    if (typeof sku === 'string') product.sku = sku.trim();
    if (typeof country_code === 'string' && country_code.trim()) {
      product.country_code = country_code.trim().toUpperCase();
    }
    if (Array.isArray(available_countries)) {
      product.available_countries = available_countries
        .map((c: unknown) => String(c || '').trim().toUpperCase())
        .filter(Boolean);
    }
    if (typeof title_ar === 'string' && title_ar.trim()) product.title_ar = title_ar.trim();
    if (typeof title_fr === 'string' && title_fr.trim()) product.title_fr = title_fr.trim();
    if (typeof title_en === 'string' && title_en.trim()) product.title_en = title_en.trim();
    if (typeof description_ar === 'string') product.description_ar = description_ar.trim();
    if (typeof description_fr === 'string') product.description_fr = description_fr.trim();
    if (typeof description_en === 'string') product.description_en = description_en.trim();
    if (Number(price_mad) > 0) product.price_mad = roundMoney(Number(price_mad));
    if (compare_at_price !== undefined) {
      product.compare_at_price =
        Number(compare_at_price) > product.price_mad ? roundMoney(Number(compare_at_price)) : null;
    }
    if (typeof currency_code === 'string' && currency_code.trim()) {
      const cur = db.currencies.find((c) => c.code === currency_code.trim().toUpperCase() && c.is_active);
      if (cur) product.currency_code = cur.code;
    }
    if (discount_percent !== undefined) product.discount_percent = Math.min(90, Math.max(0, Math.floor(Number(discount_percent) || 0)));
    if (auto_republish_on_restock !== undefined) {
      product.auto_republish_on_restock = Boolean(auto_republish_on_restock);
    }
    if (typeof category_id === 'string' && category_id.trim()) {
      product.category_id = normalizeCategoryId(category_id, db.categories, product.category_id || 'cat-other');
    }
    if (attributes !== undefined) {
      const cat = db.categories.find((c) => c.id === product.category_id);
      const attrCheck = validateProductAttributesForCategory(attributes, cat?.attributes_schema || []);
      if (!attrCheck.valid) {
        res.status(400).json({
          error: 'Missing required category attributes',
          missingKeys: attrCheck.missingKeys,
        });
        return;
      }
      product.attributes = attrCheck.sanitized;
    }
    if (Array.isArray(images)) {
      const cleanImages = images.map((u: unknown) => sanitizeSafeUrl(u)).filter((u): u is string => Boolean(u));
      if (cleanImages.length > 0) product.images = cleanImages;
    }

    const explicitStatus =
      status === 'DRAFT' || status === 'HIDDEN' || status === 'ACTIVE' ? status : undefined;
    if (stock !== undefined || explicitStatus || is_active !== undefined) {
      const nextStockVal = stock !== undefined ? parseNonNegativeInt(stock, product.stock) : product.stock;
      const forceActive = explicitStatus === 'ACTIVE' || is_active === true;
      const effExplicit =
        explicitStatus || (is_active === false ? 'HIDDEN' : undefined);
      const stockUpdate = applyProductStockUpdate(product, nextStockVal, {
        forceActive,
        explicitStatus: effExplicit,
      });
      product.stock = stockUpdate.stock;
      product.is_active = stockUpdate.is_active;
      product.status = stockUpdate.status;
    } else {
      product.status = resolveProductStatus(product);
    }

    const ts = new Date().toISOString();
    if (video_url !== undefined) {
      syncProductInlineVideo(db, product, sanitizeSafeUrl(video_url), ts);
    }
    product.updated_at = ts;
    saveDb(db);
    res.json({ product });
  });

  router.patch('/seller/products/:id/stock', requireRole('SELLER', 'ADMIN'), (req: AuthedRequest, res) => {
    const db = getDb();
    const product = db.products.find((p) => p.id === req.params.id);
    if (!product) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    const store = db.stores.find((s) => s.id === product.store_id);
    if (!isSuperAdminRole(req.authUser!.role) && store?.owner_id !== req.authUser!.id) {
      res.status(403).json({ error: 'You do not own this product' });
      return;
    }
    const { stock, auto_republish_on_restock, publish_now, status } = req.body || {};
    if (auto_republish_on_restock !== undefined) {
      product.auto_republish_on_restock = Boolean(auto_republish_on_restock);
    }
    const stockVal = stock !== undefined ? Number(stock) : product.stock;
    const explicitStatus =
      status === 'ACTIVE' || status === 'DRAFT' || status === 'HIDDEN' ? status : undefined;
    const updated = applyProductStockUpdate(product, stockVal, {
      forceActive: publish_now === true || explicitStatus === 'ACTIVE',
      explicitStatus,
    });
    product.stock = updated.stock;
    product.is_active = updated.is_active;
    product.status = updated.status;
    product.updated_at = new Date().toISOString();
    saveDb(db);
    res.json({ product });
  });

  router.delete('/seller/products/:id', requireRole('SELLER', 'ADMIN'), (req: AuthedRequest, res) => {
    const db = getDb();
    const idx = db.products.findIndex((p) => p.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    const product = db.products[idx];
    const store = db.stores.find((s) => s.id === product.store_id);
    if (!isSuperAdminRole(req.authUser!.role) && store?.owner_id !== req.authUser!.id) {
      res.status(403).json({ error: 'You do not own this product' });
      return;
    }
    db.products.splice(idx, 1);
    db.product_videos = db.product_videos.filter((v) => v.product_id !== product.id);
    db.featured_products = (db.featured_products || []).filter((f) => f.product_id !== product.id);
    db.product_favorites = (db.product_favorites || []).filter((fav) => fav.product_id !== product.id);
    saveDb(db);
    res.json({ ok: true });
  });

  router.post('/seller/videos', requireRole('SELLER', 'ADMIN'), (req: AuthedRequest, res) => {
    const db = getDb();
    const uid = req.authUser!.id;
    const store = db.stores.find((s) => s.owner_id === uid);
    if (!store) {
      res.status(400).json({ error: 'Store required' });
      return;
    }
    if (!isAdminUser(req.authUser!)) {
      const { subscription, plan } = getLatestSellerSubscription(uid);
      const check = canSellerPublishVideo(plan, subscription?.status || null);
      if (!check.allowed) {
        res.status(403).json({
          error: 'Product videos require an active Pro or Business subscription.',
          code: check.reason,
        });
        return;
      }
    }

    const {
      product_id,
      title_ar,
      title_fr,
      title_en,
      description_ar,
      description_fr,
      description_en,
      media_kind,
      video_url,
      poster_url,
      cover_url,
      r2_key,
      stream_uid,
      stream_status,
      playback_url,
      autoplay_default,
      sound_default,
    } = req.body || {};

    let linkedProduct: Product | null = null;
    if (typeof product_id === 'string' && product_id.trim()) {
      linkedProduct = db.products.find((p) => p.id === product_id.trim() && p.store_id === store.id) || null;
      if (!linkedProduct) {
        res.status(404).json({ error: 'Linked product not found in your store' });
        return;
      }
    }

    const ts = new Date().toISOString();
    const cleanCover = sanitizeSafeUrl(cover_url);
    const cleanPosterInput = sanitizeSafeUrl(poster_url);
    const cleanPoster =
      cleanCover ||
      cleanPosterInput ||
      linkedProduct?.images[0] ||
      store.logo_url ||
      store.banner_url ||
      '/src/assets/images/product_wireless_headphones_1795556958128.jpg';
    const fallbackTitle = linkedProduct?.title_ar || (typeof description_ar === 'string' && description_ar.trim().slice(0, 60)) || store.name;
    const video = {
      id: crypto.randomUUID(),
      product_id: linkedProduct ? linkedProduct.id : null,
      store_id: store.id,
      seller_id: uid,
      creator_id: null,
      media_kind: (media_kind === 'reel' ? 'reel' : 'video') as 'video' | 'reel',
      title_ar: String(title_ar || fallbackTitle).trim(),
      title_fr: String(title_fr || title_ar || linkedProduct?.title_fr || fallbackTitle).trim(),
      title_en: String(title_en || title_ar || linkedProduct?.title_en || fallbackTitle).trim(),
      description_ar: typeof description_ar === 'string' ? description_ar.trim() : '',
      description_fr: typeof description_fr === 'string' ? description_fr.trim() : '',
      description_en: typeof description_en === 'string' ? description_en.trim() : '',
      video_url: sanitizeSafeUrl(video_url),
      poster_url: cleanPoster,
      cover_url: cleanCover || cleanPoster,
      r2_key: typeof r2_key === 'string' && r2_key.trim() ? r2_key.trim() : null,
      stream_uid: typeof stream_uid === 'string' && stream_uid.trim() ? stream_uid.trim() : null,
      stream_status: typeof stream_status === 'string' && stream_status.trim() ? stream_status.trim() : null,
      playback_url: sanitizeSafeUrl(playback_url),
      autoplay_default: autoplay_default !== undefined ? Boolean(autoplay_default) : true,
      sound_default: sound_default !== undefined ? Boolean(sound_default) : false,
      duration_seconds: 15,
      likes_count: 0,
      comments_count: 0,
      saves_count: 0,
      shares_count: 0,
      views_count: 0,
      affiliate_code: null,
      is_active: true,
      is_demo: false,
      created_at: ts,
      updated_at: ts,
    };
    db.product_videos.unshift(video);
    saveDb(db);
    res.status(201).json({ video });
  });

  router.patch('/seller/orders/:id', requireRole('SELLER', 'ADMIN'), (req: AuthedRequest, res) => {
    const db = getDb();
    const order = db.orders.find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    const store = db.stores.find((s) => s.id === order.store_id);
    if (!isSuperAdminRole(req.authUser!.role) && store?.owner_id !== req.authUser!.id) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const { status, reason } = req.body || {};
    if (['pending', 'confirmed', 'shipped', 'delivered', 'cancelled'].includes(status)) {
      const ts = new Date().toISOString();
      const transition = applyOrderStatusAndInventoryTransition(
        db,
        order,
        status,
        ts,
        typeof reason === 'string' ? reason : undefined
      );
      if (!transition.ok) {
        res.status(400).json({ error: transition.error, code: transition.code });
        return;
      }
      saveDb(db);
    }
    res.json({ order });
  });

  // ---------------- BANK TRANSFER SUBSCRIPTION SUBMISSION ----------------
  router.post(
    '/seller/subscriptions/bank-transfer',
    requireRole('SELLER', 'ADMIN'),
    upload.single('proof'),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const uid = req.authUser!.id;
      const {
        plan_id,
        billing_interval,
        destination_bank_id,
        transfer_amount,
        transfer_reference,
        transfer_date,
        sending_bank,
        notes,
      } = req.body || {};

      const plan = db.subscription_plans.find((p) => p.id === plan_id && p.is_active);
      if (!plan) {
        res.status(404).json({ error: 'Subscription plan not found' });
        return;
      }

      const interval: BillingInterval = billing_interval === 'annual' ? 'annual' : 'monthly';
      const userCountry = (req.authUser!.country_code || db.platform_settings.default_country_code || 'MA').toUpperCase();
      const localized = resolvePlanPricingForCountry(plan, userCountry, db.countries, interval);
      const expectedAmount = localized.amount;
      const expectedCurrency = localized.currencyCode;

      const validation = validateBankTransferInput({
        transferAmount: Number(transfer_amount),
        transferReference: String(transfer_reference || ''),
        transferDate: String(transfer_date || ''),
        sendingBank: String(sending_bank || ''),
        expectedPlanPrice: expectedAmount,
      });
      if (!validation.valid) {
        res.status(400).json({ error: 'Validation failed', codes: validation.errors });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Payment proof file (image or PDF) is required' });
        return;
      }

      let savedProof: { filename: string; publicPath: string };
      try {
        savedProof = saveSafeUploadFile(
          PAYMENT_PROOFS_DIR,
          req.file,
          ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
          10 * 1024 * 1024
        );
      } catch (err: any) {
        res.status(400).json({ error: err.message });
        return;
      }

      const store = db.stores.find((s) => s.owner_id === uid) || null;
      const ts = new Date().toISOString();
      const subId = crypto.randomUUID();

      // Subscription remains PENDING — NEVER activated upon upload!
      const subscription: Subscription = {
        id: subId,
        seller_id: uid,
        store_id: store?.id || null,
        plan_id: plan.id,
        billing_interval: localized.billingInterval,
        country_code: localized.countryCode,
        currency_code: expectedCurrency,
        is_trial: expectedAmount <= 0,
        status: 'Pending',
        payment_method: 'bank_transfer',
        starts_at: null,
        expires_at: null,
        is_demo: false,
        created_at: ts,
        updated_at: ts,
      };
      db.subscriptions.unshift(subscription);

      const transferRequest = {
        id: crypto.randomUUID(),
        subscription_id: subId,
        seller_id: uid,
        store_id: store?.id || null,
        plan_id: plan.id,
        billing_interval: localized.billingInterval,
        destination_bank_id: destination_bank_id || null,
        transfer_amount: expectedAmount,
        currency_code: expectedCurrency,
        transfer_reference: String(transfer_reference).trim(),
        transfer_date: String(transfer_date).trim(),
        sending_bank: String(sending_bank).trim(),
        notes: typeof notes === 'string' ? notes.trim() : '',
        proof_path: savedProof.filename,
        proof_filename: req.file.originalname || savedProof.filename,
        proof_mime: req.file.mimetype,
        status: 'Pending' as const,
        rejection_reason: null,
        admin_note: null,
        reviewed_by: null,
        reviewed_at: null,
        is_demo: false,
        created_at: ts,
        updated_at: ts,
      };
      db.bank_transfer_requests.unshift(transferRequest);

      addNotification(db, {
        userId: uid,
        title_ar: 'تم استلام طلب التحويل البنكي',
        title_fr: 'Demande de virement reçue',
        title_en: 'Bank transfer request submitted',
        body_ar: `طلب اشتراكك في باقة ${plan.name_ar} قيد المراجعة من طرف الإدارة.`,
        body_fr: `Votre demande pour le forfait ${plan.name_fr} est en attente de vérification.`,
        body_en: `Your ${plan.name_en} subscription request is pending admin verification.`,
        type: 'subscription_pending',
        is_demo: false,
      });

      saveDb(db);
      res.status(201).json({ subscription, transferRequest });
    }
  );

  // Resubmit proof for rejected or proof-requested transfer
  router.post(
    '/seller/subscriptions/bank-transfer/:id/resubmit',
    requireRole('SELLER', 'ADMIN'),
    upload.single('proof'),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const existing = db.bank_transfer_requests.find(
        (t) => t.id === req.params.id && t.seller_id === req.authUser!.id
      );
      if (!existing) {
        res.status(404).json({ error: 'Transfer request not found' });
        return;
      }
      if (!canTransitionBankTransferStatus(existing.status, 'resubmit')) {
        res.status(400).json({ error: 'Payment proof can only be resubmitted for rejected or proof-requested transfers' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'New proof file is required' });
        return;
      }
      try {
        const saved = saveSafeUploadFile(
          PAYMENT_PROOFS_DIR,
          req.file,
          ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
          10 * 1024 * 1024
        );
        existing.proof_path = saved.filename;
        existing.proof_filename = req.file.originalname || saved.filename;
        existing.proof_mime = req.file.mimetype;
        existing.status = 'Pending';
        existing.rejection_reason = null;
        if (typeof req.body?.transfer_reference === 'string' && req.body.transfer_reference.trim()) {
          existing.transfer_reference = req.body.transfer_reference.trim();
        }
        existing.updated_at = new Date().toISOString();

        const sub = db.subscriptions.find((s) => s.id === existing.subscription_id);
        if (sub) {
          sub.status = 'Pending';
          sub.updated_at = existing.updated_at;
        }
        saveDb(db);
        res.json({ transferRequest: existing });
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    }
  );

  // Seller subscription cancellation
  router.post(
    '/seller/subscriptions/:id/cancel',
    requireRole('SELLER', 'ADMIN'),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const sub = db.subscriptions.find((s) => s.id === req.params.id);
      if (!sub) {
        res.status(404).json({ error: 'Subscription not found' });
        return;
      }
      if (!isSuperAdminRole(req.authUser!.role) && sub.seller_id !== req.authUser!.id) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      sub.status = 'Cancelled';
      sub.updated_at = new Date().toISOString();
      saveDb(db);
      res.json({ subscription: sub });
    }
  );

  // ---------------- PAYPAL SUBSCRIPTION PAYMENT ----------------
  router.post(
    '/seller/subscriptions/paypal/create',
    requireRole('SELLER', 'ADMIN'),
    async (req: AuthedRequest, res) => {
      const status = getPayPalConfigStatus();
      if (!status.configured) {
        res.status(503).json({
          error:
            'PayPal credentials are not configured. Set PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET in environment secrets to enable PayPal payments.',
          code: 'PAYPAL_NOT_CONFIGURED',
        });
        return;
      }

      const db = getDb();
      const { plan_id, billing_interval } = req.body || {};
      const plan = db.subscription_plans.find((p) => p.id === plan_id && p.is_active);
      if (!plan) {
        res.status(404).json({ error: 'Subscription plan not found' });
        return;
      }

      const interval: BillingInterval = billing_interval === 'annual' ? 'annual' : 'monthly';
      const userCountry = (req.authUser!.country_code || db.platform_settings.default_country_code || 'MA').toUpperCase();
      const localized = resolvePlanPricingForCountry(plan, userCountry, db.countries, interval);
      const baseAmountMad = interval === 'annual' ? (plan.annual_price_mad || plan.price_mad * 10) : plan.price_mad;
      const amountMad =
        localized.currencyCode === 'MAD'
          ? localized.amount
          : localized.currencyCode === 'USD' || localized.currencyCode === 'EUR'
            ? Math.round(localized.amount * 10 * 100) / 100
            : Math.round(baseAmountMad * 100) / 100;
      const store = db.stores.find((s) => s.owner_id === req.authUser!.id) || null;
      const ts = new Date().toISOString();
      const subId = crypto.randomUUID();
      const appUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;

      try {
        const order = await createPayPalOrder({
          planName: `${plan.name_en} (${interval})`,
          amountMad,
          subscriptionId: subId,
          sellerId: req.authUser!.id,
          returnUrl: `${appUrl}/?paypal=success&sub=${subId}`,
          cancelUrl: `${appUrl}/?paypal=cancelled&sub=${subId}`,
        });

        db.subscriptions.unshift({
          id: subId,
          seller_id: req.authUser!.id,
          store_id: store?.id || null,
          plan_id: plan.id,
          billing_interval: localized.billingInterval,
          country_code: localized.countryCode,
          currency_code: localized.currencyCode,
          is_trial: localized.amount <= 0,
          status: 'Pending',
          payment_method: 'paypal',
          starts_at: null,
          expires_at: null,
          is_demo: false,
          created_at: ts,
          updated_at: ts,
        });

        db.payments.unshift({
          id: crypto.randomUUID(),
          subscription_id: subId,
          seller_id: req.authUser!.id,
          plan_id: plan.id,
          billing_interval: localized.billingInterval,
          provider: 'paypal',
          transaction_id: order.paypalOrderId,
          amount: localized.amount,
          currency: localized.currencyCode,
          is_trial: localized.amount <= 0,
          status: 'pending',
          paid_at: null,
          is_demo: false,
          created_at: ts,
        });

        saveDb(db);
        res.json({
          subscriptionId: subId,
          paypalOrderId: order.paypalOrderId,
          approvalUrl: order.approvalUrl,
        });
      } catch (err: any) {
        res.status(502).json({ error: err.message || 'PayPal order creation failed' });
      }
    }
  );

  router.post(
    '/seller/subscriptions/paypal/capture',
    requireRole('SELLER', 'ADMIN'),
    async (req: AuthedRequest, res) => {
      const status = getPayPalConfigStatus();
      if (!status.configured) {
        res.status(503).json({ error: 'PayPal credentials are not configured' });
        return;
      }
      const { paypalOrderId } = req.body || {};
      if (!paypalOrderId || typeof paypalOrderId !== 'string') {
        res.status(400).json({ error: 'paypalOrderId is required' });
        return;
      }

      const db = getDb();
      const payment = db.payments.find(
        (p) => p.transaction_id === paypalOrderId && p.seller_id === req.authUser!.id
      );
      if (!payment) {
        res.status(404).json({ error: 'Payment record not found' });
        return;
      }
      if (payment.status === 'completed') {
        res.json({ alreadyProcessed: true, payment });
        return;
      }

      const sub = db.subscriptions.find((s) => s.id === payment.subscription_id);
      if (sub && sub.status === 'Cancelled') {
        res.status(400).json({ error: 'Subscription was cancelled' });
        return;
      }

      try {
        const result = await capturePayPalOrder(paypalOrderId);
        if (result.status !== 'COMPLETED') {
          payment.status = 'failed';
          saveDb(db);
          res.status(400).json({ error: `PayPal capture status: ${result.status}` });
          return;
        }

        const plan = db.subscription_plans.find((p) => p.id === payment.plan_id);
        payment.status = 'completed';
        payment.paid_at = new Date().toISOString();
        if (result.captureId) {
          payment.transaction_id = result.captureId;
        }
        if (sub && plan) {
          const interval: BillingInterval = sub.billing_interval || payment.billing_interval || 'monthly';
          const charge = computeSubscriptionPlanCharge(plan, interval);
          const { startsAt, expiresAt } = calculateSubscriptionDates(new Date(), charge.durationDays);
          recordSubscriptionActivationAndRenewal(sub, plan, payment, startsAt, expiresAt, interval);
          generateCommissionForCompletedPayment(db, payment, sub, plan);
        }
        saveDb(db);
        res.json({ payment, subscription: sub });
      } catch (err: any) {
        res.status(502).json({ error: err.message || 'PayPal capture failed' });
      }
    }
  );

  // PayPal Official Webhook Verification
  router.post('/webhooks/paypal', async (req, res) => {
    const config = getPayPalConfigStatus();
    if (!config.configured || !config.webhookConfigured) {
      res.status(503).json({ error: 'PayPal webhook verification not configured' });
      return;
    }

    const event = req.body as {
      id?: string;
      event_type?: string;
      resource?: {
        id?: string;
        custom_id?: string;
        supplementary_data?: { related_ids?: { order_id?: string } };
      };
    };

    const verified = await verifyPayPalWebhookSignature({
      headers: req.headers,
      webhookEvent: event,
    });
    if (!verified) {
      res.status(401).json({ error: 'Invalid PayPal webhook signature' });
      return;
    }

    const db = getDb();
    if (event.id && db.processed_paypal_events.includes(event.id)) {
      res.json({ ok: true, duplicate: true });
      return;
    }

    if (event.id) db.processed_paypal_events.push(event.id);
    const customId = event.resource?.custom_id || '';
    const [subId] = customId.split(':');
    const orderId = event.resource?.supplementary_data?.related_ids?.order_id || event.resource?.id;

    const payment = db.payments.find(
      (p) => (subId && p.subscription_id === subId) || (orderId && p.transaction_id === orderId)
    );
    const sub = payment ? db.subscriptions.find((s) => s.id === payment.subscription_id) : null;
    const plan = payment ? db.subscription_plans.find((p) => p.id === payment.plan_id) : null;

    if (event.event_type === 'PAYMENT.CAPTURE.COMPLETED' && payment && sub && plan) {
      if (payment.status !== 'completed' && sub.status !== 'Cancelled') {
        const interval: BillingInterval = sub.billing_interval || payment.billing_interval || 'monthly';
        const charge = computeSubscriptionPlanCharge(plan, interval);
        const { startsAt, expiresAt } = calculateSubscriptionDates(new Date(), charge.durationDays);
        payment.status = 'completed';
        payment.paid_at = startsAt;
        recordSubscriptionActivationAndRenewal(sub, plan, payment, startsAt, expiresAt, interval);
        generateCommissionForCompletedPayment(db, payment, sub, plan);
        addNotification(db, {
          userId: sub.seller_id,
          title_ar: 'تم تفعيل اشتراكك عبر PayPal',
          title_fr: 'Abonnement PayPal activé',
          title_en: 'PayPal subscription activated',
          body_ar: `تم تأكيد الدفع لباقة ${plan.name_ar} وتفعيل اشتراكك.`,
          body_fr: `Paiement confirmé pour ${plan.name_fr}.`,
          body_en: `Payment verified for ${plan.name_en}.`,
          type: 'subscription_active',
          is_demo: false,
        });
      }
    } else if (
      ['PAYMENT.CAPTURE.DENIED', 'PAYMENT.CAPTURE.REFUNDED', 'CUSTOMER.DISPUTE.CREATED'].includes(
        event.event_type || ''
      ) &&
      payment &&
      sub
    ) {
      payment.status =
        event.event_type === 'PAYMENT.CAPTURE.REFUNDED'
          ? 'refunded'
          : event.event_type === 'CUSTOMER.DISPUTE.CREATED'
            ? 'disputed'
            : 'failed';
      sub.status = 'Cancelled';
      sub.updated_at = new Date().toISOString();
      if (payment.status === 'refunded' || payment.status === 'disputed') {
        reverseCommissionForPayment(
          db,
          payment,
          payment.status === 'disputed' ? 'PayPal chargeback / dispute' : 'PayPal payment refunded'
        );
      }
    }

    saveDb(db);
    res.json({ ok: true });
  });



  // ---------------- NOTIFICATIONS ----------------
  router.get('/notifications', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const notifications = db.notifications.filter((n) => n.user_id === req.authUser!.id);
    const unreadCount = notifications.filter((n) => !n.is_read).length;
    res.json({ notifications, unreadCount });
  });

  router.patch('/notifications/:id/read', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const notif = db.notifications.find(
      (n) => n.id === req.params.id && n.user_id === req.authUser!.id
    );
    if (notif) {
      notif.is_read = true;
      saveDb(db);
    }
    res.json({ ok: true });
  });

  router.patch('/notifications/read-all', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    for (const n of db.notifications) {
      if (n.user_id === req.authUser!.id) n.is_read = true;
    }
    saveDb(db);
    res.json({ ok: true });
  });

  // ---------------- ADMIN DASHBOARD ----------------
  router.get('/admin/overview', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const nowMs = Date.now();
    const rawCountry = typeof req.query.country === 'string' ? req.query.country.trim().toUpperCase() : 'ALL';
    const selectedCountry = rawCountry && rawCountry !== 'ALL' ? rawCountry : 'all';
    const fromDate = typeof req.query.from === 'string' ? req.query.from.trim() : '';
    const toDate = typeof req.query.to === 'string' ? req.query.to.trim() : '';
    const planFilter = typeof req.query.plan_id === 'string' ? req.query.plan_id.trim() : '';
    const demoIncluded = false;

    const inDateRange = (iso?: string | null) => {
      if (!iso) return true;
      const day = String(iso).slice(0, 10);
      if (fromDate && day < fromDate) return false;
      if (toDate && day > toDate) return false;
      return true;
    };

    const scopedStores = db.stores.filter((s) => (demoIncluded || !s.is_demo) && inDateRange(s.created_at));
    const scopedOrders = db.orders.filter((o) => (demoIncluded || !o.is_demo) && inDateRange(o.created_at));
    const scopedProfiles = db.profiles.filter((p) => (demoIncluded || !p.is_demo) && inDateRange(p.created_at));
    const scopedProducts = db.products.filter((p) => (demoIncluded || !p.is_demo) && inDateRange(p.created_at));
    const scopedSubs = db.subscriptions.filter((s) => {
      if (!demoIncluded && s.is_demo) return false;
      if (planFilter && planFilter !== 'all' && s.plan_id !== planFilter) return false;
      return inDateRange(s.created_at);
    });
    const scopedPayments = db.payments.filter((p) => {
      if (!demoIncluded && p.is_demo) return false;
      if (planFilter && planFilter !== 'all' && p.plan_id !== planFilter) return false;
      return inDateRange(p.paid_at || p.created_at);
    });

    const countryStores =
      selectedCountry === 'all'
        ? scopedStores
        : scopedStores.filter((s) => (s.country_code || 'MA').toUpperCase() === selectedCountry);
    const countryOrders =
      selectedCountry === 'all'
        ? scopedOrders
        : scopedOrders.filter((o) => (o.shipping_country || 'MA').toUpperCase() === selectedCountry);
    const countryStoreIds = new Set(countryStores.map((s) => s.id));
    const countryProducts =
      selectedCountry === 'all'
        ? scopedProducts
        : scopedProducts.filter((p) => countryStoreIds.has(p.store_id));
    const countrySellers =
      selectedCountry === 'all'
        ? scopedProfiles.filter((p) => isMerchantUser(p) && !p.is_suspended)
        : scopedProfiles.filter(
            (p) =>
              isMerchantUser(p) &&
              !p.is_suspended &&
              ((p.country_code || 'MA').toUpperCase() === selectedCountry ||
                countryStores.some((s) => s.owner_id === p.id))
          );

    const countrySalesByCurrency: Record<string, number> = {};
    for (const ord of countryOrders) {
      if (ord.status !== 'cancelled') {
        const cur = (ord.currency_code || 'MAD').toUpperCase();
        countrySalesByCurrency[cur] =
          Math.round(((countrySalesByCurrency[cur] || 0) + Number(ord.total_mad || 0)) * 100) / 100;
      }
    }

    const countryAnalytics = computeAdminCountryAnalytics(
      db.countries.filter((c) => c.is_active),
      scopedStores,
      scopedOrders,
      scopedProfiles
    );

    const activeSubs = scopedSubs.filter((s) => s.status === 'Active');
    const expiredSubs = scopedSubs.filter((s) => s.status === 'Expired');
    const pendingTransfers = db.bank_transfer_requests.filter(
      (t) => t.status === 'Pending' || t.status === 'ProofRequested'
    );
    const revenue = scopedPayments
      .filter((p) => p.status === 'completed')
      .reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const mrrEstimate = activeSubs.reduce((sum, s) => {
      const plan = db.subscription_plans.find((pl) => pl.id === s.plan_id);
      if (!plan) return sum;
      if (s.billing_interval === 'annual') {
        const ann = plan.annual_price_mad || plan.price_mad * 10;
        return sum + ann / 12;
      }
      return sum + plan.price_mad;
    }, 0);

    const activeStoriesCount = (db.stories || []).filter((st) => isStoryActive(st, nowMs)).length;
    const openReportsCount = (db.reports || []).filter((r) => r.status === 'open' || r.status === 'reviewing').length;

    const approvedAffiliatesCount = db.affiliate_profiles.filter((ap) => ap.approval_status === 'approved').length;
    const totalAffiliateCommissions = roundMoney(
      db.affiliate_commissions
        .filter((c) => !c.reversal_of_commission_id && (c.status === 'approved' || c.status === 'paid' || c.status === 'pending'))
        .reduce((acc, c) => acc + Number(c.commission_amount || 0), 0)
    );
    const affiliateCommissionsDue = roundMoney(
      db.affiliate_commissions
        .filter((c) => !c.reversal_of_commission_id && (c.status === 'pending' || c.status === 'approved'))
        .reduce((acc, c) => acc + Number(c.commission_amount || 0), 0)
    );
    const pendingWithdrawalsCount = db.affiliate_withdrawal_requests.filter(
      (w) => w.status === 'pending' || w.status === 'approved'
    ).length;
    const realEstateListingsCount = (db.real_estate_listings || []).filter((l) => l.status === 'active').length;
    const autoListingsCount = (db.auto_listings || []).filter((l) => l.status === 'active').length;
    const officialStore = db.stores.find((s) => s.is_official || s.slug === 'bazarooo-official') || null;
    const officialStoreSales = roundMoney(
      countryOrders
        .filter(
          (o) =>
            o.status !== 'cancelled' &&
            (o.is_official_store_order || (officialStore && o.store_id === officialStore.id))
        )
        .reduce((acc, o) => acc + Number(o.total_mad || 0), 0)
    );
    const paidOrdersCount = countryOrders.filter(
      (o) => o.status === 'confirmed' || o.status === 'shipped' || o.status === 'delivered'
    ).length;

    const topCountriesMap = new Map<string, number>();
    for (const s of scopedStores) {
      const code = (s.country_code || 'MA').toUpperCase();
      topCountriesMap.set(code, (topCountriesMap.get(code) || 0) + 1);
    }
    const storesByCountry = Array.from(topCountriesMap.entries())
      .map(([code, count]) => ({ code, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);

    const subscriptionsByPlan = db.subscription_plans.map((pl) => ({
      plan_id: pl.id,
      name_en: pl.name_en,
      name_ar: pl.name_ar,
      active_count: activeSubs.filter((s) => s.plan_id === pl.id).length,
      revenue: roundMoney(
        scopedPayments
          .filter((p) => p.status === 'completed' && p.plan_id === pl.id)
          .reduce((acc, p) => acc + Number(p.amount || 0), 0)
      ),
    }));

    const recentActivities = [
      ...db.admin_audit_logs.slice(0, 10).map((l) => ({
        id: l.id,
        kind: 'audit' as const,
        title: `${l.admin_email || 'Admin'} · ${l.action}`,
        detail: `${l.target_type}${l.target_id ? ` #${l.target_id.slice(0, 8)}` : ''}`,
        created_at: l.created_at,
      })),
      ...db.orders.slice(0, 6).map((o) => ({
        id: `ord-${o.id}`,
        kind: 'order' as const,
        title: `Order #${o.id.slice(0, 8)}`,
        detail: `${o.customer_name} · ${o.total_mad} ${o.currency_code} (${o.status})`,
        created_at: o.created_at,
      })),
    ]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 12);

    res.json({
      selectedCountry,
      filters: {
        country: selectedCountry,
        from: fromDate || null,
        to: toDate || null,
        plan_id: planFilter || 'all',
      },
      filteredSummary: {
        country_code: selectedCountry,
        stores_count: countryStores.length,
        active_sellers_count: countrySellers.length,
        products_count: countryProducts.length,
        orders_count: countryOrders.length,
        sales_by_currency: countrySalesByCurrency,
      },
      countryAnalytics,
      kpis: {
        totalUsers: scopedProfiles.length,
        activeSellers: countrySellers.length,
        totalSellers: scopedProfiles.filter((p) => isMerchantUser(p)).length,
        activeStores: countryStores.filter((s) => s.is_active).length,
        totalStores: countryStores.length,
        totalCreators: scopedProfiles.filter((p) => isAffiliateRole(p.role)).length,
        totalProducts: countryProducts.length,
        totalVideos: db.product_videos.length,
        activeStories: activeStoriesCount,
        totalOrders: countryOrders.length,
        paidOrders: paidOrdersCount,
        confirmedOrders: paidOrdersCount,
        openReports: openReportsCount,
        activeSubscriptions: activeSubs.length,
        expiredSubscriptions: expiredSubs.length,
        pendingBankTransfers: pendingTransfers.length,
        pendingPayments: pendingTransfers.length,
        subscriptionRevenueMad: roundMoney(revenue),
        mrrEstimate: roundMoney(mrrEstimate),
        activeAffiliates: approvedAffiliatesCount,
        totalAffiliateCommissions,
        affiliateCommissionsDue,
        pendingWithdrawals: pendingWithdrawalsCount,
        realEstateListingsCount,
        autoListingsCount,
        officialStoreSales,
      },
      charts: {
        storesByCountry,
        subscriptionsByPlan,
        ordersByStatus: {
          pending: countryOrders.filter((o) => o.status === 'pending').length,
          confirmed: countryOrders.filter((o) => o.status === 'confirmed').length,
          shipped: countryOrders.filter((o) => o.status === 'shipped').length,
          delivered: countryOrders.filter((o) => o.status === 'delivered').length,
          cancelled: countryOrders.filter((o) => o.status === 'cancelled').length,
        },
      },
      recentActivities,
    });
  });

  router.get('/admin/bank-transfers', requirePermission('review_bank_transfers', 'view_payments'), (_req, res) => {
    const db = getDb();
    const transfers = db.bank_transfer_requests.map((t) => ({
      ...t,
      seller: db.profiles.find((p) => p.id === t.seller_id) || null,
      store: db.stores.find((s) => s.id === t.store_id) || null,
      plan: db.subscription_plans.find((p) => p.id === t.plan_id) || null,
      subscription: db.subscriptions.find((s) => s.id === t.subscription_id) || null,
      destination_bank: db.bank_accounts.find((b) => b.id === t.destination_bank_id) || null,
    }));
    res.json({ transfers });
  });

  router.get('/admin/bank-transfers/:id', requirePermission('review_bank_transfers', 'view_payments'), (req, res) => {
    const db = getDb();
    const t = db.bank_transfer_requests.find((x) => x.id === req.params.id);
    if (!t) {
      res.status(404).json({ error: 'Bank transfer request not found' });
      return;
    }
    res.json({
      transfer: {
        ...t,
        seller: db.profiles.find((p) => p.id === t.seller_id) || null,
        store: db.stores.find((s) => s.id === t.store_id) || null,
        plan: db.subscription_plans.find((p) => p.id === t.plan_id) || null,
        subscription: db.subscriptions.find((s) => s.id === t.subscription_id) || null,
        destination_bank: db.bank_accounts.find((b) => b.id === t.destination_bank_id) || null,
      },
    });
  });

  router.post('/admin/bank-transfers/:id/approve', requirePermission('review_bank_transfers'), (req: AuthedRequest, res) => {
    const db = getDb();
    const t = db.bank_transfer_requests.find((x) => x.id === req.params.id);
    if (!t) {
      res.status(404).json({ error: 'Transfer request not found' });
      return;
    }
    const plan = db.subscription_plans.find((p) => p.id === t.plan_id);
    const sub = db.subscriptions.find((s) => s.id === t.subscription_id);
    if (!plan || !sub) {
      res.status(404).json({ error: 'Linked plan or subscription missing' });
      return;
    }
    if (t.status === 'Approved') {
      res.json({ transfer: t, subscription: sub, alreadyApproved: true });
      return;
    }
    if (sub.status === 'Cancelled') {
      res.status(400).json({ error: 'Linked subscription was cancelled' });
      return;
    }

    const interval: BillingInterval = sub.billing_interval || t.billing_interval || 'monthly';
    const charge = plan.is_active
      ? computeSubscriptionPlanCharge(plan, interval)
      : {
          amount: t.transfer_amount || plan.price_mad,
          durationDays: interval === 'annual' ? 365 : plan.duration_days || 30,
          billingInterval: interval,
        };

    const ts = new Date();
    const { startsAt, expiresAt } = calculateSubscriptionDates(ts, charge.durationDays);
    t.status = 'Approved';
    t.rejection_reason = null;
    t.admin_note = typeof req.body?.admin_note === 'string' ? req.body.admin_note.trim() : t.admin_note;
    t.reviewed_by = req.authUser!.id;
    t.reviewed_at = startsAt;
    t.updated_at = startsAt;

    let payment = db.payments.find(
      (p) => p.subscription_id === sub.id && p.status === 'completed'
    );
    if (!payment) {
      payment = {
        id: crypto.randomUUID(),
        subscription_id: sub.id,
        seller_id: t.seller_id,
        plan_id: plan.id,
        billing_interval: interval,
        provider: 'bank_transfer',
        transaction_id: t.transfer_reference,
        amount: charge.amount,
        currency: plan.currency_code || t.currency_code || 'MAD',
        status: 'completed',
        paid_at: startsAt,
        is_demo: t.is_demo,
        created_at: startsAt,
      };
      db.payments.unshift(payment);
    }

    recordSubscriptionActivationAndRenewal(sub, plan, payment, startsAt, expiresAt, interval);
    generateCommissionForCompletedPayment(db, payment, sub, plan);

    addNotification(db, {
      userId: t.seller_id,
      title_ar: 'تمت الموافقة على التحويل البنكي وتفعيل اشتراكك',
      title_fr: 'Virement approuvé — Abonnement activé',
      title_en: 'Bank transfer approved — Subscription active',
      body_ar: `تم تأكيد تحويلك البنكي (${t.transfer_reference}) وتفعيل باقة ${plan.name_ar} حتى ${expiresAt.slice(0, 10)}.`,
      body_fr: `Votre virement (${t.transfer_reference}) a été approuvé. Forfait ${plan.name_fr} actif jusqu'au ${expiresAt.slice(0, 10)}.`,
      body_en: `Your transfer (${t.transfer_reference}) was verified and ${plan.name_en} is active until ${expiresAt.slice(0, 10)}.`,
      type: 'subscription_approved',
      is_demo: t.is_demo,
    });

    recordActorAudit(db, req, 'APPROVE_BANK_TRANSFER', 'bank_transfer_request', t.id, {
      seller_id: t.seller_id,
      plan_id: plan.id,
      billing_interval: interval,
      amount: charge.amount,
    });

    saveDb(db);
    res.json({ transfer: t, subscription: sub, payment });
  });

  router.post('/admin/bank-transfers/:id/reject', requirePermission('review_bank_transfers'), (req: AuthedRequest, res) => {
    const db = getDb();
    const t = db.bank_transfer_requests.find((x) => x.id === req.params.id);
    if (!t) {
      res.status(404).json({ error: 'Transfer request not found' });
      return;
    }
    if (!canTransitionBankTransferStatus(t.status, 'reject')) {
      res.status(400).json({ error: 'Approved bank transfers cannot be rejected' });
      return;
    }
    const { rejection_reason, admin_note } = req.body || {};
    if (!rejection_reason || typeof rejection_reason !== 'string' || !rejection_reason.trim()) {
      res.status(400).json({ error: 'Rejection reason is required' });
      return;
    }

    const ts = new Date().toISOString();
    t.status = 'Rejected';
    t.rejection_reason = rejection_reason.trim();
    t.admin_note = typeof admin_note === 'string' ? admin_note.trim() : t.admin_note;
    t.reviewed_by = req.authUser!.id;
    t.reviewed_at = ts;
    t.updated_at = ts;

    const sub = db.subscriptions.find((s) => s.id === t.subscription_id);
    if (sub) {
      sub.status = 'Rejected';
      sub.updated_at = ts;
    }

    addNotification(db, {
      userId: t.seller_id,
      title_ar: 'تم رفض طلب التحويل البنكي',
      title_fr: 'Demande de virement rejetée',
      title_en: 'Bank transfer request rejected',
      body_ar: `سبب الرفض: ${t.rejection_reason}. يمكنك رفع وصل جديد من لوحة البائع.`,
      body_fr: `Motif : ${t.rejection_reason}. Vous pouvez soumettre un nouveau justificatif.`,
      body_en: `Reason: ${t.rejection_reason}. You can upload a new proof from your seller dashboard.`,
      type: 'subscription_rejected',
      is_demo: t.is_demo,
    });

    recordActorAudit(db, req, 'REJECT_BANK_TRANSFER', 'bank_transfer_request', t.id, {
      reason: t.rejection_reason,
    });

    saveDb(db);
    res.json({ transfer: t, subscription: sub });
  });

  router.post('/admin/bank-transfers/:id/request-proof', requirePermission('review_bank_transfers'), (req: AuthedRequest, res) => {
    const db = getDb();
    const t = db.bank_transfer_requests.find((x) => x.id === req.params.id);
    if (!t) {
      res.status(404).json({ error: 'Transfer request not found' });
      return;
    }
    if (!canTransitionBankTransferStatus(t.status, 'request_proof')) {
      res.status(400).json({ error: 'Cannot request new proof for an already approved transfer' });
      return;
    }
    const note = typeof req.body?.admin_note === 'string' && req.body.admin_note.trim()
      ? req.body.admin_note.trim()
      : 'يرجى رفع صورة أوضح لوصل التحويل البنكي';

    const ts = new Date().toISOString();
    t.status = 'ProofRequested';
    t.admin_note = note;
    t.reviewed_by = req.authUser!.id;
    t.reviewed_at = ts;
    t.updated_at = ts;

    addNotification(db, {
      userId: t.seller_id,
      title_ar: 'مطلوب إعادة إرسال وصل الدفع',
      title_fr: 'Nouveau justificatif demandé',
      title_en: 'New payment proof requested',
      body_ar: note,
      body_fr: note,
      body_en: note,
      type: 'proof_requested',
      is_demo: t.is_demo,
    });

    recordActorAudit(db, req, 'REQUEST_NEW_PROOF', 'bank_transfer_request', t.id, { note });
    saveDb(db);
    res.json({ transfer: t });
  });

  // Banks CRUD (SUPER ADMIN ONLY — full view + edit + safe delete)
  router.get('/admin/banks', requireSuperAdmin, (_req, res) => {
    const db = getDb();
    res.json({ banks: [...db.bank_accounts].sort((a, b) => a.sort_order - b.sort_order) });
  });

  router.post('/admin/banks', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const {
      bank_code,
      bank_name,
      logo_url,
      account_holder,
      rib,
      iban,
      swift_bic,
      country_code,
      currency_code,
      instructions_ar,
      instructions_fr,
      instructions_en,
      sort_order,
    } = req.body || {};
    if (!bank_name || !account_holder || (!rib && !iban)) {
      res.status(400).json({ error: 'Bank name, account holder, and RIB or IBAN are required' });
      return;
    }
    const bank: BankAccount = {
      id: crypto.randomUUID(),
      bank_code: String(bank_code || bank_name).slice(0, 10).toUpperCase(),
      bank_name: String(bank_name).trim(),
      logo_url: sanitizeSafeUrl(logo_url),
      account_holder: String(account_holder).trim(),
      rib: String(rib || '').trim(),
      iban: String(iban || '').trim(),
      swift_bic: String(swift_bic || '').trim(),
      country_code:
        typeof country_code === 'string' && country_code.trim()
          ? country_code.trim().toUpperCase()
          : db.platform_settings.default_country_code || 'MA',
      currency_code:
        typeof currency_code === 'string' && currency_code.trim()
          ? currency_code.trim().toUpperCase()
          : db.platform_settings.default_currency || 'MAD',
      instructions_ar: String(instructions_ar || '').trim(),
      instructions_fr: String(instructions_fr || '').trim(),
      instructions_en: String(instructions_en || '').trim(),
      sort_order: Number(sort_order) || db.bank_accounts.length + 1,
      is_active: true,
      updated_at: new Date().toISOString(),
    };
    db.bank_accounts.push(bank);
    recordActorAudit(db, req, 'CREATE_BANK', 'bank_account', bank.id, { bank_name: bank.bank_name });
    saveDb(db);
    res.status(201).json({ bank });
  });

  router.put('/admin/banks/:id', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const bank = db.bank_accounts.find((b) => b.id === req.params.id);
    if (!bank) {
      res.status(404).json({ error: 'Bank not found' });
      return;
    }
    const fields = [
      'bank_code',
      'bank_name',
      'logo_url',
      'account_holder',
      'rib',
      'iban',
      'swift_bic',
      'country_code',
      'currency_code',
      'instructions_ar',
      'instructions_fr',
      'instructions_en',
    ] as const;
    for (const f of fields) {
      if (req.body?.[f] !== undefined) {
        (bank as any)[f] =
          f === 'logo_url'
            ? sanitizeSafeUrl(req.body[f])
            : f === 'country_code' || f === 'currency_code'
              ? String(req.body[f]).trim().toUpperCase()
              : req.body[f];
      }
    }
    if (req.body?.sort_order !== undefined) bank.sort_order = Number(req.body.sort_order);
    if (req.body?.is_active !== undefined) bank.is_active = Boolean(req.body.is_active);
    bank.updated_at = new Date().toISOString();
    recordActorAudit(db, req, 'UPDATE_BANK', 'bank_account', bank.id);
    saveDb(db);
    res.json({ bank });
  });

  router.delete('/admin/banks/:id', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const idx = db.bank_accounts.findIndex((b) => b.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: 'Bank not found' });
      return;
    }
    const bank = db.bank_accounts[idx];
    const hasActiveRequests = db.bank_transfer_requests.some(
      (t) => t.destination_bank_id === bank.id && (t.status === 'Pending' || t.status === 'ProofRequested')
    );
    if (hasActiveRequests) {
      res.status(409).json({
        error: 'Cannot delete a bank account linked to pending bank transfer requests. Deactivate it instead.',
      });
      return;
    }
    const [removed] = db.bank_accounts.splice(idx, 1);
    recordActorAudit(db, req, 'DELETE_BANK', 'bank_account', removed.id, { bank_name: removed.bank_name });
    saveDb(db);
    res.json({ ok: true });
  });

  // ---------------- ADMIN GLOBAL MARKETS MANAGEMENT ----------------
  router.get('/admin/markets', requireSuperAdmin, (_req, res) => {
    const db = getDb();
    res.json({
      countries: [...db.countries].sort((a, b) => a.sort_order - b.sort_order),
      regions: [...db.regions].sort((a, b) => a.sort_order - b.sort_order),
      cities: [...db.cities].sort((a, b) => a.sort_order - b.sort_order),
      currencies: [...db.currencies].sort((a, b) => a.sort_order - b.sort_order),
      settings: db.platform_settings,
    });
  });

  router.post('/admin/markets/countries', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const {
      code,
      name_ar,
      name_fr,
      name_en,
      phone_prefix,
      default_currency,
      payment_methods,
      delivery_available,
      marketplace_enabled,
      is_active,
      sort_order,
    } = req.body || {};

    const cleanCode = typeof code === 'string' ? code.trim().toUpperCase() : '';
    if (!cleanCode || cleanCode.length < 2 || cleanCode.length > 3 || !name_en) {
      res.status(400).json({ error: 'Valid ISO country code and English name are required' });
      return;
    }
    if (db.countries.some((c) => c.code === cleanCode)) {
      res.status(409).json({ error: `Country ${cleanCode} already exists` });
      return;
    }

    const country: Country = {
      id: `cnt-${cleanCode.toLowerCase()}`,
      code: cleanCode,
      name_ar: String(name_ar || name_en).trim(),
      name_fr: String(name_fr || name_en).trim(),
      name_en: String(name_en).trim(),
      phone_prefix: String(phone_prefix || '1').replace(/[^\d]/g, ''),
      default_currency: String(default_currency || db.platform_settings.default_currency || 'USD').toUpperCase(),
      payment_methods: Array.isArray(payment_methods) && payment_methods.length > 0 ? payment_methods : ['bank_transfer', 'paypal'],
      delivery_available: delivery_available !== undefined ? Boolean(delivery_available) : true,
      marketplace_enabled: marketplace_enabled !== undefined ? Boolean(marketplace_enabled) : true,
      is_active: is_active !== undefined ? Boolean(is_active) : true,
      sort_order: Number(sort_order) || db.countries.length + 1,
      updated_at: new Date().toISOString(),
    };
    db.countries.push(country);
    recordActorAudit(db, req, 'CREATE_COUNTRY', 'country', country.id, { code: country.code });
    saveDb(db);
    res.status(201).json({ country });
  });

  const handleUpdateCountry = (req: AuthedRequest, res: express.Response) => {
    const db = getDb();
    const country = db.countries.find((c) => c.id === req.params.id || c.code === req.params.id.toUpperCase());
    if (!country) {
      res.status(404).json({ error: 'Country not found' });
      return;
    }
    const {
      name_ar,
      name_fr,
      name_en,
      phone_prefix,
      default_currency,
      payment_methods,
      delivery_available,
      marketplace_enabled,
      is_active,
      sort_order,
    } = req.body || {};

    if (typeof name_ar === 'string' && name_ar.trim()) country.name_ar = name_ar.trim();
    if (typeof name_fr === 'string' && name_fr.trim()) country.name_fr = name_fr.trim();
    if (typeof name_en === 'string' && name_en.trim()) country.name_en = name_en.trim();
    if (typeof phone_prefix === 'string') country.phone_prefix = phone_prefix.replace(/[^\d]/g, '');
    if (typeof default_currency === 'string' && default_currency.trim()) {
      country.default_currency = default_currency.trim().toUpperCase();
    }
    if (Array.isArray(payment_methods)) country.payment_methods = payment_methods;
    if (delivery_available !== undefined) country.delivery_available = Boolean(delivery_available);
    if (marketplace_enabled !== undefined) country.marketplace_enabled = Boolean(marketplace_enabled);
    if (is_active !== undefined) country.is_active = Boolean(is_active);
    if (sort_order !== undefined && Number.isFinite(Number(sort_order))) country.sort_order = Number(sort_order);
    country.updated_at = new Date().toISOString();

    recordActorAudit(db, req, 'UPDATE_COUNTRY', 'country', country.id, { code: country.code });
    saveDb(db);
    res.json({ country });
  };
  router.put('/admin/markets/countries/:id', requireSuperAdmin, handleUpdateCountry);
  router.patch('/admin/markets/countries/:id', requireSuperAdmin, handleUpdateCountry);

  router.delete('/admin/markets/countries/:id', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const idx = db.countries.findIndex((c) => c.id === req.params.id || c.code === req.params.id.toUpperCase());
    if (idx < 0) {
      res.status(404).json({ error: 'Country not found' });
      return;
    }
    const country = db.countries[idx];
    if (db.platform_settings.default_country_code === country.code) {
      res.status(409).json({ error: 'Cannot delete the default platform country' });
      return;
    }
    if (db.stores.some((s) => s.country_code === country.code)) {
      res.status(409).json({ error: 'Cannot delete country with existing stores. Deactivate it instead.' });
      return;
    }
    if (db.bank_accounts.some((b) => b.country_code === country.code)) {
      res.status(409).json({ error: 'Cannot delete country linked to bank accounts. Deactivate it instead.' });
      return;
    }
    db.countries.splice(idx, 1);
    db.regions = db.regions.filter((r) => r.country_code !== country.code);
    db.cities = db.cities.filter((c) => c.country_code !== country.code);
    recordActorAudit(db, req, 'DELETE_COUNTRY', 'country', country.id, { code: country.code });
    saveDb(db);
    res.json({ ok: true });
  });

  router.post('/admin/markets/regions', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const { country_code, name_ar, name_fr, name_en, sort_order } = req.body || {};
    const code = typeof country_code === 'string' ? country_code.trim().toUpperCase() : '';
    if (!code || !name_en) {
      res.status(400).json({ error: 'country_code and name_en are required' });
      return;
    }
    const region: Region = {
      id: `reg-${crypto.randomUUID().slice(0, 8)}`,
      country_code: code,
      name_ar: String(name_ar || name_en).trim(),
      name_fr: String(name_fr || name_en).trim(),
      name_en: String(name_en).trim(),
      is_active: true,
      sort_order: Number(sort_order) || db.regions.length + 1,
    };
    db.regions.push(region);
    saveDb(db);
    res.status(201).json({ region });
  });

  router.delete('/admin/markets/regions/:id', requireSuperAdmin, (req, res) => {
    const db = getDb();
    const idx = db.regions.findIndex((r) => r.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: 'Region not found' });
      return;
    }
    const [removed] = db.regions.splice(idx, 1);
    db.cities = db.cities.filter((c) => c.region_id !== removed.id);
    saveDb(db);
    res.json({ ok: true });
  });

  router.post('/admin/markets/cities', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const { country_code, region_id, name_ar, name_fr, name_en, sort_order } = req.body || {};
    const code = typeof country_code === 'string' ? country_code.trim().toUpperCase() : '';
    if (!code || !name_en) {
      res.status(400).json({ error: 'country_code and name_en are required' });
      return;
    }
    const city: City = {
      id: `cit-${crypto.randomUUID().slice(0, 8)}`,
      country_code: code,
      region_id: typeof region_id === 'string' && region_id ? region_id : null,
      name_ar: String(name_ar || name_en).trim(),
      name_fr: String(name_fr || name_en).trim(),
      name_en: String(name_en).trim(),
      is_active: true,
      sort_order: Number(sort_order) || db.cities.length + 1,
    };
    db.cities.push(city);
    saveDb(db);
    res.status(201).json({ city });
  });

  router.delete('/admin/markets/cities/:id', requireSuperAdmin, (req, res) => {
    const db = getDb();
    const idx = db.cities.findIndex((c) => c.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: 'City not found' });
      return;
    }
    db.cities.splice(idx, 1);
    saveDb(db);
    res.json({ ok: true });
  });

  router.post('/admin/markets/currencies', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const { code, symbol, symbol_en, name_ar, name_fr, name_en, decimal_places, sort_order } = req.body || {};
    const cleanCode = typeof code === 'string' ? code.trim().toUpperCase() : '';
    if (!cleanCode || cleanCode.length < 2 || !symbol) {
      res.status(400).json({ error: 'Currency code and symbol are required' });
      return;
    }
    if (db.currencies.some((c) => c.code === cleanCode)) {
      res.status(409).json({ error: `Currency ${cleanCode} already exists` });
      return;
    }
    const currency: Currency = {
      id: `cur-${cleanCode.toLowerCase()}`,
      code: cleanCode,
      symbol: String(symbol).trim(),
      symbol_en: String(symbol_en || symbol).trim(),
      name_ar: String(name_ar || cleanCode).trim(),
      name_fr: String(name_fr || cleanCode).trim(),
      name_en: String(name_en || cleanCode).trim(),
      decimal_places: Number.isFinite(Number(decimal_places)) ? Math.max(0, Math.min(4, Number(decimal_places))) : 2,
      is_active: true,
      sort_order: Number(sort_order) || db.currencies.length + 1,
      updated_at: new Date().toISOString(),
    };
    db.currencies.push(currency);
    recordActorAudit(db, req, 'CREATE_CURRENCY', 'currency', currency.id, { code: currency.code });
    saveDb(db);
    res.status(201).json({ currency });
  });

  const handleUpdateCurrency = (req: AuthedRequest, res: express.Response) => {
    const db = getDb();
    const currency = db.currencies.find((c) => c.id === req.params.id || c.code === req.params.id.toUpperCase());
    if (!currency) {
      res.status(404).json({ error: 'Currency not found' });
      return;
    }
    const { symbol, symbol_en, name_ar, name_fr, name_en, decimal_places, is_active, sort_order } = req.body || {};
    if (typeof symbol === 'string' && symbol.trim()) currency.symbol = symbol.trim();
    if (typeof symbol_en === 'string' && symbol_en.trim()) currency.symbol_en = symbol_en.trim();
    if (typeof name_ar === 'string' && name_ar.trim()) currency.name_ar = name_ar.trim();
    if (typeof name_fr === 'string' && name_fr.trim()) currency.name_fr = name_fr.trim();
    if (typeof name_en === 'string' && name_en.trim()) currency.name_en = name_en.trim();
    if (decimal_places !== undefined) currency.decimal_places = Math.max(0, Math.min(4, Number(decimal_places)));
    if (is_active !== undefined) currency.is_active = Boolean(is_active);
    if (sort_order !== undefined) currency.sort_order = Number(sort_order);
    currency.updated_at = new Date().toISOString();
    recordActorAudit(db, req, 'UPDATE_CURRENCY', 'currency', currency.id, { code: currency.code });
    saveDb(db);
    res.json({ currency });
  };
  router.put('/admin/markets/currencies/:id', requireSuperAdmin, handleUpdateCurrency);
  router.patch('/admin/markets/currencies/:id', requireSuperAdmin, handleUpdateCurrency);

  // Subscription Plans Editor (SUPER ADMIN ONLY)
  router.put('/admin/plans/:id', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const plan = db.subscription_plans.find((p) => p.id === req.params.id);
    if (!plan) {
      res.status(404).json({ error: 'Plan not found' });
      return;
    }
    const {
      name_ar,
      name_fr,
      name_en,
      price_mad,
      annual_price_mad,
      currency_code,
      duration_days,
      trial_days,
      country_pricing,
      max_products,
      allow_video,
      priority_visibility,
      promo_tools,
      features_ar,
      features_fr,
      features_en,
      is_active,
    } = req.body || {};

    if (typeof name_ar === 'string' && name_ar.trim()) plan.name_ar = name_ar.trim();
    if (typeof name_fr === 'string' && name_fr.trim()) plan.name_fr = name_fr.trim();
    if (typeof name_en === 'string' && name_en.trim()) plan.name_en = name_en.trim();
    if (Number(price_mad) > 0) plan.price_mad = roundMoney(Number(price_mad));
    if (Number(annual_price_mad) > 0) plan.annual_price_mad = roundMoney(Number(annual_price_mad));
    if (typeof currency_code === 'string' && currency_code.trim()) {
      const cur = db.currencies.find((c) => c.code === currency_code.trim().toUpperCase() && c.is_active);
      if (cur) plan.currency_code = cur.code;
    }
    if (Number(duration_days) >= 1) plan.duration_days = Math.floor(Number(duration_days));
    if (trial_days !== undefined && Number(trial_days) >= 0) {
      plan.trial_days = Math.min(90, Math.floor(Number(trial_days)));
    }
    if (Array.isArray(country_pricing)) {
      plan.country_pricing = country_pricing
        .filter((cp: any) => cp && typeof cp.country_code === 'string' && cp.country_code.trim())
        .map((cp: any) => ({
          country_code: cp.country_code.trim().toUpperCase(),
          currency_code: String(cp.currency_code || plan.currency_code || 'MAD').trim().toUpperCase(),
          monthly_price: Math.max(0, roundMoney(Number(cp.monthly_price) || 0)),
          annual_price: Math.max(0, roundMoney(Number(cp.annual_price) || 0)),
          trial_days: Math.max(0, Math.floor(Number(cp.trial_days ?? plan.trial_days ?? 0) || 0)),
          is_active: cp.is_active !== false,
        }));
    }
    if (Number(max_products) >= 1) plan.max_products = Math.floor(Number(max_products));
    if (allow_video !== undefined) plan.allow_video = Boolean(allow_video);
    if (priority_visibility !== undefined) plan.priority_visibility = Boolean(priority_visibility);
    if (promo_tools !== undefined) plan.promo_tools = Boolean(promo_tools);
    if (Array.isArray(features_ar)) plan.features_ar = features_ar;
    if (Array.isArray(features_fr)) plan.features_fr = features_fr;
    if (Array.isArray(features_en)) plan.features_en = features_en;
    if (is_active !== undefined) plan.is_active = Boolean(is_active);
    plan.updated_at = new Date().toISOString();

    recordActorAudit(db, req, 'UPDATE_PLAN', 'subscription_plan', plan.id, {
      price_mad: plan.price_mad,
      annual_price_mad: plan.annual_price_mad,
      country_pricing_count: plan.country_pricing?.length || 0,
    });
    saveDb(db);
    res.json({ plan });
  });

  // Admin Users, Stores, Products, Videos, Categories, Payments, Settings, Audit Logs
  router.get('/admin/users', requireSuperAdmin, (_req, res) => {
    const db = getDb();
    const users = db.profiles.map((u) => {
      const ordersForCustomer = db.orders.filter((o) => o.customer_id === u.id);
      return {
        ...u,
        role: normalizeRole(u.role),
        roles: getUserRoles(u),
        is_merchant: isMerchantUser(u),
        is_admin: isAdminUser(u),
        orders_count: ordersForCustomer.length,
        total_spent: roundMoney(
          ordersForCustomer.filter((o) => o.status !== 'cancelled').reduce((acc, o) => acc + Number(o.total_mad || 0), 0)
        ),
      };
    });
    res.json({ users });
  });

  router.post('/admin/users', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const {
      email,
      password,
      full_name,
      phone,
      role,
      roles,
      is_merchant,
      is_admin,
      country_code,
      city,
      preferred_lang,
    } = req.body || {};
    if (!email || typeof email !== 'string' || !email.includes('@')) {
      res.status(400).json({ error: 'Valid email is required' });
      return;
    }
    if (!password || typeof password !== 'string' || password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters' });
      return;
    }
    if (!full_name || typeof full_name !== 'string' || full_name.trim().length < 2) {
      res.status(400).json({ error: 'Full name is required' });
      return;
    }
    const normalizedEmail = email.trim().toLowerCase();
    if (db.profiles.some((p) => p.email.toLowerCase() === normalizedEmail)) {
      res.status(409).json({ error: 'An account with this email already exists' });
      return;
    }
    const reqRole = normalizeRole(role);
    const targetRole: UserRole = ['CUSTOMER', 'MERCHANT', 'SELLER', 'AFFILIATE', 'EMPLOYEE', 'SUPER_ADMIN'].includes(reqRole)
      ? reqRole
      : 'CUSTOMER';
    const ts = new Date().toISOString();
    const user: Profile = {
      id: crypto.randomUUID(),
      email: normalizedEmail,
      full_name: full_name.trim(),
      phone: typeof phone === 'string' ? phone.trim() : '',
      role: targetRole,
      roles: Array.isArray(roles) ? roles.map((r: unknown) => normalizeRole(String(r))) : [targetRole],
      is_merchant: Boolean(is_merchant) || targetRole === 'MERCHANT' || targetRole === 'SELLER',
      is_admin: Boolean(is_admin) || targetRole === 'SUPER_ADMIN',
      avatar_url: null,
      country_code:
        typeof country_code === 'string' && country_code.trim()
          ? country_code.trim().toUpperCase()
          : db.platform_settings.default_country_code || 'MA',
      city: typeof city === 'string' ? city.trim() : '',
      preferred_lang: (['ar', 'fr', 'en'].includes(preferred_lang) ? preferred_lang : 'ar') as Language,
      is_suspended: false,
      is_demo: false,
      created_at: ts,
      updated_at: ts,
    };
    if (targetRole === 'AFFILIATE') {
      user.referral_code = generateUniqueReferralCode(db, user.full_name || normalizedEmail.split('@')[0]);
      db.affiliate_profiles.push({
        id: crypto.randomUUID(),
        user_id: user.id,
        approval_status: 'approved',
        payout_method: 'bank_transfer',
        payout_details: '',
        country_code: user.country_code,
        phone: user.phone,
        clicks_count: 0,
        rejection_reason: null,
        approved_by: req.authUser!.id,
        approved_at: ts,
        is_demo: false,
        created_at: ts,
        updated_at: ts,
      });
    }
    db.profiles.unshift(user);
    db.credentials.push({ user_id: user.id, password_hash: hashPassword(password) });
    recordActorAudit(db, req, 'ADMIN_CREATE_USER', 'profile', user.id, { email: user.email, role: user.role });
    saveDb(db);
    res.status(201).json({ user });
  });

  router.patch('/admin/users/:id', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const user = db.profiles.find((p) => p.id === req.params.id);
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const requestedRole = typeof req.body?.role === 'string' ? normalizeRole(req.body.role) : null;
    if (
      user.id === req.authUser!.id &&
      (req.body?.is_suspended === true ||
        (requestedRole && !isSuperAdminRole(requestedRole) && req.body?.is_admin !== true) ||
        req.body?.is_admin === false)
    ) {
      res.status(400).json({ error: 'Cannot suspend or demote your own active admin account' });
      return;
    }
    if (req.body?.is_suspended !== undefined) user.is_suspended = Boolean(req.body.is_suspended);
    if (
      requestedRole &&
      ['CUSTOMER', 'MERCHANT', 'SELLER', 'AFFILIATE', 'EMPLOYEE', 'SUPER_ADMIN'].includes(requestedRole) &&
      typeof req.body?.role === 'string'
    ) {
      user.role = requestedRole;
    }
    if (req.body?.is_merchant !== undefined) {
      user.is_merchant = Boolean(req.body.is_merchant);
    }
    if (req.body?.is_admin !== undefined) {
      user.is_admin = Boolean(req.body.is_admin);
    }
    if (Array.isArray(req.body?.roles)) {
      user.roles = req.body.roles.map((r: unknown) => normalizeRole(String(r)));
    } else {
      user.roles = getUserRoles(user);
    }
    user.updated_at = new Date().toISOString();
    recordActorAudit(db, req, 'UPDATE_USER', 'profile', user.id, {
      is_suspended: user.is_suspended,
      role: user.role,
      is_merchant: user.is_merchant,
      is_admin: user.is_admin,
      roles: user.roles,
    });
    saveDb(db);
    res.json({ user });
  });

  router.get('/admin/stores', requirePermission('view_stores', 'approve_stores'), (_req, res) => {
    const db = getDb();
    const nowMs = Date.now();
    const stores = db.stores.map((s) => ({
      ...s,
      owner: db.profiles.find((p) => p.id === s.owner_id) || null,
      products_count: db.products.filter((p) => p.store_id === s.id).length,
      videos_count: db.product_videos.filter((v) => v.store_id === s.id).length,
      stories_count: (db.stories || []).filter((st) => st.store_id === s.id && isStoryActive(st, nowMs)).length,
      reports_count: (db.reports || []).filter((r) => r.target_type === 'store' && r.target_id === s.id && r.status === 'open').length,
    }));
    res.json({ stores });
  });

  const handleAdminStoreUpdate = (req: AuthedRequest, res: express.Response) => {
    const db = getDb();
    const store = db.stores.find((s) => s.id === req.params.id);
    if (!store) {
      res.status(404).json({ error: 'Store not found' });
      return;
    }
    if (req.body?.is_verified !== undefined) store.is_verified = Boolean(req.body.is_verified);
    if (req.body?.is_active !== undefined) store.is_active = Boolean(req.body.is_active);
    if (typeof req.body?.name === 'string' && req.body.name.trim()) store.name = req.body.name.trim();
    if (typeof req.body?.city === 'string') store.city = req.body.city.trim();
    if (typeof req.body?.country_code === 'string' && req.body.country_code.trim()) {
      store.country_code = req.body.country_code.trim().toUpperCase();
    }
    if (typeof req.body?.slug === 'string' && req.body.slug.trim()) {
      const check = validateStoreSlug(req.body.slug);
      if (!check.valid) {
        res.status(400).json({ error: 'Invalid store slug format' });
        return;
      }
      const conflict = db.stores.some(
        (other) =>
          other.id !== store.id &&
          (other.slug.toLowerCase() === check.normalized || other.username.toLowerCase() === check.normalized)
      );
      if (conflict) {
        res.status(409).json({ error: 'Store slug already in use' });
        return;
      }
      if (store.slug && store.slug.toLowerCase() !== check.normalized) {
        const prev = new Set((store.previous_slugs || []).map((p) => p.toLowerCase()));
        prev.add(store.slug.toLowerCase());
        prev.delete(check.normalized);
        store.previous_slugs = Array.from(prev);
      }
      store.slug = check.normalized;
      store.username = check.normalized;
    }
    store.updated_at = new Date().toISOString();
    recordActorAudit(db, req, 'UPDATE_STORE', 'store', store.id, { slug: store.slug, is_active: store.is_active });
    saveDb(db);
    res.json({ store });
  };
  router.patch('/admin/stores/:id', requirePermission('approve_stores'), handleAdminStoreUpdate);
  router.put('/admin/stores/:id', requirePermission('approve_stores'), handleAdminStoreUpdate);

  router.get('/admin/products', requirePermission('view_products', 'manage_products', 'manage_featured', 'view_reports'), (_req, res) => {
    const db = getDb();
    const products = db.products.map((p) => ({
      ...attachProductRating(db, p),
      status: resolveProductStatus(p),
      store: db.stores.find((s) => s.id === p.store_id) || null,
      category: db.categories.find((c) => c.id === p.category_id) || null,
    }));
    res.json({ products });
  });

  router.get('/admin/best-sellers', requirePermission('view_products', 'manage_products', 'manage_featured', 'view_reports'), (req, res) => {
    const db = getDb();
    const country = typeof req.query.country === 'string' ? req.query.country : '';
    const from = typeof req.query.from === 'string' ? req.query.from.trim() : undefined;
    const to = typeof req.query.to === 'string' ? req.query.to.trim() : undefined;
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
    const featuredIds = new Set(db.featured_products.map((f) => f.product_id));

    const rows = computeBestSellingProducts({
      orders: db.orders,
      products: db.products,
      stores: db.stores,
      countryCode: country,
      from,
      to,
      includeDemo: false,
      includeHidden: true,
      limit,
    });

    const storeSalesMap = new Map<
      string,
      { store_id: string; store_name: string; store_slug: string; units_sold: number; orders_count: number; revenue: number; currency_code: string }
    >();
    for (const r of rows) {
      if (!r.store) continue;
      const prev = storeSalesMap.get(r.store.id);
      if (!prev) {
        storeSalesMap.set(r.store.id, {
          store_id: r.store.id,
          store_name: r.store.name,
          store_slug: r.store.slug,
          units_sold: r.units_sold,
          orders_count: r.confirmed_orders_count,
          revenue: r.revenue,
          currency_code: r.currency_code,
        });
      } else {
        prev.units_sold += r.units_sold;
        prev.orders_count += r.confirmed_orders_count;
        prev.revenue = roundMoney(prev.revenue + r.revenue);
      }
    }

    res.json({
      bestSellers: rows.map((r) => ({
        ...r,
        is_featured: featuredIds.has(r.product.id),
      })),
      storeBreakdown: Array.from(storeSalesMap.values()).sort((a, b) => b.units_sold - a.units_sold),
    });
  });

  router.patch('/admin/products/:id', requirePermission('manage_products'), (req: AuthedRequest, res) => {
    const db = getDb();
    const prod = db.products.find((p) => p.id === req.params.id);
    if (!prod) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    if (req.body?.is_active !== undefined) prod.is_active = Boolean(req.body.is_active);
    if (req.body?.status && ['ACTIVE', 'DRAFT', 'HIDDEN', 'OUT_OF_STOCK'].includes(req.body.status)) {
      prod.status = req.body.status;
      if (req.body.status === 'HIDDEN') prod.is_active = false;
      if (req.body.status === 'ACTIVE') prod.is_active = true;
    }
    prod.status = resolveProductStatus(prod);
    prod.updated_at = new Date().toISOString();
    recordActorAudit(db, req, 'UPDATE_PRODUCT', 'product', prod.id, { is_active: prod.is_active, status: prod.status });
    saveDb(db);
    res.json({ product: prod });
  });

  router.delete('/admin/products/:id', requirePermission('manage_products'), (req: AuthedRequest, res) => {
    const db = getDb();
    const idx = db.products.findIndex((p) => p.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    const [removed] = db.products.splice(idx, 1);
    db.product_videos = db.product_videos.filter((v) => v.product_id !== removed.id);
    db.featured_products = db.featured_products.filter((f) => f.product_id !== removed.id);
    db.product_favorites = (db.product_favorites || []).filter((fav) => fav.product_id !== removed.id);
    recordActorAudit(db, req, 'DELETE_PRODUCT', 'product', removed.id);
    saveDb(db);
    res.json({ ok: true });
  });

  router.get('/admin/stories', requirePermission('view_products', 'manage_products', 'view_reports'), (_req, res) => {
    const db = getDb();
    const nowMs = Date.now();
    const stories = (db.stories || [])
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((st) => {
        const expMs = Date.parse(st.expires_at);
        return {
          ...st,
          is_expired: !Number.isFinite(expMs) || expMs <= nowMs,
          store: db.stores.find((s) => s.id === st.store_id) || null,
          product: st.product_id ? db.products.find((p) => p.id === st.product_id) || null : null,
        };
      });
    res.json({ stories });
  });

  router.patch('/admin/stories/:id', requirePermission('manage_products'), (req: AuthedRequest, res) => {
    const db = getDb();
    const story = (db.stories || []).find((st) => st.id === req.params.id);
    if (!story) {
      res.status(404).json({ error: 'Story not found' });
      return;
    }
    if (req.body?.is_active !== undefined) story.is_active = Boolean(req.body.is_active);
    if (req.body?.is_suspended !== undefined) story.is_suspended = Boolean(req.body.is_suspended);
    story.updated_at = new Date().toISOString();
    recordActorAudit(db, req, 'UPDATE_STORY', 'story', story.id, {
      is_active: story.is_active,
      is_suspended: story.is_suspended,
    });
    saveDb(db);
    res.json({ story });
  });

  router.delete('/admin/stories/:id', requirePermission('manage_products'), (req: AuthedRequest, res) => {
    const db = getDb();
    const idx = (db.stories || []).findIndex((st) => st.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: 'Story not found' });
      return;
    }
    const [removed] = db.stories.splice(idx, 1);
    db.story_views = (db.story_views || []).filter((sv) => sv.story_id !== removed.id);
    recordActorAudit(db, req, 'DELETE_STORY', 'story', removed.id);
    saveDb(db);
    res.json({ ok: true });
  });

  router.get('/admin/orders', requirePermission('view_orders', 'update_orders'), (_req, res) => {
    const db = getDb();
    const orders = db.orders.map((o) => {
      const store = db.stores.find((s) => s.id === o.store_id) || null;
      return {
        ...o,
        store,
        archived_store_label: store ? null : `Archived Store (${String(o.store_id || '').slice(0, 8)})`,
      };
    });
    res.json({ orders });
  });

  router.patch('/admin/orders/:id', requirePermission('update_orders'), (req: AuthedRequest, res) => {
    const db = getDb();
    const order = db.orders.find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    const nextStatus = req.body?.status;
    if (['pending', 'confirmed', 'shipped', 'delivered', 'cancelled'].includes(nextStatus)) {
      const ts = new Date().toISOString();
      const transition = applyOrderStatusAndInventoryTransition(
        db,
        order,
        nextStatus,
        ts,
        typeof req.body?.reason === 'string' ? req.body.reason : undefined
      );
      if (!transition.ok) {
        res.status(400).json({ error: transition.error, code: transition.code });
        return;
      }
      recordActorAudit(db, req, 'UPDATE_ORDER', 'order', order.id, { status: order.status });
      saveDb(db);
    }
    res.json({ order });
  });

  router.get('/admin/subscriptions', requirePermission('view_payments', 'review_bank_transfers'), (_req, res) => {
    const db = getDb();
    const subscriptions = db.subscriptions.map((s) => ({
      ...s,
      seller: db.profiles.find((p) => p.id === s.seller_id) || null,
      store: db.stores.find((st) => st.id === s.store_id) || null,
      plan: db.subscription_plans.find((pl) => pl.id === s.plan_id) || null,
    }));
    res.json({ subscriptions });
  });

  router.patch('/admin/subscriptions/:id', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const sub = db.subscriptions.find((s) => s.id === req.params.id);
    if (!sub) {
      res.status(404).json({ error: 'Subscription not found' });
      return;
    }
    const { status } = req.body || {};
    if (['Pending', 'Active', 'Rejected', 'Expired', 'Cancelled'].includes(status)) {
      sub.status = status;
      if (status === 'Active' && (!sub.starts_at || !sub.expires_at)) {
        const plan = db.subscription_plans.find((p) => p.id === sub.plan_id);
        const dates = calculateSubscriptionDates(new Date(), plan?.duration_days || 30);
        sub.starts_at = dates.startsAt;
        sub.expires_at = dates.expiresAt;
      }
      sub.updated_at = new Date().toISOString();
      recordActorAudit(db, req, 'UPDATE_SUBSCRIPTION', 'subscription', sub.id, { status });
      saveDb(db);
    }
    res.json({ subscription: sub });
  });

  router.get('/admin/reports', requirePermission('view_reports'), (_req, res) => {
    const db = getDb();
    const reports = (db.reports || []).map((r) => {
      let targetLabel = r.target_id;
      if (r.target_type === 'store') {
        targetLabel = db.stores.find((s) => s.id === r.target_id)?.name || r.target_id;
      } else if (r.target_type === 'product') {
        targetLabel = db.products.find((p) => p.id === r.target_id)?.title_ar || r.target_id;
      } else if (r.target_type === 'video') {
        targetLabel = db.product_videos.find((v) => v.id === r.target_id)?.title_ar || r.target_id;
      } else if (r.target_type === 'story') {
        targetLabel = (db.stories || []).find((st) => st.id === r.target_id)?.caption || r.target_id;
      }
      return { ...r, target_label: targetLabel };
    });
    res.json({ reports });
  });

  router.patch('/admin/reports/:id', requirePermission('view_reports'), (req: AuthedRequest, res) => {
    const db = getDb();
    const report = (db.reports || []).find((r) => r.id === req.params.id);
    if (!report) {
      res.status(404).json({ error: 'Report not found' });
      return;
    }
    const { status, admin_note } = req.body || {};
    const validStatuses: ReportStatus[] = ['open', 'reviewing', 'resolved', 'dismissed'];
    if (validStatuses.includes(status)) report.status = status;
    if (typeof admin_note === 'string') report.admin_note = admin_note.trim();
    const ts = new Date().toISOString();
    report.reviewed_by = req.authUser!.id;
    report.reviewed_at = ts;
    report.updated_at = ts;
    recordActorAudit(db, req, 'UPDATE_REPORT', 'report', report.id, { status: report.status });
    saveDb(db);
    res.json({ report });
  });

  router.get('/admin/videos', requirePermission('view_products', 'manage_products', 'view_reports'), (_req, res) => {
    const db = getDb();
    const videos = db.product_videos.map((v) => ({
      ...v,
      product: db.products.find((p) => p.id === v.product_id) || null,
      store: db.stores.find((s) => s.id === v.store_id) || null,
    }));
    res.json({ videos });
  });

  router.patch('/admin/videos/:id', requirePermission('manage_products'), (req: AuthedRequest, res) => {
    const db = getDb();
    const video = db.product_videos.find((v) => v.id === req.params.id);
    if (!video) {
      res.status(404).json({ error: 'Video not found' });
      return;
    }
    if (req.body?.video_url !== undefined) video.video_url = sanitizeSafeUrl(req.body.video_url);
    if (req.body?.poster_url !== undefined) {
      const cleanPoster = sanitizeSafeUrl(req.body.poster_url);
      if (cleanPoster) video.poster_url = cleanPoster;
    }
    if (req.body?.title_ar !== undefined) video.title_ar = req.body.title_ar;
    if (req.body?.is_active !== undefined) video.is_active = Boolean(req.body.is_active);
    video.updated_at = new Date().toISOString();
    recordActorAudit(db, req, 'UPDATE_VIDEO', 'product_video', video.id);
    saveDb(db);
    res.json({ video });
  });

  router.delete('/admin/videos/:id', requirePermission('manage_products'), (req: AuthedRequest, res) => {
    const db = getDb();
    const idx = db.product_videos.findIndex((v) => v.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: 'Video not found' });
      return;
    }
    const [removed] = db.product_videos.splice(idx, 1);
    recordActorAudit(db, req, 'DELETE_VIDEO', 'product_video', removed.id);
    saveDb(db);
    res.json({ ok: true });
  });

  router.get('/admin/payments', requirePermission('view_payments', 'review_bank_transfers'), (_req, res) => {
    const db = getDb();
    const payments = db.payments.map((p) => ({
      ...p,
      seller: db.profiles.find((u) => u.id === p.seller_id) || null,
      plan: db.subscription_plans.find((pl) => pl.id === p.plan_id) || null,
    }));
    res.json({ payments });
  });

  router.post('/admin/payments/:id/refund', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const payment = db.payments.find((p) => p.id === req.params.id);
    if (!payment) {
      res.status(404).json({ error: 'Payment not found' });
      return;
    }
    if (payment.status !== 'completed') {
      res.status(400).json({ error: 'Only completed payments can be refunded or disputed' });
      return;
    }
    const targetStatus = req.body?.status === 'disputed' ? 'disputed' : 'refunded';
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim()
        : targetStatus === 'disputed'
          ? 'Admin marked payment disputed / chargeback'
          : 'Admin refunded payment';
    const ts = new Date().toISOString();

    payment.status = targetStatus;
    const sub = db.subscriptions.find((s) => s.id === payment.subscription_id) || null;
    if (sub) {
      sub.status = 'Cancelled';
      sub.updated_at = ts;
    }

    const reversal = reverseCommissionForPayment(db, payment, reason);

    addNotification(db, {
      userId: payment.seller_id,
      title_ar: 'تم استرجاع مبلغ الاشتراك',
      title_fr: 'Paiement d’abonnement remboursé',
      title_en: 'Subscription payment refunded',
      body_ar: `تم تحديث حالة الدفع إلى ${targetStatus} وإلغاء الاشتراك المرتبط (${reason}).`,
      body_fr: `Le paiement a été marqué comme ${targetStatus}.`,
      body_en: `Payment was marked as ${targetStatus} and the linked subscription was cancelled.`,
      type: 'payment_refunded',
      is_demo: payment.is_demo,
    });

    recordActorAudit(db, req, 'REFUND_PAYMENT', 'payment', payment.id, {
      status: targetStatus,
      reason,
      commission_reversed: reversal.created,
    });

    saveDb(db);
    res.json({ payment, subscription: sub, reversal: reversal.reversal });
  });

  router.get('/admin/categories', requirePermission('manage_categories', 'view_products'), (_req, res) => {
    const db = getDb();
    res.json({ categories: [...db.categories].sort((a, b) => a.sort_order - b.sort_order) });
  });

  router.patch('/admin/categories/:id', requirePermission('manage_categories'), (req: AuthedRequest, res) => {
    const db = getDb();
    const cat = db.categories.find((c) => c.id === req.params.id);
    if (!cat) {
      res.status(404).json({ error: 'Category not found' });
      return;
    }
    if (req.body?.is_active !== undefined) cat.is_active = Boolean(req.body.is_active);
    if (typeof req.body?.name_ar === 'string' && req.body.name_ar.trim()) cat.name_ar = req.body.name_ar.trim();
    if (typeof req.body?.name_fr === 'string' && req.body.name_fr.trim()) cat.name_fr = req.body.name_fr.trim();
    if (typeof req.body?.name_en === 'string' && req.body.name_en.trim()) cat.name_en = req.body.name_en.trim();
    if (req.body?.section === 'market' || req.body?.section === 'immobilier' || req.body?.section === 'auto') {
      cat.section = req.body.section;
    }
    if (Array.isArray(req.body?.attributes_schema)) {
      cat.attributes_schema = req.body.attributes_schema;
    }
    recordActorAudit(db, req, 'UPDATE_CATEGORY', 'category', cat.id, { is_active: cat.is_active, section: cat.section });
    saveDb(db);
    res.json({ category: cat });
  });

  router.put('/admin/settings', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const {
      default_language,
      default_country_code,
      default_currency,
      support_whatsapp,
      platform_name,
      story_duration_hours,
      story_max_video_seconds,
      story_max_file_mb,
      low_stock_threshold,
      affiliate_min_withdrawal,
      affiliate_referral_validity_days,
      enabled_sections,
    } = req.body || {};
    if (['ar', 'fr', 'en'].includes(default_language)) {
      db.platform_settings.default_language = default_language;
    }
    if (typeof default_country_code === 'string' && default_country_code.trim()) {
      const code = default_country_code.trim().toUpperCase();
      if (db.countries.some((c) => c.code === code && c.is_active)) {
        db.platform_settings.default_country_code = code;
      }
    }
    if (typeof default_currency === 'string' && default_currency.trim()) {
      const cur = default_currency.trim().toUpperCase();
      if (db.currencies.some((c) => c.code === cur && c.is_active)) {
        db.platform_settings.default_currency = cur;
      }
    }
    if (typeof support_whatsapp === 'string' && support_whatsapp.trim()) {
      db.platform_settings.support_whatsapp = support_whatsapp.trim();
    }
    if (typeof platform_name === 'string' && platform_name.trim()) {
      db.platform_settings.platform_name = platform_name.trim();
    }
    if (Number.isFinite(Number(story_duration_hours)) && Number(story_duration_hours) >= 1) {
      db.platform_settings.story_duration_hours = Math.min(168, Math.floor(Number(story_duration_hours)));
    }
    if (Number.isFinite(Number(story_max_video_seconds)) && Number(story_max_video_seconds) >= 5) {
      db.platform_settings.story_max_video_seconds = Math.min(120, Math.floor(Number(story_max_video_seconds)));
    }
    if (Number.isFinite(Number(story_max_file_mb)) && Number(story_max_file_mb) >= 1) {
      db.platform_settings.story_max_file_mb = Math.min(50, Math.floor(Number(story_max_file_mb)));
    }
    if (Number.isFinite(Number(low_stock_threshold)) && Number(low_stock_threshold) >= 1) {
      db.platform_settings.low_stock_threshold = Math.min(500, Math.floor(Number(low_stock_threshold)));
    }
    if (affiliate_min_withdrawal !== undefined && Number.isFinite(Number(affiliate_min_withdrawal)) && Number(affiliate_min_withdrawal) >= 0) {
      db.platform_settings.affiliate_min_withdrawal = roundMoney(Number(affiliate_min_withdrawal));
    }
    if (
      affiliate_referral_validity_days !== undefined &&
      Number.isFinite(Number(affiliate_referral_validity_days)) &&
      Number(affiliate_referral_validity_days) >= 0
    ) {
      db.platform_settings.affiliate_referral_validity_days = Math.min(3650, Math.floor(Number(affiliate_referral_validity_days)));
    }
    if (enabled_sections && typeof enabled_sections === 'object') {
      const cur = db.platform_settings.enabled_sections || {
        market: true,
        immobilier: true,
        auto: true,
        business: false,
      };
      db.platform_settings.enabled_sections = {
        market: enabled_sections.market !== undefined ? Boolean(enabled_sections.market) : cur.market,
        immobilier: enabled_sections.immobilier !== undefined ? Boolean(enabled_sections.immobilier) : cur.immobilier,
        auto: enabled_sections.auto !== undefined ? Boolean(enabled_sections.auto) : cur.auto,
        // BAZAROOO Business remains structurally prepared but strictly inactive & hidden
        business: false,
      };
    }
    db.platform_settings.updated_at = new Date().toISOString();
    recordActorAudit(db, req, 'UPDATE_SETTINGS', 'platform_settings', 'global');
    saveDb(db);
    res.json({ settings: db.platform_settings });
  });

  router.get('/admin/audit-logs', requireSuperAdmin, (_req, res) => {
    const db = getDb();
    res.json({
      logs: db.admin_audit_logs,
      employeeLogs: db.employee_activity_logs,
    });
  });

  // ---------------- STANDALONE BAZAROOO AFFILIATE SYSTEM (MERCHANT SUBSCRIPTIONS ONLY) ----------------
  const buildAffiliateOverviewPayload = (req: AuthedRequest) => {
    const db = getDb();
    const user = db.profiles.find((p) => p.id === req.authUser!.id) || req.authUser!;
    const affiliateProfile = db.affiliate_profiles.find((ap) => ap.user_id === user.id) || null;
    const isEnrolled =
      Boolean(affiliateProfile) || isAffiliateRole(user.role) || isSuperAdminRole(user.role);
    const referralCode = isEnrolled ? ensureUserReferralCode(db, user) : user.referral_code || '';
    const isApproved =
      isSuperAdminRole(user.role) ||
      affiliateProfile?.approval_status === 'approved' ||
      (isAffiliateRole(user.role) && !affiliateProfile);
    const clicksCount = Math.max(
      affiliateProfile?.clicks_count || 0,
      (db.affiliate_referral_clicks || []).filter((cl) => cl.affiliate_id === user.id).length
    );

    const from = typeof req.query.from === 'string' ? req.query.from.trim() : '';
    const to = typeof req.query.to === 'string' ? req.query.to.trim() : '';
    const planId = typeof req.query.plan_id === 'string' ? req.query.plan_id.trim() : '';
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';

    const summary = computeAffiliateDashboardStats({
      affiliateId: user.id,
      commissions: db.affiliate_commissions,
      withdrawals: db.affiliate_withdrawal_requests,
      attributions: db.seller_affiliate_attributions,
      subscriptions: db.subscriptions,
      defaultCurrency: db.platform_settings.default_currency || 'MAD',
    });

    const myCommissions = db.affiliate_commissions
      .filter((c) => c.affiliate_id === user.id && (!c.source_type || c.source_type === 'subscription'))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

    const filteredCommissions = filterAffiliateCommissions(myCommissions, {
      from: from || undefined,
      to: to || undefined,
      planId: planId || undefined,
      status: statusFilter || undefined,
    }).map((c) => {
      const seller = db.profiles.find((p) => p.id === c.seller_id);
      const store = db.stores.find((s) => s.owner_id === c.seller_id);
      return {
        ...c,
        seller_name: store?.name || seller?.full_name || 'Seller',
        seller_email: seller?.email || '',
        seller_country: seller?.country_code || '',
      };
    });

    const attributions = db.seller_affiliate_attributions
      .filter((a) => a.affiliate_id === user.id)
      .sort((a, b) => b.attributed_at.localeCompare(a.attributed_at))
      .map((a) => {
        const seller = db.profiles.find((p) => p.id === a.seller_id);
        const store = db.stores.find((s) => s.owner_id === a.seller_id);
        const latest = getLatestSellerSubscription(a.seller_id);
        return {
          ...a,
          seller_name: seller?.full_name || 'Seller',
          seller_email: seller?.email || '',
          store_name: store?.name || null,
          subscription_status: latest.subscription?.status || null,
          plan_name: latest.plan?.name_en || null,
        };
      });

    const withdrawals = db.affiliate_withdrawal_requests
      .filter((w) => w.affiliate_id === user.id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

    const rules = db.affiliate_commission_rules
      .filter((r) => r.is_active && (!r.scope || r.scope === 'subscription'))
      .map((r) => ({
        ...r,
        plan: r.plan_id ? db.subscription_plans.find((p) => p.id === r.plan_id) || null : null,
      }));

    if (isEnrolled) saveDb(db);
    return {
      isEnrolled,
      referralCode,
      affiliateProfile,
      isApproved,
      clicksCount,
      minWithdrawalAmount: db.platform_settings.affiliate_min_withdrawal ?? 100,
      referralValidityDays: db.platform_settings.affiliate_referral_validity_days ?? 365,
      summary,
      rules,
      commissions: filteredCommissions,
      attributions,
      withdrawals,
    };
  };

  router.get('/affiliate/dashboard', requireAuth, (req: AuthedRequest, res) => {
    res.json(buildAffiliateOverviewPayload(req));
  });

  router.get('/affiliate/overview', requireAuth, (req: AuthedRequest, res) => {
    res.json(buildAffiliateOverviewPayload(req));
  });

  // Any registered non-suspended user (Customer, Merchant, etc.) can enroll in the Affiliate Program
  router.post('/affiliate/join', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const user = db.profiles.find((p) => p.id === req.authUser!.id);
    if (!user || user.is_suspended) {
      res.status(403).json({ error: 'Account unavailable' });
      return;
    }
    const existing = db.affiliate_profiles.find((ap) => ap.user_id === user.id);
    if (existing && (existing.approval_status === 'suspended' || existing.approval_status === 'rejected')) {
      res.status(403).json({
        error: 'Your affiliate participation is currently suspended or rejected. Contact Admin support.',
      });
      return;
    }
    const { payout_method, payout_details, phone } = req.body || {};
    const referralCode = ensureUserReferralCode(db, user);
    const ts = new Date().toISOString();
    let ap = existing;
    if (!ap) {
      ap = {
        id: crypto.randomUUID(),
        user_id: user.id,
        approval_status: 'approved',
        payout_method: typeof payout_method === 'string' && payout_method.trim() ? payout_method.trim() : 'bank_transfer',
        payout_details: typeof payout_details === 'string' ? payout_details.trim() : '',
        country_code: user.country_code || 'MA',
        phone: typeof phone === 'string' && phone.trim() ? phone.trim() : user.phone || '',
        clicks_count: 0,
        rejection_reason: null,
        approved_by: null,
        approved_at: ts,
        is_demo: false,
        created_at: ts,
        updated_at: ts,
      };
      db.affiliate_profiles.push(ap);
    }
    saveDb(db);
    res.status(201).json({
      user,
      referralCode,
      affiliateProfile: ap,
    });
  });

  router.post('/affiliate/track', (req, res) => {
    const db = getDb();
    const { ref, path: landingPath } = req.body || {};
    const rawRef = typeof ref === 'string' && ref.trim() ? ref.trim() : '';
    const match = resolveAffiliateByReferralCode(
      db.profiles,
      db.creators,
      rawRef,
      db.affiliate_profiles
    );
    if (!match) {
      res.json({ tracked: false });
      return;
    }
    const ap = db.affiliate_profiles.find((a) => a.user_id === match.affiliateId);
    if (ap && ap.approval_status !== 'approved') {
      res.json({ tracked: false });
      return;
    }
    const ipHash = crypto.createHash('sha256').update(String(req.ip || 'unknown')).digest('hex').slice(0, 16);
    db.affiliate_referral_clicks.unshift({
      id: crypto.randomUUID(),
      affiliate_id: match.affiliateId,
      referral_code: match.referralCode,
      affiliate_link_id: null,
      product_id: null,
      campaign_code: null,
      ip_hash: ipHash,
      user_agent: String(req.headers['user-agent'] || '').slice(0, 160),
      landing_path: typeof landingPath === 'string' ? landingPath.slice(0, 120) : '/',
      created_at: new Date().toISOString(),
    });
    if (ap) {
      ap.clicks_count = (ap.clicks_count || 0) + 1;
      ap.updated_at = new Date().toISOString();
    }
    saveDb(db);
    res.json({
      tracked: true,
      referral_code: match.referralCode,
    });
  });

  router.post('/affiliate/withdrawals', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const affiliateProfile = db.affiliate_profiles.find((ap) => ap.user_id === user.id);
    const isApproved =
      isSuperAdminRole(user.role) || affiliateProfile?.approval_status === 'approved';
    if (!isApproved) {
      res.status(403).json({ error: 'Join and activate your affiliate account before requesting withdrawals' });
      return;
    }

    const { amount, currency_code, payout_method, payout_details } = req.body || {};
    const numAmount = roundMoney(Number(amount));
    if (!payout_method || typeof payout_method !== 'string' || !payout_method.trim()) {
      res.status(400).json({ error: 'Payout method is required' });
      return;
    }
    if (!payout_details || typeof payout_details !== 'string' || payout_details.trim().length < 4) {
      res.status(400).json({ error: 'Payout account / wallet details are required' });
      return;
    }

    const summary = computeAffiliateDashboardStats({
      affiliateId: user.id,
      commissions: db.affiliate_commissions,
      withdrawals: db.affiliate_withdrawal_requests,
      attributions: db.seller_affiliate_attributions,
      subscriptions: db.subscriptions,
      defaultCurrency: db.platform_settings.default_currency || 'MAD',
    });

    const cur =
      typeof currency_code === 'string' && currency_code.trim()
        ? currency_code.trim().toUpperCase()
        : summary.primaryCurrency;

    const bucketBalance =
      summary.byCurrency[cur]?.availableBalance ?? summary.availableBalance;
    const minWithdrawal = db.platform_settings.affiliate_min_withdrawal ?? 100;
    const wdCheck = validateWithdrawalRequest({
      amount: numAmount,
      availableBalance: bucketBalance,
      minWithdrawalAmount: minWithdrawal,
      isApproved,
    });
    if (!wdCheck.valid) {
      const msg =
        wdCheck.errorCode === 'BELOW_MINIMUM'
          ? `Minimum withdrawal amount is ${minWithdrawal} ${cur}`
          : wdCheck.errorCode === 'INSUFFICIENT_BALANCE'
            ? `Requested amount (${numAmount} ${cur}) exceeds available approved balance (${bucketBalance} ${cur})`
            : 'Valid withdrawal amount greater than 0 is required';
      res.status(400).json({
        error: msg,
        code: wdCheck.errorCode,
        minWithdrawalAmount: minWithdrawal,
        availableBalance: bucketBalance,
      });
      return;
    }

    const ts = new Date().toISOString();
    const withdrawal: AffiliateWithdrawalRequest = {
      id: crypto.randomUUID(),
      affiliate_id: user.id,
      creator_id: null,
      amount: numAmount,
      currency_code: cur,
      payout_method: payout_method.trim(),
      payout_details: payout_details.trim(),
      status: 'pending',
      admin_note: null,
      rejection_reason: null,
      reviewed_by: null,
      reviewed_at: null,
      paid_at: null,
      is_demo: false,
      created_at: ts,
      updated_at: ts,
    };
    db.affiliate_withdrawal_requests.unshift(withdrawal);

    for (const admin of db.profiles.filter((p) => isSuperAdminRole(p.role))) {
      addNotification(db, {
        userId: admin.id,
        title_ar: 'طلب سحب عمولة مسوّق جديد',
        title_fr: 'Nouvelle demande de retrait affilié',
        title_en: 'New affiliate withdrawal request',
        body_ar: `طلب ${user.full_name} سحب مبلغ ${numAmount} ${cur} عبر ${withdrawal.payout_method}.`,
        body_fr: `${user.full_name} demande un retrait de ${numAmount} ${cur}.`,
        body_en: `${user.full_name} requested a withdrawal of ${numAmount} ${cur}.`,
        type: 'affiliate_withdrawal_request',
        is_demo: false,
      });
    }

    saveDb(db);
    res.status(201).json({ withdrawal });
  });

  // ---------------- ADMIN AFFILIATE COMMISSION & PAYOUT CONTROL ----------------
  router.get('/admin/affiliate/overview', requirePermission('view_affiliates', 'view_commissions', 'manage_affiliates', 'approve_withdrawals'), (req, res) => {
    const db = getDb();
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const country = typeof req.query.country === 'string' ? req.query.country.trim().toUpperCase() : '';
    const planId = typeof req.query.plan_id === 'string' ? req.query.plan_id.trim() : '';
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';

    const financials = computeAdminAffiliateFinancials({
      commissions: db.affiliate_commissions,
      withdrawals: db.affiliate_withdrawal_requests,
      defaultCurrency: db.platform_settings.default_currency || 'MAD',
    });

    const rules = db.affiliate_commission_rules
      .filter((r) => !r.scope || r.scope === 'subscription')
      .map((r) => ({
        ...r,
        apply_to_renewals: r.apply_to_renewals !== false,
        plan: r.plan_id ? db.subscription_plans.find((p) => p.id === r.plan_id) || null : null,
      }));

    const enrichedCommissions = db.affiliate_commissions
      .filter((c) => !c.source_type || c.source_type === 'subscription')
      .map((c) => {
        const affiliate = db.profiles.find((p) => p.id === c.affiliate_id) || null;
        const seller = db.profiles.find((p) => p.id === c.seller_id) || null;
        const store = db.stores.find((s) => s.owner_id === c.seller_id) || null;
        const plan = db.subscription_plans.find((pl) => pl.id === c.plan_id) || null;
        return {
          ...c,
          affiliate_name: affiliate?.full_name || 'Affiliate',
          affiliate_email: affiliate?.email || '',
          affiliate_referral_code: affiliate?.referral_code || '',
          seller_name: store?.name || seller?.full_name || 'Seller',
          seller_email: seller?.email || '',
          seller_country: seller?.country_code || store?.country_code || '',
          plan,
        };
      })
      .filter((c) => {
        if (planId && planId !== 'all' && c.plan_id !== planId) return false;
        if (statusFilter && statusFilter !== 'all' && c.status !== statusFilter) return false;
        if (country && country !== 'ALL' && c.seller_country.toUpperCase() !== country) return false;
        if (q) {
          const hay = `${c.affiliate_name} ${c.affiliate_email} ${c.seller_name} ${c.seller_email} ${c.payment_transaction_id} ${c.plan_name}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

    const withdrawals = db.affiliate_withdrawal_requests
      .map((w) => {
        const affiliate = db.profiles.find((p) => p.id === w.affiliate_id) || null;
        return {
          ...w,
          affiliate_name: affiliate?.full_name || 'Affiliate',
          affiliate_email: affiliate?.email || '',
        };
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

    const attributions = db.seller_affiliate_attributions
      .map((a) => {
        const affiliate = db.profiles.find((p) => p.id === a.affiliate_id) || null;
        const seller = db.profiles.find((p) => p.id === a.seller_id) || null;
        return {
          ...a,
          affiliate_name: affiliate?.full_name || 'Affiliate',
          affiliate_email: affiliate?.email || '',
          seller_name: seller?.full_name || 'Seller',
          seller_email: seller?.email || '',
        };
      })
      .sort((a, b) => b.attributed_at.localeCompare(a.attributed_at));

    res.json({
      financials,
      rules,
      commissions: enrichedCommissions,
      withdrawals,
      attributions,
    });
  });

  router.post('/admin/affiliate/rules', requirePermission('manage_affiliates'), (req: AuthedRequest, res) => {
    const db = getDb();
    const {
      plan_id,
      billing_interval,
      commission_type,
      commission_value,
      currency_code,
      apply_to_renewals,
      is_active,
    } = req.body || {};

    const type: CommissionRuleType = commission_type === 'percentage' ? 'percentage' : 'fixed';
    const val = roundMoney(Number(commission_value));
    if (!Number.isFinite(val) || val < 0 || (type === 'percentage' && val > 100)) {
      res.status(400).json({ error: 'Invalid commission value' });
      return;
    }

    const plan = db.subscription_plans.find((p) => p.id === plan_id);
    if (!plan) {
      res.status(404).json({ error: 'Subscription plan not found' });
      return;
    }
    const interval: BillingInterval | 'all' =
      billing_interval === 'annual' || billing_interval === 'all' ? billing_interval : 'monthly';
    const ts = new Date().toISOString();

    const existing = db.affiliate_commission_rules.find(
      (r) => (r.scope || 'subscription') === 'subscription' && r.plan_id === plan.id && r.billing_interval === interval
    );
    if (existing) {
      existing.commission_type = type;
      existing.commission_value = val;
      if (typeof currency_code === 'string' && currency_code.trim()) {
        existing.currency_code = currency_code.trim().toUpperCase();
      }
      if (apply_to_renewals !== undefined) existing.apply_to_renewals = Boolean(apply_to_renewals);
      if (is_active !== undefined) existing.is_active = Boolean(is_active);
      existing.updated_at = ts;
      recordActorAudit(db, req, 'UPSERT_AFFILIATE_RULE', 'affiliate_commission_rule', existing.id, {
        plan_id: plan.id,
        billing_interval: interval,
        commission_type: type,
        commission_value: val,
        apply_to_renewals: existing.apply_to_renewals,
      });
      saveDb(db);
      res.json({ rule: existing });
      return;
    }

    const rule: AffiliateCommissionRule = {
      id: crypto.randomUUID(),
      scope: 'subscription',
      plan_id: plan.id,
      billing_interval: interval,
      commission_type: type,
      commission_value: val,
      currency_code:
        typeof currency_code === 'string' && currency_code.trim()
          ? currency_code.trim().toUpperCase()
          : plan.currency_code || 'MAD',
      apply_to_renewals: apply_to_renewals === undefined ? true : Boolean(apply_to_renewals),
      is_active: is_active === undefined ? true : Boolean(is_active),
      created_at: ts,
      updated_at: ts,
    };
    db.affiliate_commission_rules.push(rule);
    recordActorAudit(db, req, 'CREATE_AFFILIATE_RULE', 'affiliate_commission_rule', rule.id, {
      plan_id: plan.id,
      billing_interval: interval,
      commission_type: type,
      commission_value: val,
      apply_to_renewals: rule.apply_to_renewals,
    });
    saveDb(db);
    res.status(201).json({ rule });
  });

  router.put('/admin/affiliate/rules/:id', requirePermission('manage_affiliates'), (req: AuthedRequest, res) => {
    const db = getDb();
    const rule = db.affiliate_commission_rules.find((r) => r.id === req.params.id);
    if (!rule) {
      res.status(404).json({ error: 'Commission rule not found' });
      return;
    }
    const {
      plan_id,
      billing_interval,
      commission_type,
      commission_value,
      currency_code,
      apply_to_renewals,
      is_active,
    } = req.body || {};

    rule.scope = 'subscription';
    if (typeof plan_id === 'string' && db.subscription_plans.some((p) => p.id === plan_id)) {
      rule.plan_id = plan_id;
    }
    if (['monthly', 'annual', 'all'].includes(billing_interval)) {
      rule.billing_interval = billing_interval;
    }
    if (commission_type === 'fixed' || commission_type === 'percentage') {
      rule.commission_type = commission_type;
    }
    if (commission_value !== undefined) {
      const val = roundMoney(Number(commission_value));
      if (!Number.isFinite(val) || val < 0 || (rule.commission_type === 'percentage' && val > 100)) {
        res.status(400).json({ error: 'Invalid commission value' });
        return;
      }
      rule.commission_value = val;
    }
    if (typeof currency_code === 'string' && currency_code.trim()) {
      rule.currency_code = currency_code.trim().toUpperCase();
    }
    if (apply_to_renewals !== undefined) {
      rule.apply_to_renewals = Boolean(apply_to_renewals);
    }
    if (is_active !== undefined) {
      rule.is_active = Boolean(is_active);
    }
    rule.updated_at = new Date().toISOString();

    recordActorAudit(db, req, 'UPDATE_AFFILIATE_RULE', 'affiliate_commission_rule', rule.id, {
      scope: 'subscription',
      plan_id: rule.plan_id,
      billing_interval: rule.billing_interval,
      commission_type: rule.commission_type,
      commission_value: rule.commission_value,
      apply_to_renewals: rule.apply_to_renewals,
      is_active: rule.is_active,
    });
    saveDb(db);
    res.json({ rule });
  });

  router.patch('/admin/affiliate/commissions/:id', requirePermission('approve_commissions'), (req: AuthedRequest, res) => {
    const db = getDb();
    const record = db.affiliate_commissions.find((c) => c.id === req.params.id);
    if (!record) {
      res.status(404).json({ error: 'Commission record not found' });
      return;
    }
    if (record.status === 'reversed' || record.reversal_of_commission_id) {
      res.status(400).json({ error: 'Reversed commission records cannot be modified' });
      return;
    }

    const nextStatus = req.body?.status as AffiliateCommissionStatus;
    if (!['approved', 'rejected', 'paid'].includes(nextStatus)) {
      res.status(400).json({ error: 'Invalid commission status' });
      return;
    }
    if (nextStatus === 'rejected') {
      const reason = typeof req.body?.rejection_reason === 'string' ? req.body.rejection_reason.trim() : '';
      if (!reason) {
        res.status(400).json({ error: 'Rejection reason is required' });
        return;
      }
      record.rejection_reason = reason;
    } else {
      record.rejection_reason = null;
    }

    record.status = nextStatus;
    record.updated_at = new Date().toISOString();

    addNotification(db, {
      userId: record.affiliate_id,
      title_ar:
        nextStatus === 'approved' || nextStatus === 'paid'
          ? 'تمت الموافقة على عمولتك المتكررة'
          : 'تم رفض سجل عمولة',
      title_fr:
        nextStatus === 'approved' || nextStatus === 'paid'
          ? 'Commission affilié approuvée'
          : 'Commission affilié refusée',
      title_en:
        nextStatus === 'approved' || nextStatus === 'paid'
          ? 'Affiliate commission approved'
          : 'Affiliate commission rejected',
      body_ar: `${record.commission_amount} ${record.commission_currency} — ${record.plan_name} (#${record.renewal_number})${record.rejection_reason ? ` — ${record.rejection_reason}` : ''}`,
      body_fr: `${record.commission_amount} ${record.commission_currency} — ${record.plan_name} (#${record.renewal_number})`,
      body_en: `${record.commission_amount} ${record.commission_currency} — ${record.plan_name} (#${record.renewal_number})`,
      type: 'affiliate_commission_status',
      is_demo: record.is_demo,
    });

    recordActorAudit(db, req, 'UPDATE_AFFILIATE_COMMISSION', 'affiliate_commission', record.id, {
      status: nextStatus,
      rejection_reason: record.rejection_reason,
    });

    saveDb(db);
    res.json({ commission: record });
  });

  router.patch('/admin/affiliate/withdrawals/:id', requirePermission('approve_withdrawals'), (req: AuthedRequest, res) => {
    const db = getDb();
    const w = db.affiliate_withdrawal_requests.find((x) => x.id === req.params.id);
    if (!w) {
      res.status(404).json({ error: 'Withdrawal request not found' });
      return;
    }

    const rawNextStatus = String(req.body?.status || '');
    if (rawNextStatus !== 'approved' && rawNextStatus !== 'paid' && rawNextStatus !== 'rejected') {
      res.status(400).json({ error: 'Invalid withdrawal status' });
      return;
    }
    const nextStatus = rawNextStatus;
    if (!canTransitionWithdrawalStatus(w.status, nextStatus)) {
      res.status(400).json({ error: `Cannot change withdrawal status from ${w.status} to ${nextStatus}` });
      return;
    }
    if (nextStatus === 'rejected') {
      const reason = typeof req.body?.rejection_reason === 'string' ? req.body.rejection_reason.trim() : '';
      if (!reason) {
        res.status(400).json({ error: 'Rejection reason is required' });
        return;
      }
      w.rejection_reason = reason;
    } else {
      w.rejection_reason = null;
    }

    const ts = new Date().toISOString();
    w.status = nextStatus;
    if (typeof req.body?.admin_note === 'string') {
      w.admin_note = req.body.admin_note.trim() || null;
    }
    w.reviewed_by = req.authUser!.id;
    w.reviewed_at = ts;
    if (nextStatus === 'paid') {
      w.paid_at = ts;
    }
    w.updated_at = ts;

    addNotification(db, {
      userId: w.affiliate_id,
      title_ar:
        nextStatus === 'paid'
          ? 'تم تحويل أرباحك بنجاح'
          : nextStatus === 'approved'
            ? 'تمت الموافقة على طلب السحب'
            : 'تم رفض طلب السحب',
      title_fr:
        nextStatus === 'paid'
          ? 'Paiement affilié effectué'
          : nextStatus === 'approved'
            ? 'Demande de retrait approuvée'
            : 'Demande de retrait refusée',
      title_en:
        nextStatus === 'paid'
          ? 'Affiliate withdrawal paid'
          : nextStatus === 'approved'
            ? 'Affiliate withdrawal approved'
            : 'Affiliate withdrawal rejected',
      body_ar: `${w.amount} ${w.currency_code} (${w.payout_method})${w.rejection_reason ? ` — ${w.rejection_reason}` : ''}`,
      body_fr: `${w.amount} ${w.currency_code} (${w.payout_method})`,
      body_en: `${w.amount} ${w.currency_code} (${w.payout_method})`,
      type: 'affiliate_withdrawal_status',
      is_demo: w.is_demo,
    });

    recordActorAudit(db, req, 'UPDATE_AFFILIATE_WITHDRAWAL', 'affiliate_withdrawal', w.id, {
      status: nextStatus,
      amount: w.amount,
      currency_code: w.currency_code,
    });

    saveDb(db);
    res.json({ withdrawal: w });
  });

  return router;
}
