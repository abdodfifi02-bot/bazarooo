-- BAZAROOO Recurring Affiliate Commission System & Strict Financial RLS

ALTER TABLE IF EXISTS profiles
  ADD COLUMN IF NOT EXISTS referral_code text,
  ADD COLUMN IF NOT EXISTS referred_by_affiliate_id text REFERENCES profiles(id);

ALTER TABLE IF EXISTS creators
  ADD COLUMN IF NOT EXISTS referral_code text;

ALTER TABLE IF EXISTS subscription_plans
  ADD COLUMN IF NOT EXISTS annual_price_mad numeric(12,2);

ALTER TABLE IF EXISTS subscriptions
  ADD COLUMN IF NOT EXISTS billing_interval text NOT NULL DEFAULT 'monthly' CHECK (billing_interval IN ('monthly', 'annual'));

ALTER TABLE IF EXISTS payments
  ADD COLUMN IF NOT EXISTS billing_interval text NOT NULL DEFAULT 'monthly' CHECK (billing_interval IN ('monthly', 'annual')),
  ADD COLUMN IF NOT EXISTS is_renewal boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS renewal_number integer NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS affiliate_commission_rules (
  id text PRIMARY KEY,
  plan_id text NOT NULL REFERENCES subscription_plans(id) ON DELETE CASCADE,
  billing_interval text NOT NULL DEFAULT 'monthly' CHECK (billing_interval IN ('monthly', 'annual', 'all')),
  commission_type text NOT NULL CHECK (commission_type IN ('fixed', 'percentage')),
  commission_value numeric(12,2) NOT NULL CHECK (commission_value >= 0),
  currency_code text NOT NULL DEFAULT 'MAD',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (plan_id, billing_interval)
);

CREATE TABLE IF NOT EXISTS seller_affiliate_attributions (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  seller_id text NOT NULL UNIQUE REFERENCES profiles(id) ON DELETE CASCADE,
  affiliate_id text NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  creator_id text REFERENCES creators(id) ON DELETE SET NULL,
  referral_code text NOT NULL,
  is_demo boolean NOT NULL DEFAULT false,
  attributed_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (seller_id <> affiliate_id)
);

CREATE TABLE IF NOT EXISTS affiliate_commissions (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  affiliate_id text NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  creator_id text REFERENCES creators(id) ON DELETE SET NULL,
  seller_id text NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  subscription_id text NOT NULL REFERENCES subscriptions(id) ON DELETE RESTRICT,
  payment_id text NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  payment_transaction_id text NOT NULL,
  plan_id text NOT NULL REFERENCES subscription_plans(id) ON DELETE RESTRICT,
  plan_code text NOT NULL,
  plan_name text NOT NULL,
  billing_interval text NOT NULL CHECK (billing_interval IN ('monthly', 'annual')),
  payment_amount numeric(12,2) NOT NULL,
  payment_currency text NOT NULL DEFAULT 'MAD',
  commission_type_snapshot text NOT NULL CHECK (commission_type_snapshot IN ('fixed', 'percentage')),
  commission_rate_snapshot numeric(12,2) NOT NULL,
  commission_amount numeric(12,2) NOT NULL,
  commission_currency text NOT NULL DEFAULT 'MAD',
  payment_date timestamptz NOT NULL DEFAULT now(),
  renewal_number integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'reversed', 'paid')),
  rejection_reason text,
  reversal_of_commission_id text REFERENCES affiliate_commissions(id),
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Idempotency: prevent duplicate commission generation for the same payment or transaction
CREATE UNIQUE INDEX IF NOT EXISTS idx_affiliate_commissions_unique_payment
  ON affiliate_commissions (payment_id)
  WHERE reversal_of_commission_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_affiliate_commissions_unique_tx
  ON affiliate_commissions (payment_transaction_id)
  WHERE reversal_of_commission_id IS NULL;

-- Idempotency: prevent duplicate reversal records for the same original commission
CREATE UNIQUE INDEX IF NOT EXISTS idx_affiliate_commissions_unique_reversal
  ON affiliate_commissions (reversal_of_commission_id)
  WHERE reversal_of_commission_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_affiliate_commissions_affiliate_date
  ON affiliate_commissions (affiliate_id, payment_date DESC);

CREATE TABLE IF NOT EXISTS affiliate_withdrawal_requests (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  affiliate_id text NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  creator_id text REFERENCES creators(id) ON DELETE SET NULL,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  currency_code text NOT NULL DEFAULT 'MAD',
  payout_method text NOT NULL,
  payout_details text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'paid', 'rejected')),
  admin_note text,
  rejection_reason text,
  reviewed_by text REFERENCES profiles(id),
  reviewed_at timestamptz,
  paid_at timestamptz,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Enable strict Row Level Security
ALTER TABLE affiliate_commission_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE seller_affiliate_attributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE affiliate_commissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE affiliate_withdrawal_requests ENABLE ROW LEVEL SECURITY;

-- Rules: Admins manage all; Creators/Affiliates can read active rules
CREATE POLICY affiliate_rules_admin_all ON affiliate_commission_rules
  FOR ALL USING (
    EXISTS (SELECT 1 FROM profiles p WHERE p.id = auth.uid()::text AND p.role = 'ADMIN' AND NOT p.is_suspended)
  );

CREATE POLICY affiliate_rules_creator_select ON affiliate_commission_rules
  FOR SELECT USING (
    is_active = true AND EXISTS (
      SELECT 1 FROM profiles p WHERE p.id = auth.uid()::text AND p.role IN ('CREATOR', 'ADMIN') AND NOT p.is_suspended
    )
  );

-- Attributions: Affiliates see only their own referred sellers; Sellers & Customers have NO access
CREATE POLICY seller_attributions_affiliate_select ON seller_affiliate_attributions
  FOR SELECT USING (
    affiliate_id = auth.uid()::text AND EXISTS (
      SELECT 1 FROM profiles p WHERE p.id = auth.uid()::text AND p.role IN ('CREATOR', 'ADMIN') AND NOT p.is_suspended
    )
  );

CREATE POLICY seller_attributions_admin_all ON seller_affiliate_attributions
  FOR ALL USING (
    EXISTS (SELECT 1 FROM profiles p WHERE p.id = auth.uid()::text AND p.role = 'ADMIN' AND NOT p.is_suspended)
  );

-- Commissions Ledger: Affiliates can ONLY read their own commissions; NO client writes
CREATE POLICY affiliate_commissions_own_select ON affiliate_commissions
  FOR SELECT USING (
    affiliate_id = auth.uid()::text AND EXISTS (
      SELECT 1 FROM profiles p WHERE p.id = auth.uid()::text AND p.role IN ('CREATOR', 'ADMIN') AND NOT p.is_suspended
    )
  );

CREATE POLICY affiliate_commissions_admin_all ON affiliate_commissions
  FOR ALL USING (
    EXISTS (SELECT 1 FROM profiles p WHERE p.id = auth.uid()::text AND p.role = 'ADMIN' AND NOT p.is_suspended)
  );

-- Withdrawals: Affiliates read & create their own pending requests; Admins manage payouts
CREATE POLICY affiliate_withdrawals_own_select ON affiliate_withdrawal_requests
  FOR SELECT USING (
    affiliate_id = auth.uid()::text AND EXISTS (
      SELECT 1 FROM profiles p WHERE p.id = auth.uid()::text AND p.role IN ('CREATOR', 'ADMIN') AND NOT p.is_suspended
    )
  );

CREATE POLICY affiliate_withdrawals_own_insert ON affiliate_withdrawal_requests
  FOR INSERT WITH CHECK (
    affiliate_id = auth.uid()::text
    AND status = 'pending'
    AND EXISTS (
      SELECT 1 FROM profiles p WHERE p.id = auth.uid()::text AND p.role IN ('CREATOR', 'ADMIN') AND NOT p.is_suspended
    )
  );

CREATE POLICY affiliate_withdrawals_admin_all ON affiliate_withdrawal_requests
  FOR ALL USING (
    EXISTS (SELECT 1 FROM profiles p WHERE p.id = auth.uid()::text AND p.role = 'ADMIN' AND NOT p.is_suspended)
  );
