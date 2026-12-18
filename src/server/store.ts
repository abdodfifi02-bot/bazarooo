import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  DEFAULT_AUTO_CATEGORIES,
  DEFAULT_IMMOBILIER_CATEGORIES,
  DEFAULT_MARKET_CATEGORIES,
  computeRatingStats,
  findNewlyExpiredSubscriptions,
  isStockCommittedOrderStatus,
} from '../shared/rules.ts';
import { normalizeReferralCode } from '../shared/affiliateRules.ts';
import {
  OFFICIAL_STORE_ID,
  buildDefaultEmployeeRoleDefinitions,
  isAdminUser,
  isAffiliateRole,
  normalizeRole,
  resolveProductStatus,
} from '../shared/rbac.ts';
import type {
  AdminAuditLog,
  AffiliateCommissionRecord,
  AffiliateCommissionRule,
  AffiliateLink,
  AffiliateProfile,
  AffiliateReferralClick,
  AffiliateWithdrawalRequest,
  AutoListing,
  BankAccount,
  BankTransferRequest,
  Category,
  City,
  Country,
  CountryPlanPricing,
  Creator,
  CreatorReview,
  Currency,
  CustomerInquiry,
  EmployeeActivityLog,
  EmployeeInvitation,
  EmployeeProfile,
  EmployeeRoleDefinition,
  EmployeeTask,
  FeaturedProduct,
  Notification,
  OfficialStoreSettings,
  Order,
  Payment,
  PlatformSettings,
  Product,
  ProductReview,
  ProductVideo,
  Profile,
  RealEstateListing,
  Region,
  Report,
  SavedListing,
  SellerAffiliateAttribution,
  SellerDiscount,
  ShareEvent,
  Store,
  StoreReview,
  Story,
  StoryView,
  Subscription,
  SubscriptionPlan,
  VideoComment,
} from '../shared/types.ts';

export interface AuthCredentialRecord {
  user_id: string;
  password_hash: string;
}

export interface SelloraDatabase {
  profiles: Profile[];
  credentials: AuthCredentialRecord[];
  countries: Country[];
  regions: Region[];
  cities: City[];
  currencies: Currency[];
  categories: Category[];
  stores: Store[];
  store_reviews: StoreReview[];
  stories: Story[];
  story_views: StoryView[];
  reports: Report[];
  products: Product[];
  product_reviews: ProductReview[];
  product_videos: ProductVideo[];
  video_comments: VideoComment[];
  video_likes: Array<{ user_id: string; video_id: string }>;
  video_saves: Array<{ user_id: string; video_id: string }>;
  store_follows: Array<{ user_id: string; store_id: string }>;
  creator_follows: Array<{ user_id: string; creator_id: string }>;
  product_favorites: Array<{ user_id: string; product_id: string }>;
  creators: Creator[];
  creator_reviews: CreatorReview[];
  affiliate_links: AffiliateLink[];
  affiliate_profiles: AffiliateProfile[];
  affiliate_referral_clicks: AffiliateReferralClick[];
  affiliate_commission_rules: AffiliateCommissionRule[];
  seller_affiliate_attributions: SellerAffiliateAttribution[];
  affiliate_commissions: AffiliateCommissionRecord[];
  affiliate_withdrawal_requests: AffiliateWithdrawalRequest[];
  featured_products: FeaturedProduct[];
  official_store_settings: OfficialStoreSettings | null;
  seller_discounts: SellerDiscount[];
  employee_roles: EmployeeRoleDefinition[];
  employees: EmployeeProfile[];
  employee_invitations: EmployeeInvitation[];
  employee_activity_logs: EmployeeActivityLog[];
  employee_tasks: EmployeeTask[];
  store_inquiries: CustomerInquiry[];
  subscription_plans: SubscriptionPlan[];
  subscriptions: Subscription[];
  payments: Payment[];
  processed_paypal_events: string[];
  bank_accounts: BankAccount[];
  bank_transfer_requests: BankTransferRequest[];
  orders: Order[];
  share_events: ShareEvent[];
  notifications: Notification[];
  platform_settings: PlatformSettings;
  admin_audit_logs: AdminAuditLog[];
  real_estate_listings: RealEstateListing[];
  auto_listings: AutoListing[];
  saved_listings: SavedListing[];
}

export type BazaroooDatabase = SelloraDatabase;

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'sellora-db.json');
export const UPLOADS_ROOT = path.resolve(process.cwd(), 'uploads');
export const PAYMENT_PROOFS_DIR = path.join(UPLOADS_ROOT, 'payment-proofs');
export const PRODUCT_IMAGES_DIR = path.join(UPLOADS_ROOT, 'product-images');
export const PRODUCT_VIDEOS_DIR = path.join(UPLOADS_ROOT, 'product-videos');
export const BANK_LOGOS_DIR = path.join(UPLOADS_ROOT, 'bank-logos');
export const STORE_ASSETS_DIR = path.join(UPLOADS_ROOT, 'store-assets');
export const STORE_PROFILE_IMAGES_DIR = path.join(UPLOADS_ROOT, 'store-profile-images');
export const STORE_COVER_IMAGES_DIR = path.join(UPLOADS_ROOT, 'store-cover-images');
export const STORE_STORIES_DIR = path.join(UPLOADS_ROOT, 'store-stories');
export const LISTING_MEDIA_DIR = path.join(UPLOADS_ROOT, 'listing-media');

function ensureDirectories() {
  for (const dir of [
    DATA_DIR,
    UPLOADS_ROOT,
    PAYMENT_PROOFS_DIR,
    PRODUCT_IMAGES_DIR,
    PRODUCT_VIDEOS_DIR,
    BANK_LOGOS_DIR,
    STORE_ASSETS_DIR,
    STORE_PROFILE_IMAGES_DIR,
    STORE_COVER_IMAGES_DIR,
    STORE_STORIES_DIR,
    LISTING_MEDIA_DIR,
  ]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

export function buildDefaultCurrencies(): Currency[] {
  const ts = nowIso();
  return [
    { id: 'cur-mad', code: 'MAD', symbol: 'د.م.', symbol_en: 'DH', name_ar: 'درهم مغربي', name_fr: 'Dirham marocain', name_en: 'Moroccan Dirham', decimal_places: 2, is_active: true, sort_order: 1, updated_at: ts },
    { id: 'cur-usd', code: 'USD', symbol: '$', symbol_en: '$', name_ar: 'دولار أمريكي', name_fr: 'Dollar américain', name_en: 'US Dollar', decimal_places: 2, is_active: true, sort_order: 2, updated_at: ts },
    { id: 'cur-eur', code: 'EUR', symbol: '€', symbol_en: '€', name_ar: 'يورو', name_fr: 'Euro', name_en: 'Euro', decimal_places: 2, is_active: true, sort_order: 3, updated_at: ts },
    { id: 'cur-gbp', code: 'GBP', symbol: '£', symbol_en: '£', name_ar: 'جنيه إسترليني', name_fr: 'Livre sterling', name_en: 'British Pound', decimal_places: 2, is_active: true, sort_order: 4, updated_at: ts },
    { id: 'cur-sar', code: 'SAR', symbol: 'ر.س.', symbol_en: 'SAR', name_ar: 'ريال سعودي', name_fr: 'Riyal saoudien', name_en: 'Saudi Riyal', decimal_places: 2, is_active: true, sort_order: 5, updated_at: ts },
    { id: 'cur-aed', code: 'AED', symbol: 'د.إ.', symbol_en: 'AED', name_ar: 'درهم إماراتي', name_fr: 'Dirham des Émirats', name_en: 'UAE Dirham', decimal_places: 2, is_active: true, sort_order: 6, updated_at: ts },
  ];
}

export function buildDefaultCountries(): Country[] {
  const ts = nowIso();
  return [
    { id: 'cnt-ma', code: 'MA', name_ar: 'المغرب', name_fr: 'Maroc', name_en: 'Morocco', phone_prefix: '212', default_currency: 'MAD', payment_methods: ['bank_transfer', 'paypal', 'cod'], delivery_available: true, marketplace_enabled: true, is_active: true, sort_order: 1, updated_at: ts },
    { id: 'cnt-ae', code: 'AE', name_ar: 'الإمارات العربية المتحدة', name_fr: 'Émirats arabes unis', name_en: 'United Arab Emirates', phone_prefix: '971', default_currency: 'AED', payment_methods: ['bank_transfer', 'paypal', 'cod'], delivery_available: true, marketplace_enabled: true, is_active: true, sort_order: 2, updated_at: ts },
    { id: 'cnt-sa', code: 'SA', name_ar: 'المملكة العربية السعودية', name_fr: 'Arabie saoudite', name_en: 'Saudi Arabia', phone_prefix: '966', default_currency: 'SAR', payment_methods: ['bank_transfer', 'paypal', 'cod'], delivery_available: true, marketplace_enabled: true, is_active: true, sort_order: 3, updated_at: ts },
    { id: 'cnt-fr', code: 'FR', name_ar: 'فرنسا', name_fr: 'France', name_en: 'France', phone_prefix: '33', default_currency: 'EUR', payment_methods: ['bank_transfer', 'paypal'], delivery_available: true, marketplace_enabled: true, is_active: true, sort_order: 4, updated_at: ts },
    { id: 'cnt-gb', code: 'GB', name_ar: 'المملكة المتحدة', name_fr: 'Royaume-Uni', name_en: 'United Kingdom', phone_prefix: '44', default_currency: 'GBP', payment_methods: ['bank_transfer', 'paypal'], delivery_available: true, marketplace_enabled: true, is_active: true, sort_order: 5, updated_at: ts },
    { id: 'cnt-us', code: 'US', name_ar: 'الولايات المتحدة', name_fr: 'États-Unis', name_en: 'United States', phone_prefix: '1', default_currency: 'USD', payment_methods: ['bank_transfer', 'paypal'], delivery_available: true, marketplace_enabled: true, is_active: true, sort_order: 6, updated_at: ts },
  ];
}

export function buildDefaultRegions(): Region[] {
  return [
    { id: 'reg-ma-cs', country_code: 'MA', name_ar: 'الدار البيضاء-سطات', name_fr: 'Casablanca-Settat', name_en: 'Casablanca-Settat', is_active: true, sort_order: 1 },
    { id: 'reg-ma-rs', country_code: 'MA', name_ar: 'الرباط-سلا-القنيطرة', name_fr: 'Rabat-Salé-Kénitra', name_en: 'Rabat-Salé-Kénitra', is_active: true, sort_order: 2 },
    { id: 'reg-ma-ms', country_code: 'MA', name_ar: 'مراكش-آسفي', name_fr: 'Marrakech-Safi', name_en: 'Marrakesh-Safi', is_active: true, sort_order: 3 },
    { id: 'reg-ae-dx', country_code: 'AE', name_ar: 'دبي', name_fr: 'Dubaï', name_en: 'Dubai', is_active: true, sort_order: 1 },
    { id: 'reg-sa-ry', country_code: 'SA', name_ar: 'الرياض', name_fr: 'Riyad', name_en: 'Riyadh', is_active: true, sort_order: 1 },
    { id: 'reg-fr-idf', country_code: 'FR', name_ar: 'إيل دو فرانس', name_fr: 'Île-de-France', name_en: 'Île-de-France', is_active: true, sort_order: 1 },
    { id: 'reg-gb-ldn', country_code: 'GB', name_ar: 'لندن الكبرى', name_fr: 'Grand Londres', name_en: 'Greater London', is_active: true, sort_order: 1 },
    { id: 'reg-us-ny', country_code: 'US', name_ar: 'نيويورك', name_fr: 'New York', name_en: 'New York', is_active: true, sort_order: 1 },
  ];
}

export function buildDefaultCities(): City[] {
  return [
    { id: 'city-ma-cas', country_code: 'MA', region_id: 'reg-ma-cs', name_ar: 'الدار البيضاء', name_fr: 'Casablanca', name_en: 'Casablanca', is_active: true, sort_order: 1 },
    { id: 'city-ma-rab', country_code: 'MA', region_id: 'reg-ma-rs', name_ar: 'الرباط', name_fr: 'Rabat', name_en: 'Rabat', is_active: true, sort_order: 2 },
    { id: 'city-ma-mar', country_code: 'MA', region_id: 'reg-ma-ms', name_ar: 'مراكش', name_fr: 'Marrakech', name_en: 'Marrakesh', is_active: true, sort_order: 3 },
    { id: 'city-ma-tan', country_code: 'MA', region_id: null, name_ar: 'طنجة', name_fr: 'Tanger', name_en: 'Tangier', is_active: true, sort_order: 4 },
    { id: 'city-ma-aga', country_code: 'MA', region_id: null, name_ar: 'أكادير', name_fr: 'Agadir', name_en: 'Agadir', is_active: true, sort_order: 5 },
    { id: 'city-ae-dxb', country_code: 'AE', region_id: 'reg-ae-dx', name_ar: 'دبي', name_fr: 'Dubaï', name_en: 'Dubai', is_active: true, sort_order: 1 },
    { id: 'city-ae-auh', country_code: 'AE', region_id: null, name_ar: 'أبو ظبي', name_fr: 'Abou Dabi', name_en: 'Abu Dhabi', is_active: true, sort_order: 2 },
    { id: 'city-sa-ruh', country_code: 'SA', region_id: 'reg-sa-ry', name_ar: 'الرياض', name_fr: 'Riyad', name_en: 'Riyadh', is_active: true, sort_order: 1 },
    { id: 'city-sa-jed', country_code: 'SA', region_id: null, name_ar: 'جدة', name_fr: 'Djeddah', name_en: 'Jeddah', is_active: true, sort_order: 2 },
    { id: 'city-fr-par', country_code: 'FR', region_id: 'reg-fr-idf', name_ar: 'باريس', name_fr: 'Paris', name_en: 'Paris', is_active: true, sort_order: 1 },
    { id: 'city-fr-lyo', country_code: 'FR', region_id: null, name_ar: 'ليون', name_fr: 'Lyon', name_en: 'Lyon', is_active: true, sort_order: 2 },
    { id: 'city-gb-lon', country_code: 'GB', region_id: 'reg-gb-ldn', name_ar: 'لندن', name_fr: 'Londres', name_en: 'London', is_active: true, sort_order: 1 },
    { id: 'city-us-nyc', country_code: 'US', region_id: 'reg-us-ny', name_ar: 'نيويورك', name_fr: 'New York', name_en: 'New York', is_active: true, sort_order: 1 },
  ];
}

function buildDefaultCategories(): Category[] {
  return [
    ...DEFAULT_MARKET_CATEGORIES.map((c) => ({ ...c, attributes_schema: [...(c.attributes_schema || [])] })),
    ...DEFAULT_IMMOBILIER_CATEGORIES.map((c) => ({ ...c, attributes_schema: [...(c.attributes_schema || [])] })),
    ...DEFAULT_AUTO_CATEGORIES.map((c) => ({ ...c, attributes_schema: [...(c.attributes_schema || [])] })),
  ];
}

function buildDefaultCountryPricingForPlan(baseMad: number): CountryPlanPricing[] {
  const ratio = baseMad / 99;
  const roundAmt = (val: number) => Math.max(1, Math.round(val));
  return [
    { country_code: 'MA', currency_code: 'MAD', monthly_price: roundAmt(baseMad), annual_price: roundAmt(baseMad * 10), trial_days: 7, is_active: true },
    { country_code: 'SA', currency_code: 'SAR', monthly_price: roundAmt(39 * ratio), annual_price: roundAmt(390 * ratio), trial_days: 7, is_active: true },
    { country_code: 'AE', currency_code: 'AED', monthly_price: roundAmt(39 * ratio), annual_price: roundAmt(390 * ratio), trial_days: 7, is_active: true },
    { country_code: 'FR', currency_code: 'EUR', monthly_price: roundAmt(10 * ratio), annual_price: roundAmt(100 * ratio), trial_days: 7, is_active: true },
    { country_code: 'GB', currency_code: 'GBP', monthly_price: roundAmt(9 * ratio), annual_price: roundAmt(90 * ratio), trial_days: 7, is_active: true },
    { country_code: 'US', currency_code: 'USD', monthly_price: roundAmt(11 * ratio), annual_price: roundAmt(110 * ratio), trial_days: 7, is_active: true },
  ];
}

function buildDefaultPlans(): SubscriptionPlan[] {
  const ts = nowIso();
  return [
    {
      id: 'plan-starter',
      code: 'STARTER',
      name_ar: 'البداية — Starter',
      name_fr: 'Starter',
      name_en: 'Starter',
      tagline_ar: 'للمتاجر الجديدة والبائعين المستقلين',
      tagline_fr: 'Pour les nouvelles boutiques',
      tagline_en: 'For new stores starting out',
      price_mad: 49,
      annual_price_mad: 490,
      currency_code: 'MAD',
      duration_days: 30,
      trial_days: 7,
      country_pricing: buildDefaultCountryPricingForPlan(49),
      max_products: 20,
      allow_video: false,
      priority_visibility: false,
      promo_tools: false,
      features_ar: ['ملف متجر احترافي', 'حتى 20 منتجاً', 'إحصائيات أساسية', 'ظهور قياسي في السوق'],
      features_fr: ['Profil boutique complet', "Jusqu'à 20 produits", 'Statistiques de base', 'Visibilité standard'],
      features_en: ['Store profile', 'Up to 20 products', 'Basic analytics', 'Standard marketplace visibility'],
      sort_order: 1,
      is_active: true,
      updated_at: ts,
    },
    {
      id: 'plan-pro',
      code: 'PRO',
      name_ar: 'الاحترافية — Pro',
      name_fr: 'Pro',
      name_en: 'Pro',
      tagline_ar: 'للعلامات التجارية النشطة وفيديوهات المنتجات',
      tagline_fr: 'Pour les marques en croissance',
      tagline_en: 'For growing brands with video',
      price_mad: 99,
      annual_price_mad: 990,
      currency_code: 'MAD',
      duration_days: 30,
      trial_days: 7,
      country_pricing: buildDefaultCountryPricingForPlan(99),
      max_products: 100,
      allow_video: true,
      priority_visibility: true,
      promo_tools: false,
      features_ar: ['ملف متجر موثق', 'حتى 100 منتج', 'رفع فيديوهات المنتجات والريلز', 'تحليلات متقدمة', 'أولوية في الظهور'],
      features_fr: ['Profil boutique vérifié', "Jusqu'à 100 produits", 'Vidéos produits & Reels', 'Analytique avancée', 'Visibilité prioritaire'],
      features_en: ['Verified store profile', 'Up to 100 products', 'Product videos & Reels', 'Advanced analytics', 'Priority visibility'],
      sort_order: 2,
      is_active: true,
      updated_at: ts,
    },
    {
      id: 'plan-business',
      code: 'BUSINESS',
      name_ar: 'الأعمال — Business',
      name_fr: 'Business',
      name_en: 'Business',
      tagline_ar: 'للمتاجر الكبرى وأدوات الترويج والتعاون',
      tagline_fr: 'Pour les grandes boutiques',
      tagline_en: 'For high-volume sellers & brands',
      price_mad: 199,
      annual_price_mad: 1990,
      currency_code: 'MAD',
      duration_days: 30,
      trial_days: 14,
      country_pricing: buildDefaultCountryPricingForPlan(199),
      max_products: 1000,
      allow_video: true,
      priority_visibility: true,
      promo_tools: true,
      features_ar: ['حد منتجات موسع (1000 منتج)', 'تخصيص متقدم للمتجر', 'تحليلات معمقة', 'أدوات ترويجية وتسويقية متقدمة', 'دعم فني ذو أولوية'],
      features_fr: ['Limites produits étendues', 'Personnalisation avancée', 'Analytique avancée', 'Outils promotionnels', 'Support prioritaire'],
      features_en: ['Higher product limits', 'Advanced store customization', 'Advanced analytics', 'Promotional tools', 'Priority support'],
      sort_order: 3,
      is_active: true,
      updated_at: ts,
    },
  ];
}

export function buildDefaultCommissionRules(): AffiliateCommissionRule[] {
  const ts = nowIso();
  return [
    {
      id: 'rule-starter-monthly',
      scope: 'subscription',
      plan_id: 'plan-starter',
      billing_interval: 'monthly',
      commission_type: 'fixed',
      commission_value: 10,
      currency_code: 'MAD',
      apply_to_renewals: true,
      is_active: true,
      created_at: ts,
      updated_at: ts,
    },
    {
      id: 'rule-starter-annual',
      scope: 'subscription',
      plan_id: 'plan-starter',
      billing_interval: 'annual',
      commission_type: 'fixed',
      commission_value: 100,
      currency_code: 'MAD',
      apply_to_renewals: true,
      is_active: true,
      created_at: ts,
      updated_at: ts,
    },
    {
      id: 'rule-pro-monthly',
      scope: 'subscription',
      plan_id: 'plan-pro',
      billing_interval: 'monthly',
      commission_type: 'fixed',
      commission_value: 20,
      currency_code: 'MAD',
      apply_to_renewals: true,
      is_active: true,
      created_at: ts,
      updated_at: ts,
    },
    {
      id: 'rule-pro-annual',
      scope: 'subscription',
      plan_id: 'plan-pro',
      billing_interval: 'annual',
      commission_type: 'fixed',
      commission_value: 200,
      currency_code: 'MAD',
      apply_to_renewals: true,
      is_active: true,
      created_at: ts,
      updated_at: ts,
    },
    {
      id: 'rule-business-monthly',
      scope: 'subscription',
      plan_id: 'plan-business',
      billing_interval: 'monthly',
      commission_type: 'fixed',
      commission_value: 40,
      currency_code: 'MAD',
      apply_to_renewals: true,
      is_active: true,
      created_at: ts,
      updated_at: ts,
    },
    {
      id: 'rule-business-annual',
      scope: 'subscription',
      plan_id: 'plan-business',
      billing_interval: 'annual',
      commission_type: 'fixed',
      commission_value: 400,
      currency_code: 'MAD',
      apply_to_renewals: true,
      is_active: true,
      created_at: ts,
      updated_at: ts,
    },
  ];
}

function buildDefaultBanks(): BankAccount[] {
  const ts = nowIso();
  const baseInstructionsAr = 'يرجى إجراء التحويل البنكي مع كتابة رقم المرجع، ثم رفع وصل التحويل للتحقق اليدوي من طرف الإدارة.';
  const baseInstructionsFr = 'Veuillez effectuer le virement avec la référence puis téléverser le reçu pour vérification.';
  const baseInstructionsEn = 'Please complete the bank transfer with your reference and upload the receipt for admin verification.';

  return [
    {
      id: 'bank-cih',
      bank_code: 'CIH',
      bank_name: 'CIH Bank',
      logo_url: null,
      account_holder: 'BAZAROOO GLOBAL COMMERCE',
      rib: '230 780 4192837465001122 44',
      iban: 'MA64 2307 8041 9283 7465 0011 2244',
      swift_bic: 'CIHMMAMC',
      country_code: 'MA',
      currency_code: 'MAD',
      instructions_ar: baseInstructionsAr,
      instructions_fr: baseInstructionsFr,
      instructions_en: baseInstructionsEn,
      sort_order: 1,
      is_active: true,
      updated_at: ts,
    },
    {
      id: 'bank-attijari',
      bank_code: 'AWB',
      bank_name: 'Attijariwafa Bank',
      logo_url: null,
      account_holder: 'BAZAROOO GLOBAL COMMERCE',
      rib: '007 780 0004921840001928 71',
      iban: 'MA64 0077 8000 0492 1840 0019 2871',
      swift_bic: 'BCMAMAMC',
      country_code: 'MA',
      currency_code: 'MAD',
      instructions_ar: baseInstructionsAr,
      instructions_fr: baseInstructionsFr,
      instructions_en: baseInstructionsEn,
      sort_order: 2,
      is_active: true,
      updated_at: ts,
    },
    {
      id: 'bank-bp',
      bank_code: 'BP',
      bank_name: 'Banque Populaire',
      logo_url: null,
      account_holder: 'BAZAROOO GLOBAL COMMERCE',
      rib: '190 780 2121109485712345 18',
      iban: 'MA64 1907 8021 2110 9485 7123 4518',
      swift_bic: 'BCPOMAMC',
      country_code: 'MA',
      currency_code: 'MAD',
      instructions_ar: baseInstructionsAr,
      instructions_fr: baseInstructionsFr,
      instructions_en: baseInstructionsEn,
      sort_order: 3,
      is_active: true,
      updated_at: ts,
    },
    {
      id: 'bank-boa',
      bank_code: 'BOA',
      bank_name: 'Bank of Africa',
      logo_url: null,
      account_holder: 'BAZAROOO GLOBAL COMMERCE',
      rib: '011 780 0000123456789012 33',
      iban: 'MA64 0117 8000 0012 3456 7890 1233',
      swift_bic: 'BMCEMAMC',
      country_code: 'MA',
      currency_code: 'MAD',
      instructions_ar: baseInstructionsAr,
      instructions_fr: baseInstructionsFr,
      instructions_en: baseInstructionsEn,
      sort_order: 4,
      is_active: true,
      updated_at: ts,
    },
    {
      id: 'bank-enbd',
      bank_code: 'ENBD',
      bank_name: 'Emirates NBD',
      logo_url: null,
      account_holder: 'BAZAROOO GLOBAL COMMERCE FZ-LLC',
      rib: '1015 4892 0012 8841',
      iban: 'AE07 0260 0010 1548 9200 128',
      swift_bic: 'EBILAEAD',
      country_code: 'AE',
      currency_code: 'AED',
      instructions_ar: baseInstructionsAr,
      instructions_fr: baseInstructionsFr,
      instructions_en: baseInstructionsEn,
      sort_order: 5,
      is_active: true,
      updated_at: ts,
    },
    {
      id: 'bank-bnp',
      bank_code: 'BNPP',
      bank_name: 'BNP Paribas Europe',
      logo_url: null,
      account_holder: 'BAZAROOO EUROPE SAS',
      rib: '30004 00821 00010492817 55',
      iban: 'FR76 3000 4008 2100 0104 9281 755',
      swift_bic: 'BNPAFRPP',
      country_code: 'FR',
      currency_code: 'EUR',
      instructions_ar: baseInstructionsAr,
      instructions_fr: baseInstructionsFr,
      instructions_en: baseInstructionsEn,
      sort_order: 6,
      is_active: true,
      updated_at: ts,
    },
  ];
}

// Demo helpers removed for production

function dedupeById<T extends { id: string; is_demo?: boolean }>(items: T[]): { kept: T[]; removed: number } {
  const seen = new Set<string>();
  const kept: T[] = [];
  let removed = 0;
  for (const item of items) {
    if (!item?.id) continue;
    if (seen.has(item.id)) {
      removed += 1;
      continue;
    }
    seen.add(item.id);
    kept.push(item);
  }
  return { kept, removed };
}

function dedupeByKey<T>(items: T[], keyFn: (item: T) => string): { kept: T[]; removed: number } {
  const seen = new Set<string>();
  const kept: T[] = [];
  let removed = 0;
  for (const item of items) {
    const key = keyFn(item);
    if (seen.has(key)) {
      removed += 1;
      continue;
    }
    seen.add(key);
    kept.push(item);
  }
  return { kept, removed };
}

export function deduplicateDatabase(db: SelloraDatabase): Record<string, number> {
  const removed: Record<string, number> = {};

  // Deduplicate profiles by normalized email (keep non-demo / earliest)
  const seenEmails = new Map<string, Profile>();
  const keptProfiles: Profile[] = [];
  let dupProfiles = 0;
  for (const p of db.profiles) {
    const emailKey = String(p.email || '').trim().toLowerCase();
    if (!emailKey) {
      dupProfiles += 1;
      continue;
    }
    const existing = seenEmails.get(emailKey);
    if (!existing) {
      seenEmails.set(emailKey, p);
      keptProfiles.push(p);
    } else if (existing.is_demo && !p.is_demo) {
      const idx = keptProfiles.indexOf(existing);
      if (idx >= 0) keptProfiles[idx] = p;
      seenEmails.set(emailKey, p);
      dupProfiles += 1;
    } else {
      dupProfiles += 1;
    }
  }
  db.profiles = keptProfiles;
  removed.profiles = dupProfiles;

  const credRes = dedupeByKey(db.credentials, (c) => c.user_id);
  db.credentials = credRes.kept;
  removed.credentials = credRes.removed;

  const storeRes = dedupeById(db.stores);
  db.stores = storeRes.kept;
  removed.stores = storeRes.removed;

  const prodRes = dedupeById(db.products);
  db.products = prodRes.kept;
  removed.products = prodRes.removed;

  const orderRes = dedupeById(db.orders);
  db.orders = orderRes.kept;
  removed.orders = orderRes.removed;

  const vidRes = dedupeById(db.product_videos);
  db.product_videos = vidRes.kept;
  removed.product_videos = vidRes.removed;

  const sfRes = dedupeByKey(db.store_follows, (f) => `${f.user_id}::${f.store_id}`);
  db.store_follows = sfRes.kept;
  removed.store_follows = sfRes.removed;

  const pfRes = dedupeByKey(db.product_favorites, (f) => `${f.user_id}::${f.product_id}`);
  db.product_favorites = pfRes.kept;
  removed.product_favorites = pfRes.removed;

  const srRes = dedupeByKey(db.store_reviews || [], (r) => `${r.user_id}::${r.store_id}`);
  db.store_reviews = srRes.kept;
  removed.store_reviews = srRes.removed;

  const prRes = dedupeByKey(db.product_reviews || [], (r) => `${r.user_id}::${r.product_id}`);
  db.product_reviews = prRes.kept;
  removed.product_reviews = prRes.removed;

  const featRes = dedupeByKey(db.featured_products || [], (f) => f.product_id);
  db.featured_products = featRes.kept;
  removed.featured_products = featRes.removed;

  const notifRes = dedupeById(db.notifications);
  db.notifications = notifRes.kept;
  removed.notifications = notifRes.removed;

  // Keep store rating stats aligned with store_reviews (without wiping seeded official store baseline if no reviews yet)
  for (const s of db.stores) {
    const sReviews = db.store_reviews.filter((r) => r.store_id === s.id);
    if (sReviews.length > 0) {
      const stats = computeRatingStats(sReviews);
      s.rating_avg = stats.rating_avg;
      s.rating_count = stats.rating_count;
    }
  }

  return removed;
}

/**
 * Non-destructive idempotent schema migration for existing JSON databases.
 * Never deletes or overwrites real user/store/product/payment records.
 */
function migrateDb(db: SelloraDatabase): boolean {
  let changed = false;

  if (!Array.isArray(db.currencies) || db.currencies.length === 0) {
    db.currencies = buildDefaultCurrencies();
    changed = true;
  }
  if (!Array.isArray(db.countries) || db.countries.length === 0) {
    db.countries = buildDefaultCountries();
    changed = true;
  }
  if (!Array.isArray(db.regions)) {
    db.regions = buildDefaultRegions();
    changed = true;
  }
  if (!Array.isArray(db.cities)) {
    db.cities = buildDefaultCities();
    changed = true;
  }
  if (!Array.isArray(db.store_reviews)) {
    db.store_reviews = [];
    changed = true;
  }
  if (!Array.isArray(db.product_reviews)) {
    db.product_reviews = [];
    changed = true;
  }
  if (!Array.isArray(db.stories)) {
    db.stories = [];
    changed = true;
  }
  if (!Array.isArray(db.story_views)) {
    db.story_views = [];
    changed = true;
  }
  if (!Array.isArray(db.reports)) {
    db.reports = [];
    changed = true;
  }
  if (!Array.isArray(db.share_events)) {
    db.share_events = [];
    changed = true;
  }
  if (!Array.isArray(db.creator_reviews)) {
    db.creator_reviews = [];
    changed = true;
  }
  if (!Array.isArray(db.affiliate_commission_rules) || db.affiliate_commission_rules.length === 0) {
    db.affiliate_commission_rules = buildDefaultCommissionRules();
    changed = true;
  }
  if (!Array.isArray(db.seller_affiliate_attributions)) {
    db.seller_affiliate_attributions = [];
    changed = true;
  }
  if (!Array.isArray(db.affiliate_commissions)) {
    db.affiliate_commissions = [];
    changed = true;
  }
  if (!Array.isArray(db.affiliate_withdrawal_requests)) {
    db.affiliate_withdrawal_requests = [];
    changed = true;
  }
  if (!Array.isArray(db.affiliate_profiles)) {
    db.affiliate_profiles = [];
    changed = true;
  }
  if (!Array.isArray(db.affiliate_referral_clicks)) {
    db.affiliate_referral_clicks = [];
    changed = true;
  }
  if (!Array.isArray(db.featured_products)) {
    db.featured_products = [];
    changed = true;
  }
  if (!Array.isArray(db.seller_discounts)) {
    db.seller_discounts = [];
    changed = true;
  }
  if (!Array.isArray(db.employee_roles) || db.employee_roles.length === 0) {
    db.employee_roles = buildDefaultEmployeeRoleDefinitions(nowIso());
    changed = true;
  } else {
    const defaults = buildDefaultEmployeeRoleDefinitions(nowIso());
    for (const def of defaults) {
      const existingRole = db.employee_roles.find((r) => r.code === def.code);
      if (!existingRole) {
        db.employee_roles.push(def);
        changed = true;
      } else if (existingRole.is_system) {
        const currentSorted = [...(existingRole.permissions || [])].sort().join(',');
        const targetSorted = [...def.permissions].sort().join(',');
        if (
          currentSorted !== targetSorted ||
          existingRole.name_en !== def.name_en ||
          existingRole.name_ar !== def.name_ar
        ) {
          existingRole.permissions = [...def.permissions];
          existingRole.name_ar = def.name_ar;
          existingRole.name_fr = def.name_fr;
          existingRole.name_en = def.name_en;
          existingRole.description_ar = def.description_ar;
          existingRole.description_en = def.description_en;
          existingRole.updated_at = nowIso();
          changed = true;
        }
      }
    }
  }
  if (!Array.isArray(db.employees)) {
    db.employees = [];
    changed = true;
  }
  for (const emp of db.employees) {
    if (!emp.store_id) {
      emp.store_id = OFFICIAL_STORE_ID;
      changed = true;
    }
    if (emp.requires_content_approval === undefined) {
      emp.requires_content_approval = false;
      changed = true;
    }
  }
  if (!Array.isArray(db.employee_invitations)) {
    db.employee_invitations = [];
    changed = true;
  }
  if (!Array.isArray(db.employee_activity_logs)) {
    db.employee_activity_logs = [];
    changed = true;
  }
  if (!Array.isArray(db.employee_tasks)) {
    db.employee_tasks = [];
    changed = true;
  }
  if (!Array.isArray(db.store_inquiries)) {
    db.store_inquiries = [];
    changed = true;
  }

  if (!db.platform_settings.default_country_code) {
    db.platform_settings.default_country_code = 'MA';
    changed = true;
  }
  if (!db.platform_settings.default_currency) {
    db.platform_settings.default_currency = 'MAD';
    changed = true;
  }
  if (!db.platform_settings.platform_name || db.platform_settings.platform_name === 'SELLORA') {
    db.platform_settings.platform_name = 'BAZAROOO';
    changed = true;
  }
  if (!db.platform_settings.story_duration_hours) {
    db.platform_settings.story_duration_hours = 24;
    changed = true;
  }
  if (!db.platform_settings.story_max_video_seconds) {
    db.platform_settings.story_max_video_seconds = 30;
    changed = true;
  }
  if (!db.platform_settings.story_max_file_mb) {
    db.platform_settings.story_max_file_mb = 15;
    changed = true;
  }
  if (db.platform_settings.low_stock_threshold === undefined) {
    db.platform_settings.low_stock_threshold = 5;
    changed = true;
  }
  if (db.platform_settings.affiliate_min_withdrawal === undefined) {
    db.platform_settings.affiliate_min_withdrawal = 100;
    changed = true;
  }
  if (db.platform_settings.affiliate_referral_validity_days === undefined) {
    db.platform_settings.affiliate_referral_validity_days = 365;
    changed = true;
  }
  if (!db.platform_settings.enabled_sections) {
    db.platform_settings.enabled_sections = {
      market: true,
      immobilier: true,
      auto: true,
      business: false,
    };
    changed = true;
  } else if (db.platform_settings.enabled_sections.business !== false) {
    db.platform_settings.enabled_sections.business = false;
    changed = true;
  }

  if (!Array.isArray(db.real_estate_listings)) {
    db.real_estate_listings = [];
    changed = true;
  }
  if (!Array.isArray(db.auto_listings)) {
    db.auto_listings = [];
    changed = true;
  }
  if (!Array.isArray(db.saved_listings)) {
    db.saved_listings = [];
    changed = true;
  }

  // Ensure default 9 Market categories + Immobilier & Auto categories & schemas exist non-destructively
  const allDefaults = buildDefaultCategories();
  for (const defCat of allDefaults) {
    const existingCat = db.categories.find((c) => c.id === defCat.id || c.slug === defCat.slug);
    if (!existingCat) {
      db.categories.push(defCat);
      changed = true;
    } else {
      if (!existingCat.section) {
        existingCat.section = defCat.section;
        changed = true;
      }
      if (existingCat.attributes_schema === undefined) {
        existingCat.attributes_schema = [...(defCat.attributes_schema || [])];
        changed = true;
      }
      if (defCat.section === 'market' && existingCat.id === defCat.id) {
        if (existingCat.name_ar !== defCat.name_ar) {
          existingCat.name_ar = defCat.name_ar;
          existingCat.name_fr = defCat.name_fr;
          existingCat.name_en = defCat.name_en;
          existingCat.sort_order = defCat.sort_order;
          changed = true;
        }
      }
    }
  }
  for (const cat of db.categories) {
    if (!cat.section) {
      cat.section = 'market';
      changed = true;
    }
    if (!Array.isArray(cat.attributes_schema)) {
      cat.attributes_schema = [];
      changed = true;
    }
  }

  for (const p of db.profiles) {
    if (!p.country_code) {
      p.country_code = db.platform_settings.default_country_code || 'MA';
      changed = true;
    }
  }

  for (const s of db.stores) {
    if (!s.country_code) {
      s.country_code = db.platform_settings.default_country_code || 'MA';
      changed = true;
    }
    if (s.region === undefined) {
      s.region = '';
      changed = true;
    }
    if (!s.currency_code) {
      s.currency_code = db.platform_settings.default_currency || 'MAD';
      changed = true;
    }
    if (!s.username) {
      s.username = s.slug.replace(/-/g, '');
      changed = true;
    }
    if (!Array.isArray(s.previous_slugs)) {
      s.previous_slugs = [];
      changed = true;
    }
    if (s.category_id === undefined) {
      const storeProd = db.products.find((pr) => pr.store_id === s.id);
      s.category_id = storeProd?.category_id || 'cat-other';
      changed = true;
    }
    if (!s.banner_position) {
      s.banner_position = 'center';
      changed = true;
    }
    if (!s.social_links) {
      s.social_links = {};
      changed = true;
    }
    if (s.rating_avg === undefined) {
      s.rating_avg = 0;
      s.rating_count = 0;
      changed = true;
    }
    if (s.affiliate_enabled === undefined) {
      s.affiliate_enabled = true;
      changed = true;
    }
  }

  const storeMap = new Map(db.stores.map((s) => [s.id, s]));
  for (const prod of db.products) {
    if (!prod.currency_code) {
      prod.currency_code = storeMap.get(prod.store_id)?.currency_code || 'MAD';
      changed = true;
    }
    if (prod.sku === undefined) {
      prod.sku = '';
      changed = true;
    }
    if (!prod.country_code) {
      prod.country_code = storeMap.get(prod.store_id)?.country_code || 'MA';
      changed = true;
    }
    if (prod.auto_republish_on_restock === undefined) {
      prod.auto_republish_on_restock = true;
      changed = true;
    }
  }

  for (const p of db.profiles) {
    const normalized = normalizeRole(p.role);
    if (p.role !== normalized) {
      p.role = normalized;
      changed = true;
    }
    if ((isAffiliateRole(p.role) || isAdminUser(p)) && !p.referral_code) {
      const cr = (db.creators || []).find((c) => c.user_id === p.id);
      p.referral_code = cr?.referral_code || `${normalizeReferralCode(p.full_name || p.email.split('@')[0]).slice(0, 10) || 'AFF'}-${p.id.slice(0, 4).toUpperCase()}`;
      changed = true;
    }
    if (isAffiliateRole(p.role) && !db.affiliate_profiles.some((ap) => ap.user_id === p.id)) {
      db.affiliate_profiles.push({
        id: `affprof-${p.id}`,
        user_id: p.id,
        approval_status: 'approved',
        payout_method: 'bank_transfer',
        payout_details: '',
        country_code: p.country_code || 'MA',
        phone: p.phone || '',
        clicks_count: 0,
        rejection_reason: null,
        approved_by: null,
        approved_at: p.created_at || nowIso(),
        is_demo: Boolean(p.is_demo),
        created_at: p.created_at || nowIso(),
        updated_at: nowIso(),
      });
      changed = true;
    }
  }

  for (const link of db.affiliate_links || []) {
    if (!link.affiliate_id) {
      const creator = (db.creators || []).find((c) => c.id === link.creator_id);
      if (creator?.user_id) {
        link.affiliate_id = creator.user_id;
        changed = true;
      }
    }
  }

  for (const rule of db.affiliate_commission_rules) {
    if (!rule.scope) {
      rule.scope = 'subscription';
      changed = true;
    }
    if ((rule.scope === 'product' || rule.scope === 'campaign') && rule.is_active) {
      rule.is_active = false;
      changed = true;
    }
    if (rule.scope === 'subscription' && rule.apply_to_renewals === undefined) {
      rule.apply_to_renewals = true;
      changed = true;
    }
  }

  for (const vid of db.product_videos) {
    if (vid.seller_id === undefined) {
      vid.seller_id = (vid.store_id ? storeMap.get(vid.store_id)?.owner_id : null) || null;
      changed = true;
    }
  }

  for (const prod of db.products) {
    const resolved = resolveProductStatus(prod);
    if (prod.status !== resolved) {
      prod.status = resolved;
      changed = true;
    }
    if (!Array.isArray(prod.available_countries)) {
      prod.available_countries = [];
      changed = true;
    }
  }

  if (ensureOfficialStoreSeeded(db)) {
    changed = true;
  }

  for (const plan of db.subscription_plans) {
    if (!plan.currency_code) {
      plan.currency_code = 'MAD';
      changed = true;
    }
    if (!plan.annual_price_mad || plan.annual_price_mad <= 0) {
      plan.annual_price_mad = Math.round(plan.price_mad * 10 * 100) / 100;
      changed = true;
    }
    if (plan.trial_days === undefined) {
      plan.trial_days = plan.code === 'BUSINESS' ? 14 : 7;
      changed = true;
    }
    if (!Array.isArray(plan.country_pricing) || plan.country_pricing.length === 0) {
      plan.country_pricing = buildDefaultCountryPricingForPlan(plan.price_mad);
      changed = true;
    }
  }

  for (const b of db.bank_accounts) {
    if (!b.country_code) {
      b.country_code = 'MA';
      changed = true;
    }
    if (!b.currency_code) {
      b.currency_code = 'MAD';
      changed = true;
    }
  }

  for (const o of db.orders) {
    if (!o.shipping_country) {
      o.shipping_country = storeMap.get(o.store_id)?.country_code || 'MA';
      changed = true;
    }
    if (!o.currency_code) {
      o.currency_code = storeMap.get(o.store_id)?.currency_code || 'MAD';
      changed = true;
    }
    if (o.stock_deducted === undefined) {
      o.stock_deducted = isStockCommittedOrderStatus(o.status);
      changed = true;
    }
  }

  for (const btr of db.bank_transfer_requests) {
    if (!btr.currency_code) {
      btr.currency_code = 'MAD';
      changed = true;
    }
  }

  if (runSubscriptionExpirationSweep(db) > 0) {
    changed = true;
  }

  return changed;
}

export function runSubscriptionExpirationSweep(
  db: SelloraDatabase,
  nowDate: Date = new Date()
): number {
  const nowMs = nowDate.getTime();
  const ts = nowDate.toISOString();
  const newlyExpired = findNewlyExpiredSubscriptions(db.subscriptions, nowMs);
  if (newlyExpired.length === 0) return 0;

  for (const sub of newlyExpired) {
    sub.status = 'Expired';
    sub.expired_at = sub.expired_at || ts;
    sub.updated_at = ts;
    const plan = db.subscription_plans.find((p) => p.id === sub.plan_id);
    addNotification(db, {
      userId: sub.seller_id,
      title_ar: 'انتهت صلاحية اشتراك متجرك',
      title_fr: 'Votre abonnement boutique a expiré',
      title_en: 'Your store subscription has expired',
      body_ar: `انتهت باقة ${plan?.name_ar || 'المتجر'} وتم إخفاء منتجاتك مؤقتاً عن الظهور العام. جدد اشتراكك لاستعادة ظهور متجرك فوراً.`,
      body_fr: `Votre forfait ${plan?.name_fr || ''} a expiré. Renouvelez votre abonnement pour réafficher votre boutique.`,
      body_en: `Your ${plan?.name_en || ''} subscription expired and your public store/products are paused until renewal.`,
      type: 'subscription_expired',
      is_demo: Boolean(sub.is_demo),
    });
  }
  return newlyExpired.length;
}

function createInitialDb(): SelloraDatabase {
  const ts = nowIso();
  const db: SelloraDatabase = {
    profiles: [],
    credentials: [],
    countries: buildDefaultCountries(),
    regions: buildDefaultRegions(),
    cities: buildDefaultCities(),
    currencies: buildDefaultCurrencies(),
    categories: buildDefaultCategories(),
    stores: [],
    store_reviews: [],
    stories: [],
    story_views: [],
    reports: [],
    products: [],
    product_reviews: [],
    product_videos: [],
    video_comments: [],
    video_likes: [],
    video_saves: [],
    store_follows: [],
    creator_follows: [],
    product_favorites: [],
    creators: [],
    creator_reviews: [],
    affiliate_links: [],
    affiliate_profiles: [],
    affiliate_referral_clicks: [],
    affiliate_commission_rules: buildDefaultCommissionRules(),
    seller_affiliate_attributions: [],
    affiliate_commissions: [],
    affiliate_withdrawal_requests: [],
    featured_products: [],
    official_store_settings: null,
    seller_discounts: [],
    employee_roles: buildDefaultEmployeeRoleDefinitions(ts),
    employees: [],
    employee_invitations: [],
    employee_activity_logs: [],
    employee_tasks: [],
    store_inquiries: [],
    subscription_plans: buildDefaultPlans(),
    subscriptions: [],
    payments: [],
    processed_paypal_events: [],
    bank_accounts: buildDefaultBanks(),
    bank_transfer_requests: [],
    orders: [],
    share_events: [],
    notifications: [],
    platform_settings: {
      id: 'global',
      default_country_code: 'MA',
      default_currency: 'MAD',
      default_language: 'ar',
      support_whatsapp: '+212600000000',
      platform_name: 'BAZAROOO',
      enabled_sections: {
        market: true,
        immobilier: true,
        auto: true,
        business: false,
      },
      story_duration_hours: 24,
      story_max_video_seconds: 30,
      story_max_file_mb: 15,
      low_stock_threshold: 5,
      affiliate_min_withdrawal: 100,
      affiliate_referral_validity_days: 365,
      updated_at: ts,
    },
    admin_audit_logs: [],
    real_estate_listings: [],
    auto_listings: [],
    saved_listings: [],
  };
  ensureOfficialStoreSeeded(db);
  return db;
}

export function ensureOfficialStoreSeeded(db: SelloraDatabase): boolean {
  let changed = false;
  const ts = nowIso();
  const officialId = 'store-bazarooo-official';
  const superAdmin = db.profiles.find((p) => isAdminUser(p) && !p.is_demo);
  const ownerId = superAdmin?.id || 'platform-official';

  let official = db.stores.find((s) => s.id === officialId || s.is_official);
  if (!official) {
    official = {
      id: officialId,
      owner_id: ownerId,
      name: 'BAZAROOO Official',
      slug: 'bazarooo-official',
      previous_slugs: [],
      username: 'bazarooo',
      category_id: 'cat-electronics',
      description: 'المتجر الرسمي لمنصة BAZAROOO — منتجات أصلية مختارة وضمان المنصة المباشر مع شحن دولي.',
      country_code: db.platform_settings.default_country_code || 'MA',
      region: '',
      city: 'Casablanca',
      currency_code: db.platform_settings.default_currency || 'MAD',
      whatsapp_phone: db.platform_settings.support_whatsapp || '+212600000000',
      contact_email: 'official@bazarooo.com',
      social_links: { website: 'https://bazarooo.com' },
      logo_url: '/src/assets/images/product_smart_watch_1795556958576.jpg',
      banner_url: '/src/assets/images/hero_sellora_morocco_1795556957861.jpg',
      banner_position: 'center',
      is_official: true,
      is_verified: true,
      is_active: true,
      delivery_settings: {
        free_shipping_threshold: 500,
        flat_fee: 30,
        estimated_days: '2-4',
        cod_enabled: true,
        zones: [{ zone: 'Global Express', fee: 30, days: '2-4' }],
        notes: 'توصيل رسمي مضمون من مستودعات BAZAROOO.',
      },
      payment_settings: {
        accept_cod: true,
        accept_bank_transfer: true,
        accept_paypal: true,
        payout_bank_details: '',
        payout_paypal_email: '',
      },
      followers_count: 3420,
      visits_count: 12450,
      rating_avg: 5,
      rating_count: 12,
      is_demo: false,
      created_at: ts,
      updated_at: ts,
    };
    db.stores.unshift(official);
    changed = true;
  } else {
    if (!official.is_official || !official.is_verified || official.slug !== 'bazarooo-official') {
      official.is_official = true;
      official.is_verified = true;
      official.slug = 'bazarooo-official';
      changed = true;
    }
    if (superAdmin && official.owner_id === 'platform-official') {
      official.owner_id = superAdmin.id;
      changed = true;
    }
  }

  if (!db.official_store_settings) {
    db.official_store_settings = {
      store_id: official.id,
      shipping_policy_ar: 'شحن مباشر من مستودع BAZAROOO الرسمي خلال 24-48 ساعة.',
      shipping_policy_en: 'Direct dispatch from BAZAROOO Official hub within 24-48 hours.',
      return_policy_ar: 'ضمان استبدال أو استرجاع خلال 14 يوماً على جميع منتجات المتجر الرسمي.',
      return_policy_en: '14-day official platform replacement & return guarantee.',
      dispatch_sla_hours: 24,
      updated_at: ts,
    };
    changed = true;
  }

  const officialProducts = db.products.filter((p) => p.store_id === official!.id);
  if (officialProducts.length === 0) {
    db.products.push(
      {
        id: 'official-prod-1',
        store_id: official.id,
        category_id: 'cat-electronics',
        sku: 'BZR-OFF-001',
        country_code: 'MA',
        available_countries: [],
        title_ar: 'حزمة BAZAROOO الرسمية لصنّاع المحتوى',
        title_fr: 'Kit Officiel Créateur BAZAROOO',
        title_en: 'BAZAROOO Official Creator Studio Kit',
        description_ar: 'إصدار رسمي من منصة BAZAROOO يجمع صوتاً احترافياً وإضاءة محمولة لتصوير منتجاتك.',
        description_fr: 'Édition officielle BAZAROOO combinant audio studio et éclairage LED portable.',
        description_en: 'Official BAZAROOO studio bundle with pro audio headset & warm LED illumination.',
        price_mad: 349,
        currency_code: 'MAD',
        discount_percent: 10,
        stock: 25,
        status: 'ACTIVE',
        images: ['/src/assets/images/product_wireless_headphones_1795556958128.jpg'],
        is_active: true,
        favorites_count: 88,
        views_count: 640,
        is_demo: false,
        created_at: ts,
        updated_at: ts,
      },
      {
        id: 'official-prod-2',
        store_id: official.id,
        category_id: 'cat-accessories',
        sku: 'BZR-OFF-002',
        country_code: 'MA',
        available_countries: [],
        title_ar: 'ساعة BAZAROOO الذكية الإصدار الرسمي',
        title_fr: 'Montre Officielle BAZAROOO Édition Pro',
        title_en: 'BAZAROOO Official Smart Watch Pro',
        description_ar: 'إصدار حصري معتمد بضمان BAZAROOO الرسمي ومقاومة للماء.',
        description_fr: 'Édition exclusive certifiée avec garantie officielle BAZAROOO.',
        description_en: 'Exclusive certified edition backed by BAZAROOO Official warranty.',
        price_mad: 399,
        currency_code: 'MAD',
        discount_percent: 0,
        stock: 18,
        status: 'ACTIVE',
        images: ['/src/assets/images/product_smart_watch_1795556958576.jpg'],
        is_active: true,
        favorites_count: 64,
        views_count: 510,
        is_demo: false,
        created_at: ts,
        updated_at: ts,
      }
    );
    changed = true;
  }
  return changed;
}

let cachedDb: SelloraDatabase | null = null;

export function getDb(): SelloraDatabase {
  ensureDirectories();
  if (cachedDb) {
    if (runSubscriptionExpirationSweep(cachedDb) > 0) {
      saveDb(cachedDb);
    }
    return cachedDb;
  }
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      const parsed = JSON.parse(raw) as SelloraDatabase;
      const migrated = migrateDb(parsed);
      cachedDb = parsed;
      if (migrated) saveDb(cachedDb);
      return cachedDb;
    } catch (err) {
      console.error('Failed to read sellora-db.json, recreating clean DB:', err);
    }
  }
  cachedDb = createInitialDb();
  saveDb(cachedDb);
  return cachedDb;
}

export function saveDb(db: SelloraDatabase): void {
  ensureDirectories();
  cachedDb = db;
  const tmpPath = `${DB_FILE}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_FILE);
}

export function addNotification(
  db: SelloraDatabase,
  params: {
    userId: string;
    title_ar: string;
    title_fr: string;
    title_en: string;
    body_ar: string;
    body_fr: string;
    body_en: string;
    type: string;
    is_demo?: boolean;
  }
) {
  db.notifications.unshift({
    id: crypto.randomUUID(),
    user_id: params.userId,
    title_ar: params.title_ar,
    title_fr: params.title_fr,
    title_en: params.title_en,
    body_ar: params.body_ar,
    body_fr: params.body_fr,
    body_en: params.body_en,
    type: params.type,
    is_read: false,
    is_demo: params.is_demo ?? false,
    created_at: nowIso(),
  });
}

export function addAuditLog(
  db: SelloraDatabase,
  admin: Profile,
  action: string,
  targetType: string,
  targetId: string | null,
  details: Record<string, unknown> = {}
) {
  db.admin_audit_logs.unshift({
    id: crypto.randomUUID(),
    admin_id: admin.id,
    admin_email: admin.email,
    action,
    target_type: targetType,
    target_id: targetId,
    details,
    created_at: nowIso(),
  });
}

export function addEmployeeActivityLog(
  db: SelloraDatabase,
  employee: EmployeeProfile | undefined,
  user: Profile,
  action: string,
  targetType: string,
  targetId: string | null,
  details: Record<string, unknown> = {}
) {
  db.employee_activity_logs.unshift({
    id: crypto.randomUUID(),
    employee_id: employee?.id || user.id,
    user_id: user.id,
    employee_email: user.email,
    action,
    target_type: targetType,
    target_id: targetId,
    details,
    created_at: nowIso(),
  });
}
