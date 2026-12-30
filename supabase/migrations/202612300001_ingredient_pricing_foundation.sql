-- Twinkling Treats: ingredient master, supplier rates and recipe costing foundation.
-- All money is integer paise. Ingredient quantities use a declared base unit (g, ml or each).
begin;

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 140),
  phone text,
  email text,
  website text,
  notes text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index suppliers_name_unique on public.suppliers(lower(trim(name)));
alter table public.suppliers enable row level security;
create policy "suppliers_staff_manage" on public.suppliers for all to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]))
with check (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
grant select,insert,update,delete on public.suppliers to authenticated;

create table public.ingredients (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 140),
  category text not null default 'Other',
  base_unit text not null check (base_unit in ('g','ml','each')),
  current_unit_cost_paise numeric(14,4) not null default 0 check (current_unit_cost_paise>=0),
  current_supplier_id uuid references public.suppliers(id) on delete set null,
  current_rate_date date,
  low_stock_threshold numeric(14,3) not null default 0 check (low_stock_threshold>=0),
  stock_quantity numeric(14,3) not null default 0 check (stock_quantity>=0),
  active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index ingredients_name_unique on public.ingredients(lower(trim(name)));
create index ingredients_active_name_idx on public.ingredients(active,name);
alter table public.ingredients enable row level security;
create policy "ingredients_staff_manage" on public.ingredients for all to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]))
with check (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
grant select,insert,update,delete on public.ingredients to authenticated;

create table public.ingredient_rate_history (
  id uuid primary key default gen_random_uuid(),
  ingredient_id uuid not null references public.ingredients(id) on delete restrict,
  supplier_id uuid references public.suppliers(id) on delete set null,
  purchase_pack_label text not null,
  pack_quantity_base numeric(14,3) not null check (pack_quantity_base>0),
  pack_price_paise integer not null check (pack_price_paise>=0),
  unit_cost_paise numeric(14,4) generated always as (pack_price_paise::numeric/pack_quantity_base) stored,
  effective_date date not null default (now() at time zone 'Asia/Kolkata')::date,
  source text not null default 'manual' check (source in ('manual','purchase_invoice','market_reference','import')),
  approved boolean not null default true,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index ingredient_rates_history_idx on public.ingredient_rate_history(ingredient_id,effective_date desc,created_at desc);
alter table public.ingredient_rate_history enable row level security;
create policy "ingredient_rates_staff_read" on public.ingredient_rate_history for select to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
create policy "ingredient_rates_admin_insert" on public.ingredient_rate_history for insert to authenticated
with check (public.has_role(array['super_admin','admin']::public.app_role[]));
grant select,insert on public.ingredient_rate_history to authenticated;

create table public.ingredient_stock_movements (
  id uuid primary key default gen_random_uuid(),
  ingredient_id uuid not null references public.ingredients(id) on delete restrict,
  quantity_change numeric(14,3) not null check (quantity_change<>0),
  quantity_after numeric(14,3) not null check (quantity_after>=0),
  movement_type text not null check (movement_type in ('purchase','usage','wastage','adjustment','opening')),
  reference_note text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index ingredient_stock_movements_idx on public.ingredient_stock_movements(ingredient_id,created_at desc);
alter table public.ingredient_stock_movements enable row level security;
create policy "ingredient_stock_staff_read" on public.ingredient_stock_movements for select to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
grant select on public.ingredient_stock_movements to authenticated;

create table public.recipes (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  variant_id uuid references public.product_variants(id) on delete cascade,
  name text not null,
  yield_quantity numeric(12,3) not null default 1 check (yield_quantity>0),
  yield_unit text not null default 'cake',
  active boolean not null default true,
  version integer not null default 1 check (version>0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index recipes_product_variant_name_idx on public.recipes(product_id,coalesce(variant_id,'00000000-0000-0000-0000-000000000000'::uuid),lower(trim(name)));
alter table public.recipes enable row level security;
create policy "recipes_staff_manage" on public.recipes for all to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]))
with check (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
grant select,insert,update,delete on public.recipes to authenticated;

create table public.recipe_ingredients (
  id uuid primary key default gen_random_uuid(),
  recipe_id uuid not null references public.recipes(id) on delete cascade,
  ingredient_id uuid not null references public.ingredients(id) on delete restrict,
  quantity_base numeric(14,3) not null check (quantity_base>0),
  preparation_waste_percent numeric(5,2) not null default 0 check (preparation_waste_percent between 0 and 100),
  notes text,
  unique(recipe_id,ingredient_id)
);
alter table public.recipe_ingredients enable row level security;
create policy "recipe_ingredients_staff_manage" on public.recipe_ingredients for all to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]))
with check (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
grant select,insert,update,delete on public.recipe_ingredients to authenticated;

create table public.pricing_settings (
  id boolean primary key default true check (id=true),
  labour_cost_paise integer not null default 0 check (labour_cost_paise>=0),
  overhead_percent numeric(5,2) not null default 0 check (overhead_percent between 0 and 100),
  wastage_percent numeric(5,2) not null default 0 check (wastage_percent between 0 and 100),
  target_margin_percent numeric(5,2) not null default 35 check (target_margin_percent between 0 and 90),
  packaging_cost_paise integer not null default 0 check (packaging_cost_paise>=0),
  delivery_cost_paise integer not null default 0 check (delivery_cost_paise>=0),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.pricing_settings(id) values(true) on conflict(id) do nothing;
alter table public.pricing_settings enable row level security;
create policy "pricing_settings_staff_read" on public.pricing_settings for select to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
create policy "pricing_settings_admin_manage" on public.pricing_settings for all to authenticated
using (public.has_role(array['super_admin','admin']::public.app_role[]))
with check (public.has_role(array['super_admin','admin']::public.app_role[]));
grant select,insert,update on public.pricing_settings to authenticated;

-- Apply an admin-approved rate while retaining the complete previous-rate history.
create or replace function public.admin_record_ingredient_rate(
  p_ingredient_id uuid,p_supplier_id uuid,p_pack_label text,
  p_pack_quantity_base numeric,p_pack_price_paise integer,
  p_effective_date date default (now() at time zone 'Asia/Kolkata')::date,
  p_notes text default null
) returns numeric
language plpgsql security definer set search_path=''
as $$
declare v_unit_cost numeric(14,4);
begin
  if not public.has_role(array['super_admin','admin']::public.app_role[]) then raise exception 'Not authorized'; end if;
  if p_pack_quantity_base is null or p_pack_quantity_base<=0 or p_pack_price_paise is null or p_pack_price_paise<0 then raise exception 'Invalid pack quantity or price'; end if;
  if char_length(trim(coalesce(p_pack_label,''))) not between 1 and 120 then raise exception 'Enter a purchase pack description'; end if;
  if not exists(select 1 from public.ingredients where id=p_ingredient_id) then raise exception 'Ingredient not found'; end if;
  if p_supplier_id is not null and not exists(select 1 from public.suppliers where id=p_supplier_id and active) then raise exception 'Supplier not found or inactive'; end if;
  insert into public.ingredient_rate_history(ingredient_id,supplier_id,purchase_pack_label,pack_quantity_base,pack_price_paise,effective_date,source,approved,notes,created_by)
  values(p_ingredient_id,p_supplier_id,trim(p_pack_label),p_pack_quantity_base,p_pack_price_paise,coalesce(p_effective_date,(now() at time zone 'Asia/Kolkata')::date),'manual',true,p_notes,(select auth.uid()))
  returning unit_cost_paise into v_unit_cost;
  update public.ingredients set current_unit_cost_paise=v_unit_cost,current_supplier_id=p_supplier_id,current_rate_date=coalesce(p_effective_date,(now() at time zone 'Asia/Kolkata')::date),updated_at=now() where id=p_ingredient_id;
  return v_unit_cost;
end;
$$;
revoke all on function public.admin_record_ingredient_rate(uuid,uuid,text,numeric,integer,date,text) from public,anon;
grant execute on function public.admin_record_ingredient_rate(uuid,uuid,text,numeric,integer,date,text) to authenticated;

-- Cost preview uses the current approved ingredient rates and recipe quantities.
create or replace function public.admin_calculate_recipe_cost(p_recipe_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare v_recipe public.recipes%rowtype; v_settings public.pricing_settings%rowtype;
  v_ingredients jsonb; v_ingredient_cost numeric(14,2); v_base numeric(14,2);
  v_overhead numeric(14,2); v_wastage numeric(14,2); v_total numeric(14,2); v_price numeric(14,2); v_unit_cost numeric(14,2);
begin
  if not public.has_role(array['super_admin','admin','order_manager']::public.app_role[]) then raise exception 'Not authorized'; end if;
  select * into v_recipe from public.recipes where id=p_recipe_id and active;
  if not found then raise exception 'Active recipe not found'; end if;
  select * into v_settings from public.pricing_settings where id=true;
  select coalesce(sum(ri.quantity_base*(1+ri.preparation_waste_percent/100)*i.current_unit_cost_paise),0),
    coalesce(jsonb_agg(jsonb_build_object('ingredient_id',i.id,'ingredient',i.name,'unit',i.base_unit,'quantity',ri.quantity_base,'waste_percent',ri.preparation_waste_percent,'unit_cost_paise',i.current_unit_cost_paise,'line_cost_paise',round(ri.quantity_base*(1+ri.preparation_waste_percent/100)*i.current_unit_cost_paise,2))),'[]'::jsonb)
  into v_ingredient_cost,v_ingredients
  from public.recipe_ingredients ri join public.ingredients i on i.id=ri.ingredient_id
  where ri.recipe_id=p_recipe_id and i.active;
  if jsonb_array_length(v_ingredients)=0 then raise exception 'Add ingredients to this recipe before costing'; end if;
  v_base:=v_ingredient_cost+v_settings.labour_cost_paise+v_settings.packaging_cost_paise;
  v_overhead:=round(v_base*v_settings.overhead_percent/100,2);
  v_wastage:=round((v_base+v_overhead)*v_settings.wastage_percent/100,2);
  v_total:=v_base+v_overhead+v_wastage;
  v_price:=case when v_settings.target_margin_percent>=100 then v_total else round(v_total/(1-v_settings.target_margin_percent/100),2) end;
  return jsonb_build_object('recipe_id',p_recipe_id,'recipe_name',v_recipe.name,'yield_quantity',v_recipe.yield_quantity,'yield_unit',v_recipe.yield_unit,'ingredient_cost_paise',v_ingredient_cost,'labour_cost_paise',v_settings.labour_cost_paise,'packaging_cost_paise',v_settings.packaging_cost_paise,'overhead_paise',v_overhead,'wastage_paise',v_wastage,'total_cost_paise',v_total,'target_margin_percent',v_settings.target_margin_percent,'suggested_price_paise',v_price,'ingredients',v_ingredients);
end;
$$;
revoke all on function public.admin_calculate_recipe_cost(uuid) from public,anon;
grant execute on function public.admin_calculate_recipe_cost(uuid) to authenticated;

commit;
