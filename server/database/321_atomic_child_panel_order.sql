-- 321_atomic_child_panel_order.sql
-- Atomically debits wallet, creates child_panel record, and logs transaction in a single DB transaction.

CREATE OR REPLACE FUNCTION public.order_child_panel(
  p_user_id UUID,
  p_domain TEXT,
  p_admin_username TEXT,
  p_admin_password TEXT,
  p_price NUMERIC
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_balance NUMERIC;
  v_panel RECORD;
BEGIN
  IF p_price <= 0 THEN
    RAISE EXCEPTION 'Invalid child panel price';
  END IF;

  -- Lock and debit wallet atomically
  UPDATE public.wallets
  SET balance = balance - p_price,
      updated_at = NOW()
  WHERE user_id = p_user_id
    AND balance >= p_price
  RETURNING balance INTO v_new_balance;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Insufficient wallet balance';
  END IF;

  -- Create child panel record
  INSERT INTO public.child_panels (
    user_id, domain, admin_username, admin_password, price, status
  )
  VALUES (
    p_user_id, p_domain, p_admin_username, p_admin_password, p_price, 'Pending'
  )
  RETURNING * INTO v_panel;

  -- Record audit transaction
  INSERT INTO public.transactions (
    user_id, amount, currency, gateway, reference, type, status
  )
  VALUES (
    p_user_id, -p_price, 'GHS', 'Wallet Balance', 'cp_' || v_panel.id, 'order_charge', 'completed'
  );

  RETURN jsonb_build_object(
    'panel', to_jsonb(v_panel),
    'new_balance', v_new_balance
  );
END;
$$;
