-- Customer CRM activity timeline. Entries are append-only for staff auditability.
begin;

create table public.customer_interactions (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  interaction_type text not null check (interaction_type in ('call','whatsapp','email','in_person','order_update','quotation','other')),
  summary text not null check (char_length(trim(summary)) between 2 and 2000),
  outcome text check (outcome is null or char_length(outcome) <= 500),
  follow_up_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index customer_interactions_customer_created_idx
  on public.customer_interactions(customer_id, created_at desc);
create index customer_interactions_follow_up_idx
  on public.customer_interactions(follow_up_at)
  where follow_up_at is not null;

alter table public.customer_interactions enable row level security;
create policy "customer_interactions_staff_read"
  on public.customer_interactions for select to authenticated
  using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
create policy "customer_interactions_staff_insert"
  on public.customer_interactions for insert to authenticated
  with check (
    public.has_role(array['super_admin','admin','order_manager']::public.app_role[])
    and (created_by is null or created_by = (select auth.uid()))
  );
grant select,insert on public.customer_interactions to authenticated;

alter table public.customers
  add column if not exists tags text[] not null default '{}';
create index if not exists customers_tags_gin_idx on public.customers using gin(tags);

commit;
