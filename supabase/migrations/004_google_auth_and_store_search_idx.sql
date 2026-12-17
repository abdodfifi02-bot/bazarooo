-- BAZAROOO Upgrade Migration 004:
-- 1) Google OAuth / Supabase Auth identity linking without duplicates + strict ADMIN protection
-- 2) Indexed store-name-only search (Arabic & Latin trigram + prefix pattern indexes)

CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- 1. Profile identity linking columns
ALTER TABLE IF EXISTS public.profiles
  ADD COLUMN IF NOT EXISTS auth_provider TEXT NOT NULL DEFAULT 'email' CHECK (auth_provider IN ('email', 'google', 'both')),
  ADD COLUMN IF NOT EXISTS google_sub TEXT,
  ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_google_sub_unique
  ON public.profiles(google_sub)
  WHERE google_sub IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_email_lower_unique
  ON public.profiles(lower(email));

-- 2. Harden Profiles RLS: users can view/update only their own non-privileged fields, NEVER role/is_suspended
ALTER TABLE IF EXISTS public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own profile or admin reads all" ON public.profiles;
CREATE POLICY "Users read own profile or admin reads all"
  ON public.profiles
  FOR SELECT
  USING (id = auth.uid()::text OR public.is_admin());

DROP POLICY IF EXISTS "Users insert own non-admin profile" ON public.profiles;
CREATE POLICY "Users insert own non-admin profile"
  ON public.profiles
  FOR INSERT
  WITH CHECK (
    id = auth.uid()::text
    AND role IN ('CUSTOMER', 'SELLER', 'CREATOR')
    AND is_suspended = false
  );

DROP POLICY IF EXISTS "Users update own profile without role escalation" ON public.profiles;
CREATE POLICY "Users update own profile without role escalation"
  ON public.profiles
  FOR UPDATE
  USING (id = auth.uid()::text OR public.is_admin())
  WITH CHECK (
    public.is_admin()
    OR (
      id = auth.uid()::text
      AND role = (SELECT p.role FROM public.profiles p WHERE p.id = auth.uid()::text)
      AND is_suspended = (SELECT p.is_suspended FROM public.profiles p WHERE p.id = auth.uid()::text)
    )
  );

-- 3. Harden Admin-only tables via RLS
ALTER TABLE IF EXISTS public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Only admins read audit logs" ON public.admin_audit_logs;
CREATE POLICY "Only admins read audit logs"
  ON public.admin_audit_logs
  FOR SELECT
  USING (public.is_admin());

DROP POLICY IF EXISTS "Only admins write audit logs" ON public.admin_audit_logs;
CREATE POLICY "Only admins write audit logs"
  ON public.admin_audit_logs
  FOR INSERT
  WITH CHECK (public.is_admin());

ALTER TABLE IF EXISTS public.platform_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public read safe platform settings" ON public.platform_settings;
CREATE POLICY "Public read safe platform settings"
  ON public.platform_settings
  FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Only admins update platform settings" ON public.platform_settings;
CREATE POLICY "Only admins update platform settings"
  ON public.platform_settings
  FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Only admins manage reports" ON public.reports;
CREATE POLICY "Only admins manage reports"
  ON public.reports
  FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Authenticated users create reports" ON public.reports;
CREATE POLICY "Authenticated users create reports"
  ON public.reports
  FOR INSERT
  WITH CHECK (auth.uid()::text IS NOT NULL);

-- 4. Safe Supabase Auth -> public.profiles sync trigger
-- Preserves existing role & links Google identity by verified email without creating duplicates.
CREATE OR REPLACE FUNCTION public.handle_auth_user_sync()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email TEXT;
  v_name TEXT;
  v_avatar TEXT;
  v_provider TEXT;
  v_requested_role TEXT;
  v_safe_role TEXT;
  v_existing_id text;
BEGIN
  v_email := lower(trim(COALESCE(NEW.email, '')));
  IF v_email = '' THEN
    RETURN NEW;
  END IF;

  v_name := COALESCE(
    NEW.raw_user_meta_data->>'full_name',
    NEW.raw_user_meta_data->>'name',
    split_part(v_email, '@', 1)
  );
  v_avatar := NEW.raw_user_meta_data->>'avatar_url';
  v_provider := CASE
    WHEN COALESCE(NEW.raw_app_meta_data->>'provider', '') = 'google' THEN 'google'
    ELSE 'email'
  END;

  v_requested_role := upper(COALESCE(NEW.raw_user_meta_data->>'role', 'CUSTOMER'));
  -- Never allow self-assignment of ADMIN on signup
  v_safe_role := CASE
    WHEN v_requested_role IN ('CUSTOMER', 'SELLER', 'CREATOR') THEN v_requested_role
    ELSE 'CUSTOMER'
  END;

  SELECT id INTO v_existing_id FROM public.profiles WHERE lower(email) = v_email LIMIT 1;

  IF v_existing_id IS NOT NULL THEN
    -- Link Google identity while strictly preserving existing role and account details
    UPDATE public.profiles
    SET
      google_sub = COALESCE(google_sub, NEW.id::text),
      email_verified = COALESCE(email_verified, false) OR (NEW.email_confirmed_at IS NOT NULL),
      auth_provider = CASE
        WHEN auth_provider = 'email' AND v_provider = 'google' THEN 'both'
        ELSE auth_provider
      END,
      avatar_url = COALESCE(avatar_url, v_avatar),
      updated_at = now()
    WHERE id = v_existing_id;
  ELSE
    INSERT INTO public.profiles (
      id, email, full_name, role, avatar_url, auth_provider, google_sub, email_verified
    )
    VALUES (
      NEW.id,
      v_email,
      v_name,
      v_safe_role,
      v_avatar,
      v_provider,
      CASE WHEN v_provider = 'google' THEN NEW.id::text ELSE NULL END,
      (NEW.email_confirmed_at IS NOT NULL)
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created_or_linked ON auth.users;
CREATE TRIGGER on_auth_user_created_or_linked
  AFTER INSERT OR UPDATE OF email_confirmed_at, raw_app_meta_data ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_auth_user_sync();

-- 5. Dedicated Store-Name-Only Search Indexes (active public stores)
CREATE INDEX IF NOT EXISTS idx_stores_active_name_trgm
  ON public.stores USING gin (lower(name) gin_trgm_ops)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_stores_active_name_pattern
  ON public.stores (lower(name) text_pattern_ops)
  WHERE is_active = true;
