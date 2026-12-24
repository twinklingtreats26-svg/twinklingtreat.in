-- Reserve tracked inventory when an order is confirmed; release it on cancellation.
-- Apply after 202612230006_inventory_and_coupons.sql and 202612240001_quotation_workflow.sql.
begin;

alter table public.inventory_movements
  add column if not exists order_id uuid references public.orders(id) on delete set null;

create unique index if not exists inventory_movements_order_variant_reason_uq
  on public.inventory_movements(order_id, variant_id, reason)
  where order_id is not null;

create or replace function public.admin_transition_order(
  p_order_id uuid,
  p_new_status public.order_status,
  p_note text default null,
  p_actor uuid default null
) returns void
language plpgsql
security definer
set search_path=''
as $$
declare
  v_previous public.order_status;
  v_payment_status public.payment_status;
  v_item record;
  v_next_stock integer;
begin
  select order_status, payment_status into v_previous, v_payment_status
  from public.orders
  where id=p_order_id
  for update;

  if not found then raise exception 'Order not found'; end if;
  if v_previous in ('cancelled','delivered') then
    raise exception 'This order is already in a final state';
  end if;

  if not (
    (v_previous='new' and p_new_status in ('confirmed','cancelled')) or
    (v_previous='confirmed' and p_new_status in ('preparing','cancelled')) or
    (v_previous='preparing' and p_new_status in ('ready','cancelled')) or
    (v_previous='ready' and p_new_status in ('out_for_delivery','delivered')) or
    (v_previous='out_for_delivery' and p_new_status='delivered')
  ) then
    raise exception 'Invalid order status transition';
  end if;

  -- Reserve stock atomically at confirmation. Any insufficient-stock error
  -- rolls back the whole status transition and all stock movements.
  if v_previous='new' and p_new_status='confirmed' then
    for v_item in
      select pv.id as variant_id, pv.stock_quantity, oi.quantity
      from public.order_items oi
      join public.product_variants pv on pv.id=oi.variant_id
      where oi.order_id=p_order_id and pv.track_inventory=true
      order by pv.id
      for update of pv
    loop
      if v_item.stock_quantity < v_item.quantity then
        raise exception 'Insufficient stock for one or more order items';
      end if;

      v_next_stock := v_item.stock_quantity - v_item.quantity;
      update public.product_variants
      set stock_quantity=v_next_stock, updated_at=now()
      where id=v_item.variant_id;

      insert into public.inventory_movements(
        variant_id, order_id, quantity_change, quantity_after, reason, created_by
      ) values (
        v_item.variant_id, p_order_id, -v_item.quantity, v_next_stock,
        'Order confirmation reservation', p_actor
      );
    end loop;
  end if;

  -- Return only stock that this order actually reserved. This also works if
  -- the variant's track_inventory flag was changed after the order was confirmed.
  if p_new_status='cancelled' and v_previous in ('confirmed','preparing') then
    for v_item in
      select pv.id as variant_id, pv.stock_quantity, im.quantity_change
      from public.inventory_movements im
      join public.product_variants pv on pv.id=im.variant_id
      where im.order_id=p_order_id
        and im.reason='Order confirmation reservation'
        and im.quantity_change < 0
      order by pv.id
      for update of pv
    loop
      v_next_stock := v_item.stock_quantity + abs(v_item.quantity_change);
      update public.product_variants
      set stock_quantity=v_next_stock, updated_at=now()
      where id=v_item.variant_id;

      insert into public.inventory_movements(
        variant_id, order_id, quantity_change, quantity_after, reason, created_by
      ) values (
        v_item.variant_id, p_order_id, abs(v_item.quantity_change), v_next_stock,
        'Order cancellation release', p_actor
      );
    end loop;
  end if;

  -- Release a reserved coupon if an unpaid/failed order is cancelled.
  if p_new_status='cancelled' and v_payment_status in ('pending','failed') then
    delete from public.coupon_redemptions where order_id=p_order_id;
  end if;

  update public.orders
  set order_status=p_new_status, updated_at=now()
  where id=p_order_id;

  insert into public.order_status_history(
    order_id, previous_status, new_status, changed_by, note
  ) values (
    p_order_id, v_previous, p_new_status, p_actor,
    nullif(left(coalesce(p_note,''),1000),'')
  );

  insert into public.admin_activity_logs(
    admin_id, action, entity_type, entity_id, metadata
  ) values (
    p_actor, 'order.status_changed', 'order', p_order_id::text,
    jsonb_build_object('from',v_previous,'to',p_new_status)
  );
end;
$$;

revoke all on function public.admin_transition_order(uuid,public.order_status,text,uuid)
  from public, anon, authenticated;
grant execute on function public.admin_transition_order(uuid,public.order_status,text,uuid)
  to service_role;

commit;
