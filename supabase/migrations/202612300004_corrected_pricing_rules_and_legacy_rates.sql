-- Twinkling Treats: corrected costing rules and legacy ingredient-rate import.
-- Source: Cake_Pricing_Smart.xlsx (Ingredients Cost and Settings).
begin;

alter table public.pricing_settings
  add column if not exists electricity_cost_paise integer not null default 5000 check (electricity_cost_paise >= 0);

-- The legacy workbook's base recipe is explicitly a 1 kg recipe. Keep recipe yields
-- nullable so recipes with an unspecified yield are never silently treated as one cake.
alter table public.recipes alter column yield_quantity drop default;
alter table public.recipes alter column yield_quantity drop not null;

-- Import the 29 ingredient rates from the legacy calculator only where the ingredient
-- does not already exist. Workbook rates are ₹/kg; storage is paise per gram.
with source(name,price_per_kg) as (
 values
 ('Maida',60),('Sugar',70),('Butter',650),('Oil',200),('Milk',75),('Curd',100),
 ('Condensed Milk',320),('Baking Powder',400),('Baking Soda',400),('Vanilla Essence',1200),
 ('Cocoa Powder',1200),('Chocolate',1200),('Whipping Cream',250),('Essence (Flavour)',1500),
 ('Add-On (Flavour)',1000),('Monk Sugarfree',2500),('Wheet(Atta)',50),('salt',30),
 ('seanamin powder',300),('abc',200),('cde',1000),('RAVA',80),('Ragi',50),
 ('Oats floor',100),('Corn flour',300),('Cheese',900),('Kaju',1000),('Jeera',500),('Ajwain',600)
)
insert into public.ingredients(name,category,base_unit,current_unit_cost_paise,current_rate_date,active,notes)
select name,'Legacy calculator import','g',price_per_kg*10, date '2026-12-30', true,
 'Imported from Cake_Pricing_Smart.xlsx. Verify supplier and current market rate before production use.'
from source
on conflict (lower(trim(name))) do nothing;

-- Preserve an auditable imported rate for ingredients whose current rate is still unset.
insert into public.ingredient_rate_history(
 ingredient_id,purchase_pack_label,pack_quantity_base,pack_price_paise,effective_date,source,approved,notes
)
select i.id,'Legacy workbook: 1 kg reference',1000,
 round(i.current_unit_cost_paise*1000)::integer,date '2026-12-30','import',false,
 'Imported from Cake_Pricing_Smart.xlsx; confirm against a current supplier invoice.'
from public.ingredients i
where i.category='Legacy calculator import'
and not exists (
 select 1 from public.ingredient_rate_history h
 where h.ingredient_id=i.id and h.source='import'
);

-- Corrected cost model:
-- * Ingredient quantities include recipe-line preparation waste.
-- * Electricity, labour and packaging are each included once per recipe yield.
-- * General overhead is applied to direct production cost; wastage follows overhead.
-- * Delivery is reported separately and is NOT baked into recipe unit price. It is
--   charged once at quotation/order level, preventing duplicate delivery charges.
-- * Target margin is a true margin on selling price, not a markup on cost.
-- * Selling price is divided by the declared yield; missing yield blocks pricing.
create or replace function public.admin_calculate_recipe_cost(p_recipe_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare
 v_recipe public.recipes%rowtype;
 v_settings public.pricing_settings%rowtype;
 v_ingredients jsonb;
 v_ingredient_cost numeric(14,2);
 v_direct numeric(14,2);
 v_overhead numeric(14,2);
 v_wastage numeric(14,2);
 v_total numeric(14,2);
 v_total_unit numeric(14,2);
 v_price_unit numeric(14,2);
begin
 if not public.has_role(array['super_admin','admin','order_manager']::public.app_role[]) then
   raise exception 'Not authorized';
 end if;
 select * into v_recipe from public.recipes where id=p_recipe_id and active;
 if not found then raise exception 'Active recipe not found'; end if;
 if v_recipe.yield_quantity is null or v_recipe.yield_quantity<=0 then
   raise exception 'Recipe yield is not defined. Add a verified yield before calculating a selling price.';
 end if;
 select * into v_settings from public.pricing_settings where id=true;
 select
   coalesce(sum(ri.quantity_base*(1+ri.preparation_waste_percent/100)*i.current_unit_cost_paise),0),
   coalesce(jsonb_agg(jsonb_build_object(
     'ingredient_id',i.id,'ingredient',i.name,'unit',i.base_unit,
     'quantity',ri.quantity_base,'waste_percent',ri.preparation_waste_percent,
     'unit_cost_paise',i.current_unit_cost_paise,
     'line_cost_paise',round(ri.quantity_base*(1+ri.preparation_waste_percent/100)*i.current_unit_cost_paise,2)
   )),'[]'::jsonb)
 into v_ingredient_cost,v_ingredients
 from public.recipe_ingredients ri
 join public.ingredients i on i.id=ri.ingredient_id
 where ri.recipe_id=p_recipe_id and i.active;
 if jsonb_array_length(v_ingredients)=0 then
   raise exception 'Add ingredients to this recipe before costing';
 end if;
 v_direct:=v_ingredient_cost+v_settings.labour_cost_paise+
   v_settings.electricity_cost_paise+v_settings.packaging_cost_paise;
 v_overhead:=round(v_direct*v_settings.overhead_percent/100,2);
 v_wastage:=round((v_direct+v_overhead)*v_settings.wastage_percent/100,2);
 v_total:=v_direct+v_overhead+v_wastage;
 v_total_unit:=round(v_total/v_recipe.yield_quantity,2);
 v_price_unit:=round(v_total_unit/(1-v_settings.target_margin_percent/100),2);
 return jsonb_build_object(
   'recipe_id',p_recipe_id,'recipe_name',v_recipe.name,
   'yield_quantity',v_recipe.yield_quantity,'yield_unit',v_recipe.yield_unit,
   'ingredient_cost_paise',v_ingredient_cost,
   'labour_cost_paise',v_settings.labour_cost_paise,
   'electricity_cost_paise',v_settings.electricity_cost_paise,
   'packaging_cost_paise',v_settings.packaging_cost_paise,
   'overhead_paise',v_overhead,'wastage_paise',v_wastage,
   'total_cost_paise',v_total,'cost_per_yield_unit_paise',v_total_unit,
   'target_margin_percent',v_settings.target_margin_percent,
   'suggested_price_paise',v_price_unit,
   'delivery_cost_paise',v_settings.delivery_cost_paise,
   'delivery_pricing_note','Apply once per order/quotation, separately from recipe unit price.',
   'ingredients',v_ingredients
 );
end;
$$;

revoke all on function public.admin_calculate_recipe_cost(uuid) from public,anon;
grant execute on function public.admin_calculate_recipe_cost(uuid) to authenticated;

commit;
