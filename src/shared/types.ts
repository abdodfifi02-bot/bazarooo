export type UserRole =
  | 'SUPER_ADMIN'
  | 'EMPLOYEE'
  | 'SELLER'
  | 'MERCHANT'
  | 'AFFILIATE'
  | 'CUSTOMER'
  | 'ADMIN'
  | 'CREATOR';
export type CanonicalUserRole = 'SUPER_ADMIN' | 'EMPLOYEE' | 'SELLER' | 'MERCHANT' | 'AFFILIATE' | 'CUSTOMER';
export type Language = 'ar' | 'fr' | 'en';
export type PlatformSection = 'market' | 'immobilier' | 'auto' | 'business';

export interface EnabledSections {
  market: boolean;
  immobilier: boolean;
  auto: boolean;
  business: boolean;
}

export type EmployeePermission =
  | 'view_stores'
  | 'approve_stores'
  | 'view_products'
  | 'manage_products'
  | 'view_orders'
  | 'update_orders'
  | 'view_affiliates'
  | 'manage_affiliates'
  | 'view_commissions'
  | 'approve_commissions'
  | 'view_payments'
  | 'review_bank_transfers'
  | 'approve_withdrawals'
  | 'manage_categories'
  | 'manage_listings'
  | 'view_reports'
  | 'manage_notifications'
  | 'manage_featured'
  | 'manage_official_store'
  | 'publish_reels'
  | 'publish_stories'
  | 'manage_reels'
  | 'manage_support'
  | 'manage_store_info';

export type EmployeeRolePreset =
  | 'store_manager'
  | 'content_manager'
  | 'product_manager'
  | 'order_manager'
  | 'affiliate_manager'
  | 'finance_manager'
  | 'customer_support'
  | 'custom';

export type EmployeeAccountStatus = 'invited' | 'active' | 'suspended';
export type ContentApprovalStatus = 'published' | 'draft' | 'pending_approval';
export type AffiliateApprovalStatus = 'pending' | 'approved' | 'rejected' | 'suspended';
export type ProductLifecycleStatus = 'ACTIVE' | 'DRAFT' | 'OUT_OF_STOCK' | 'HIDDEN';

export type SubscriptionStatus =
  | 'Pending'
  | 'Active'
  | 'Rejected'
  | 'Expired'
  | 'Cancelled';

export type PaymentProvider = 'paypal' | 'bank_transfer';

export type PaymentStatus =
  | 'pending'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'refunded'
  | 'disputed';

export type BankTransferStatus =
  | 'Pending'
  | 'Approved'
  | 'Rejected'
  | 'ProofRequested';

export type SharePlatform =
  | 'whatsapp'
  | 'facebook'
  | 'messenger'
  | 'instagram'
  | 'tiktok'
  | 'telegram'
  | 'x'
  | 'copy_link'
  | 'native';

export type ShareTargetType =
  | 'home'
  | 'product'
  | 'store'
  | 'video'
  | 'offer'
  | 'immobilier'
  | 'auto';

export interface Country {
  id: string;
  code: string; // ISO-3166 alpha-2 uppercase e.g. 'MA', 'AE', 'SA', 'FR', 'US', 'GB'
  name_ar: string;
  name_fr: string;
  name_en: string;
  phone_prefix: string;
  default_currency: string;
  payment_methods: Array<'bank_transfer' | 'paypal' | 'cod' | string>;
  delivery_available: boolean;
  marketplace_enabled: boolean;
  is_active: boolean;
  sort_order: number;
  updated_at: string;
}

export interface Region {
  id: string;
  country_code: string;
  name_ar: string;
  name_fr: string;
  name_en: string;
  is_active: boolean;
  sort_order: number;
}

export interface City {
  id: string;
  country_code: string;
  region_id: string | null;
  name_ar: string;
  name_fr: string;
  name_en: string;
  is_active: boolean;
  sort_order: number;
}

export interface Currency {
  id: string;
  code: string; // e.g. 'MAD', 'USD', 'EUR', 'GBP', 'SAR', 'AED'
  symbol: string; // e.g. 'د.م.', '$', '€', '£', 'ر.س.', 'د.إ.'
  symbol_en: string; // e.g. 'MAD', 'USD', 'EUR', 'GBP', 'SAR', 'AED'
  name_ar: string;
  name_fr: string;
  name_en: string;
  decimal_places: number;
  is_active: boolean;
  sort_order: number;
  updated_at: string;
}

export type BillingInterval = 'monthly' | 'annual';
export type CommissionRuleType = 'fixed' | 'percentage';
export type AffiliateCommissionStatus = 'pending' | 'approved' | 'rejected' | 'reversed' | 'paid';
export type AffiliateWithdrawalStatus = 'pending' | 'approved' | 'paid' | 'rejected';

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  phone: string;
  role: UserRole;
  roles?: UserRole[];
  is_merchant?: boolean;
  is_admin?: boolean;
  avatar_url: string | null;
  country_code: string;
  city: string;
  preferred_lang: Language;
  referral_code?: string;
  referred_by_affiliate_id?: string | null;
  auth_provider?: 'email' | 'google' | 'both';
  google_sub?: string | null;
  email_verified?: boolean;
  is_suspended: boolean;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface CategoryAttributeField {
  key: string;
  label_ar: string;
  label_fr: string;
  label_en: string;
  type: 'text' | 'number' | 'select';
  options?: string[];
  required?: boolean;
}

export interface Category {
  id: string;
  slug: string;
  section?: PlatformSection;
  name_ar: string;
  name_fr: string;
  name_en: string;
  attributes_schema?: CategoryAttributeField[];
  sort_order: number;
  is_active: boolean;
}

export interface StoreSocialLinks {
  instagram?: string;
  tiktok?: string;
  facebook?: string;
  website?: string;
}

export interface StoreDeliveryZone {
  zone: string;
  fee: number;
  days: string;
}

export interface StoreDeliverySettings {
  free_shipping_threshold: number;
  flat_fee: number;
  estimated_days: string;
  cod_enabled: boolean;
  zones: StoreDeliveryZone[];
  notes: string;
}

export interface StorePaymentSettings {
  accept_cod: boolean;
  accept_bank_transfer: boolean;
  accept_paypal: boolean;
  payout_bank_details: string;
  payout_paypal_email: string;
}

export interface Store {
  id: string;
  owner_id: string;
  name: string;
  slug: string;
  previous_slugs?: string[];
  username: string;
  category_id?: string | null;
  description: string;
  country_code: string;
  region: string;
  city: string;
  currency_code: string;
  whatsapp_phone: string;
  contact_email?: string;
  social_links: StoreSocialLinks;
  logo_url: string | null;
  banner_url: string | null;
  banner_position?: 'center' | 'top' | 'bottom' | string;
  is_official?: boolean;
  is_verified: boolean;
  is_active: boolean;
  affiliate_enabled?: boolean;
  delivery_settings?: StoreDeliverySettings;
  payment_settings?: StorePaymentSettings;
  followers_count: number;
  visits_count: number;
  rating_avg: number;
  rating_count: number;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export type StoryMediaType = 'image' | 'video';

export interface Story {
  id: string;
  store_id: string;
  seller_id: string;
  media_type: StoryMediaType;
  media_url: string;
  r2_key?: string | null;
  stream_uid?: string | null;
  stream_status?: string | null;
  playback_url?: string | null;
  caption: string;
  product_id: string | null;
  duration_hours?: number;
  views_count: number;
  expires_at: string;
  is_active: boolean;
  is_suspended?: boolean;
  employee_id?: string | null;
  updated_by_employee_id?: string | null;
  approval_status?: ContentApprovalStatus;
  rejection_reason?: string | null;
  approved_by?: string | null;
  approved_at?: string | null;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface StoryView {
  id: string;
  story_id: string;
  viewer_id: string | null;
  viewer_key: string;
  viewer_name?: string | null;
  viewed_at: string;
  is_demo: boolean;
}

export type ReportTargetType = 'store' | 'product' | 'video' | 'story';
export type ReportStatus = 'open' | 'reviewing' | 'resolved' | 'dismissed';

export interface Report {
  id: string;
  reporter_id: string | null;
  reporter_email?: string | null;
  target_type: ReportTargetType;
  target_id: string;
  reason: string;
  details: string;
  status: ReportStatus;
  admin_note?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface StoreReview {
  id: string;
  store_id: string;
  user_id: string;
  author_name: string;
  rating: number;
  comment: string;
  is_demo: boolean;
  created_at: string;
  updated_at?: string;
}

export interface ProductReview {
  id: string;
  product_id: string;
  store_id: string;
  user_id: string;
  author_name: string;
  rating: number;
  comment: string;
  is_demo: boolean;
  created_at: string;
  updated_at?: string;
}

export interface ProductVariant {
  id: string;
  size?: string;
  color?: string;
  sku?: string;
  stock: number;
  price_override?: number | null;
}

export interface Product {
  id: string;
  store_id: string;
  category_id: string;
  sku?: string;
  country_code?: string;
  available_countries?: string[];
  title_ar: string;
  title_fr: string;
  title_en: string;
  description_ar: string;
  description_fr: string;
  description_en: string;
  price_mad: number;
  compare_at_price?: number | null;
  currency_code: string;
  discount_percent: number;
  stock: number;
  auto_republish_on_restock?: boolean;
  status?: ProductLifecycleStatus;
  sizes?: string[];
  colors?: string[];
  variants?: ProductVariant[];
  is_archived?: boolean;
  created_by_employee_id?: string | null;
  updated_by_employee_id?: string | null;
  attributes?: Record<string, string | number | boolean>;
  images: string[];
  video_url?: string | null;
  is_active: boolean;
  favorites_count: number;
  views_count: number;
  rating_avg?: number;
  rating_count?: number;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface VideoComment {
  id: string;
  video_id: string;
  user_id: string;
  author_name: string;
  text: string;
  created_at: string;
}

export interface ProductVideo {
  id: string;
  product_id: string | null;
  store_id: string | null;
  seller_id?: string | null;
  author_name?: string | null;
  creator_id: string | null;
  employee_id?: string | null;
  updated_by_employee_id?: string | null;
  approval_status?: ContentApprovalStatus;
  hashtags?: string[];
  rejection_reason?: string | null;
  approved_by?: string | null;
  approved_at?: string | null;
  media_kind?: 'video' | 'reel';
  title_ar: string;
  title_fr: string;
  title_en: string;
  description_ar?: string;
  description_fr?: string;
  description_en?: string;
  video_url: string | null;
  poster_url: string;
  cover_url?: string | null;
  r2_key?: string | null;
  stream_uid?: string | null;
  stream_status?: string | null;
  playback_url?: string | null;
  autoplay_default?: boolean;
  sound_default?: boolean;
  duration_seconds: number;
  likes_count: number;
  comments_count: number;
  saves_count: number;
  shares_count?: number;
  views_count: number;
  affiliate_code: string | null;
  is_active: boolean;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface Creator {
  id: string;
  user_id: string;
  display_name: string;
  handle: string;
  username?: string;
  previous_usernames?: string[];
  referral_code?: string;
  bio: string;
  country_code?: string;
  avatar_url: string | null;
  cover_url?: string | null;
  social_links?: StoreSocialLinks;
  featured_product_ids?: string[];
  specialty: string;
  followers_count: number;
  commission_rate: number;
  rating_avg?: number;
  rating_count?: number;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface CreatorReview {
  id: string;
  creator_id: string;
  user_id: string;
  author_name: string;
  rating: number;
  comment: string;
  is_demo: boolean;
  created_at: string;
}

export interface AffiliateLink {
  id: string;
  affiliate_id?: string;
  creator_id: string;
  product_id: string;
  campaign_code?: string | null;
  code: string;
  clicks_count: number;
  conversions_count: number;
  orders_count?: number;
  sales_amount?: number;
  pending_earnings?: number;
  approved_earnings?: number;
  earnings_mad: number;
  is_active?: boolean;
  is_demo: boolean;
  created_at: string;
}

export interface CountryPlanPricing {
  country_code: string;
  currency_code: string;
  monthly_price: number;
  annual_price: number;
  trial_days: number;
  is_active: boolean;
}

export interface SubscriptionPlan {
  id: string;
  code: 'STARTER' | 'PRO' | 'BUSINESS' | string;
  name_ar: string;
  name_fr: string;
  name_en: string;
  tagline_ar: string;
  tagline_fr: string;
  tagline_en: string;
  price_mad: number;
  annual_price_mad?: number;
  currency_code: string;
  duration_days: number;
  trial_days?: number;
  country_pricing?: CountryPlanPricing[];
  max_products: number;
  allow_video: boolean;
  priority_visibility: boolean;
  promo_tools: boolean;
  features_ar: string[];
  features_fr: string[];
  features_en: string[];
  sort_order: number;
  is_active: boolean;
  updated_at: string;
}

export interface SubscriptionRenewalRecord {
  renewed_at: string;
  previous_status: SubscriptionStatus;
  previous_expires_at: string | null;
  new_expires_at: string | null;
  payment_id: string;
  transaction_id: string;
  amount: number;
  currency: string;
  billing_interval?: BillingInterval;
  plan_id?: string;
}

export interface Subscription {
  id: string;
  seller_id: string;
  store_id: string | null;
  plan_id: string;
  billing_interval?: BillingInterval;
  country_code?: string;
  currency_code?: string;
  is_trial?: boolean;
  status: SubscriptionStatus;
  payment_method: PaymentProvider;
  starts_at: string | null;
  expires_at: string | null;
  expired_at?: string | null;
  renewal_history?: SubscriptionRenewalRecord[];
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface Payment {
  id: string;
  subscription_id: string;
  seller_id: string;
  plan_id: string;
  billing_interval?: BillingInterval;
  is_trial?: boolean;
  is_renewal?: boolean;
  renewal_number?: number;
  provider: PaymentProvider;
  transaction_id: string | null;
  amount: number;
  currency: string;
  status: PaymentStatus;
  paid_at: string | null;
  is_demo: boolean;
  created_at: string;
}

export interface BankAccount {
  id: string;
  bank_code: string;
  bank_name: string;
  logo_url: string | null;
  account_holder: string;
  rib: string;
  iban: string;
  swift_bic: string;
  country_code: string;
  currency_code: string;
  instructions_ar: string;
  instructions_fr: string;
  instructions_en: string;
  sort_order: number;
  is_active: boolean;
  updated_at: string;
}

/** Public / general summary view: sensitive numbers strictly masked */
export interface MaskedBankAccount {
  id: string;
  bank_code: string;
  bank_name: string;
  logo_url: string | null;
  account_holder: string;
  country_code: string;
  currency_code: string;
  masked_rib: string;
  masked_iban: string;
  masked_account: string;
  sort_order: number;
  is_active: boolean;
  updated_at: string;
}

export interface BankTransferRequest {
  id: string;
  subscription_id: string;
  seller_id: string;
  store_id: string | null;
  plan_id: string;
  billing_interval?: BillingInterval;
  destination_bank_id: string | null;
  transfer_amount: number;
  currency_code: string;
  transfer_reference: string;
  transfer_date: string;
  sending_bank: string;
  notes: string;
  proof_path: string;
  proof_filename: string;
  proof_mime: string;
  status: BankTransferStatus;
  rejection_reason: string | null;
  admin_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface OrderItem {
  id: string;
  order_id: string;
  product_id: string;
  quantity: number;
  unit_price_mad: number;
}

export interface Order {
  id: string;
  customer_id: string | null;
  store_id: string;
  customer_name: string;
  customer_phone: string;
  shipping_country: string;
  shipping_city: string;
  shipping_address: string;
  total_mad: number;
  currency_code: string;
  status: 'pending' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled';
  stock_deducted?: boolean;
  affiliate_code: string | null;
  affiliate_link_id?: string | null;
  coupon_code?: string | null;
  discount_amount?: number;
  is_official_store_order?: boolean;
  items: OrderItem[];
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface ShareEvent {
  id: string;
  target_type: ShareTargetType;
  target_id: string;
  store_id: string | null;
  product_id: string | null;
  video_id: string | null;
  creator_id: string | null;
  platform: SharePlatform;
  user_id: string | null;
  country_code: string | null;
  is_demo: boolean;
  created_at: string;
}

export interface ShareAnalyticsSummary {
  totalShares: number;
  productShares: number;
  storeShares: number;
  videoShares: number;
  byPlatform: Record<SharePlatform, number>;
}

export interface Notification {
  id: string;
  user_id: string;
  title_ar: string;
  title_fr: string;
  title_en: string;
  body_ar: string;
  body_fr: string;
  body_en: string;
  type: string;
  is_read: boolean;
  is_demo: boolean;
  created_at: string;
}

export interface PlatformSettings {
  id: string;
  default_country_code: string;
  default_currency: string;
  default_language: Language;
  support_whatsapp: string;
  platform_name: string;
  enabled_sections?: EnabledSections;
  story_duration_hours?: number;
  story_max_video_seconds?: number;
  story_max_file_mb?: number;
  low_stock_threshold?: number;
  affiliate_min_withdrawal?: number;
  affiliate_referral_validity_days?: number;
  updated_at: string;
}

export interface AdminAuditLog {
  id: string;
  admin_id: string;
  admin_email: string;
  action: string;
  target_type: string;
  target_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export type AffiliateCommissionScope = 'subscription';

export interface AffiliateCommissionRule {
  id: string;
  scope?: AffiliateCommissionScope | 'product' | 'campaign';
  plan_id: string;
  product_id?: string | null;
  campaign_code?: string | null;
  campaign_name?: string | null;
  billing_interval: BillingInterval | 'all';
  commission_type: CommissionRuleType;
  commission_value: number;
  currency_code: string;
  apply_to_renewals?: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface SellerAffiliateAttribution {
  id: string;
  seller_id: string;
  affiliate_id: string;
  creator_id: string | null;
  referral_code: string;
  is_demo: boolean;
  attributed_at: string;
  updated_at: string;
}

export interface AffiliateCommissionRecord {
  id: string;
  source_type?: 'subscription' | 'order' | 'campaign';
  affiliate_id: string;
  creator_id: string | null;
  seller_id: string;
  subscription_id: string;
  payment_id: string;
  payment_transaction_id: string;
  order_id?: string | null;
  affiliate_link_id?: string | null;
  product_id?: string | null;
  product_title?: string | null;
  campaign_code?: string | null;
  sale_amount?: number;
  plan_id: string;
  plan_code: string;
  plan_name: string;
  billing_interval: BillingInterval;
  payment_amount: number;
  payment_currency: string;
  commission_type_snapshot: CommissionRuleType;
  commission_rate_snapshot: number;
  commission_amount: number;
  commission_currency: string;
  payment_date: string;
  renewal_number: number;
  status: AffiliateCommissionStatus;
  rejection_reason: string | null;
  reversal_of_commission_id: string | null;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface AffiliateWithdrawalRequest {
  id: string;
  affiliate_id: string;
  creator_id: string | null;
  amount: number;
  currency_code: string;
  payout_method: string;
  payout_details: string;
  status: AffiliateWithdrawalStatus;
  admin_note: string | null;
  rejection_reason: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  paid_at: string | null;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface EmployeeRoleDefinition {
  id: string;
  code: EmployeeRolePreset | string;
  name_ar: string;
  name_fr: string;
  name_en: string;
  description_ar: string;
  description_en: string;
  permissions: EmployeePermission[];
  is_system: boolean;
  created_at: string;
  updated_at: string;
}

export interface EmployeeProfile {
  id: string;
  user_id: string | null;
  store_id?: string;
  full_name: string;
  email: string;
  phone: string;
  avatar_url: string | null;
  department: string;
  job_title: string;
  preset_role: EmployeeRolePreset;
  permissions: EmployeePermission[];
  assigned_tasks: string[];
  requires_content_approval?: boolean;
  notes?: string;
  status: EmployeeAccountStatus;
  created_by: string;
  last_active_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface EmployeeInvitation {
  id: string;
  employee_id: string;
  email: string;
  token_hash: string;
  preset_role: EmployeeRolePreset;
  permissions: EmployeePermission[];
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
  created_by: string;
  created_at: string;
}

export interface EmployeeActivityLog {
  id: string;
  employee_id: string;
  user_id: string;
  employee_email: string;
  action: string;
  target_type: string;
  target_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export type EmployeeTaskStatus = 'pending' | 'in_progress' | 'submitted_for_review' | 'completed' | 'cancelled';
export type EmployeeTaskPriority = 'low' | 'medium' | 'high' | 'urgent';

export interface EmployeeTask {
  id: string;
  employee_id: string;
  store_id: string;
  title: string;
  description: string;
  priority: EmployeeTaskPriority;
  status: EmployeeTaskStatus;
  due_date: string | null;
  assigned_by: string;
  employee_note?: string;
  admin_feedback?: string;
  completed_at?: string | null;
  created_at: string;
  updated_at: string;
}

export type InquiryStatus = 'open' | 'replied' | 'escalated' | 'resolved';

export interface CustomerInquiryReply {
  id: string;
  author_id: string;
  author_name: string;
  author_role: 'CUSTOMER' | 'EMPLOYEE' | 'ADMIN';
  message: string;
  created_at: string;
}

export interface CustomerInquiry {
  id: string;
  store_id: string;
  product_id?: string | null;
  order_id?: string | null;
  customer_id?: string | null;
  customer_name: string;
  customer_email?: string;
  customer_phone?: string;
  subject: string;
  message: string;
  status: InquiryStatus;
  assigned_employee_id?: string | null;
  escalated_to_admin?: boolean;
  escalation_reason?: string | null;
  escalated_by_employee_id?: string | null;
  escalated_at?: string | null;
  replies: CustomerInquiryReply[];
  created_at: string;
  updated_at: string;
}

export interface FeaturedProduct {
  id: string;
  product_id: string;
  store_id: string;
  seller_id: string;
  promo_image_url: string | null;
  promo_title_ar: string;
  promo_title_fr: string;
  promo_title_en: string;
  promo_desc_ar: string;
  promo_desc_fr: string;
  promo_desc_en: string;
  priority: number;
  target_countries: string[];
  starts_at: string | null;
  ends_at: string | null;
  is_active: boolean;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface OfficialStoreSettings {
  store_id: string;
  shipping_policy_ar: string;
  shipping_policy_en: string;
  return_policy_ar: string;
  return_policy_en: string;
  dispatch_sla_hours: number;
  updated_at: string;
}

export interface SellerDiscount {
  id: string;
  store_id: string;
  seller_id: string;
  code: string;
  discount_type: 'percentage' | 'fixed';
  discount_value: number;
  min_order_amount: number;
  max_uses: number | null;
  uses_count: number;
  expires_at: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface AffiliateProfile {
  id: string;
  user_id: string;
  approval_status: AffiliateApprovalStatus;
  payout_method: 'paypal' | 'bank_transfer' | 'wise' | string;
  payout_details: string;
  country_code: string;
  phone: string;
  clicks_count: number;
  rejection_reason: string | null;
  approved_by: string | null;
  approved_at: string | null;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface AffiliateReferralClick {
  id: string;
  affiliate_id: string;
  affiliate_link_id?: string | null;
  product_id?: string | null;
  campaign_code?: string | null;
  referral_code: string;
  source?: string | null;
  ip_hash: string;
  user_agent: string;
  landing_path: string;
  created_at: string;
}

export interface RealEstateListing {
  id: string;
  owner_id: string;
  owner_name?: string;
  category_id: string;
  listing_type: 'sale' | 'rent';
  property_type: 'apartment' | 'house' | 'villa' | 'land' | 'commercial' | 'office' | 'other' | string;
  title_ar: string;
  title_fr: string;
  title_en: string;
  description_ar: string;
  description_fr: string;
  description_en: string;
  price: number;
  currency_code: string;
  country_code: string;
  city: string;
  neighborhood?: string;
  area_sqm: number;
  rooms: number;
  bathrooms?: number;
  furnished?: boolean;
  images: string[];
  contact_phone: string;
  whatsapp_phone?: string;
  status: 'active' | 'pending' | 'hidden' | 'sold' | 'rented';
  views_count: number;
  is_featured?: boolean;
  is_saved?: boolean;
  created_at: string;
  updated_at: string;
}

export interface AutoListing {
  id: string;
  owner_id: string;
  owner_name?: string;
  category_id: string;
  condition: 'new' | 'used';
  brand: string;
  model: string;
  year: number;
  mileage_km: number;
  fuel_type: 'petrol' | 'diesel' | 'hybrid' | 'electric' | string;
  transmission: 'automatic' | 'manual' | string;
  title_ar: string;
  title_fr: string;
  title_en: string;
  description_ar: string;
  description_fr: string;
  description_en: string;
  price: number;
  currency_code: string;
  country_code: string;
  city: string;
  images: string[];
  contact_phone: string;
  whatsapp_phone?: string;
  status: 'active' | 'pending' | 'hidden' | 'sold';
  views_count: number;
  is_featured?: boolean;
  is_saved?: boolean;
  created_at: string;
  updated_at: string;
}

export interface SavedListing {
  id: string;
  user_id: string;
  section: 'immobilier' | 'auto';
  listing_id: string;
  created_at: string;
}
