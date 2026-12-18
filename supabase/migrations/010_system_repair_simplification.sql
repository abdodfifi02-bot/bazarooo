-- =====================================================================
-- BAZAROOO Migration 010 — SYSTEM REPAIR, SIMPLIFICATION & BUSINESS LOGIC
-- Idempotent schema updates for:
--   1. Subscription-only Affiliate rules (`apply_to_renewals`, deactivate legacy product/campaign scopes)
--   2. Automatic subscription expiration & renewal history (`expired_at`, `renewal_history`)
--   3. 7-status Safe Intermediary workflow (`intermediary_status`, payment receipt verification)
--   4. Official store ordering & Best Sellers indexes
-- =====================================================================

-- 1. Subscription-only affiliate rules: apply_to_renewals toggle & disable legacy non-subscription rules
ALTER TABLE public.affiliate_commission_rules
  ADD COLUMN IF NOT EXISTS apply_to_renewals boolean NOT NULL DEFAULT true;

UPDATE public.affiliate_commission_rules
SET is_active = false
WHERE scope IS NOT NULL AND scope <> 'subscription';

-- 2. Subscriptions: automatic expiration timestamp and structured renewal history
ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS expired_at timestamptz,
  ADD COLUMN IF NOT EXISTS renewal_history jsonb NOT NULL DEFAULT '[]'::jsonb;

-- 3. Safe Deals: 7-status Intermediary workflow & manual payment verification fields
ALTER TABLE public.safe_deals
  ADD COLUMN IF NOT EXISTS intermediary_status text NOT NULL DEFAULT 'new_request'
    CHECK (intermediary_status IN (
      'new_request',
      'waiting_seller_confirmation',
      'waiting_payment',
      'payment_confirmed',
      'delivery_in_progress',
      'completed',
      'disputed_or_cancelled'
    )),
  ADD COLUMN IF NOT EXISTS payment_receipt_url text,
  ADD COLUMN IF NOT EXISTS payment_receipt_reference text,
  ADD COLUMN IF NOT EXISTS payment_submitted_at timestamptz,
  ADD COLUMN IF NOT EXISTS payment_verified_by text REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS payment_verified_at timestamptz;

UPDATE public.safe_deals
SET intermediary_status = CASE
  WHEN status IN ('disputed', 'cancelled', 'refunded') THEN 'disputed_or_cancelled'
  WHEN status = 'completed' THEN 'completed'
  WHEN status IN ('in_progress', 'inspection') THEN 'delivery_in_progress'
  WHEN status = 'funded' OR payment_status = 'held_in_escrow' THEN 'payment_confirmed'
  WHEN status IN ('pending_provider', 'pending_payment') THEN 'waiting_payment'
  WHEN status IN ('awaiting_signatures', 'awaiting_counterparty') OR seller_approved_terms = false THEN 'waiting_seller_confirmation'
  ELSE 'new_request'
END
WHERE intermediary_status = 'new_request' AND status <> 'draft';

-- 4. Indexes for subscription expiration sweep, best-sellers aggregation, and official store pinning
CREATE INDEX IF NOT EXISTS idx_subscriptions_status_expires
  ON public.subscriptions (status, expires_at);

CREATE INDEX IF NOT EXISTS idx_orders_confirmed_sales
  ON public.orders (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_stores_official_first
  ON public.stores (is_official DESC, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_safe_deals_intermediary_status
  ON public.safe_deals (intermediary_status, updated_at DESC);
