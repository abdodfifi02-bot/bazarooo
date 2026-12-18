-- BAZAROOO Platform Reorganization Migration (012)
-- 1. Removes obsolete Safe Deal / Escrow tables & columns
-- 2. Adds Multi-Section architecture (Market, Immobilier, Auto, hidden Business prep)
-- 3. Adds Dynamic Category Attributes, Country-Specific Plan Pricing, Trial flags, Multi-Role profiles, and Listings tables

-- Drop obsolete Safe Deal tables & columns cleanly
DROP TABLE IF EXISTS public.safe_deal_refunds CASCADE;
DROP TABLE IF EXISTS public.safe_deal_payments CASCADE;
DROP TABLE IF EXISTS public.safe_deal_disputes CASCADE;
DROP TABLE IF EXISTS public.safe_deal_evidence CASCADE;
DROP TABLE IF EXISTS public.safe_deal_messages CASCADE;
DROP TABLE IF EXISTS public.safe_deal_participants CASCADE;
DROP TABLE IF EXISTS public.safe_deals CASCADE;

ALTER TABLE IF EXISTS public.platform_settings
  DROP COLUMN IF EXISTS safe_deal_enabled,
  DROP COLUMN IF EXISTS safe_deal_fee_percent,
  DROP COLUMN IF EXISTS demo_mode_enabled,
  ADD COLUMN IF NOT EXISTS enabled_sections JSONB NOT NULL DEFAULT '{"market":true,"immobilier":true,"auto":true,"business":false}'::jsonb;

-- Multi-role support on profiles
ALTER TABLE IF EXISTS public.profiles
  ADD COLUMN IF NOT EXISTS roles TEXT[] DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS is_merchant BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT FALSE;

-- Categories section & dynamic attributes schema
ALTER TABLE IF EXISTS public.categories
  ADD COLUMN IF NOT EXISTS section TEXT NOT NULL DEFAULT 'market',
  ADD COLUMN IF NOT EXISTS attributes_schema JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Product dynamic attributes
ALTER TABLE IF EXISTS public.products
  ADD COLUMN IF NOT EXISTS attributes JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Optional product linking for Reels/Videos
ALTER TABLE IF EXISTS public.product_videos
  ALTER COLUMN product_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS seller_id text REFERENCES public.profiles(id) ON DELETE SET NULL;

-- Custom duration hours on Stories (12 / 24 / 48)
ALTER TABLE IF EXISTS public.stories
  ADD COLUMN IF NOT EXISTS duration_hours INTEGER NOT NULL DEFAULT 24;

-- Country-specific pricing & trials on Subscription Plans
ALTER TABLE IF EXISTS public.subscription_plans
  ADD COLUMN IF NOT EXISTS trial_days INTEGER NOT NULL DEFAULT 7,
  ADD COLUMN IF NOT EXISTS country_pricing JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE IF EXISTS public.subscriptions
  ADD COLUMN IF NOT EXISTS country_code TEXT,
  ADD COLUMN IF NOT EXISTS currency_code TEXT,
  ADD COLUMN IF NOT EXISTS is_trial BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE IF EXISTS public.payments
  ADD COLUMN IF NOT EXISTS is_trial BOOLEAN NOT NULL DEFAULT FALSE;

-- Real Estate Listings (BAZAROOO Immobilier)
CREATE TABLE IF NOT EXISTS public.real_estate_listings (
  id TEXT PRIMARY KEY,
  owner_id text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  category_id TEXT NOT NULL,
  listing_type TEXT NOT NULL DEFAULT 'sale' CHECK (listing_type IN ('sale', 'rent')),
  property_type TEXT NOT NULL DEFAULT 'apartment',
  title_ar TEXT NOT NULL,
  title_fr TEXT NOT NULL DEFAULT '',
  title_en TEXT NOT NULL DEFAULT '',
  description_ar TEXT NOT NULL DEFAULT '',
  description_fr TEXT NOT NULL DEFAULT '',
  description_en TEXT NOT NULL DEFAULT '',
  price NUMERIC(14, 2) NOT NULL CHECK (price > 0),
  currency_code TEXT NOT NULL DEFAULT 'MAD',
  country_code TEXT NOT NULL DEFAULT 'MA',
  city TEXT NOT NULL,
  neighborhood TEXT DEFAULT '',
  area_sqm INTEGER NOT NULL DEFAULT 80,
  rooms INTEGER NOT NULL DEFAULT 0,
  bathrooms INTEGER NOT NULL DEFAULT 1,
  furnished BOOLEAN NOT NULL DEFAULT FALSE,
  images JSONB NOT NULL DEFAULT '[]'::jsonb,
  contact_phone TEXT NOT NULL,
  whatsapp_phone TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending', 'hidden', 'sold', 'rented')),
  views_count INTEGER NOT NULL DEFAULT 0,
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Auto Listings (BAZAROOO Auto)
CREATE TABLE IF NOT EXISTS public.auto_listings (
  id TEXT PRIMARY KEY,
  owner_id text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  category_id TEXT NOT NULL,
  condition TEXT NOT NULL DEFAULT 'used' CHECK (condition IN ('new', 'used')),
  brand TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT '',
  year INTEGER NOT NULL,
  mileage_km INTEGER NOT NULL DEFAULT 0,
  fuel_type TEXT NOT NULL DEFAULT 'diesel',
  transmission TEXT NOT NULL DEFAULT 'manual',
  title_ar TEXT NOT NULL,
  title_fr TEXT NOT NULL DEFAULT '',
  title_en TEXT NOT NULL DEFAULT '',
  description_ar TEXT NOT NULL DEFAULT '',
  description_fr TEXT NOT NULL DEFAULT '',
  description_en TEXT NOT NULL DEFAULT '',
  price NUMERIC(14, 2) NOT NULL CHECK (price > 0),
  currency_code TEXT NOT NULL DEFAULT 'MAD',
  country_code TEXT NOT NULL DEFAULT 'MA',
  city TEXT NOT NULL,
  images JSONB NOT NULL DEFAULT '[]'::jsonb,
  contact_phone TEXT NOT NULL,
  whatsapp_phone TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending', 'hidden', 'sold')),
  views_count INTEGER NOT NULL DEFAULT 0,
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_real_estate_country_status ON public.real_estate_listings (country_code, status);
CREATE INDEX IF NOT EXISTS idx_auto_country_status ON public.auto_listings (country_code, status);

ALTER TABLE public.real_estate_listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_listings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read active real estate listings" ON public.real_estate_listings;
CREATE POLICY "Public read active real estate listings" ON public.real_estate_listings
  FOR SELECT USING (status = 'active' OR auth.uid()::text = owner_id);

DROP POLICY IF EXISTS "Owners manage own real estate listings" ON public.real_estate_listings;
CREATE POLICY "Owners manage own real estate listings" ON public.real_estate_listings
  FOR ALL USING (auth.uid()::text = owner_id) WITH CHECK (auth.uid()::text = owner_id);

DROP POLICY IF EXISTS "Public read active auto listings" ON public.auto_listings;
CREATE POLICY "Public read active auto listings" ON public.auto_listings
  FOR SELECT USING (status = 'active' OR auth.uid()::text = owner_id);

DROP POLICY IF EXISTS "Owners manage own auto listings" ON public.auto_listings;
CREATE POLICY "Owners manage own auto listings" ON public.auto_listings
  FOR ALL USING (auth.uid()::text = owner_id) WITH CHECK (auth.uid()::text = owner_id);
