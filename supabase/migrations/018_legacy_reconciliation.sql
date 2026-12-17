-- =====================================================================
-- BAZAROOO Migration 018 — Admin-assisted legacy account reconciliation
--
-- Legacy accounts exist as public.profiles rows (ids preserved, store
-- ownership and relationships intact) with no Supabase Auth identity.
-- They are claimed as follows:
--   1. A person signs up in Supabase Auth and verifies the email they own.
--   2. They call request_legacy_claim(). The database finds an UNLINKED
--      profile whose email equals their verified email. The caller never
--      supplies a profile id, so no one can claim someone else's profile.
--      The response is identical whether or not a match exists, so account
--      existence cannot be probed.
--   3. A SUPER_ADMIN reviews the request and approves it (or rejects it).
--      Approval re-checks every condition inside the same transaction and
--      writes an audit row in that transaction.
--   4. Approval creates account_links(auth_user -> legacy profile). Every
--      policy resolves the caller through current_profile_id(), so the
--      claimant gets access to the profile's existing stores and data.
--
-- No legacy password hash is imported or referenced. The claimant sets a new
-- password through Supabase Auth.
-- Idempotent. Deletes no profile, store, or other business record.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Claim requests
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.legacy_claims (
  id                    text PRIMARY KEY,
  legacy_profile_id     text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  claimant_auth_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  claimant_email        text NOT NULL,
  status                text NOT NULL DEFAULT 'pending_admin_review'
                        CHECK (status IN ('pending_admin_review', 'approved', 'rejected', 'withdrawn')),
  created_at            timestamptz NOT NULL DEFAULT now(),
  reviewed_by           text,
  reviewed_at           timestamptz,
  review_note           text
);

-- At most one open request per legacy profile, and per claimant.
CREATE UNIQUE INDEX IF NOT EXISTS legacy_claims_one_open_per_profile
  ON public.legacy_claims (legacy_profile_id) WHERE status = 'pending_admin_review';
CREATE UNIQUE INDEX IF NOT EXISTS legacy_claims_one_open_per_claimant
  ON public.legacy_claims (claimant_auth_user_id) WHERE status = 'pending_admin_review';

ALTER TABLE public.legacy_claims ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS legacy_claims_claimant_read ON public.legacy_claims;
CREATE POLICY legacy_claims_claimant_read ON public.legacy_claims FOR SELECT TO authenticated
  USING (claimant_auth_user_id = auth.uid() OR public.is_super_admin());
-- No client insert/update/delete policies: all writes go through the functions below.

-- ---------------------------------------------------------------------
-- 2. Request a claim. Takes no profile id from the caller.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.request_legacy_claim()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid     uuid := auth.uid();
  v_email   text;
  v_verified timestamptz;
  v_profile text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT lower(trim(u.email)), u.email_confirmed_at
    INTO v_email, v_verified
  FROM auth.users u WHERE u.id = v_uid;

  -- Email ownership is proven by Supabase Auth confirmation.
  IF v_verified IS NULL OR v_email IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'a verified email is required to request an account claim' USING ERRCODE = '42501';
  END IF;

  -- Only unlinked profiles can be claimed, and only by the owner of that email.
  SELECT p.id INTO v_profile
  FROM public.profiles p
  WHERE lower(trim(p.email)) = v_email
    AND NOT EXISTS (SELECT 1 FROM public.account_links l WHERE l.profile_id = p.id)
    AND NOT EXISTS (SELECT 1 FROM public.account_links l WHERE l.auth_user_id = v_uid)
  LIMIT 1;

  IF v_profile IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.legacy_claims c
                     WHERE c.legacy_profile_id = v_profile AND c.status = 'pending_admin_review')
     AND NOT EXISTS (SELECT 1 FROM public.legacy_claims c
                     WHERE c.claimant_auth_user_id = v_uid AND c.status = 'pending_admin_review') THEN
    INSERT INTO public.legacy_claims (id, legacy_profile_id, claimant_auth_user_id, claimant_email)
    VALUES (gen_random_uuid()::text, v_profile, v_uid, v_email);
  END IF;

  -- Identical response in every case: no enumeration of accounts.
  RETURN jsonb_build_object('status', 'submitted',
    'message', 'If an account matches your verified email, a review request has been submitted.');
END;
$$;

-- ---------------------------------------------------------------------
-- 3. Administrative actions. Each writes an audit row in the same transaction.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_audit(p_action text, p_target_type text, p_target_id text, p_details jsonb)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_admin_profile text := public.current_profile_id();
  v_admin_email text;
BEGIN
  SELECT p.email INTO v_admin_email FROM public.profiles p WHERE p.id = v_admin_profile;
  INSERT INTO public.admin_audit_logs (id, admin_id, admin_email, action, target_type, target_id, details, created_at)
  VALUES (
    gen_random_uuid()::text, v_admin_profile, COALESCE(v_admin_email, ''),
    p_action, p_target_type, p_target_id, COALESCE(p_details, '{}'::jsonb), now()
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.review_legacy_claim(p_claim_id text, p_decision text, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c record;
  v_claimant_email text;
  v_verified timestamptz;
  v_admin text := public.current_profile_id();
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'only a SUPER_ADMIN may review account claims' USING ERRCODE = '42501';
  END IF;
  IF p_decision NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'decision must be approve or reject' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO c FROM public.legacy_claims WHERE id = p_claim_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'claim not found' USING ERRCODE = 'P0002';
  END IF;
  IF c.status <> 'pending_admin_review' THEN
    RAISE EXCEPTION 'claim is already % and cannot be reviewed again', c.status USING ERRCODE = '22023';
  END IF;

  IF p_decision = 'reject' THEN
    UPDATE public.legacy_claims
      SET status = 'rejected', reviewed_by = v_admin, reviewed_at = now(), review_note = p_note
      WHERE id = c.id;
    PERFORM public.admin_audit('legacy_claim.reject', 'legacy_claim', c.id,
      jsonb_build_object('legacy_profile_id', c.legacy_profile_id, 'claimant_auth_user_id', c.claimant_auth_user_id, 'note', p_note));
    RETURN jsonb_build_object('status', 'rejected');
  END IF;

  -- Approve: re-verify every condition at decision time.
  SELECT lower(trim(u.email)), u.email_confirmed_at INTO v_claimant_email, v_verified
  FROM auth.users u WHERE u.id = c.claimant_auth_user_id;
  IF v_verified IS NULL THEN
    RAISE EXCEPTION 'claimant email is no longer verified' USING ERRCODE = '42501';
  END IF;
  IF v_claimant_email IS DISTINCT FROM lower(trim(c.claimant_email)) THEN
    RAISE EXCEPTION 'claimant email changed since the request' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.account_links l WHERE l.profile_id = c.legacy_profile_id) THEN
    RAISE EXCEPTION 'profile is already linked to an account' USING ERRCODE = '23505';
  END IF;
  IF EXISTS (SELECT 1 FROM public.account_links l WHERE l.auth_user_id = c.claimant_auth_user_id) THEN
    RAISE EXCEPTION 'claimant is already linked to a profile' USING ERRCODE = '23505';
  END IF;
  -- An auto-created profile for this auth user (signed up before the legacy import)
  -- must be reconciled manually; it would conflict with the legacy profile's email.
  IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = c.claimant_auth_user_id::text) THEN
    RAISE EXCEPTION 'a separate profile exists for this auth user; manual reconciliation required' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.account_links (auth_user_id, profile_id, link_method, linked_by)
  VALUES (c.claimant_auth_user_id, c.legacy_profile_id, 'admin_reconciled', v_admin);

  UPDATE public.legacy_claims
    SET status = 'approved', reviewed_by = v_admin, reviewed_at = now(), review_note = p_note
    WHERE id = c.id;

  PERFORM public.admin_audit('legacy_claim.approve', 'legacy_claim', c.id,
    jsonb_build_object('legacy_profile_id', c.legacy_profile_id, 'claimant_auth_user_id', c.claimant_auth_user_id, 'note', p_note));
  RETURN jsonb_build_object('status', 'approved', 'profile_id', c.legacy_profile_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_account_link(p_auth_user_id uuid, p_note text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  l record;
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'only a SUPER_ADMIN may revoke an account link' USING ERRCODE = '42501';
  END IF;
  IF p_note IS NULL OR length(trim(p_note)) < 5 THEN
    RAISE EXCEPTION 'a revocation note of at least 5 characters is required' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO l FROM public.account_links WHERE auth_user_id = p_auth_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'no account link for that user' USING ERRCODE = 'P0002';
  END IF;

  -- Audit first, capturing the removed relationship, then remove only the link.
  -- The profile and its stores, orders, and history are untouched.
  PERFORM public.admin_audit('account_link.revoke', 'account_link', l.profile_id,
    jsonb_build_object('auth_user_id', l.auth_user_id, 'link_method', l.link_method,
                       'linked_at', l.linked_at, 'note', p_note));
  DELETE FROM public.account_links WHERE auth_user_id = p_auth_user_id;
  RETURN jsonb_build_object('status', 'revoked', 'profile_id', l.profile_id);
END;
$$;

-- Only authenticated callers may invoke these; each enforces its own checks.
REVOKE ALL ON FUNCTION public.request_legacy_claim() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_audit(text, text, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.review_legacy_claim(text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.revoke_account_link(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_legacy_claim() TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_legacy_claim(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_account_link(uuid, text) TO authenticated;
-- admin_audit is internal: callable only by the functions above (owner context).
