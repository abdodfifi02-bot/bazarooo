-- BAZAROOO Migration 008:
-- Standalone Affiliate System Replacement, Multi-Media Products, & Automated Inventory Controls

-- 1. Products: compare_at_price, inline showcase video_url, auto_republish_on_restock
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS compare_at_price numeric(12, 2),
  ADD COLUMN IF NOT EXISTS video_url text,
  ADD COLUMN IF NOT EXISTS auto_republish_on_restock boolean NOT NULL DEFAULT true;

-- 2. Stores: opt-in toggle for BAZAROOO AFFILIATE product promotion
ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS affiliate_enabled boolean NOT NULL DEFAULT true;

-- 3. Orders: single-deduction inventory guard & product affiliate link attribution
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS stock_deducted boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS affiliate_link_id text;

-- 4. Standalone BAZAROOO AFFILIATE: per-product referral links
CREATE TABLE IF NOT EXISTS public.affiliate_product_links (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  affiliate_id text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  product_id text NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  store_id text NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  code text NOT NULL UNIQUE,
  target_path text NOT NULL,
  clicks_count integer NOT NULL DEFAULT 0,
  orders_count integer NOT NULL DEFAULT 0,
  conversions_count integer NOT NULL DEFAULT 0,
  sales_amount numeric(12, 2) NOT NULL DEFAULT 0,
  approved_earnings numeric(12, 2) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 5. Affiliate Commission Rules: support subscription, product, and campaign scopes
ALTER TABLE public.affiliate_commission_rules
  ADD COLUMN IF NOT EXISTS scope text NOT NULL DEFAULT 'subscription',
  ADD COLUMN IF NOT EXISTS product_id text,
  ADD COLUMN IF NOT EXISTS store_id text,
  ADD COLUMN IF NOT EXISTS campaign_name text,
  ADD COLUMN IF NOT EXISTS starts_at timestamptz,
  ADD COLUMN IF NOT EXISTS ends_at timestamptz;

-- 6. Affiliate Commissions Ledger: track order/product/campaign attribution & rejections
ALTER TABLE public.affiliate_commissions
  ADD COLUMN IF NOT EXISTS scope text NOT NULL DEFAULT 'subscription',
  ADD COLUMN IF NOT EXISTS order_id text REFERENCES public.orders(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS product_id text REFERENCES public.products(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS store_id text REFERENCES public.stores(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS affiliate_link_id text REFERENCES public.affiliate_product_links(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS campaign_name text,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS rejected_at timestamptz;

-- 7. Strict Row-Level Security (Affiliates can only view their own records; admins manage all)
ALTER TABLE public.affiliate_product_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Affiliate links owner or admin select" ON public.affiliate_product_links;
CREATE POLICY "Affiliate links owner or admin select"
  ON public.affiliate_product_links
  FOR SELECT
  USING (
    auth.uid()::text = affiliate_id
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()::text AND p.role IN ('ADMIN', 'SUPER_ADMIN', 'EMPLOYEE')
    )
  );

DROP POLICY IF EXISTS "Affiliate links owner insert" ON public.affiliate_product_links;
CREATE POLICY "Affiliate links owner insert"
  ON public.affiliate_product_links
  FOR INSERT
  WITH CHECK (
    auth.uid()::text = affiliate_id
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()::text AND p.role IN ('AFFILIATE', 'CREATOR', 'SUPER_ADMIN', 'ADMIN')
    )
  );
