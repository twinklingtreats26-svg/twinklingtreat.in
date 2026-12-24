-- Atomic daily booking capacity for guest checkout orders.
-- A limit of 0 means unlimited. Pending guest orders reserve a slot immediately;
-- cancellation releases it. Quotation requests do not consume capacity.
begin;

alter table public.order_settings
  add column if not exists max_orders_per_day integer not null default 0
  check (max_orders_per_day between 0 and 1000);

create table if not exists public.order_date_reservations (
  order_id uuid primary key references public.orders(id) on delete cascade,
  delivery_date date not null,
  created_at timestamptz not null default now()
);
create index if not exists order_date_reservations_date_idx
  on public.order_date_reservations(delivery_date);

alter table public.order_date_reservations enable row level security;
revoke all on public.order_date_reservations from public, anon, authenticated;
grant all on public.order_date_reservations to service_role;

create or replace function public.reserve_order_date_capacity(p_order_id uuid)
returns boolean
language plpgsql
security definer
set search_path=''
as $$
declare
  v_date date;
  v_status public.order_status;
  v_limit integer;
  v_reserved integer;
begin
  select delivery_date, order_status
    into v_date, v_status
    from public.orders
    where id=p_order_id;
  if not found then raise exception 'Order not found'; end if;
  if v_status='cancelled' then raise exception 'Cancelled orders cannot reserve capacity'; end if;

  -- Serialize reservations for the same calendar day across concurrent requests.
  perform pg_advisory_xact_lock(hashtext(v_date::text));

  if exists(select 1 from public.order_date_reservations where order_id=p_order_id) then
    return true;
  end if;

  select max_orders_per_day into v_limit
    from public.order_settings where id=1;
  if not found then raise exception 'Booking settings are missing'; end if;

  select count(*)::integer into v_reserved
    from public.order_date_reservations
    where delivery_date=v_date;

  if v_limit > 0 and v_reserved >= v_limit then
    return false;
  end if;

  insert into public.order_date_reservations(order_id,delivery_date)
    values(p_order_id,v_date);
  return true;
end;
$$;

revoke all on function public.reserve_order_date_capacity(uuid)
  from public, anon, authenticated;
grant execute on function public.reserve_order_date_capacity(uuid)
  to service_role;

create or replace function public.release_order_date_capacity_on_cancel()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
begin
  if new.order_status='cancelled' and old.order_status is distinct from new.order_status then
    delete from public.order_date_reservations where order_id=new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists orders_release_date_capacity_on_cancel on public.orders;
create trigger orders_release_date_capacity_on_cancel
after update of order_status on public.orders
for each row execute function public.release_order_date_capacity_on_cancel();

commit;
