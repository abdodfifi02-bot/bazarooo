-- BAZAROOO Recovery additive draft 022
-- Atomic commerce RPCs. Local draft only; do not apply without explicit approval.
-- Preserves all existing tables, columns, rows, and Safe Deal structures.

CREATE OR REPLACE FUNCTION public.bazarooo_create_order_atomic(
  p_order_id text,
  p_item_id text,
  p_customer_id text,
  p_product_id text,
  p_quantity integer,
  p_customer_name text,
  p_customer_phone text,
  p_shipping_country text,
  p_shipping_city text,
  p_shipping_address text,
  p_coupon_code text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_product public.products%ROWTYPE;
  v_store public.stores%ROWTYPE;
  v_coupon public.seller_discounts%ROWTYPE;
  v_unit_price numeric(12,2);
  v_subtotal numeric(12,2);
  v_discount numeric(12,2) := 0;
  v_total numeric(12,2);
  v_coupon_code text := NULL;
  v_order public.orders%ROWTYPE;
BEGIN
  IF p_order_id IS NULL OR p_item_id IS NULL OR p_product_id IS NULL THEN
    RAISE EXCEPTION 'order identifiers are required' USING ERRCODE = '22023';
  END IF;
  IF p_quantity IS NULL OR p_quantity < 1 OR p_quantity > 20 THEN
    RAISE EXCEPTION 'quantity must be between 1 and 20' USING ERRCODE = '22023';
  END IF;
  IF coalesce(trim(p_customer_name), '') = '' OR coalesce(trim(p_customer_phone), '') = ''
     OR coalesce(trim(p_shipping_city), '') = '' OR coalesce(trim(p_shipping_address), '') = '' THEN
    RAISE EXCEPTION 'customer and shipping fields are required' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_product FROM public.products WHERE id = p_product_id FOR SHARE;
  IF NOT FOUND OR NOT v_product.is_active OR v_product.is_demo OR v_product.stock < p_quantity THEN
    RAISE EXCEPTION 'product is unavailable or has insufficient stock' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v_store FROM public.stores WHERE id = v_product.store_id FOR SHARE;
  IF NOT FOUND OR NOT v_store.is_active OR v_store.is_demo THEN
    RAISE EXCEPTION 'store is unavailable' USING ERRCODE = 'P0001';
  END IF;
  IF coalesce(v_product.available_countries, ARRAY[]::text[]) <> ARRAY[]::text[]
     AND NOT ('ALL' = ANY(v_product.available_countries))
     AND NOT (upper(coalesce(p_shipping_country, v_store.country_code)) = ANY(v_product.available_countries)) THEN
    RAISE EXCEPTION 'product is not available in the shipping country' USING ERRCODE = 'P0001';
  END IF;

  v_unit_price := round((v_product.price_mad * (1 - least(100, greatest(0, v_product.discount_percent)) / 100))::numeric, 2);
  v_subtotal := round(v_unit_price * p_quantity, 2);

  IF nullif(trim(p_coupon_code), '') IS NOT NULL THEN
    SELECT * INTO v_coupon
    FROM public.seller_discounts
    WHERE store_id = v_store.id
      AND code = upper(trim(p_coupon_code))
      AND is_active = true
      AND (expires_at IS NULL OR expires_at > now())
      AND (max_uses IS NULL OR uses_count < max_uses)
    FOR UPDATE;
    IF FOUND AND v_subtotal >= v_coupon.min_order_amount THEN
      v_discount := CASE WHEN v_coupon.discount_type = 'percentage'
        THEN round(v_subtotal * least(90, v_coupon.discount_value) / 100, 2)
        ELSE least(v_subtotal, v_coupon.discount_value) END;
      v_coupon_code := v_coupon.code;
      UPDATE public.seller_discounts SET uses_count = uses_count + 1, updated_at = now() WHERE id = v_coupon.id;
    END IF;
  END IF;

  v_total := greatest(0, round(v_subtotal - v_discount, 2));
  INSERT INTO public.orders (
    id, customer_id, store_id, customer_name, customer_phone, shipping_country,
    shipping_city, shipping_address, total_mad, currency_code, status,
    stock_deducted, coupon_code, discount_amount, is_official_store_order, items, is_demo
  ) VALUES (
    p_order_id, nullif(p_customer_id, ''), v_store.id, trim(p_customer_name), trim(p_customer_phone),
    upper(coalesce(nullif(trim(p_shipping_country), ''), v_store.country_code)), trim(p_shipping_city),
    trim(p_shipping_address), v_total, coalesce(v_product.currency_code, v_store.currency_code, 'MAD'),
    'pending', false, v_coupon_code, v_discount, coalesce(v_store.is_official, false),
    jsonb_build_array(jsonb_build_object('id', p_item_id, 'order_id', p_order_id, 'product_id', p_product.id,
      'quantity', p_quantity, 'unit_price_mad', v_unit_price)), false
  ) RETURNING * INTO v_order;

  INSERT INTO public.order_items (id, order_id, product_id, quantity, unit_price_mad)
  VALUES (p_item_id, p_order_id, v_product.id, p_quantity, v_unit_price);

  RETURN jsonb_build_object('order', to_jsonb(v_order) || jsonb_build_object('items', jsonb_build_array(
    jsonb_build_object('id', p_item_id, 'order_id', p_order_id, 'product_id', v_product.id,
      'quantity', p_quantity, 'unit_price_mad', v_unit_price))));
END;
$$;

CREATE OR REPLACE FUNCTION public.bazarooo_transition_order_atomic(
  p_order_id text,
  p_next_status text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_item record;
  v_should_deduct boolean;
  v_delta integer;
BEGIN
  IF p_next_status NOT IN ('pending', 'confirmed', 'shipped', 'delivered', 'cancelled') THEN
    RAISE EXCEPTION 'invalid order status' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'order not found' USING ERRCODE = 'P0002'; END IF;

  v_should_deduct := p_next_status IN ('confirmed', 'shipped', 'delivered');
  IF v_should_deduct AND NOT coalesce(v_order.stock_deducted, false) THEN
    FOR v_item IN SELECT product_id, quantity FROM public.order_items WHERE order_id = p_order_id FOR UPDATE LOOP
      UPDATE public.products
      SET stock = stock - v_item.quantity,
          is_active = (stock - v_item.quantity) > 0,
          status = CASE WHEN (stock - v_item.quantity) > 0 THEN 'ACTIVE' ELSE 'OUT_OF_STOCK' END,
          updated_at = now()
      WHERE id = v_item.product_id AND stock >= v_item.quantity;
      IF NOT FOUND THEN RAISE EXCEPTION 'insufficient stock' USING ERRCODE = 'P0001'; END IF;
    END LOOP;
    v_order.stock_deducted := true;
  ELSIF p_next_status = 'cancelled' AND coalesce(v_order.stock_deducted, false) THEN
    FOR v_item IN SELECT product_id, quantity FROM public.order_items WHERE order_id = p_order_id FOR UPDATE LOOP
      UPDATE public.products
      SET stock = stock + v_item.quantity,
          is_active = CASE WHEN is_archived THEN false ELSE true END,
          status = CASE WHEN is_archived THEN 'HIDDEN' ELSE 'ACTIVE' END,
          updated_at = now()
      WHERE id = v_item.product_id;
    END LOOP;
    v_order.stock_deducted := false;
  END IF;

  UPDATE public.orders
  SET status = p_next_status, stock_deducted = v_order.stock_deducted, updated_at = now()
  WHERE id = p_order_id
  RETURNING * INTO v_order;
  RETURN jsonb_build_object('order', to_jsonb(v_order));
END;
$$;

REVOKE ALL ON FUNCTION public.bazarooo_create_order_atomic(text,text,text,text,integer,text,text,text,text,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bazarooo_transition_order_atomic(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bazarooo_create_order_atomic(text,text,text,text,integer,text,text,text,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.bazarooo_transition_order_atomic(text,text) TO service_role;
