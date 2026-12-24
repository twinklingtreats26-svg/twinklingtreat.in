-- Link enquiries to CRM customer profiles without silently merging different people.
begin;
alter table public.customer_enquiries
  add column if not exists matched_customer_id uuid references public.customers(id) on delete set null;
alter table public.customer_enquiries
  add column if not exists updated_at timestamptz not null default now();
create index if not exists customer_enquiries_matched_customer_idx
  on public.customer_enquiries(matched_customer_id) where matched_customer_id is not null;
commit;
