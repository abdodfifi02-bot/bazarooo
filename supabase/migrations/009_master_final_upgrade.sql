-- =====================================================================
-- BAZAROOO Migration 009 — MASTER FINAL UPGRADE
-- Additive schema expansion for:
--   1. Cloudflare R2 & Stream metadata on videos/stories
--   2. Posts, Reels, Likes, Comments
--   3. Affiliate Referrals & Payouts compatibility views/tables
--   4. BAZAROOO SAFE DEAL (deals, participants, milestones, messages, evidence, disputes, payments, refunds)
--   5. Activity Logs & Safe Deal Platform Settings
--   6. Constraints, Foreign Keys, Indexes, Timestamps, and Strict RLS
-- =====================================================================

-- 1. Platform Settings: Safe Deal toggle & fee percentage
ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS safe_deal_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS safe_deal_fee_percent numeric(5, 2) NOT NULL DEFAULT 3.50;

-- 2. Media Cloudflare R2 / Stream columns on existing tables
ALTER TABLE public.product_videos
  ADD COLUMN IF NOT EXISTS media_kind text NOT NULL DEFAULT 'video' CHECK (media_kind IN ('video', 'reel')),
  ADD COLUMN IF NOT EXISTS description_ar text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS description_fr text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS description_en text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS cover_url text,
  ADD COLUMN IF NOT EXISTS r2_key text,
  ADD COLUMN IF NOT EXISTS stream_uid text,
  ADD COLUMN IF NOT EXISTS stream_status text,
  ADD COLUMN IF NOT EXISTS playback_url text,
  ADD COLUMN IF NOT EXISTS autoplay_default boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS sound_default boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS shares_count integer NOT NULL DEFAULT 0;

ALTER TABLE public.stories
  ADD COLUMN IF NOT EXISTS r2_key text,
  ADD COLUMN IF NOT EXISTS stream_uid text,
  ADD COLUMN IF NOT EXISTS playback_url text;

-- 3. Social Commerce Tables: posts, reels, likes, comments
CREATE TABLE IF NOT EXISTS public.posts (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  store_id text NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  author_id text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  product_id text REFERENCES public.products(id) ON DELETE SET NULL,
  caption text NOT NULL DEFAULT '',
  media_urls jsonb NOT NULL DEFAULT '[]'::jsonb,
  r2_keys jsonb NOT NULL DEFAULT '[]'::jsonb,
  likes_count integer NOT NULL DEFAULT 0,
  comments_count integer NOT NULL DEFAULT 0,
  shares_count integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.reels (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  store_id text NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  seller_id text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  product_id text REFERENCES public.products(id) ON DELETE SET NULL,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  video_url text,
  cover_url text,
  r2_key text,
  stream_uid text,
  playback_url text,
  autoplay_default boolean NOT NULL DEFAULT true,
  sound_default boolean NOT NULL DEFAULT false,
  views_count integer NOT NULL DEFAULT 0,
  likes_count integer NOT NULL DEFAULT 0,
  comments_count integer NOT NULL DEFAULT 0,
  shares_count integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.likes (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_type text NOT NULL CHECK (target_type IN ('video', 'reel', 'post', 'product')),
  target_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, target_type, target_id)
);

CREATE TABLE IF NOT EXISTS public.comments (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_type text NOT NULL CHECK (target_type IN ('video', 'reel', 'post', 'product')),
  target_id text NOT NULL,
  body text NOT NULL,
  is_hidden boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Affiliate Referrals & Payouts (strictly scoped to affiliate & admin)
CREATE TABLE IF NOT EXISTS public.affiliate_referrals (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  affiliate_id text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  referred_user_id text REFERENCES public.profiles(id) ON DELETE SET NULL,
  referral_code text NOT NULL,
  source text NOT NULL DEFAULT 'direct',
  landing_path text NOT NULL DEFAULT '/',
  product_id text REFERENCES public.products(id) ON DELETE SET NULL,
  consent_acknowledged boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.affiliate_payouts (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  affiliate_id text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  withdrawal_request_id text REFERENCES public.affiliate_withdrawal_requests(id) ON DELETE SET NULL,
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'MAD',
  method text NOT NULL DEFAULT 'bank_transfer',
  payout_reference text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'paid', 'failed')),
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 5. BAZAROOO SAFE DEAL Tables
CREATE TABLE IF NOT EXISTS public.safe_deals (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  deal_code text NOT NULL UNIQUE,
  deal_type text NOT NULL CHECK (deal_type IN (
    'physical_products',
    'digital_products',
    'freelance_services',
    'website_app_sale',
    'domain_transfer',
    'business_accounts',
    'custom_escrow'
  )),
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  media_urls jsonb NOT NULL DEFAULT '[]'::jsonb,
  price numeric(12, 2) NOT NULL CHECK (price > 0),
  currency text NOT NULL DEFAULT 'MAD',
  service_fee_percent numeric(5, 2) NOT NULL DEFAULT 3.50,
  service_fee numeric(12, 2) NOT NULL DEFAULT 0,
  seller_net_amount numeric(12, 2) NOT NULL DEFAULT 0,
  initiator_role text NOT NULL CHECK (initiator_role IN ('buyer', 'seller')),
  creator_user_id text NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  buyer_id text REFERENCES public.profiles(id) ON DELETE SET NULL,
  seller_id text REFERENCES public.profiles(id) ON DELETE SET NULL,
  counterparty_email text NOT NULL DEFAULT '',
  counterparty_phone text NOT NULL DEFAULT '',
  delivery_terms text NOT NULL DEFAULT '',
  execution_days integer NOT NULL DEFAULT 3 CHECK (execution_days > 0),
  verification_method text NOT NULL DEFAULT 'inspection',
  tos_compliance_confirmed boolean NOT NULL DEFAULT false,
  stage text NOT NULL DEFAULT 'created' CHECK (stage IN (
    'created',
    'joined',
    'terms_agreed',
    'agreement_signed',
    'payment_selected',
    'payment_confirmed',
    'in_fulfillment',
    'delivered_for_inspection',
    'completed',
    'disputed',
    'cancelled',
    'refunded'
  )),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN (
    'draft',
    'awaiting_counterparty',
    'awaiting_signatures',
    'pending_provider',
    'pending_payment',
    'funded',
    'in_progress',
    'inspection',
    'completed',
    'disputed',
    'cancelled',
    'refunded'
  )),
  payment_status text NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN (
    'unpaid',
    'pending_provider',
    'pending_payment',
    'held_in_escrow',
    'released',
    'refunded'
  )),
  payment_method text,
  escrow_provider text,
  buyer_approved_terms boolean NOT NULL DEFAULT false,
  seller_approved_terms boolean NOT NULL DEFAULT false,
  buyer_signed_at timestamptz,
  seller_signed_at timestamptz,
  fulfilled_at timestamptz,
  confirmed_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.safe_deal_participants (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  deal_id text NOT NULL REFERENCES public.safe_deals(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('buyer', 'seller', 'mediator')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (deal_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.safe_deal_milestones (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  deal_id text NOT NULL REFERENCES public.safe_deals(id) ON DELETE CASCADE,
  stage text NOT NULL,
  label text NOT NULL,
  actor_user_id text REFERENCES public.profiles(id) ON DELETE SET NULL,
  note text,
  completed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.safe_deal_messages (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  deal_id text NOT NULL REFERENCES public.safe_deals(id) ON DELETE CASCADE,
  sender_id text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  sender_name text NOT NULL,
  sender_role text NOT NULL,
  body text NOT NULL,
  attachment_url text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.safe_deal_evidence (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  deal_id text NOT NULL REFERENCES public.safe_deals(id) ON DELETE CASCADE,
  uploader_id text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  uploader_role text NOT NULL,
  evidence_type text NOT NULL CHECK (evidence_type IN (
    'shipment_receipt',
    'tracking_number',
    'delivery_photo',
    'transfer_proof',
    'inspection_report',
    'other'
  )),
  title text NOT NULL,
  file_url text NOT NULL,
  r2_key text,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.safe_deal_disputes (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  deal_id text NOT NULL REFERENCES public.safe_deals(id) ON DELETE CASCADE,
  opened_by text NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  opened_by_role text NOT NULL,
  reason text NOT NULL,
  details text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'under_review', 'resolved_release', 'resolved_refund', 'dismissed')),
  admin_decision text,
  resolved_by text REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.safe_deal_payments (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  deal_id text NOT NULL REFERENCES public.safe_deals(id) ON DELETE CASCADE,
  payer_id text NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  currency text NOT NULL,
  payment_method text NOT NULL,
  provider_name text NOT NULL,
  provider_reference text,
  status text NOT NULL DEFAULT 'pending_provider' CHECK (status IN ('pending_provider', 'pending_payment', 'held_in_escrow', 'released', 'refunded', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.safe_deal_refunds (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  deal_id text NOT NULL REFERENCES public.safe_deals(id) ON DELETE CASCADE,
  payment_id text REFERENCES public.safe_deal_payments(id) ON DELETE SET NULL,
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  currency text NOT NULL,
  reason text NOT NULL,
  approved_by text REFERENCES public.profiles(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'recorded' CHECK (status IN ('recorded', 'processed', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 6. Unified Platform Activity Logs
CREATE TABLE IF NOT EXISTS public.activity_logs (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  actor_id text REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role text NOT NULL DEFAULT 'USER',
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 7. Performance Indexes
CREATE INDEX IF NOT EXISTS idx_posts_store_created ON public.posts (store_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reels_store_created ON public.reels (store_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_likes_target ON public.likes (target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_comments_target ON public.comments (target_type, target_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_affiliate_referrals_aff ON public.affiliate_referrals (affiliate_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_safe_deals_buyer ON public.safe_deals (buyer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_safe_deals_seller ON public.safe_deals (seller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_safe_deals_code ON public.safe_deals (deal_code);
CREATE INDEX IF NOT EXISTS idx_safe_deal_messages_deal ON public.safe_deal_messages (deal_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_safe_deal_evidence_deal ON public.safe_deal_evidence (deal_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_safe_deal_disputes_deal ON public.safe_deal_disputes (deal_id, status);
CREATE INDEX IF NOT EXISTS idx_activity_logs_actor ON public.activity_logs (actor_id, created_at DESC);

-- 8. Row-Level Security (RLS)
ALTER TABLE public.posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.safe_deals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.safe_deal_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.safe_deal_milestones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.safe_deal_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.safe_deal_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.safe_deal_disputes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.safe_deal_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.safe_deal_refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;

-- Public read for active social commerce posts & reels
DROP POLICY IF EXISTS "Public select active posts" ON public.posts;
CREATE POLICY "Public select active posts" ON public.posts FOR SELECT USING (is_active = true);

DROP POLICY IF EXISTS "Store owner manage posts" ON public.posts;
CREATE POLICY "Store owner manage posts" ON public.posts FOR ALL
  USING (auth.uid()::text = author_id)
  WITH CHECK (auth.uid()::text = author_id);

DROP POLICY IF EXISTS "Public select active reels" ON public.reels;
CREATE POLICY "Public select active reels" ON public.reels FOR SELECT USING (is_active = true);

DROP POLICY IF EXISTS "Seller manage reels" ON public.reels;
CREATE POLICY "Seller manage reels" ON public.reels FOR ALL
  USING (auth.uid()::text = seller_id)
  WITH CHECK (auth.uid()::text = seller_id);

DROP POLICY IF EXISTS "Authenticated manage own likes" ON public.likes;
CREATE POLICY "Authenticated manage own likes" ON public.likes FOR ALL
  USING (auth.uid()::text = user_id)
  WITH CHECK (auth.uid()::text = user_id);

DROP POLICY IF EXISTS "Public select visible comments" ON public.comments;
CREATE POLICY "Public select visible comments" ON public.comments FOR SELECT USING (is_hidden = false);

DROP POLICY IF EXISTS "Authenticated insert own comments" ON public.comments;
CREATE POLICY "Authenticated insert own comments" ON public.comments FOR INSERT
  WITH CHECK (auth.uid()::text = user_id);

-- Affiliate isolation policies
DROP POLICY IF EXISTS "Affiliate own referrals" ON public.affiliate_referrals;
CREATE POLICY "Affiliate own referrals" ON public.affiliate_referrals FOR SELECT
  USING (
    auth.uid()::text = affiliate_id
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid()::text AND p.role IN ('ADMIN', 'SUPER_ADMIN'))
  );

DROP POLICY IF EXISTS "Affiliate own payouts" ON public.affiliate_payouts;
CREATE POLICY "Affiliate own payouts" ON public.affiliate_payouts FOR SELECT
  USING (
    auth.uid()::text = affiliate_id
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid()::text AND p.role IN ('ADMIN', 'SUPER_ADMIN'))
  );

-- Safe Deal strict participant / admin RLS
DROP POLICY IF EXISTS "Safe deals participant or admin select" ON public.safe_deals;
CREATE POLICY "Safe deals participant or admin select" ON public.safe_deals FOR SELECT
  USING (
    auth.uid()::text IN (creator_user_id, buyer_id, seller_id)
    OR EXISTS (
      SELECT 1 FROM public.profiles p WHERE p.id = auth.uid()::text AND p.role IN ('ADMIN', 'SUPER_ADMIN', 'EMPLOYEE')
    )
  );

DROP POLICY IF EXISTS "Safe deals creator insert" ON public.safe_deals;
CREATE POLICY "Safe deals creator insert" ON public.safe_deals FOR INSERT
  WITH CHECK (auth.uid()::text = creator_user_id);

DROP POLICY IF EXISTS "Safe deal messages participant select" ON public.safe_deal_messages;
CREATE POLICY "Safe deal messages participant select" ON public.safe_deal_messages FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.safe_deals d
      WHERE d.id = deal_id AND auth.uid()::text IN (d.creator_user_id, d.buyer_id, d.seller_id)
    )
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid()::text AND p.role IN ('ADMIN', 'SUPER_ADMIN', 'EMPLOYEE'))
  );

DROP POLICY IF EXISTS "Safe deal evidence participant select" ON public.safe_deal_evidence;
CREATE POLICY "Safe deal evidence participant select" ON public.safe_deal_evidence FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.safe_deals d
      WHERE d.id = deal_id AND auth.uid()::text IN (d.creator_user_id, d.buyer_id, d.seller_id)
    )
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid()::text AND p.role IN ('ADMIN', 'SUPER_ADMIN', 'EMPLOYEE'))
  );

DROP POLICY IF EXISTS "Safe deal disputes participant select" ON public.safe_deal_disputes;
CREATE POLICY "Safe deal disputes participant select" ON public.safe_deal_disputes FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.safe_deals d
      WHERE d.id = deal_id AND auth.uid()::text IN (d.creator_user_id, d.buyer_id, d.seller_id)
    )
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid()::text AND p.role IN ('ADMIN', 'SUPER_ADMIN', 'EMPLOYEE'))
  );

DROP POLICY IF EXISTS "Activity logs admin select" ON public.activity_logs;
CREATE POLICY "Activity logs admin select" ON public.activity_logs FOR SELECT
  USING (
    EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid()::text AND p.role IN ('ADMIN', 'SUPER_ADMIN'))
  );
