-- BAZAROOO Master Platform Transformation Schema & Strict RBAC RLS

-- 1. Upgrade roles check constraint safely (preserves existing data)
ALTER TABLE IF EXISTS profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
UPDATE profiles SET role = 'SUPER_ADMIN' WHERE role = 'ADMIN';
UPDATE profiles SET role = 'AFFILIATE' WHERE role = 'CREATOR';
ALTER TABLE IF EXISTS profiles
  ADD CONSTRAINT profiles_role_check
  CHECK (role IN ('SUPER_ADMIN', 'EMPLOYEE', 'SELLER', 'AFFILIATE', 'CUSTOMER'));

-- 2. Extend Stores, Products, Orders
ALTER TABLE IF EXISTS stores
  ADD COLUMN IF NOT EXISTS is_official boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS delivery_settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS payment_settings jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE UNIQUE INDEX IF NOT EXISTS idx_stores_single_official
  ON stores (is_official)
  WHERE is_official = true;

ALTER TABLE IF EXISTS products
  ADD COLUMN IF NOT EXISTS available_countries text[] NOT NULL DEFAULT ARRAY[]::text[],
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE', 'DRAFT', 'OUT_OF_STOCK', 'HIDDEN'));

ALTER TABLE IF EXISTS orders
  ADD COLUMN IF NOT EXISTS coupon_code text,
  ADD COLUMN IF NOT EXISTS discount_amount numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_official_store_order boolean NOT NULL DEFAULT false;

-- 3. Employee Roles, Profiles, Invitations & Activity Logs
CREATE TABLE IF NOT EXISTS employee_roles (
  id text PRIMARY KEY,
  code text UNIQUE NOT NULL,
  name_ar text NOT NULL,
  name_fr text NOT NULL,
  name_en text NOT NULL,
  description_ar text NOT NULL DEFAULT '',
  description_en text NOT NULL DEFAULT '',
  permissions text[] NOT NULL DEFAULT ARRAY[]::text[],
  is_system boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS employees (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text UNIQUE REFERENCES profiles(id) ON DELETE SET NULL,
  full_name text NOT NULL,
  email text UNIQUE NOT NULL,
  phone text NOT NULL DEFAULT '',
  avatar_url text,
  department text NOT NULL DEFAULT '',
  job_title text NOT NULL DEFAULT '',
  preset_role text NOT NULL DEFAULT 'custom',
  permissions text[] NOT NULL DEFAULT ARRAY[]::text[],
  assigned_tasks text[] NOT NULL DEFAULT ARRAY[]::text[],
  status text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'active', 'suspended')),
  created_by text NOT NULL REFERENCES profiles(id),
  last_active_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS employee_invitations (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  employee_id text NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  email text NOT NULL,
  token_hash text UNIQUE NOT NULL,
  preset_role text NOT NULL DEFAULT 'custom',
  permissions text[] NOT NULL DEFAULT ARRAY[]::text[],
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_by text NOT NULL REFERENCES profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS employee_activity_logs (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  employee_id text NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  employee_email text NOT NULL,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Featured Products (references original product & seller store without duplication)
CREATE TABLE IF NOT EXISTS featured_products (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  product_id text NOT NULL UNIQUE REFERENCES products(id) ON DELETE CASCADE,
  store_id text NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  seller_id text NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  promo_image_url text,
  promo_title_ar text NOT NULL DEFAULT '',
  promo_title_fr text NOT NULL DEFAULT '',
  promo_title_en text NOT NULL DEFAULT '',
  promo_desc_ar text NOT NULL DEFAULT '',
  promo_desc_fr text NOT NULL DEFAULT '',
  promo_desc_en text NOT NULL DEFAULT '',
  priority integer NOT NULL DEFAULT 100,
  target_countries text[] NOT NULL DEFAULT ARRAY[]::text[],
  starts_at timestamptz,
  ends_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_featured_products_active_priority
  ON featured_products (is_active, priority ASC);

-- 5. Official Store Settings & Seller Discounts
CREATE TABLE IF NOT EXISTS official_store_settings (
  store_id text PRIMARY KEY REFERENCES stores(id) ON DELETE CASCADE,
  shipping_policy_ar text NOT NULL DEFAULT '',
  shipping_policy_en text NOT NULL DEFAULT '',
  return_policy_ar text NOT NULL DEFAULT '',
  return_policy_en text NOT NULL DEFAULT '',
  dispatch_sla_hours integer NOT NULL DEFAULT 24,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS seller_discounts (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  store_id text NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  seller_id text NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  code text NOT NULL,
  discount_type text NOT NULL CHECK (discount_type IN ('percentage', 'fixed')),
  discount_value numeric(12,2) NOT NULL CHECK (discount_value > 0),
  min_order_amount numeric(12,2) NOT NULL DEFAULT 0,
  max_uses integer,
  uses_count integer NOT NULL DEFAULT 0,
  expires_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, code)
);

-- 6. Private Affiliate Profiles & Click Tracking
CREATE TABLE IF NOT EXISTS affiliate_profiles (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL UNIQUE REFERENCES profiles(id) ON DELETE CASCADE,
  approval_status text NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('pending', 'approved', 'rejected', 'suspended')),
  payout_method text NOT NULL DEFAULT 'bank_transfer',
  payout_details text NOT NULL DEFAULT '',
  country_code text NOT NULL DEFAULT 'MA',
  phone text NOT NULL DEFAULT '',
  clicks_count integer NOT NULL DEFAULT 0,
  rejection_reason text,
  approved_by text REFERENCES profiles(id),
  approved_at timestamptz,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS affiliate_referral_clicks (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  affiliate_id text NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  referral_code text NOT NULL,
  ip_hash text NOT NULL DEFAULT '',
  user_agent text NOT NULL DEFAULT '',
  landing_path text NOT NULL DEFAULT '/',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 7. Security Helper Functions & Strict RLS Policies
CREATE OR REPLACE FUNCTION is_super_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles p
    WHERE p.id = auth.uid()::text AND p.role = 'SUPER_ADMIN' AND NOT p.is_suspended
  );
$$;

CREATE OR REPLACE FUNCTION has_employee_permission(perm text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT is_super_admin() OR EXISTS (
    SELECT 1 FROM profiles p
    JOIN employees e ON e.user_id = p.id
    WHERE p.id = auth.uid()::text
      AND p.role = 'EMPLOYEE'
      AND NOT p.is_suspended
      AND e.status = 'active'
      AND perm = ANY(e.permissions)
  );
$$;

CREATE OR REPLACE FUNCTION is_approved_affiliate() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles p
    JOIN affiliate_profiles ap ON ap.user_id = p.id
    WHERE p.id = auth.uid()::text
      AND p.role = 'AFFILIATE'
      AND NOT p.is_suspended
      AND ap.approval_status = 'approved'
  );
$$;

ALTER TABLE employee_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE employee_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE employee_activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE featured_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE official_store_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE seller_discounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE affiliate_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE affiliate_referral_clicks ENABLE ROW LEVEL SECURITY;

-- Employees & Roles: SUPER_ADMIN only; employees can read own profile row
CREATE POLICY employee_roles_super_admin_all ON employee_roles
  FOR ALL USING (is_super_admin());

CREATE POLICY employees_super_admin_all ON employees
  FOR ALL USING (is_super_admin());

CREATE POLICY employees_self_select ON employees
  FOR SELECT USING (user_id = auth.uid()::text);

CREATE POLICY employee_invitations_super_admin_all ON employee_invitations
  FOR ALL USING (is_super_admin());

CREATE POLICY employee_activity_super_admin_all ON employee_activity_logs
  FOR ALL USING (is_super_admin());

CREATE POLICY employee_activity_self_select ON employee_activity_logs
  FOR SELECT USING (user_id = auth.uid()::text);

-- Featured Products: Public reads active within schedule; Admin or manage_featured manages
CREATE POLICY featured_products_public_select ON featured_products
  FOR SELECT USING (
    is_active = true
    AND (starts_at IS NULL OR now() >= starts_at)
    AND (ends_at IS NULL OR now() <= ends_at)
  );

CREATE POLICY featured_products_manage ON featured_products
  FOR ALL USING (has_employee_permission('manage_featured'));

-- Official Store Settings
CREATE POLICY official_store_settings_public_select ON official_store_settings
  FOR SELECT USING (true);

CREATE POLICY official_store_settings_manage ON official_store_settings
  FOR ALL USING (has_employee_permission('manage_official_store'));

-- Seller Discounts: Seller owns own discounts; public checkout validates via RPC/API
CREATE POLICY seller_discounts_owner_all ON seller_discounts
  FOR ALL USING (seller_id = auth.uid()::text OR is_super_admin());

-- Affiliate Profiles & Clicks: strictly private (Affiliate self + SUPER_ADMIN / manage_affiliates)
CREATE POLICY affiliate_profiles_self_select ON affiliate_profiles
  FOR SELECT USING (user_id = auth.uid()::text OR has_employee_permission('view_affiliates') OR has_employee_permission('manage_affiliates'));

CREATE POLICY affiliate_profiles_manage ON affiliate_profiles
  FOR ALL USING (has_employee_permission('manage_affiliates'));

CREATE POLICY affiliate_clicks_private_select ON affiliate_referral_clicks
  FOR SELECT USING (affiliate_id = auth.uid()::text OR has_employee_permission('view_affiliates') OR has_employee_permission('manage_affiliates'));
