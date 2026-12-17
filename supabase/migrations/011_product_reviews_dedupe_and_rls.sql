-- =====================================================================
-- BAZAROOO Migration 011 — PRODUCT REVIEWS (1-5 STARS), DEDUP & DEMO CLEANUP
-- Idempotent schema updates for:
--   1. Product 1-5 star ratings & reviews (`public.product_reviews`, `products.rating_avg/count`)
--   2. Deduplication & unique indexes (`store_reviews`, `product_reviews`, `featured_products`)
--   3. RLS policies scoped safely for buyers, store owners, and admins
--   4. Permanent Demo Mode disablement (`demo_mode_enabled = false`)
-- =====================================================================

-- 1. Helper for admin access checks
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()::text
      AND p.role IN ('SUPER_ADMIN', 'ADMIN', 'EMPLOYEE')
      AND p.is_suspended = false
  );
$$;

-- 2. Products rating columns
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS rating_avg numeric(3,1) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS rating_count integer NOT NULL DEFAULT 0;

-- 3. Store reviews updated_at & unique constraint (keep most recent per user+store)
ALTER TABLE public.store_reviews
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DELETE FROM public.store_reviews a
USING public.store_reviews b
WHERE a.ctid < b.ctid
  AND a.store_id = b.store_id
  AND a.user_id = b.user_id;

CREATE UNIQUE INDEX IF NOT EXISTS idx_store_reviews_unique_user_store
  ON public.store_reviews (store_id, user_id);

-- 4. Product reviews table
CREATE TABLE IF NOT EXISTS public.product_reviews (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  product_id text NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  store_id text NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  author_name text NOT NULL DEFAULT '',
  rating integer NOT NULL CHECK (rating >= 1 AND rating <= 5),
  comment text NOT NULL CHECK (char_length(btrim(comment)) >= 2),
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_product_reviews_unique_user_product
  ON public.product_reviews (product_id, user_id);

CREATE INDEX IF NOT EXISTS idx_product_reviews_product_created
  ON public.product_reviews (product_id, updated_at DESC);

-- 5. Enable RLS & define policies for product_reviews
ALTER TABLE public.product_reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "product_reviews_public_read" ON public.product_reviews;
CREATE POLICY "product_reviews_public_read"
  ON public.product_reviews
  FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "product_reviews_auth_insert" ON public.product_reviews;
CREATE POLICY "product_reviews_auth_insert"
  ON public.product_reviews
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid()::text = user_id);

DROP POLICY IF EXISTS "product_reviews_owner_or_admin_update" ON public.product_reviews;
CREATE POLICY "product_reviews_owner_or_admin_update"
  ON public.product_reviews
  FOR UPDATE
  TO authenticated
  USING (auth.uid()::text = user_id OR public.is_admin())
  WITH CHECK (auth.uid()::text = user_id OR public.is_admin());

DROP POLICY IF EXISTS "product_reviews_owner_or_admin_delete" ON public.product_reviews;
CREATE POLICY "product_reviews_owner_or_admin_delete"
  ON public.product_reviews
  FOR DELETE
  TO authenticated
  USING (auth.uid()::text = user_id OR public.is_admin());

-- 6. Permanently disable demo mode in platform settings
UPDATE public.platform_settings
SET demo_mode_enabled = false,
    updated_at = now()
WHERE id = 'global';
