-- Twinkling Treats Phase 4: secure checkout primitives, CRM enquiries and atomic order transitions.
-- Apply after migrations 001-003. Guest writes are performed only by Edge Functions using service role.
begin;

create type public.enquiry_status as enum ('new','contacted','quoted','converted','closed');

create table public.customer_enquiries (
  id uuid primary key default gen_random_uuid(),
  customer_name text not null,
  phone text not null,
  email text,
  enquiry_type text not null check (enquiry_type in ('general','custom_cake','collaboration')),
  occasion text,
  preferred_date date,
  details text not null,
  status public.enquiry_status not null default 'new',
  assigned_to uuid references auth.users(id) on delete set null,
  internal_note text,
  consent_to_contact boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index customer_enquiries_created_idx on public.customer_enquiries(created_at desc);
alter table public.customer_enquiries enable row level security;
create policy "enquiries_staff_read" on public.customer_enquiries for select to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
create policy "enquiries_staff_manage" on public.customer_enquiries for all to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]))
with check (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
grant select,insert,update on public.customer_enquiries to authenticated;

-- Restrict direct order status writes. A service-role Edge Function calls the RPC below.
drop policy if exists "orders_staff_update" on public.orders;
revoke update on public.orders from authenticated;

create or replace function public.admin_transition_order(
  p_order_id uuid, p_new_status public.order_status, p_note text default null, p_actor uuid default null
) returns void
language plpgsql security definer set search_path=''
as $$
declare v_previous public.order_status;
begin
  select order_status into v_previous from public.orders where id=p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_previous = 'cancelled' or v_previous = 'delivered' then
    raise exception 'This order is already in a final state';
  end if;
  if not (
    (v_previous='new' and p_new_status in ('confirmed','cancelled')) or
    (v_previous='confirmed' and p_new_status in ('preparing','cancelled')) or
    (v_previous='preparing' and p_new_status in ('ready','cancelled')) or
    (v_previous='ready' and p_new_status in ('out_for_delivery','delivered')) or
    (v_previous='out_for_delivery' and p_new_status='delivered')
  ) then raise exception 'Invalid order status transition'; end if;
  update public.orders set order_status=p_new_status, updated_at=now() where id=p_order_id;
  insert into public.order_status_history(order_id,previous_status,new_status,changed_by,note)
  values(p_order_id,v_previous,p_new_status,p_actor,nullif(left(coalesce(p_note,''),1000),''));
  insert into public.admin_activity_logs(admin_id,action,entity_type,entity_id,metadata)
  values(p_actor,'order.status_changed','order',p_order_id::text,jsonb_build_object('from',v_previous,'to',p_new_status));
end;
$$;
revoke all on function public.admin_transition_order(uuid,public.order_status,text,uuid) from public,anon,authenticated;
grant execute on function public.admin_transition_order(uuid,public.order_status,text,uuid) to service_role;

-- Admin can read and update delivery and settings; public sees only fields needed for checkout via a future safe endpoint.
drop policy if exists "order_settings_public_read" on public.order_settings;
revoke select on public.order_settings from anon,authenticated;
grant select on public.order_settings to authenticated;

commit;
