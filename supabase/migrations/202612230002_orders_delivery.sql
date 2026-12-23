-- Twinkling Treats — Phase 2: orders, guest tracking metadata, and delivery rules
-- Review and test in a separate Supabase project before applying to production.
-- Public/guest order creation is intentionally NOT granted through table policies;
-- it must be implemented by a validated server-side Edge Function.

begin;

create type public.order_status as enum (
  'new', 'confirmed', 'preparing', 'ready',
  'out_for_delivery', 'delivered', 'cancelled'
);

create type public.payment_status as enum (
  'pending', 'partially_paid', 'paid', 'failed', 'partially_refunded', 'refunded'
);

create type public.payment_kind as enum ('full', 'custom_cake_deposit', 'balance', 'refund');

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  phone_e164 text not null,
  email text,
  marketing_consent boolean not null default false,
  marketing_consent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (phone_e164),
  check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  check (not marketing_consent or marketing_consent_at is not null)
);

create table public.delivery_zones (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  pin_code text not null unique check (pin_code ~ '^[1-9][0-9]{5}$'),
  delivery_fee_paise integer not null default 0 check (delivery_fee_paise >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.delivery_blackout_dates (
  delivery_date date primary key,
  reason text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.order_settings (
  id smallint primary key default 1 check (id = 1),
  custom_cake_deposit_percent integer not null default 50
    check (custom_cake_deposit_percent between 1 and 99),
  minimum_lead_hours integer not null default 24
    check (minimum_lead_hours between 0 and 720),
  max_days_in_advance integer not null default 60
    check (max_days_in_advance between 1 and 365),
  updated_at timestamptz not null default now()
);

insert into public.order_settings (id) values (1) on conflict (id) do nothing;

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number bigint generated always as identity unique,
  customer_id uuid not null references public.customers(id),
  customer_name_snapshot text not null,
  customer_phone_snapshot text not null,
  customer_email_snapshot text,
  delivery_zone_id uuid references public.delivery_zones(id) on delete set null,
  delivery_pin_code text not null check (delivery_pin_code ~ '^[1-9][0-9]{5}$'),
  delivery_address text not null,
  delivery_landmark text,
  delivery_date date not null,
  delivery_window text,
  order_status public.order_status not null default 'new',
  payment_status public.payment_status not null default 'pending',
  is_custom_cake boolean not null default false,
  subtotal_paise integer not null check (subtotal_paise >= 0),
  discount_paise integer not null default 0 check (discount_paise >= 0),
  delivery_fee_paise integer not null default 0 check (delivery_fee_paise >= 0),
  total_paise integer not null check (total_paise >= 0),
  amount_due_paise integer not null check (amount_due_paise >= 0),
  customer_note text,
  admin_note text,
  tracking_token_hash text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (discount_paise <= subtotal_paise),
  check (total_paise = subtotal_paise - discount_paise + delivery_fee_paise),
  check (amount_due_paise <= total_paise)
);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  variant_id uuid references public.product_variants(id) on delete set null,
  product_name_snapshot text not null,
  variant_label_snapshot text,
  unit_price_paise integer not null check (unit_price_paise >= 0),
  quantity integer not null check (quantity between 1 and 100),
  line_total_paise integer not null check (line_total_paise = unit_price_paise * quantity),
  created_at timestamptz not null default now()
);

create table public.order_status_history (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  previous_status public.order_status,
  new_status public.order_status not null,
  changed_by uuid references auth.users(id) on delete set null,
  note text,
  created_at timestamptz not null default now()
);

create table public.order_notes (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  note text not null,
  created_at timestamptz not null default now()
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  kind public.payment_kind not null,
  provider text not null default 'razorpay',
  provider_order_id text,
  provider_payment_id text unique,
  amount_paise integer not null check (amount_paise > 0),
  status public.payment_status not null default 'pending',
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.payment_webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'razorpay',
  provider_event_id text not null unique,
  event_type text not null,
  payload jsonb not null,
  processed_at timestamptz,
  processing_error text,
  created_at timestamptz not null default now()
);

create table public.admin_activity_logs (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index orders_created_idx on public.orders (created_at desc);
create index orders_delivery_date_idx on public.orders (delivery_date, order_status);
create index orders_customer_idx on public.orders (customer_id, created_at desc);
create index order_items_order_idx on public.order_items (order_id);
create index order_history_order_idx on public.order_status_history (order_id, created_at);
create index payments_order_idx on public.payments (order_id, created_at desc);
create index customers_name_idx on public.customers (full_name);

alter table public.customers enable row level security;
alter table public.delivery_zones enable row level security;
alter table public.delivery_blackout_dates enable row level security;
alter table public.order_settings enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_status_history enable row level security;
alter table public.order_notes enable row level security;
alter table public.payments enable row level security;
alter table public.payment_webhook_events enable row level security;
alter table public.admin_activity_logs enable row level security;

-- Only authorized staff can access CRM, orders, payments, and audit records.
create policy "customers_staff_read"
on public.customers for select to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));

create policy "customers_staff_manage"
on public.customers for all to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]))
with check (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));

create policy "delivery_zones_public_active_read"
on public.delivery_zones for select to anon, authenticated
using (active or public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));

create policy "delivery_zones_staff_manage"
on public.delivery_zones for all to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]))
with check (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));

create policy "blackout_dates_public_active_read"
on public.delivery_blackout_dates for select to anon, authenticated
using (active or public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));

create policy "blackout_dates_staff_manage"
on public.delivery_blackout_dates for all to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]))
with check (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));

create policy "order_settings_public_read"
on public.order_settings for select to anon, authenticated
using (true);

create policy "order_settings_admin_manage"
on public.order_settings for all to authenticated
using (public.has_role(array['super_admin','admin']::public.app_role[]))
with check (public.has_role(array['super_admin','admin']::public.app_role[]));

create policy "orders_staff_read"
on public.orders for select to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));

create policy "orders_staff_update"
on public.orders for update to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]))
with check (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));

create policy "order_items_staff_read"
on public.order_items for select to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));

create policy "order_history_staff_read"
on public.order_status_history for select to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));

create policy "order_notes_staff_read"
on public.order_notes for select to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));

create policy "order_notes_staff_insert"
on public.order_notes for insert to authenticated
with check (
  public.has_role(array['super_admin','admin','order_manager']::public.app_role[])
  and author_id = (select auth.uid())
);

create policy "payments_staff_read"
on public.payments for select to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));

create policy "webhook_events_super_admin_read"
on public.payment_webhook_events for select to authenticated
using (public.has_role(array['super_admin','admin']::public.app_role[]));

create policy "audit_logs_admin_read"
on public.admin_activity_logs for select to authenticated
using (public.has_role(array['super_admin','admin']::public.app_role[]));

-- No anon/authenticated insert policies exist for orders, order_items, payments,
-- webhook events, order history, or audit logs. Edge Functions using server-side
-- credentials must validate all inputs, calculate totals from DB prices, and
-- write these records transactionally.

grant select on public.delivery_zones, public.delivery_blackout_dates, public.order_settings to anon, authenticated;
grant select, insert, update on public.customers to authenticated;
grant select, update on public.orders to authenticated;
grant select on public.order_items, public.order_status_history, public.payments,
  public.payment_webhook_events, public.admin_activity_logs to authenticated;
grant select, insert on public.order_notes to authenticated;
grant insert, update, delete on public.delivery_zones, public.delivery_blackout_dates to authenticated;
grant update on public.order_settings to authenticated;

commit;
