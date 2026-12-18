-- =====================================================================
-- RLS access tests (text-ID schema, migrations 001–016).
-- Runs inside one transaction and ROLLS BACK. Safe to run against a local
-- or staging copy. Never run against production.
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_access.test.sql
-- Each check RAISEs NOTICE 'PASS ...' or aborts with 'FAIL ...'.
-- =====================================================================
BEGIN;

-- ---- helpers (temporary, vanish with the transaction) ----------------
CREATE OR REPLACE FUNCTION pg_temp.assert_eq(actual bigint, expected bigint, label text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF actual IS DISTINCT FROM expected THEN
    RAISE EXCEPTION 'FAIL %: expected %, got %', label, expected, actual;
  END IF;
  RAISE NOTICE 'PASS %', label;
END $$;

-- Asserts that a statement fails with the given SQLSTATE.
CREATE OR REPLACE FUNCTION pg_temp.expect_error(expected_state text, stmt text, label text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE stmt;
  RAISE EXCEPTION 'FAIL %: statement succeeded but should fail with %', label, expected_state;
EXCEPTION
  WHEN OTHERS THEN
    IF SQLERRM LIKE 'FAIL %' THEN
      RAISE;
    ELSIF SQLSTATE = expected_state THEN
      RAISE NOTICE 'PASS %', label;
    ELSE
      RAISE EXCEPTION 'FAIL %: expected SQLSTATE %, got % (%)', label, expected_state, SQLSTATE, SQLERRM;
    END IF;
END $$;

-- Switches to a database role with a given JWT subject.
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

-- ---- fixtures (inserted as the owner, bypassing RLS) -----------------
SELECT pg_temp.as_owner();

-- Auth users. Roles: app_metadata is server-controlled; user_metadata is
-- user-controlled. The cust_a row tries to self-assign ADMIN via user_metadata.
INSERT INTO auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) VALUES
  ('00000000-0000-0000-0000-000000000001', 'super@t.io',  now(), '{"role":"SUPER_ADMIN"}', '{}'),
  ('00000000-0000-0000-0000-000000000002', 'admin@t.io',  now(), '{"role":"ADMIN"}',       '{}'),
  ('00000000-0000-0000-0000-000000000003', 'cust_a@t.io', now(), '{}',                     '{"role":"ADMIN"}'),
  ('00000000-0000-0000-0000-000000000004', 'cust_b@t.io', now(), '{}',                     '{}'),
  ('00000000-0000-0000-0000-000000000005', 'seller@t.io', now(), '{}',                     '{"role":"SELLER"}'),
  ('00000000-0000-0000-0000-000000000006', 'emp@t.io',    now(), '{"role":"EMPLOYEE"}',    '{}');

-- Store, category, product, video, and team fixtures.
INSERT INTO public.categories (id, slug, section, name_ar, name_fr, name_en)
  VALUES ('cat-1', 'fashion', 'market', 'أزياء', 'Mode', 'Fashion');
INSERT INTO public.stores (id, owner_id, name, slug, whatsapp_phone, is_active)
  VALUES ('store-open', '00000000-0000-0000-0000-000000000005', 'Open Shop', 'open-shop', '+212600000001', true),
         ('store-closed', '00000000-0000-0000-0000-000000000005', 'Closed Shop', 'closed-shop', '+212600000002', false);
INSERT INTO public.products (id, store_id, category_id, title_ar, title_fr, title_en, price_mad, is_active, is_archived)
  VALUES ('prod-live', 'store-open', 'cat-1', 'م', 'p', 'Live', 100, true, false),
         ('prod-hidden', 'store-open', 'cat-1', 'م', 'p', 'Hidden', 100, false, false);
INSERT INTO public.product_videos (id, product_id, store_id, seller_id, title_ar, title_fr, title_en, approval_status, is_active)
  VALUES ('vid-1', 'prod-live', 'store-open', '00000000-0000-0000-0000-000000000005', 'v', 'v', 'Video', 'published', true);
INSERT INTO public.employees (id, user_id, store_id, full_name, email, created_by, status, permissions)
  VALUES ('emp-1', '00000000-0000-0000-0000-000000000006', 'store-open', 'Staff', 'emp@t.io', '00000000-0000-0000-0000-000000000001', 'active', ARRAY['view_orders']);
INSERT INTO public.notifications (id, user_id, title_ar, title_fr, title_en, body_ar, body_fr, body_en)
  VALUES ('n-a', '00000000-0000-0000-0000-000000000003', 't', 't', 't', 'b', 'b', 'b');
INSERT INTO public.subscription_plans (id, code, name_ar, name_fr, name_en, tagline_ar, tagline_fr, tagline_en, price_mad)
  VALUES ('plan-x', 'basic', 'أساسي', 'Basique', 'Basic', '', '', '', 100);
INSERT INTO public.subscriptions (id, seller_id, plan_id, status, payment_method)
  VALUES ('sub-1', '00000000-0000-0000-0000-000000000005', 'plan-x', 'Active', 'paypal');
INSERT INTO public.payments (id, subscription_id, seller_id, plan_id, billing_interval, amount, currency, status, provider, transaction_id)
  VALUES ('pay-1', 'sub-1', '00000000-0000-0000-0000-000000000005', 'plan-x', 'monthly', 100, 'MAD', 'completed', 'paypal', 'tx-1');
INSERT INTO public.admin_audit_logs (id, admin_id, admin_email, action, target_type, target_id)
  VALUES ('audit-1', '00000000-0000-0000-0000-000000000002', 'admin@t.io', 'x', 'y', 'z');
INSERT INTO public.credentials (user_id, password_hash)
  VALUES ('00000000-0000-0000-0000-000000000003', 'legacy-hash-must-not-leak');

-- ---- 1. Role resolution from the auth sync trigger ------------------
SELECT pg_temp.as_owner();
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.profiles WHERE id = '00000000-0000-0000-0000-000000000001' AND role = 'SUPER_ADMIN'), 1, 'trigger: super admin role from app_metadata');
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.profiles WHERE id = '00000000-0000-0000-0000-000000000003' AND role = 'CUSTOMER'), 1, 'trigger: self-declared ADMIN in user_metadata is rejected (CUSTOMER)');
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.profiles WHERE id = '00000000-0000-0000-0000-000000000005' AND role = 'SELLER'), 1, 'trigger: public role SELLER from user_metadata accepted');
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.profiles WHERE id = '00000000-0000-0000-0000-000000000006' AND role = 'EMPLOYEE'), 1, 'trigger: EMPLOYEE from app_metadata');

-- ---- 2. Profile visibility and self-escalation ------------------------
SELECT pg_temp.as_user('00000000-0000-0000-0000-000000000003', 'authenticated');
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.profiles), 1, 'profiles: customer sees only own row');
SELECT pg_temp.expect_error('42501', $$UPDATE public.profiles SET role = 'SUPER_ADMIN' WHERE id = '00000000-0000-0000-0000-000000000003'$$, 'profiles: customer cannot self-promote to SUPER_ADMIN');
SELECT pg_temp.expect_error('42501', $$UPDATE public.profiles SET is_suspended = false, roles = ARRAY['ADMIN'] WHERE id = '00000000-0000-0000-0000-000000000003'$$, 'profiles: customer cannot change roles[] or suspension');
SELECT pg_temp.expect_error('42501', $$UPDATE public.profiles SET email = 'x@y.io' WHERE id = '00000000-0000-0000-0000-000000000003'$$, 'profiles: customer cannot change login email in profile');
-- A permitted field update must still work.
UPDATE public.profiles SET full_name = 'Customer A' WHERE id = '00000000-0000-0000-0000-000000000003';
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.profiles WHERE full_name = 'Customer A'), 1, 'profiles: customer can edit own display name');

-- Credentials and webhook ledger are server-only.
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.credentials), 0, 'credentials: no client read (legacy hashes stay server-side)');
SELECT pg_temp.expect_error('42501', $$INSERT INTO public.processed_paypal_events (event_id) VALUES ('evt-forged')$$, 'paypal ledger: client cannot write webhook events');

-- Money tables are read-only for clients and owner-scoped.
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.payments), 0, 'payments: other customer cannot read seller payments');
SELECT pg_temp.expect_error('42501', $$INSERT INTO public.payments (id, subscription_id, seller_id, plan_id, billing_interval, amount, currency, status, provider, transaction_id) VALUES ('pay-forged', 'sub-1', '00000000-0000-0000-0000-000000000003', 'plan-x', 'monthly', 0, 'MAD', 'completed', 'bank_transfer', 'tx-f')$$, 'payments: client cannot forge a payment record');

-- Notifications are owner-only.
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.notifications), 1, 'notifications: owner reads own notification');
SELECT pg_temp.as_user('00000000-0000-0000-0000-000000000004', 'authenticated');
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.notifications), 0, 'notifications: other user cannot read them');

-- Admin-only logs.
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.admin_audit_logs), 0, 'audit logs: customer sees none');

-- ---- 3. Anonymous visitors see only public, active data --------------
SELECT pg_temp.as_user('', 'anon');
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.stores WHERE id = 'store-closed'), 0, 'stores: anon cannot see inactive store');
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.stores WHERE id = 'store-open'), 1, 'stores: anon sees active store');
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.products WHERE id = 'prod-hidden'), 0, 'products: anon cannot see inactive product');
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.products WHERE id = 'prod-live'), 1, 'products: anon sees active product in active store');
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.product_videos WHERE id = 'vid-1'), 1, 'videos: anon sees published active video');
SELECT pg_temp.expect_error('42501', $$INSERT INTO public.stores (id, owner_id, name, slug, whatsapp_phone) VALUES ('anon-store', '00000000-0000-0000-0000-000000000003', 'x', 'x', '+1')$$, 'stores: anon cannot create a store');
INSERT INTO public.share_events (id, target_type, target_id, platform) VALUES ('se-1', 'product', 'prod-live', 'whatsapp');
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.share_events WHERE id = 'se-1'), 0, 'share events: anon insert allowed; anon cannot read them (admin only)');

-- ---- 4. Store ownership and trust fields -----------------------------
SELECT pg_temp.as_user('00000000-0000-0000-0000-000000000005', 'authenticated');
UPDATE public.stores SET name = 'Open Shop Renamed' WHERE id = 'store-open';
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.stores WHERE name = 'Open Shop Renamed'), 1, 'stores: owner can edit own store');
SELECT pg_temp.expect_error('42501', $$UPDATE public.stores SET is_official = true WHERE id = 'store-open'$$, 'stores: owner cannot self-certify as official');
SELECT pg_temp.expect_error('42501', $$INSERT INTO public.stores (id, owner_id, name, slug, whatsapp_phone) VALUES ('stolen', '00000000-0000-0000-0000-000000000004', 'x', 'x', '+1')$$, 'stores: owner cannot create a store for someone else');
INSERT INTO public.products (id, store_id, category_id, title_ar, title_fr, title_en, price_mad) VALUES ('prod-owner', 'store-open', 'cat-1', 'x', 'x', 'x', 1);
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.products WHERE id = 'prod-owner'), 1, 'products: store owner creates a product in own store');

-- ---- 5. Store team and customers -------------------------------------
SELECT pg_temp.as_user('00000000-0000-0000-0000-000000000003', 'authenticated');
INSERT INTO public.orders (id, store_id, customer_id, customer_name, customer_phone, shipping_city, shipping_address, total_mad, status)
  VALUES ('ord-1', 'store-open', '00000000-0000-0000-0000-000000000003', 'A', '+1', 'Rabat', 'addr', 100, 'pending');
SELECT pg_temp.expect_error('42501', $$INSERT INTO public.orders (id, store_id, customer_id, customer_name, customer_phone, shipping_city, shipping_address, total_mad) VALUES ('ord-spoof', 'store-open', '00000000-0000-0000-0000-000000000004', 'A', '+1', 'Rabat', 'addr', 1)$$, 'orders: customer cannot place an order as another customer');
SELECT pg_temp.as_user('00000000-0000-0000-0000-000000000004', 'authenticated');
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.orders), 0, 'orders: unrelated customer sees no orders');
SELECT pg_temp.as_user('00000000-0000-0000-0000-000000000006', 'authenticated');
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.orders WHERE id = 'ord-1'), 1, 'orders: employee with view_orders reads store orders');
UPDATE public.orders SET status = 'confirmed' WHERE id = 'ord-1';
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.orders WHERE status = 'confirmed'), 0, 'orders: employee without update_orders cannot change status');

-- ---- 6. Personal engagement (owner-only writes) ----------------------
SELECT pg_temp.as_user('00000000-0000-0000-0000-000000000004', 'authenticated');
SELECT pg_temp.expect_error('42501', $$INSERT INTO public.video_likes (user_id, video_id) VALUES ('00000000-0000-0000-0000-000000000003', 'vid-1')$$, 'video likes: cannot like on behalf of another user');
INSERT INTO public.video_likes (user_id, video_id) VALUES ('00000000-0000-0000-0000-000000000004', 'vid-1');
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.video_likes), 1, 'video likes: own like is stored and visible to owner');
SELECT pg_temp.as_user('00000000-0000-0000-0000-000000000003', 'authenticated');
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.video_likes), 0, 'video likes: another user cannot read someone else''s likes');

-- ---- 7. Admin and super admin reach ----------------------------------
SELECT pg_temp.as_user('00000000-0000-0000-0000-000000000002', 'authenticated');
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.admin_audit_logs), 1, 'audit logs: admin reads them');
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.profiles), 6, 'profiles: admin reads all profiles');
SELECT pg_temp.as_user('00000000-0000-0000-0000-000000000001', 'authenticated');
UPDATE public.profiles SET role = 'CUSTOMER' WHERE id = '00000000-0000-0000-0000-000000000003';
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.profiles WHERE id = '00000000-0000-0000-0000-000000000003' AND role = 'CUSTOMER'), 1, 'profiles: super admin may change roles');

-- ---- 8. Auth deletion removes the profile (no FK, trigger-maintained) -
SELECT pg_temp.as_owner();
DELETE FROM auth.users WHERE id = '00000000-0000-0000-0000-000000000004';
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.profiles WHERE id = '00000000-0000-0000-0000-000000000004'), 0, 'auth delete: profile removed by trigger');

-- Leave no trace.
ROLLBACK;
