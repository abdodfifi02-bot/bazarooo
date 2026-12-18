-- =====================================================================
-- BAZAROOO Migration 017 — updated_at maintenance (reproduces live behaviour)
--
-- Live definition (read-only inspection, 6 Dec 2026):
--   CREATE OR REPLACE FUNCTION public.bazarooo_set_updated_at()
--   RETURNS trigger LANGUAGE plpgsql AS $$
--   begin new.updated_at = now(); return new; end $$;
-- It was attached as BEFORE UPDATE ... FOR EACH ROW to 30 public tables under
-- the trigger name trg_bazarooo_updated_at.
--
-- This version keeps identical behaviour and adds a fixed search_path, which
-- removes the mutable-search_path advisor warning. now() and NEW are not
-- affected by search_path, so semantics are unchanged.
-- Idempotent. Changes no data.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.bazarooo_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.bazarooo_set_updated_at() FROM PUBLIC;

-- Attach the trigger to the tables that carry it in live. Each table is
-- handled only if it exists and has an updated_at column in this schema.
DO $$
DECLARE
  t text;
  tables text[] := ARRAY[
    'affiliate_commission_rules', 'affiliate_commissions', 'affiliate_profiles',
    'affiliate_withdrawal_requests', 'auto_listings', 'bank_accounts',
    'bank_transfer_requests', 'countries', 'creators', 'credentials', 'currencies',
    'employee_roles', 'employee_tasks', 'employees', 'featured_products', 'orders',
    'product_reviews', 'product_videos', 'products', 'profiles',
    'real_estate_listings', 'reports', 'seller_affiliate_attributions',
    'seller_discounts', 'store_inquiries', 'store_reviews', 'stores', 'stories',
    'subscription_plans', 'subscriptions'
  ];
BEGIN
  FOREACH t IN ARRAY tables LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = t AND column_name = 'updated_at'
    ) THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_bazarooo_updated_at ON public.%I', t);
      EXECUTE format(
        'CREATE TRIGGER trg_bazarooo_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.bazarooo_set_updated_at()',
        t
      );
    END IF;
  END LOOP;
END $$;
