-- Twinkling Treats Phase 6: inventory controls and coupon foundation.
-- Apply after migrations 001-005. Checkout coupon validation/redemption is a later integration step.
begin;

alter table public.product_variants
  add column if not exists track_inventory boolean not null default false,
  add column if not exists stock_quantity integer not null default 0 check (stock_quantity >= 0),
  add column if not exists low_stock_threshold integer not null default 3 check (low_stock_threshold >= 0);

create table public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  variant_id uuid not null references public.product_variants(id) on delete cascade,
  quantity_change integer not null check (quantity_change <> 0),
  quantity_after integer not null check (quantity_after >= 0),
  reason text not null check (char_length(trim(reason)) between 2 and 240),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index inventory_movements_variant_created_idx
  on public.inventory_movements(variant_id, created_at desc);
alter table public.inventory_movements enable row level security;
create policy "inventory_movements_staff_read"
  on public.inventory_movements for select to authenticated
  using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
grant select on public.inventory_movements to authenticated;

create or replace function public.admin_adjust_inventory(
  p_variant_id uuid, p_quantity_change integer, p_reason text
) returns integer
language plpgsql security definer set search_path=''
as $$
declare v_stock integer; v_next integer;
begin
  if not public.has_role(array['super_admin','admin','order_manager']::public.app_role[]) then
    raise exception 'Not authorized';
  end if;
  if p_quantity_change is null or p_quantity_change = 0 then
    raise exception 'Quantity change must not be zero';
  end if;
  if char_length(trim(coalesce(p_reason,''))) not between 2 and 240 then
    raise exception 'Enter a reason between 2 and 240 characters';
  end if;
  select stock_quantity into v_stock
    from public.product_variants where id=p_variant_id and track_inventory=true for update;
  if not found then raise exception 'Tracked variant not found'; end if;
  v_next := v_stock + p_quantity_change;
  if v_next < 0 then raise exception 'Stock cannot become negative'; end if;
  update public.product_variants set stock_quantity=v_next,updated_at=now() where id=p_variant_id;
  insert into public.inventory_movements(variant_id,quantity_change,quantity_after,reason,created_by)
    values(p_variant_id,p_quantity_change,v_next,trim(p_reason),(select auth.uid()));
  insert into public.admin_activity_logs(admin_id,action,entity_type,entity_id,metadata)
    values((select auth.uid()),'inventory.adjusted','product_variant',p_variant_id::text,
      jsonb_build_object('change',p_quantity_change,'stock_after',v_next,'reason',trim(p_reason)));
  return v_next;
end;
$$;
revoke all on function public.admin_adjust_inventory(uuid,integer,text) from public,anon;
grant execute on function public.admin_adjust_inventory(uuid,integer,text) to authenticated;

create table public.coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code = upper(trim(code)) and code ~ '^[A-Z0-9_-]{3,40}$'),
  description text,
  discount_type text not null check (discount_type in ('percentage','fixed')),
  discount_value integer not null check (discount_value > 0),
  minimum_order_paise integer not null default 0 check (minimum_order_paise >= 0),
  maximum_discount_paise integer check (maximum_discount_paise is null or maximum_discount_paise > 0),
  usage_limit integer check (usage_limit is null or usage_limit > 0),
  per_customer_limit integer not null default 1 check (per_customer_limit > 0),
  starts_at timestamptz,
  ends_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at),
  check (discount_type <> 'percentage' or discount_value <= 100)
);
create index coupons_active_window_idx on public.coupons(active,starts_at,ends_at);
alter table public.coupons enable row level security;
create policy "coupons_admin_manage"
  on public.coupons for all to authenticated
  using (public.has_role(array['super_admin','admin']::public.app_role[]))
  with check (public.has_role(array['super_admin','admin']::public.app_role[]));
grant select,insert,update,delete on public.coupons to authenticated;

create table public.coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  coupon_id uuid not null references public.coupons(id) on delete restrict,
  order_id uuid not null unique references public.orders(id) on delete restrict,
  customer_id uuid not null references public.customers(id) on delete restrict,
  discount_paise integer not null check (discount_paise > 0),
  redeemed_at timestamptz not null default now()
);
create index coupon_redemptions_coupon_customer_idx
  on public.coupon_redemptions(coupon_id,customer_id);
alter table public.coupon_redemptions enable row level security;
create policy "coupon_redemptions_staff_read"
  on public.coupon_redemptions for select to authenticated
  using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
grant select on public.coupon_redemptions to authenticated;

commit;
