-- Twinkling Treats: checkout support indexes and payment reconciliation fields.
begin;
alter table public.payments add column if not exists provider_signature_verified_at timestamptz;
alter table public.orders add column if not exists tracking_token_expires_at timestamptz;
create index if not exists delivery_zones_active_pin_idx on public.delivery_zones(active,pin_code);
create index if not exists blackout_dates_active_date_idx on public.delivery_blackout_dates(active,delivery_date);
create index if not exists enquiries_status_created_idx on public.customer_enquiries(status,created_at desc);
commit;
