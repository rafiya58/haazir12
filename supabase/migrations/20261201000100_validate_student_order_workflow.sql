DROP POLICY IF EXISTS "students create orders" ON public.orders;
DROP POLICY IF EXISTS "students create own orders" ON public.orders;
DROP POLICY IF EXISTS "students insert own order items" ON public.order_items;

CREATE OR REPLACE FUNCTION public.place_student_order(
  _restaurant_id uuid,
  _items jsonb,
  _pickup_time timestamptz,
  _notes text,
  _payment_proof_url text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _student_id uuid := auth.uid();
  _university_id text;
  _order_id uuid;
  _item_count integer;
  _unique_item_count integer;
  _subtotal numeric(10, 2) := 0;
  _service_fee constant numeric(10, 2) := 25.00;
  _proof_path text;
  _requested_item record;
  _menu_item record;
BEGIN
  IF _student_id IS NULL OR NOT public.has_role(_student_id, 'student') THEN
    RAISE EXCEPTION 'A student account is required to place an order';
  END IF;

  IF _items IS NULL OR jsonb_typeof(_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Order items must be provided as a list';
  END IF;

  IF jsonb_array_length(_items) NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'An order must contain between 1 and 50 items';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(_items) AS requested(menu_item_id uuid, quantity integer)
    WHERE requested.menu_item_id IS NULL
       OR requested.quantity IS NULL
       OR requested.quantity NOT BETWEEN 1 AND 99
  ) THEN
    RAISE EXCEPTION 'Each item must have a valid menu item and quantity between 1 and 99';
  END IF;

  SELECT count(*), count(DISTINCT requested.menu_item_id)
  INTO _item_count, _unique_item_count
  FROM jsonb_to_recordset(_items) AS requested(menu_item_id uuid, quantity integer);

  IF _item_count <> _unique_item_count THEN
    RAISE EXCEPTION 'Duplicate menu items are not allowed';
  END IF;

  IF _pickup_time IS NULL
     OR _pickup_time < now() + interval '15 minutes'
     OR _pickup_time > now() + interval '120 minutes' THEN
    RAISE EXCEPTION 'Choose a pickup time between 15 minutes and 2 hours from now';
  END IF;

  IF _notes IS NOT NULL AND length(_notes) > 200 THEN
    RAISE EXCEPTION 'Order instructions cannot exceed 200 characters';
  END IF;

  IF _payment_proof_url IS NULL OR _payment_proof_url !~ (
    '/storage/v1/object/public/payment-proofs/' || _student_id::text || '/[^/?]+$'
  ) THEN
    RAISE EXCEPTION 'Upload your own payment receipt before placing the order';
  END IF;
  _proof_path := substring(
    _payment_proof_url FROM
    '/storage/v1/object/public/payment-proofs/' || _student_id::text || '/(.+)$'
  );
  IF NOT EXISTS (
    SELECT 1
    FROM storage.objects AS receipt
    WHERE receipt.bucket_id = 'payment-proofs'
      AND receipt.name = _proof_path
  ) THEN
    RAISE EXCEPTION 'The uploaded payment receipt could not be found';
  END IF;

  SELECT restaurant.university_id
  INTO _university_id
  FROM public.restaurants AS restaurant
  WHERE restaurant.id = _restaurant_id
    AND restaurant.is_open
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This restaurant is closed or unavailable';
  END IF;

  IF NOT public.has_university_role(_student_id, _university_id, 'student') THEN
    RAISE EXCEPTION 'You can only order from restaurants at your university';
  END IF;

  FOR _requested_item IN
    SELECT requested.menu_item_id, requested.quantity
    FROM jsonb_to_recordset(_items) AS requested(menu_item_id uuid, quantity integer)
  LOOP
    SELECT menu_item.name, menu_item.price
    INTO _menu_item
    FROM public.menu_items AS menu_item
    WHERE menu_item.id = _requested_item.menu_item_id
      AND menu_item.restaurant_id = _restaurant_id
      AND menu_item.is_available
    FOR SHARE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'A menu item is unavailable or no longer belongs to this restaurant';
    END IF;
    IF _menu_item.price < 0 THEN
      RAISE EXCEPTION 'A menu item has an invalid price';
    END IF;

    _subtotal := _subtotal + (_menu_item.price * _requested_item.quantity);
  END LOOP;

  INSERT INTO public.orders (
    student_id, restaurant_id, total, service_fee, pickup_time, notes, payment_proof_url
  )
  VALUES (
    _student_id, _restaurant_id, _subtotal + _service_fee, _service_fee,
    _pickup_time, NULLIF(btrim(_notes), ''), _payment_proof_url
  )
  RETURNING id INTO _order_id;

  INSERT INTO public.order_items (order_id, menu_item_id, item_name, unit_price, quantity)
  SELECT
    _order_id, menu_item.id, menu_item.name, menu_item.price, requested.quantity
  FROM jsonb_to_recordset(_items) AS requested(menu_item_id uuid, quantity integer)
  JOIN public.menu_items AS menu_item
    ON menu_item.id = requested.menu_item_id
   AND menu_item.restaurant_id = _restaurant_id;

  RETURN _order_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.place_student_order(uuid, jsonb, timestamptz, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.place_student_order(uuid, jsonb, timestamptz, text, text) TO authenticated;
