-- =====================================================================
-- BAZAROOO Migration 015 — Reconcile repo schema to the live text-ID schema
-- Canonical schema decision: live project uses text keys (approved).
--
-- Additive and idempotent only:
--   * Creates the 8 tables that exist in the live project but were absent
--     from migrations 001–014, with the primary and foreign keys the
--     application relies on (composite keys for join tables).
--   * Adds the 20 live-only columns with the live types. NOT NULL columns
--     are added with a temporary default and the default is then removed,
--     so the migration also works on populated databases.
-- Does NOT drop, delete, or update any existing table, column, or row.
-- Not applied to production. Requires explicit approval.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Missing tables (join / side tables used by the JSON store collections)
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.creator_follows (
  user_id    text NOT NULL,
  creator_id text NOT NULL,
  PRIMARY KEY (user_id, creator_id),
  CONSTRAINT creator_follows_user_fk    FOREIGN KEY (user_id)    REFERENCES public.profiles(id) ON DELETE CASCADE,
  CONSTRAINT creator_follows_creator_fk FOREIGN KEY (creator_id) REFERENCES public.creators(id) ON DELETE CASCADE
);

-- Server-only credential store. Retained for data relationships; it must
-- never be used for authentication (Supabase Auth replaces it) and never
-- exposed to clients (RLS enabled, no policies: see migration 016).
CREATE TABLE IF NOT EXISTS public.credentials (
  user_id       text NOT NULL PRIMARY KEY,
  password_hash text NOT NULL,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT credentials_user_fk FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE
);

-- PayPal webhook idempotency ledger. Server-only (see migration 016).
CREATE TABLE IF NOT EXISTS public.processed_paypal_events (
  event_id     text NOT NULL PRIMARY KEY,
  processed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.product_favorites (
  user_id    text NOT NULL,
  product_id text NOT NULL,
  PRIMARY KEY (user_id, product_id),
  CONSTRAINT product_favorites_user_fk    FOREIGN KEY (user_id)    REFERENCES public.profiles(id) ON DELETE CASCADE,
  CONSTRAINT product_favorites_product_fk FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.store_follows (
  user_id  text NOT NULL,
  store_id text NOT NULL,
  PRIMARY KEY (user_id, store_id),
  CONSTRAINT store_follows_user_fk  FOREIGN KEY (user_id)  REFERENCES public.profiles(id) ON DELETE CASCADE,
  CONSTRAINT store_follows_store_fk FOREIGN KEY (store_id) REFERENCES public.stores(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.video_comments (
  id          text NOT NULL PRIMARY KEY,
  video_id    text NOT NULL,
  user_id     text NOT NULL,
  author_name text NOT NULL,
  text        text NOT NULL,
  created_at  timestamptz NOT NULL,
  CONSTRAINT video_comments_video_fk FOREIGN KEY (video_id) REFERENCES public.product_videos(id) ON DELETE CASCADE,
  CONSTRAINT video_comments_user_fk  FOREIGN KEY (user_id)  REFERENCES public.profiles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.video_likes (
  user_id  text NOT NULL,
  video_id text NOT NULL,
  PRIMARY KEY (user_id, video_id),
  CONSTRAINT video_likes_user_fk  FOREIGN KEY (user_id)  REFERENCES public.profiles(id) ON DELETE CASCADE,
  CONSTRAINT video_likes_video_fk FOREIGN KEY (video_id) REFERENCES public.product_videos(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.video_saves (
  user_id  text NOT NULL,
  video_id text NOT NULL,
  PRIMARY KEY (user_id, video_id),
  CONSTRAINT video_saves_user_fk  FOREIGN KEY (user_id)  REFERENCES public.profiles(id) ON DELETE CASCADE,
  CONSTRAINT video_saves_video_fk FOREIGN KEY (video_id) REFERENCES public.product_videos(id) ON DELETE CASCADE
);

-- ---------------------------------------------------------------------
-- 2. Live-only columns (types and nullability match the live catalog)
-- ---------------------------------------------------------------------

ALTER TABLE public.admin_audit_logs
  ADD COLUMN IF NOT EXISTS admin_email text NOT NULL DEFAULT '';
ALTER TABLE public.admin_audit_logs ALTER COLUMN admin_email DROP DEFAULT;

ALTER TABLE public.affiliate_commission_rules
  ADD COLUMN IF NOT EXISTS campaign_code text;

ALTER TABLE public.affiliate_commissions
  ADD COLUMN IF NOT EXISTS source_type text,
  ADD COLUMN IF NOT EXISTS product_title text,
  ADD COLUMN IF NOT EXISTS campaign_code text,
  ADD COLUMN IF NOT EXISTS sale_amount numeric;

ALTER TABLE public.affiliate_links
  ADD COLUMN IF NOT EXISTS affiliate_id text,
  ADD COLUMN IF NOT EXISTS campaign_code text,
  ADD COLUMN IF NOT EXISTS orders_count numeric,
  ADD COLUMN IF NOT EXISTS sales_amount numeric,
  ADD COLUMN IF NOT EXISTS pending_earnings numeric,
  ADD COLUMN IF NOT EXISTS approved_earnings numeric,
  ADD COLUMN IF NOT EXISTS is_active boolean;

ALTER TABLE public.affiliate_referral_clicks
  ADD COLUMN IF NOT EXISTS affiliate_link_id text,
  ADD COLUMN IF NOT EXISTS product_id text,
  ADD COLUMN IF NOT EXISTS campaign_code text,
  ADD COLUMN IF NOT EXISTS source text;

ALTER TABLE public.auto_listings
  ADD COLUMN IF NOT EXISTS owner_name text,
  ADD COLUMN IF NOT EXISTS is_saved boolean;

ALTER TABLE public.real_estate_listings
  ADD COLUMN IF NOT EXISTS owner_name text,
  ADD COLUMN IF NOT EXISTS is_saved boolean;

ALTER TABLE public.bank_transfer_requests
  ADD COLUMN IF NOT EXISTS billing_interval text;

ALTER TABLE public.creators
  ADD COLUMN IF NOT EXISTS country_code text;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS items jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.stories
  ADD COLUMN IF NOT EXISTS stream_status text;

ALTER TABLE public.subscription_plans
  ADD COLUMN IF NOT EXISTS tagline_ar text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS tagline_fr text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS tagline_en text NOT NULL DEFAULT '';
ALTER TABLE public.subscription_plans
  ALTER COLUMN tagline_ar DROP DEFAULT,
  ALTER COLUMN tagline_fr DROP DEFAULT,
  ALTER COLUMN tagline_en DROP DEFAULT;
