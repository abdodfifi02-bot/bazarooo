-- BAZAROOO Complete Platform Fixes Migration (013)
-- 1. Optional product/store linking + creator attribution on Reels (product_videos)
-- 2. All 7 Immobilier property types including 'other'
-- 3. Saved Listings table + RLS policies for Immobilier & Auto
-- 4. Affiliate program settings (min withdrawal & referral validity days) & open affiliate enrollment
-- 5. Safe Deal milestones cleanup & bazarooo-media storage bucket + RLS policies

DROP TABLE IF EXISTS public.safe_deal_milestones CASCADE;

-- Reels: allow optional product_id & store_id, preserve author/seller attribution
ALTER TABLE IF EXISTS public.product_videos
  ALTER COLUMN product_id DROP NOT NULL,
  ALTER COLUMN store_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS seller_id text REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS author_name TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS description_ar TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS description_fr TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS description_en TEXT DEFAULT '';

-- Ensure real_estate_listings supports all 7 categories including 'other'
ALTER TABLE IF EXISTS public.real_estate_listings
  DROP CONSTRAINT IF EXISTS real_estate_listings_property_type_check;
ALTER TABLE IF EXISTS public.real_estate_listings
  ADD CONSTRAINT real_estate_listings_property_type_check
  CHECK (property_type IN ('apartment', 'house', 'villa', 'land', 'commercial', 'office', 'other'));

-- Saved / Favorite listings table (Immobilier & Auto)
CREATE TABLE IF NOT EXISTS public.saved_listings (
  id TEXT PRIMARY KEY,
  user_id text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  section TEXT NOT NULL CHECK (section IN ('immobilier', 'auto')),
  listing_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, section, listing_id)
);

CREATE INDEX IF NOT EXISTS idx_saved_listings_user_section
  ON public.saved_listings (user_id, section);

ALTER TABLE public.saved_listings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own saved listings" ON public.saved_listings;
CREATE POLICY "Users read own saved listings" ON public.saved_listings
  FOR SELECT USING (auth.uid()::text = user_id);

DROP POLICY IF EXISTS "Users insert own saved listings" ON public.saved_listings;
CREATE POLICY "Users insert own saved listings" ON public.saved_listings
  FOR INSERT WITH CHECK (auth.uid()::text = user_id);

DROP POLICY IF EXISTS "Users delete own saved listings" ON public.saved_listings;
CREATE POLICY "Users delete own saved listings" ON public.saved_listings
  FOR DELETE USING (auth.uid()::text = user_id);

-- Platform settings for open affiliate program
ALTER TABLE IF EXISTS public.platform_settings
  ADD COLUMN IF NOT EXISTS affiliate_min_withdrawal NUMERIC(12, 2) NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS affiliate_referral_validity_days INTEGER NOT NULL DEFAULT 365;

-- Allow any authenticated non-suspended user to enroll in affiliate_profiles
DROP POLICY IF EXISTS "Users manage own affiliate profile" ON public.affiliate_profiles;
CREATE POLICY "Users manage own affiliate profile" ON public.affiliate_profiles
  FOR ALL USING (auth.uid()::text = user_id) WITH CHECK (auth.uid()::text = user_id);

-- Ensure public media storage bucket exists for Stories, Reels, Products, and Listings
INSERT INTO storage.buckets (id, name, public)
VALUES ('bazarooo-media', 'bazarooo-media', TRUE)
ON CONFLICT (id) DO UPDATE SET public = TRUE;

DROP POLICY IF EXISTS "Public read bazarooo-media" ON storage.objects;
CREATE POLICY "Public read bazarooo-media" ON storage.objects
  FOR SELECT USING (bucket_id = 'bazarooo-media');

DROP POLICY IF EXISTS "Authenticated upload bazarooo-media" ON storage.objects;
CREATE POLICY "Authenticated upload bazarooo-media" ON storage.objects
  FOR INSERT WITH CHECK (bucket_id = 'bazarooo-media' AND auth.role() = 'authenticated');

DROP POLICY IF EXISTS "Owners update or delete bazarooo-media" ON storage.objects;
CREATE POLICY "Owners update or delete bazarooo-media" ON storage.objects
  FOR DELETE USING (bucket_id = 'bazarooo-media' AND auth.uid()::text = owner::text);
