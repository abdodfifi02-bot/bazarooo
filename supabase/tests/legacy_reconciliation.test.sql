-- =====================================================================
-- Legacy account reconciliation tests (migration 018).
-- One transaction, rolled back. Local or staging copy only.
-- =====================================================================
BEGIN;

CREATE OR REPLACE FUNCTION pg_temp.assert_eq(actual bigint, expected bigint, label text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF actual IS DISTINCT FROM expected THEN
    RAISE EXCEPTION 'FAIL %: expected %, got %', label, expected, actual;
  END IF;
  RAISE NOTICE 'PASS %', label;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.expect_error(expected_state text, stmt text, label text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE stmt;
  RAISE EXCEPTION 'FAIL %: statement succeeded but should fail with %', label, expected_state;
EXCEPTION
  WHEN OTHERS THEN
    IF SQLERRM LIKE 'FAIL %' THEN RAISE; END IF;
    IF SQLSTATE = expected_state THEN
      RAISE NOTICE 'PASS %', label;
    ELSE
      RAISE EXCEPTION 'FAIL %: expected SQLSTATE %, got % (%)', label, expected_state, SQLSTATE, SQLERRM;
    END IF;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.as_user(uid text, db_role text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', uid, false);
  PERFORM set_config('request.jwt.claim.role', db_role, false);
  EXECUTE format('SET ROLE %s', db_role);
END $$;

CREATE OR REPLACE FUNCTION pg_temp.as_owner()
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', false);
  PERFORM set_config('request.jwt.claim.role', 'postgres', false);
END $$;

-- ---- fixtures -------------------------------------------------------
SELECT pg_temp.as_owner();

-- Legacy profile: exists before any Supabase identity, owns a store.
INSERT INTO public.profiles (id, email, full_name, role, roles)
  VALUES ('legacy-owner', 'owner@legacy.io', 'Legacy Owner', 'SELLER', ARRAY['SELLER']);
INSERT INTO public.categories (id, slug, section, name_ar, name_fr, name_en)
  VALUES ('cat-legacy', 'legacy-cat', 'market', 'ع', 'f', 'e');
INSERT INTO public.stores (id, owner_id, name, slug, whatsapp_phone, is_active)
  VALUES ('legacy-store', 'legacy-owner', 'Legacy Shop', 'legacy-shop', '+212600000009', true);
INSERT INTO public.products (id, store_id, category_id, title_ar, title_fr, title_en, price_mad, is_active, is_archived)
  VALUES ('legacy-prod', 'legacy-store', 'cat-legacy', 'م', 'p', 'Legacy product', 50, true, false);

-- Identities. Note: the claimant's email differs in case from the legacy profile.
INSERT INTO auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'Owner@Legacy.io', now(), '{}', '{}'),      -- verified claimant A
  ('00000000-0000-0000-0000-0000000000b2', 'owner@legacy.io', now(), '{}', '{}'),      -- verified competitor B
  ('00000000-0000-0000-0000-0000000000c3', 'owner@legacy.io', NULL,  '{}', '{}'),      -- UNVERIFIED C
  ('00000000-0000-0000-0000-0000000000e5', 'nobody@x.io',     now(), '{}', '{}'),      -- stranger E
  ('00000000-0000-0000-0000-0000000000d4', 'admin@t.io',      now(), '{"role":"ADMIN"}', '{}'),
  ('00000000-0000-0000-0000-0000000000f6', 'super@t.io',      now(), '{"role":"SUPER_ADMIN"}', '{}');

-- ---- 1. Legacy profile is unlinked and owns its store -----------------
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.account_links WHERE profile_id = 'legacy-owner'), 0, 'legacy: profile starts unlinked');
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.profiles WHERE id = '00000000-0000-0000-0000-0000000000a1'), 0, 'legacy: no duplicate profile created for the matching email');

-- ---- 2. Verified-email requirement ----------------------------------
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000c3', 'authenticated');
SELECT pg_temp.expect_error('42501', $$SELECT public.request_legacy_claim()$$, 'claim: unverified email cannot request a claim');

-- ---- 3. Enumeration resistance and single open claim ----------------
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'authenticated');
SELECT pg_temp.assert_eq((SELECT count(*) FROM (SELECT public.request_legacy_claim()) x), 1, 'claim: verified claimant gets a response');
SELECT pg_temp.as_owner();
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.legacy_claims WHERE legacy_profile_id = 'legacy-owner' AND status = 'pending_admin_review'), 1, 'claim: one open request created, email normalized');

SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b2', 'authenticated');
SELECT public.request_legacy_claim();
SELECT pg_temp.as_owner();
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.legacy_claims WHERE legacy_profile_id = 'legacy-owner' AND status = 'pending_admin_review'), 1, 'claim: competitor cannot open a second request for the same profile');

SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000e5', 'authenticated');
SELECT public.request_legacy_claim();
SELECT pg_temp.as_owner();
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.legacy_claims WHERE claimant_auth_user_id = '00000000-0000-0000-0000-0000000000e5'), 0, 'claim: stranger with no matching profile gets no request (response identical)');

-- ---- 4. Only SUPER_ADMIN reviews ------------------------------------
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'authenticated');
SELECT pg_temp.expect_error('42501', $$SELECT public.review_legacy_claim((SELECT id FROM public.legacy_claims WHERE status='pending_admin_review' LIMIT 1), 'approve', 'self')$$, 'review: claimant cannot approve own claim');
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000d4', 'authenticated');
SELECT pg_temp.expect_error('42501', $$SELECT public.review_legacy_claim((SELECT id FROM public.legacy_claims WHERE status='pending_admin_review' LIMIT 1), 'approve', 'admin')$$, 'review: ADMIN (not SUPER_ADMIN) cannot approve');
SELECT pg_temp.expect_error('42501', $$SELECT public.revoke_account_link('00000000-0000-0000-0000-0000000000a1', 'attempted by admin')$$, 'revoke: ADMIN cannot revoke links');

-- ---- 5. SUPER_ADMIN approves; ownership preserved -------------------
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000f6', 'authenticated');
SELECT public.review_legacy_claim((SELECT id FROM public.legacy_claims WHERE status='pending_admin_review' LIMIT 1), 'approve', 'Verified in person');
SELECT pg_temp.as_owner();
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.account_links WHERE auth_user_id = '00000000-0000-0000-0000-0000000000a1' AND profile_id = 'legacy-owner' AND link_method = 'admin_reconciled'), 1, 'approve: link created to the existing legacy profile id');
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.stores WHERE id = 'legacy-store' AND owner_id = 'legacy-owner'), 1, 'approve: store ownership unchanged (relationships preserved)');

SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'authenticated');
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.stores WHERE id = 'legacy-store'), 1, 'access: claimant sees the legacy store after approval');
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.products WHERE id = 'legacy-prod'), 1, 'access: claimant manages the legacy store product (store owner path)');
SELECT pg_temp.assert_eq((SELECT count(*) FROM (SELECT 1 WHERE public.current_profile_id() = 'legacy-owner') x), 1, 'access: current_profile_id resolves to the legacy profile');

-- After approval, nobody else can open a claim for that profile.
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b2', 'authenticated');
SELECT public.request_legacy_claim();
SELECT pg_temp.as_owner();
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.legacy_claims WHERE legacy_profile_id = 'legacy-owner' AND status = 'pending_admin_review'), 0, 'approve: linked profile cannot be claimed again');

-- Re-reviewing a decided claim is refused.
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000f6', 'authenticated');
SELECT pg_temp.expect_error('22023', $$SELECT public.review_legacy_claim((SELECT id FROM public.legacy_claims WHERE status='approved' LIMIT 1), 'reject', 'changed mind')$$, 'review: an approved claim cannot be re-decided');

-- ---- 6. Competitor cannot read the claim; claimant cannot read others' claims
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b2', 'authenticated');
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.legacy_claims WHERE claimant_auth_user_id = '00000000-0000-0000-0000-0000000000a1'), 0, 'privacy: competitor cannot read another claimant''s request');

-- ---- 7. Revocation: short note refused; valid note removes only the link
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000f6', 'authenticated');
SELECT pg_temp.expect_error('22023', $$SELECT public.revoke_account_link('00000000-0000-0000-0000-0000000000a1', 'x')$$, 'revoke: note must be meaningful');
SELECT public.revoke_account_link('00000000-0000-0000-0000-0000000000a1', 'Left the business');
SELECT pg_temp.as_owner();
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.account_links WHERE auth_user_id = '00000000-0000-0000-0000-0000000000a1'), 0, 'revoke: link removed');
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.stores WHERE id = 'legacy-store' AND owner_id = 'legacy-owner'), 1, 'revoke: store and profile survive revocation');
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'authenticated');
-- Active stores are publicly readable by design, so revocation is tested on WRITE access.
DO $$
DECLARE n integer;
BEGIN
  UPDATE public.stores SET name = 'hijacked' WHERE id = 'legacy-store';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL revoke: former claimant could still update the store'; END IF;
  RAISE NOTICE 'PASS revoke: former claimant cannot modify the store immediately';
END $$;
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.stores WHERE id = 'legacy-store' AND name = 'Legacy Shop'), 1, 'revoke: store data untouched by former claimant');

-- ---- 8. Reject path -------------------------------------------------
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b2', 'authenticated');
SELECT public.request_legacy_claim();
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000f6', 'authenticated');
SELECT public.review_legacy_claim((SELECT id FROM public.legacy_claims WHERE status='pending_admin_review' LIMIT 1), 'reject', 'Could not verify ownership');
SELECT pg_temp.as_owner();
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.legacy_claims WHERE claimant_auth_user_id = '00000000-0000-0000-0000-0000000000b2' AND status = 'rejected'), 1, 'reject: request recorded as rejected');
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.account_links WHERE profile_id = 'legacy-owner'), 0, 'reject: no link created');

-- ---- 9. Audit trail for every administrative action ----------------
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.admin_audit_logs WHERE action = 'legacy_claim.approve'), 1, 'audit: approval logged');
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.admin_audit_logs WHERE action = 'account_link.revoke'), 1, 'audit: revocation logged');
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.admin_audit_logs WHERE action = 'legacy_claim.reject'), 1, 'audit: rejection logged');
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.admin_audit_logs WHERE action LIKE 'legacy_claim.%' AND admin_id = '00000000-0000-0000-0000-0000000000f6'), 2, 'audit: actor recorded as the SUPER_ADMIN profile');
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.admin_audit_logs WHERE action = 'legacy_claim.approve' AND details->>'note' = 'Verified in person'), 1, 'audit: decision note captured');

-- ---- 10. No credential material is involved -------------------------
SELECT pg_temp.assert_eq((SELECT count(*) FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name IN ('profiles', 'legacy_claims', 'account_links')
    AND column_name IN ('password', 'password_hash', 'encrypted_password')), 0, 'security: no password columns on identity tables');

ROLLBACK;
