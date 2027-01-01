-- Twinkling Treats: customer-independent quick pricing desk and add-on catalogue.
begin;
create table if not exists public.pricing_addons (
 id uuid primary key default gen_random_uuid(),
 name text not null,
 description text,
 price_paise integer not null default 0 check(price_paise>=0),
 active boolean not null default true,
 sort_order integer not null default 0,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create unique index if not exists pricing_addons_name_idx on public.pricing_addons(lower(trim(name)));
alter table public.pricing_addons enable row level security;
drop policy if exists pricing_addons_staff_read on public.pricing_addons;
create policy pricing_addons_staff_read on public.pricing_addons for select to authenticated
 using(public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
drop policy if exists pricing_addons_admin_manage on public.pricing_addons;
create policy pricing_addons_admin_manage on public.pricing_addons for all to authenticated
 using(public.has_role(array['super_admin','admin']::public.app_role[]))
 with check(public.has_role(array['super_admin','admin']::public.app_role[]));
grant select,insert,update,delete on public.pricing_addons to authenticated;

create table if not exists public.quick_price_quotes (
 id uuid primary key default gen_random_uuid(),
 quote_number text not null unique,
 description text not null,
 recipe_id uuid references public.recipes(id) on delete set null,
 recipe_cost_snapshot jsonb not null,
 addons_snapshot jsonb not null default '[]'::jsonb,
 quantity integer not null default 1 check(quantity between 1 and 100),
 unit_price_paise integer not null check(unit_price_paise>=0),
 addons_total_paise integer not null default 0 check(addons_total_paise>=0),
 total_paise integer not null check(total_paise>=0),
 status text not null default 'draft' check(status in ('draft','approved','cancelled')),
 customer_name text,
 customer_phone text,
 valid_until date,
 approved_by uuid references auth.users(id) on delete set null,
 approved_at timestamptz,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now()
);
create index if not exists quick_price_quotes_created_idx on public.quick_price_quotes(created_at desc);
alter table public.quick_price_quotes enable row level security;
drop policy if exists quick_price_quotes_staff_manage on public.quick_price_quotes;
create policy quick_price_quotes_staff_manage on public.quick_price_quotes for all to authenticated
 using(public.has_role(array['super_admin','admin','order_manager']::public.app_role[]))
 with check(public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
grant select,insert,update on public.quick_price_quotes to authenticated;

-- Seed common add-ons only when absent; prices are deliberately zero until verified by the bakery.
insert into public.pricing_addons(name,description,price_paise,sort_order)
values
 ('Extra chocolate ganache','Additional ganache layer or topping',0,10),
 ('Fresh fruit topping','Seasonal fresh fruit decoration',0,20),
 ('Custom cake topper','Personalised topper',0,30),
 ('Printed photo','Edible printed photograph',0,40),
 ('Premium chocolate decoration','Handcrafted chocolate decoration',0,50),
 ('Extra cream filling','Additional cream filling',0,60),
 ('Premium packaging','Upgraded gift packaging',0,70)
on conflict do nothing;

-- Approval is enforced in the database as well as the interface.
create or replace function public.guard_quick_price_quote()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 if tg_op='UPDATE' and old.status='approved' then
   raise exception 'Approved quick prices are immutable; create a new price snapshot instead';
 end if;
 if new.status='approved' then
   if not public.has_role(array['super_admin','admin']::public.app_role[]) then
     raise exception 'Only an administrator can approve a quick price';
   end if;
   new.approved_by:=auth.uid();
   new.approved_at:=coalesce(new.approved_at,now());
 end if;
 return new;
end;
$$;
drop trigger if exists quick_price_quote_guard on public.quick_price_quotes;
create trigger quick_price_quote_guard before insert or update on public.quick_price_quotes
for each row execute function public.guard_quick_price_quote();
revoke all on function public.guard_quick_price_quote() from public,anon,authenticated;

commit;
