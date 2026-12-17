-- BAZAROOO Migration 005: Creator Storefronts, Product Stock/SKU, Country Analytics & RLS

-- 1. Products: SKU and country attribution
ALTER TABLE IF EXISTS public.products
  ADD COLUMN IF NOT EXISTS sku TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS country_code TEXT DEFAULT 'MA';

CREATE INDEX IF NOT EXISTS idx_products_stock_active
  ON public.products (is_active, stock);

-- 2. Creators: Public Storefront attributes (cover, username slug, previous usernames, socials, featured products, ratings)
ALTER TABLE IF EXISTS public.creators
  ADD COLUMN IF NOT EXISTS username TEXT,
  ADD COLUMN IF NOT EXISTS previous_usernames TEXT[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS cover_url TEXT,
  ADD COLUMN IF NOT EXISTS social_links JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS featured_product_ids TEXT[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS rating_avg NUMERIC(3,2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS rating_count INTEGER DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS idx_creators_username_unique
  ON public.creators (LOWER(username))
  WHERE username IS NOT NULL;

-- 3. Creator Reviews table
CREATE TABLE IF NOT EXISTS public.creator_reviews (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  creator_id text NOT NULL REFERENCES public.creators(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  author_name TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT NOT NULL,
  is_demo BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.creator_reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "creator_reviews_public_read" ON public.creator_reviews;
CREATE POLICY "creator_reviews_public_read" ON public.creator_reviews
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "creator_reviews_auth_insert" ON public.creator_reviews;
CREATE POLICY "creator_reviews_auth_insert" ON public.creator_reviews
  FOR INSERT WITH CHECK (auth.uid()::text = user_id);

-- 4. Platform Settings: low_stock_threshold
ALTER TABLE IF EXISTS public.platform_settings
  ADD COLUMN IF NOT EXISTS low_stock_threshold INTEGER NOT NULL DEFAULT 5;

-- 5. Profiles: country indexing for analytics
CREATE INDEX IF NOT EXISTS idx_profiles_country_role
  ON public.profiles (country_code, role);

CREATE INDEX IF NOT EXISTS idx_orders_shipping_country
  ON public.orders (shipping_country, status);
