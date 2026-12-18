-- =====================================================================
-- BAZAROOO Migration 016 — Supabase Auth, server-side roles, RLS
-- Canonical schema: text keys. Auth user id = profiles.id (as text).
--
-- Security model:
--   * Roles come from the database (profiles.role/roles), which only the
--     service role or a super admin can change. Users cannot change their
--     own privileged profile fields (guard trigger below).
--   * Role at signup comes from user_metadata ONLY for public roles
--     (CUSTOMER, SELLER, CREATOR). Privileged roles (SUPER_ADMIN, ADMIN,
--     EMPLOYEE) come from app_metadata, which only the service role writes.
--   * Tables with no client policy are server-only (service role bypasses
--     RLS). Every table has RLS enabled, so the default is deny.
--
-- Idempotent. Deletes no rows. Not applied to production.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0a. Account links. Maps a Supabase Auth user to exactly one profile.
--     New accounts: profile id = auth uid (self-created link).
--     Legacy accounts: profile keeps its existing id; a SUPER_ADMIN-approved
--     link (migration 018) attaches the verified owner's auth user to it.
--     Every policy resolves the caller through current_profile_id(), so
--     store ownership and relationships follow the profile, not the auth id.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.account_links (
  auth_user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  profile_id   text NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  link_method  text NOT NULL CHECK (link_method IN ('self_created', 'admin_reconciled')),
  linked_at    timestamptz NOT NULL DEFAULT now(),
  linked_by    text
);

ALTER TABLE public.account_links ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.current_profile_id()
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT l.profile_id FROM public.account_links l WHERE l.auth_user_id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.current_profile_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_profile_id() TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 0. Role vocabulary: must match src/shared/types.ts UserRole.
-- The 001 check list predates MERCHANT/ADMIN/CREATOR and would reject
-- signups the application already allows.
-- ---------------------------------------------------------------------
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check CHECK (
  role = ANY (ARRAY['SUPER_ADMIN','ADMIN','EMPLOYEE','SELLER','MERCHANT','AFFILIATE','CREATOR','CUSTOMER']::text[])
);

-- ---------------------------------------------------------------------
-- 1. Helper functions. SECURITY DEFINER + fixed search_path so they can
--    read profiles/employees inside RLS without recursion, and cannot be
--    hijacked by a caller-controlled search_path.
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = public.current_profile_id()
      AND (p.role = 'SUPER_ADMIN' OR 'SUPER_ADMIN' = ANY (COALESCE(p.roles, '{}'::text[])))
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.is_super_admin() OR EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = public.current_profile_id()
      AND (p.role = 'ADMIN' OR 'ADMIN' = ANY (COALESCE(p.roles, '{}'::text[])))
  );
$$;

-- Permission check for the caller's active employee record.
-- Admins hold every permission.
CREATE OR REPLACE FUNCTION public.has_employee_permission(perm text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.is_admin() OR EXISTS (
    SELECT 1 FROM public.employees e
    WHERE e.user_id = public.current_profile_id()
      AND e.status = 'active'
      AND perm = ANY (COALESCE(e.permissions, '{}'::text[]))
  );
$$;

-- Permission check scoped to one store (a store employee cannot act on other stores).
CREATE OR REPLACE FUNCTION public.has_store_permission(p_store_id text, perm text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.is_admin()
    OR EXISTS (SELECT 1 FROM public.stores s WHERE s.id = p_store_id AND s.owner_id = public.current_profile_id())
    OR EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.user_id = public.current_profile_id()
        AND e.store_id = p_store_id
        AND e.status = 'active'
        AND perm = ANY (COALESCE(e.permissions, '{}'::text[]))
    );
$$;

CREATE OR REPLACE FUNCTION public.is_store_owner(p_store_id text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.stores s WHERE s.id = p_store_id AND s.owner_id = public.current_profile_id());
$$;

-- Grant execution to the Supabase API roles. Anonymous callers may evaluate
-- these (they return false), which keeps policies that reference them valid.
REVOKE ALL ON FUNCTION public.is_super_admin(), public.is_admin(),
  public.has_employee_permission(text), public.has_store_permission(text, text),
  public.is_store_owner(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_super_admin(), public.is_admin(),
  public.has_employee_permission(text), public.has_store_permission(text, text),
  public.is_store_owner(text) TO anon, authenticated, service_role;

-- Fix the mutable search_path advisor warning on the existing helper.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname = 'public' AND p.proname = 'bazarooo_set_updated_at') THEN
    EXECUTE 'ALTER FUNCTION public.bazarooo_set_updated_at() SET search_path = public, pg_temp';
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 2. Auth sync: create/refresh the profile for each Supabase Auth user.
--    The profile id is the auth user id as text. No foreign key is
--    possible (text cannot reference uuid), so the link is maintained here
--    and a delete trigger removes the profile when the auth user is deleted.
--    Never links to an existing profile by email unless the email is
--    confirmed, to prevent account takeover through an unverified signup.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_auth_user_sync()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email    text;
  v_name     text;
  v_avatar   text;
  v_provider text;
  v_public   text;
  v_role     text;
  v_priv     text;
BEGIN
  v_email := lower(trim(COALESCE(NEW.email, '')));
  IF v_email = '' THEN
    RETURN NEW;
  END IF;

  v_name := COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(v_email, '@', 1));
  v_avatar := NEW.raw_user_meta_data->>'avatar_url';
  v_provider := CASE WHEN COALESCE(NEW.raw_app_meta_data->>'provider', '') = 'google' THEN 'google' ELSE 'email' END;

  -- Self-declared role: public roles only.
  v_public := upper(COALESCE(NEW.raw_user_meta_data->>'role', 'CUSTOMER'));
  v_role := CASE WHEN v_public IN ('CUSTOMER', 'SELLER', 'CREATOR') THEN v_public ELSE 'CUSTOMER' END;

  -- Privileged role: server-controlled app_metadata only.
  v_priv := upper(COALESCE(NEW.raw_app_meta_data->>'role', ''));
  IF v_priv IN ('SUPER_ADMIN', 'ADMIN', 'EMPLOYEE') THEN
    v_role := v_priv;
  END IF;

  -- Email already used by a different profile: do not link or overwrite.
  -- Account reconciliation for legacy users is an explicit admin step.
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = NEW.id::text)
     AND EXISTS (SELECT 1 FROM public.profiles WHERE lower(email) = v_email) THEN
    RETURN NEW;
  END IF;

  -- Open the guard bypass ONLY for this write, then close it immediately so it
  -- cannot leak to later statements in the same transaction.
  PERFORM set_config('bazarooo.privilege_bypass', 'on', true);
  INSERT INTO public.profiles (
    id, email, full_name, role, roles, avatar_url, auth_provider, google_sub, email_verified, created_at, updated_at
  ) VALUES (
    NEW.id::text, v_email, v_name, v_role, ARRAY[v_role], v_avatar, v_provider,
    CASE WHEN v_provider = 'google' THEN NEW.id::text END,
    (NEW.email_confirmed_at IS NOT NULL), now(), now()
  )
  ON CONFLICT (id) DO UPDATE SET
    role = CASE WHEN v_priv IN ('SUPER_ADMIN', 'ADMIN', 'EMPLOYEE') THEN v_priv ELSE public.profiles.role END,
    roles = CASE WHEN v_priv IN ('SUPER_ADMIN', 'ADMIN', 'EMPLOYEE') THEN ARRAY[v_priv] ELSE public.profiles.roles END,
    email_verified = (NEW.email_confirmed_at IS NOT NULL),
    updated_at = now();
  PERFORM set_config('bazarooo.privilege_bypass', '', true);

  -- Self-created link: this auth user owns the profile whose id equals its uid.
  INSERT INTO public.account_links (auth_user_id, profile_id, link_method)
  VALUES (NEW.id, NEW.id::text, 'self_created')
  ON CONFLICT (auth_user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created_or_linked ON auth.users;
CREATE TRIGGER on_auth_user_created_or_linked
  AFTER INSERT OR UPDATE OF email_confirmed_at, raw_app_meta_data, raw_user_meta_data ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_auth_user_sync();

CREATE OR REPLACE FUNCTION public.handle_auth_user_deleted()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  DELETE FROM public.profiles WHERE id = OLD.id::text;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_deleted ON auth.users;
CREATE TRIGGER on_auth_user_deleted
  AFTER DELETE ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_auth_user_deleted();

-- ---------------------------------------------------------------------
-- 3. Guard triggers: a user may edit their own row, but never the fields
--    that grant privilege or affect business trust. The service role and
--    super admins are exempt.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_profile_privileged_fields()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF COALESCE(current_setting('bazarooo.privilege_bypass', true), '') = 'on' THEN
    RETURN NEW;
  END IF;
  IF auth.role() = 'service_role' OR public.is_super_admin() THEN
    RETURN NEW;
  END IF;
  IF NEW.role IS DISTINCT FROM OLD.role
     OR NEW.roles IS DISTINCT FROM OLD.roles
     OR NEW.is_admin IS DISTINCT FROM OLD.is_admin
     OR NEW.is_merchant IS DISTINCT FROM OLD.is_merchant
     OR NEW.is_suspended IS DISTINCT FROM OLD.is_suspended
     OR NEW.email_verified IS DISTINCT FROM OLD.email_verified
     OR NEW.id IS DISTINCT FROM OLD.id
     OR NEW.email IS DISTINCT FROM OLD.email THEN
    RAISE EXCEPTION 'privileged profile fields cannot be changed by the account owner'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_profile_privileged_fields ON public.profiles;
CREATE TRIGGER guard_profile_privileged_fields
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_privileged_fields();

CREATE OR REPLACE FUNCTION public.guard_store_trust_fields()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.role() = 'service_role' OR public.is_admin() THEN
    RETURN NEW;
  END IF;
  IF NEW.is_official IS DISTINCT FROM OLD.is_official
     OR NEW.is_verified IS DISTINCT FROM OLD.is_verified
     OR NEW.is_demo IS DISTINCT FROM OLD.is_demo
     OR NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
    RAISE EXCEPTION 'store trust fields and ownership can only be changed by an administrator'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_store_trust_fields ON public.stores;
CREATE TRIGGER guard_store_trust_fields
  BEFORE UPDATE ON public.stores
  FOR EACH ROW EXECUTE FUNCTION public.guard_store_trust_fields();

-- ---------------------------------------------------------------------
-- 4. Enable RLS on every public table (default deny).
-- ---------------------------------------------------------------------
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', r.tablename);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------
-- 5a. Clean slate. Migrations 001–014 created policies with mixed names and
--     intent. Permissive policies combine with OR, so inherited policies could
--     widen access. This migration is the single authority for public policies.
-- ---------------------------------------------------------------------
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT schemaname, tablename, policyname FROM pg_policies WHERE schemaname = 'public' LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', r.policyname, r.schemaname, r.tablename);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------
-- 5. Policies. Each table: drop then create (idempotent).
-- ---------------------------------------------------------------------

-- Account links: the owner may read their own link; admins read all.
-- Writes happen only through SECURITY DEFINER functions (migration 018) or the service role.
DROP POLICY IF EXISTS account_links_owner_read ON public.account_links;
CREATE POLICY account_links_owner_read ON public.account_links FOR SELECT TO authenticated
  USING (auth_user_id = auth.uid() OR public.is_admin());

-- Profiles: own row, admins read everything. Users may update their own row,
-- guarded above. No client insert or delete (created by the auth trigger).
DROP POLICY IF EXISTS profiles_select ON public.profiles;
CREATE POLICY profiles_select ON public.profiles FOR SELECT TO authenticated
  USING (id = public.current_profile_id() OR public.is_admin());
DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own ON public.profiles FOR UPDATE TO authenticated
  USING (id = public.current_profile_id() OR public.is_admin())
  WITH CHECK (id = public.current_profile_id() OR public.is_admin());

-- Public catalog reference data: read for everyone, write for admins.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['countries','regions','cities','currencies','categories','platform_settings','official_store_settings','employee_roles'] LOOP
    IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = t) THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_public_read', t);
      EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO anon, authenticated USING (true)', t || '_public_read', t);
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_admin_write', t);
      EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin())', t || '_admin_write', t);
    END IF;
  END LOOP;
END $$;

-- employee_roles are internal: only admins read them (overrides the public read above).
DROP POLICY IF EXISTS employee_roles_public_read ON public.employee_roles;

-- Subscription plans and bank accounts: public read of active rows only.
DROP POLICY IF EXISTS subscription_plans_public_read ON public.subscription_plans;
CREATE POLICY subscription_plans_public_read ON public.subscription_plans FOR SELECT TO anon, authenticated
  USING (is_active = true OR public.is_admin());
DROP POLICY IF EXISTS subscription_plans_admin_write ON public.subscription_plans;
CREATE POLICY subscription_plans_admin_write ON public.subscription_plans FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS bank_accounts_public_read ON public.bank_accounts;
CREATE POLICY bank_accounts_public_read ON public.bank_accounts FOR SELECT TO anon, authenticated
  USING (is_active = true OR public.is_admin());
DROP POLICY IF EXISTS bank_accounts_admin_write ON public.bank_accounts;
CREATE POLICY bank_accounts_admin_write ON public.bank_accounts FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Stores: public sees active stores; owner and store team see their store;
-- owners edit their store (trust fields guarded above).
DROP POLICY IF EXISTS stores_public_read ON public.stores;
CREATE POLICY stores_public_read ON public.stores FOR SELECT TO anon, authenticated
  USING (is_active = true OR public.has_store_permission(id, 'view_stores'));
DROP POLICY IF EXISTS stores_owner_insert ON public.stores;
CREATE POLICY stores_owner_insert ON public.stores FOR INSERT TO authenticated
  WITH CHECK (owner_id = public.current_profile_id());
DROP POLICY IF EXISTS stores_owner_update ON public.stores;
CREATE POLICY stores_owner_update ON public.stores FOR UPDATE TO authenticated
  USING ((public.is_store_owner(id) OR public.has_store_permission(id, 'manage_store_info')))
  WITH CHECK (public.is_store_owner(id) OR public.has_store_permission(id, 'manage_store_info'));
DROP POLICY IF EXISTS stores_admin_delete ON public.stores;
CREATE POLICY stores_admin_delete ON public.stores FOR DELETE TO authenticated
  USING (public.is_admin());

-- Products: public sees active products in active stores; store team manages.
DROP POLICY IF EXISTS products_public_read ON public.products;
CREATE POLICY products_public_read ON public.products FOR SELECT TO anon, authenticated
  USING (
    (is_active = true AND is_archived = false AND EXISTS (SELECT 1 FROM public.stores s WHERE s.id = store_id AND s.is_active = true))
    OR public.has_store_permission(store_id, 'view_products')
  );
DROP POLICY IF EXISTS products_store_write ON public.products;
CREATE POLICY products_store_write ON public.products FOR ALL TO authenticated
  USING (public.has_store_permission(store_id, 'manage_products'))
  WITH CHECK (public.has_store_permission(store_id, 'manage_products'));

-- Product videos: public sees approved active videos; creator/seller and store team manage.
DROP POLICY IF EXISTS product_videos_public_read ON public.product_videos;
CREATE POLICY product_videos_public_read ON public.product_videos FOR SELECT TO anon, authenticated
  USING ((is_active = true AND approval_status = 'published') OR seller_id = public.current_profile_id() OR public.has_store_permission(store_id, 'manage_products'));
DROP POLICY IF EXISTS product_videos_owner_write ON public.product_videos;
CREATE POLICY product_videos_owner_write ON public.product_videos FOR ALL TO authenticated
  USING (seller_id = public.current_profile_id() OR public.has_store_permission(store_id, 'manage_products'))
  WITH CHECK (seller_id = public.current_profile_id() OR public.has_store_permission(store_id, 'manage_products'));

-- Stories: public sees approved, active, unexpired stories.
DROP POLICY IF EXISTS stories_public_read ON public.stories;
CREATE POLICY stories_public_read ON public.stories FOR SELECT TO anon, authenticated
  USING ((is_active = true AND approval_status = 'published' AND expires_at > now()) OR seller_id = public.current_profile_id() OR public.has_store_permission(store_id, 'manage_products'));
DROP POLICY IF EXISTS stories_owner_write ON public.stories;
CREATE POLICY stories_owner_write ON public.stories FOR ALL TO authenticated
  USING (seller_id = public.current_profile_id() OR public.has_store_permission(store_id, 'manage_products'))
  WITH CHECK (seller_id = public.current_profile_id() OR public.has_store_permission(store_id, 'manage_products'));

DROP POLICY IF EXISTS story_views_insert ON public.story_views;
CREATE POLICY story_views_insert ON public.story_views FOR INSERT TO authenticated
  WITH CHECK (viewer_id = public.current_profile_id());
DROP POLICY IF EXISTS story_views_read ON public.story_views;
CREATE POLICY story_views_read ON public.story_views FOR SELECT TO authenticated
  USING (viewer_id = public.current_profile_id() OR public.is_admin()
    OR EXISTS (SELECT 1 FROM public.stories st WHERE st.id = story_id AND st.seller_id = public.current_profile_id()));

-- Reviews: public read; authors create and manage their own.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['store_reviews','product_reviews','creator_reviews'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_public_read', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO anon, authenticated USING (true)', t || '_public_read', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_author_insert', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (user_id = public.current_profile_id())', t || '_author_insert', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_author_manage', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (user_id = public.current_profile_id() OR public.is_admin()) WITH CHECK (user_id = public.current_profile_id() OR public.is_admin())', t || '_author_manage', t);
  END LOOP;
END $$;

-- Video comments: public read; authors create/delete their own.
DROP POLICY IF EXISTS video_comments_public_read ON public.video_comments;
CREATE POLICY video_comments_public_read ON public.video_comments FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS video_comments_author_insert ON public.video_comments;
CREATE POLICY video_comments_author_insert ON public.video_comments FOR INSERT TO authenticated WITH CHECK (user_id = public.current_profile_id());
DROP POLICY IF EXISTS video_comments_author_delete ON public.video_comments;
CREATE POLICY video_comments_author_delete ON public.video_comments FOR DELETE TO authenticated USING (user_id = public.current_profile_id() OR public.is_admin());

-- Personal engagement tables: owner-only access (the user is the subject).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['product_favorites','store_follows','creator_follows','video_likes','video_saves','saved_listings'] LOOP
    IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = t) THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_owner_all', t);
      EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (user_id = public.current_profile_id() OR public.is_admin()) WITH CHECK (user_id = public.current_profile_id())', t || '_owner_all', t);
    END IF;
  END LOOP;
END $$;

-- Notifications: owner reads and marks read; the server creates them.
DROP POLICY IF EXISTS notifications_owner_read ON public.notifications;
CREATE POLICY notifications_owner_read ON public.notifications FOR SELECT TO authenticated
  USING (user_id = public.current_profile_id() OR public.is_admin());
DROP POLICY IF EXISTS notifications_owner_mark_read ON public.notifications;
CREATE POLICY notifications_owner_mark_read ON public.notifications FOR UPDATE TO authenticated
  USING (user_id = public.current_profile_id()) WITH CHECK (user_id = public.current_profile_id());

-- Creators: public read; owners manage their creator profile.
DROP POLICY IF EXISTS creators_public_read ON public.creators;
CREATE POLICY creators_public_read ON public.creators FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS creators_owner_write ON public.creators;
CREATE POLICY creators_owner_write ON public.creators FOR ALL TO authenticated
  USING (user_id = public.current_profile_id() OR public.is_admin())
  WITH CHECK (user_id = public.current_profile_id() OR public.is_admin());

-- Orders: buyer sees own orders; store team sees store orders; admins see all.
DROP POLICY IF EXISTS orders_read ON public.orders;
CREATE POLICY orders_read ON public.orders FOR SELECT TO authenticated
  USING (customer_id = public.current_profile_id() OR public.has_store_permission(store_id, 'view_orders'));
DROP POLICY IF EXISTS orders_buyer_insert ON public.orders;
CREATE POLICY orders_buyer_insert ON public.orders FOR INSERT TO authenticated
  WITH CHECK (customer_id = public.current_profile_id());
DROP POLICY IF EXISTS orders_store_update ON public.orders;
CREATE POLICY orders_store_update ON public.orders FOR UPDATE TO authenticated
  USING (public.has_store_permission(store_id, 'update_orders'))
  WITH CHECK (public.has_store_permission(store_id, 'update_orders'));

DROP POLICY IF EXISTS order_items_read ON public.order_items;
CREATE POLICY order_items_read ON public.order_items FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id
    AND (o.customer_id = public.current_profile_id() OR public.has_store_permission(o.store_id, 'view_orders'))));

-- Store inquiries: the customer and the store team.
DROP POLICY IF EXISTS store_inquiries_read ON public.store_inquiries;
CREATE POLICY store_inquiries_read ON public.store_inquiries FOR SELECT TO authenticated
  USING (customer_id = public.current_profile_id() OR public.has_store_permission(store_id, 'view_orders'));
DROP POLICY IF EXISTS store_inquiries_customer_insert ON public.store_inquiries;
CREATE POLICY store_inquiries_customer_insert ON public.store_inquiries FOR INSERT TO authenticated
  WITH CHECK (customer_id = public.current_profile_id());

-- Money tables (subscriptions, payments, transfers, affiliate commissions and
-- withdrawals): READ ONLY for the owning seller/affiliate and admins.
-- All writes are server-side (service role), so clients cannot forge payments.
DROP POLICY IF EXISTS subscriptions_owner_read ON public.subscriptions;
CREATE POLICY subscriptions_owner_read ON public.subscriptions FOR SELECT TO authenticated
  USING (seller_id = public.current_profile_id() OR public.is_admin());
DROP POLICY IF EXISTS payments_owner_read ON public.payments;
CREATE POLICY payments_owner_read ON public.payments FOR SELECT TO authenticated
  USING (seller_id = public.current_profile_id() OR public.is_admin());
DROP POLICY IF EXISTS bank_transfer_requests_owner_read ON public.bank_transfer_requests;
CREATE POLICY bank_transfer_requests_owner_read ON public.bank_transfer_requests FOR SELECT TO authenticated
  USING (seller_id = public.current_profile_id() OR public.has_employee_permission('review_bank_transfers'));
DROP POLICY IF EXISTS affiliate_commissions_owner_read ON public.affiliate_commissions;
CREATE POLICY affiliate_commissions_owner_read ON public.affiliate_commissions FOR SELECT TO authenticated
  USING (affiliate_id = public.current_profile_id() OR public.has_employee_permission('view_commissions'));
DROP POLICY IF EXISTS affiliate_withdrawals_owner_read ON public.affiliate_withdrawal_requests;
CREATE POLICY affiliate_withdrawals_owner_read ON public.affiliate_withdrawal_requests FOR SELECT TO authenticated
  USING (affiliate_id = public.current_profile_id() OR public.has_employee_permission('approve_withdrawals'));
DROP POLICY IF EXISTS affiliate_links_owner_read ON public.affiliate_links;
CREATE POLICY affiliate_links_owner_read ON public.affiliate_links FOR SELECT TO authenticated
  USING (affiliate_id = public.current_profile_id() OR public.has_employee_permission('view_affiliates'));
DROP POLICY IF EXISTS affiliate_profiles_owner_read ON public.affiliate_profiles;
CREATE POLICY affiliate_profiles_owner_read ON public.affiliate_profiles FOR SELECT TO authenticated
  USING (user_id = public.current_profile_id() OR public.has_employee_permission('view_affiliates'));
DROP POLICY IF EXISTS affiliate_commission_rules_public_read ON public.affiliate_commission_rules;
CREATE POLICY affiliate_commission_rules_public_read ON public.affiliate_commission_rules FOR SELECT TO anon, authenticated
  USING (is_active = true OR public.is_admin());

-- Reports and audit/activity logs. Users file reports; only staff read them.
DROP POLICY IF EXISTS reports_reporter_insert ON public.reports;
CREATE POLICY reports_reporter_insert ON public.reports FOR INSERT TO authenticated
  WITH CHECK (reporter_id = public.current_profile_id());
DROP POLICY IF EXISTS reports_read ON public.reports;
CREATE POLICY reports_read ON public.reports FOR SELECT TO authenticated
  USING (reporter_id = public.current_profile_id() OR public.has_employee_permission('view_reports'));
DROP POLICY IF EXISTS admin_audit_logs_admin_read ON public.admin_audit_logs;
CREATE POLICY admin_audit_logs_admin_read ON public.admin_audit_logs FOR SELECT TO authenticated
  USING (public.is_admin());
DROP POLICY IF EXISTS employee_activity_logs_read ON public.employee_activity_logs;
CREATE POLICY employee_activity_logs_read ON public.employee_activity_logs FOR SELECT TO authenticated
  USING (public.is_admin() OR user_id = public.current_profile_id());

-- Share events: anyone may record a share (rate limited by the server);
-- only admins read them.
DROP POLICY IF EXISTS share_events_insert ON public.share_events;
CREATE POLICY share_events_insert ON public.share_events FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS share_events_admin_read ON public.share_events;
CREATE POLICY share_events_admin_read ON public.share_events FOR SELECT TO authenticated USING (public.is_admin());

-- Listings (real estate and auto): public sees active listings; owners manage their own.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['real_estate_listings','auto_listings'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_public_read', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO anon, authenticated USING (status = ''active'' OR owner_id = public.current_profile_id() OR public.is_admin())', t || '_public_read', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_owner_write', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (owner_id = public.current_profile_id() OR public.is_admin()) WITH CHECK (owner_id = public.current_profile_id() OR public.is_admin())', t || '_owner_write', t);
  END LOOP;
END $$;

-- Employees and team management: staff see their own record; store owners
-- and admins see their store team. Writes are admin/owner only.
DROP POLICY IF EXISTS employees_read ON public.employees;
CREATE POLICY employees_read ON public.employees FOR SELECT TO authenticated
  USING (user_id = public.current_profile_id() OR (public.is_admin() OR public.is_store_owner(store_id)));
DROP POLICY IF EXISTS employees_manage ON public.employees;
CREATE POLICY employees_manage ON public.employees FOR ALL TO authenticated
  USING ((public.is_admin() OR public.is_store_owner(store_id)))
  WITH CHECK ((public.is_admin() OR public.is_store_owner(store_id)));

DROP POLICY IF EXISTS employee_tasks_read ON public.employee_tasks;
CREATE POLICY employee_tasks_read ON public.employee_tasks FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.employees e WHERE e.id = employee_id AND e.user_id = public.current_profile_id())
    OR (public.is_admin() OR public.is_store_owner(store_id)));
DROP POLICY IF EXISTS employee_tasks_manage ON public.employee_tasks;
CREATE POLICY employee_tasks_manage ON public.employee_tasks FOR ALL TO authenticated
  USING ((public.is_admin() OR public.is_store_owner(store_id)))
  WITH CHECK ((public.is_admin() OR public.is_store_owner(store_id)));

-- Server-only tables: no client policies, so anon/authenticated get nothing.
-- credentials (legacy hashes), processed_paypal_events (webhook ledger),
-- employee_invitations (token hashes), affiliate_referral_clicks (ip hashes),
-- seller_discounts (coupon codes), affiliate_withdrawal writes, subscriptions
-- and payments writes, bank_transfer_requests writes.
-- (Explicit deny is the absence of a policy; RLS is enabled on all of them.)
