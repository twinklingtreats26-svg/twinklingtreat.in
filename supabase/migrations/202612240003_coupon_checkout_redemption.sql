-- Validate and redeem a coupon atomically against a guest order.
-- Apply after 202612230006_inventory_and_coupons.sql.
begin;

create or replace function public.apply_coupon_to_order(
  p_order_id uuid,
  p_code text
) returns table(discount_paise integer,total_paise integer,amount_due_paise integer)
language plpgsql
security definer
set search_path=''
as $$
declare
  v_order public.orders%rowtype;
  v_coupon public.coupons%rowtype;
  v_uses integer;
  v_customer_uses integer;
  v_discount integer;
  v_total integer;
begin
  if p_code is null or char_length(trim(p_code)) not between 3 and 40 then
    raise exception 'Enter a valid coupon code';
  end if;

  select * into v_order
  from public.orders
  where id=p_order_id
  for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.order_status <> 'new' or v_order.payment_status <> 'pending' then
    raise exception 'Coupon can only be applied to a new unpaid order';
  end if;
  if exists(select 1 from public.coupon_redemptions where order_id=p_order_id) then
    raise exception 'A coupon has already been applied to this order';
  end if;

  select * into v_coupon
  from public.coupons
  where code=upper(trim(p_code))
  for update;
  if not found or not v_coupon.active then
    raise exception 'This coupon is invalid or inactive';
  end if;
  if v_coupon.starts_at is not null and v_coupon.starts_at > now() then
    raise exception 'This coupon is not active yet';
  end if;
  if v_coupon.ends_at is not null and v_coupon.ends_at <= now() then
    raise exception 'This coupon has expired';
  end if;
  if v_order.subtotal_paise < v_coupon.minimum_order_paise then
    raise exception 'The order does not meet this coupon minimum';
  end if;

  select count(*)::integer into v_uses
  from public.coupon_redemptions
  where coupon_id=v_coupon.id;
  if v_coupon.usage_limit is not null and v_uses >= v_coupon.usage_limit then
    raise exception 'This coupon has reached its usage limit';
  end if;

  select count(*)::integer into v_customer_uses
  from public.coupon_redemptions
  where coupon_id=v_coupon.id and customer_id=v_order.customer_id;
  if v_customer_uses >= v_coupon.per_customer_limit then
    raise exception 'You have already used this coupon the maximum number of times';
  end if;

  if v_coupon.discount_type='percentage' then
    v_discount := floor(v_order.subtotal_paise::numeric * v_coupon.discount_value / 100)::integer;
  else
    v_discount := v_coupon.discount_value;
  end if;
  if v_coupon.maximum_discount_paise is not null then
    v_discount := least(v_discount,v_coupon.maximum_discount_paise);
  end if;
  v_discount := least(v_discount,v_order.subtotal_paise);
  if v_discount <= 0 then raise exception 'This coupon does not provide a discount for this order'; end if;

  v_total := v_order.subtotal_paise - v_discount + v_order.delivery_fee_paise;
  update public.orders
  set discount_paise=v_discount,total_paise=v_total,amount_due_paise=v_total,updated_at=now()
  where id=p_order_id;

  insert into public.coupon_redemptions(coupon_id,order_id,customer_id,discount_paise)
  values(v_coupon.id,p_order_id,v_order.customer_id,v_discount);

  insert into public.admin_activity_logs(admin_id,action,entity_type,entity_id,metadata)
  values(null,'coupon.redeemed','order',p_order_id::text,
    jsonb_build_object('coupon_code',v_coupon.code,'discount_paise',v_discount));

  return query select v_discount,v_total,v_total;
end;
$$;

revoke all on function public.apply_coupon_to_order(uuid,text) from public,anon,authenticated;
grant execute on function public.apply_coupon_to_order(uuid,text) to service_role;

commit;
