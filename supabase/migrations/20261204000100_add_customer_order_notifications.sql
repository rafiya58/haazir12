CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN (
    'order_placed',
    'order_accepted',
    'order_ready',
    'order_completed',
    'order_cancelled'
  )),
  title text NOT NULL,
  message text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notifications_order_type_unique UNIQUE (order_id, type)
);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
CREATE INDEX notifications_user_created_at_idx
  ON public.notifications (user_id, created_at DESC);

CREATE POLICY "users view own notifications" ON public.notifications
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "users mark own notifications read" ON public.notifications
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

REVOKE ALL ON public.notifications FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.notifications TO authenticated;
GRANT UPDATE (read_at) ON public.notifications TO authenticated;

CREATE TABLE public.order_notification_email_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  notification_type text NOT NULL CHECK (notification_type IN ('order_accepted', 'order_ready')),
  delivery_status text NOT NULL DEFAULT 'pending'
    CHECK (delivery_status IN ('pending', 'sending', 'sent', 'failed')),
  attempt_count integer NOT NULL DEFAULT 0,
  claimed_at timestamptz,
  sent_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT order_notification_email_outbox_unique UNIQUE (order_id, notification_type)
);

ALTER TABLE public.order_notification_email_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_notification_email_outbox FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.order_notification_email_outbox TO service_role;

CREATE OR REPLACE FUNCTION public.claim_order_notification_email(_outbox_id uuid)
RETURNS TABLE (id uuid, order_id uuid, notification_type text)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.order_notification_email_outbox AS outbox
  SET delivery_status = 'sending',
      attempt_count = outbox.attempt_count + 1,
      claimed_at = now(),
      last_error = NULL
  WHERE outbox.id = _outbox_id
    AND (
      outbox.delivery_status IN ('pending', 'failed')
      OR (
        outbox.delivery_status = 'sending'
        AND outbox.claimed_at < now() - interval '10 minutes'
      )
    )
  RETURNING outbox.id, outbox.order_id, outbox.notification_type;
$$;

REVOKE ALL ON FUNCTION public.claim_order_notification_email(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_order_notification_email(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.notify_order_placed(_order_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _order public.orders%ROWTYPE;
  _restaurant_name text;
  _items jsonb;
  _item_summary text;
BEGIN
  SELECT * INTO _order
  FROM public.orders
  WHERE id = _order_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT name INTO _restaurant_name
  FROM public.restaurants
  WHERE id = _order.restaurant_id;

  SELECT
    COALESCE(
      jsonb_agg(jsonb_build_object(
        'name', item.item_name,
        'quantity', item.quantity,
        'unit_price', item.unit_price
      ) ORDER BY item.item_name),
      '[]'::jsonb
    ),
    string_agg(format('%s x %s', item.quantity, item.item_name), ', ' ORDER BY item.item_name)
  INTO _items, _item_summary
  FROM public.order_items AS item
  WHERE item.order_id = _order.id;

  INSERT INTO public.notifications (user_id, order_id, type, title, message, data)
  VALUES (
    _order.student_id,
    _order.id,
    'order_placed',
    'Order placed',
    format(
      'Order #%s at %s: %s. Total: Rs %s. Pickup: %s.',
      _order.id,
      COALESCE(_restaurant_name, 'Restaurant'),
      COALESCE(_item_summary, 'items saved'),
      to_char(_order.total, 'FM999999990.00'),
      COALESCE(to_char(_order.pickup_time AT TIME ZONE 'Asia/Karachi', 'YYYY-MM-DD HH24:MI'), 'time to be confirmed')
    ),
    jsonb_build_object(
      'order_id', _order.id,
      'restaurant_name', COALESCE(_restaurant_name, 'Restaurant'),
      'items', _items,
      'total', _order.total,
      'pickup_time', _order.pickup_time
    )
  )
  ON CONFLICT (order_id, type) DO NOTHING;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Could not create order placed notification for order %: %', _order_id, SQLERRM;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.notify_order_placed(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.notify_order_status_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _type text;
  _title text;
  _message text;
  _restaurant_name text;
BEGIN
  SELECT name INTO _restaurant_name
  FROM public.restaurants
  WHERE id = NEW.restaurant_id;

  CASE NEW.status::text
    WHEN 'preparing' THEN
      _type := 'order_accepted';
      _title := 'Order accepted';
      _message := format('Order #%s was accepted by %s and is being prepared.', NEW.id, COALESCE(_restaurant_name, 'the restaurant'));
    WHEN 'ready' THEN
      _type := 'order_ready';
      _title := 'Order ready for pickup';
      _message := format('Order #%s from %s is ready for pickup.', NEW.id, COALESCE(_restaurant_name, 'the restaurant'));
    WHEN 'completed' THEN
      _type := 'order_completed';
      _title := 'Order picked up';
      _message := format('Order #%s from %s has been marked as picked up.', NEW.id, COALESCE(_restaurant_name, 'the restaurant'));
    WHEN 'cancelled' THEN
      _type := 'order_cancelled';
      _title := 'Order cancelled';
      _message := format('Order #%s from %s was cancelled. Please contact the restaurant if you need help.', NEW.id, COALESCE(_restaurant_name, 'the restaurant'));
    ELSE
      RETURN NEW;
  END CASE;

  BEGIN
    INSERT INTO public.notifications (user_id, order_id, type, title, message, data)
    VALUES (
      NEW.student_id,
      NEW.id,
      _type,
      _title,
      _message,
      jsonb_build_object(
        'order_id', NEW.id,
        'status', NEW.status::text,
        'restaurant_name', COALESCE(_restaurant_name, 'Restaurant'),
        'pickup_time', NEW.pickup_time
      )
    )
    ON CONFLICT (order_id, type) DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Could not create in-app status notification for order %: %', NEW.id, SQLERRM;
  END;

  IF NEW.status IN ('preparing', 'ready') THEN
    BEGIN
      INSERT INTO public.order_notification_email_outbox (order_id, notification_type)
      VALUES (
        NEW.id,
        CASE NEW.status::text
          WHEN 'preparing' THEN 'order_accepted'
          WHEN 'ready' THEN 'order_ready'
        END
      )
      ON CONFLICT (order_id, notification_type) DO NOTHING;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'Could not queue status email for order %: %', NEW.id, SQLERRM;
    END;
  END IF;

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Could not create status notification for order %: %', NEW.id, SQLERRM;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.notify_order_status_change() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER notify_customer_order_status_change
AFTER UPDATE OF status ON public.orders
FOR EACH ROW
WHEN (OLD.status IS DISTINCT FROM NEW.status)
EXECUTE FUNCTION public.notify_order_status_change();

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
    '/storage/v1/object/public/payment-proofs/(' || _student_id::text || '/[^/?]+)$'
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

  PERFORM public.notify_order_placed(_order_id);

  RETURN _order_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.place_student_order(uuid, jsonb, timestamptz, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.place_student_order(uuid, jsonb, timestamptz, text, text) TO authenticated;

ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
ALTER TABLE public.notifications REPLICA IDENTITY FULL;
