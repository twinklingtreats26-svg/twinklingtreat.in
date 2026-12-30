-- Corrected costing rules: electricity is included exactly once and unknown yields stay unknown.
begin;

alter table public.pricing_settings
  add column if not exists electricity_cost_paise integer not null default 5000
    check (electricity_cost_paise >= 0);

alter table public.recipes
  alter column yield_quantity drop not null,
  alter column yield_quantity drop default;

-- A recipe with no known yield can be costed as a batch, but not priced per unit.
create or replace function public.admin_calculate_recipe_cost(p_recipe_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare
  v_recipe public.recipes%rowtype;
  v_settings public.pricing_settings%rowtype;
  v_ingredients jsonb;
  v_ingredient_cost numeric(14,2);
  v_base numeric(14,2);
  v_overhead numeric(14,2);
  v_wastage numeric(14,2);
  v_total numeric(14,2);
  v_batch_price numeric(14,2);
  v_unit_cost numeric(14,2);
  v_unit_price numeric(14,2);
begin
  if not public.has_role(array['super_admin','admin','order_manager']::public.app_role[]) then
    raise exception 'Not authorized';
  end if;

  select * into v_recipe from public.recipes where id=p_recipe_id and active;
  if not found then raise exception 'Active recipe not found'; end if;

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

  -- Direct batch costs are included once; overhead and wastage are then applied.
  v_base:=v_ingredient_cost
    + coalesce(v_settings.electricity_cost_paise,0)
    + v_settings.labour_cost_paise
    + v_settings.packaging_cost_paise;
  v_overhead:=round(v_base*v_settings.overhead_percent/100,2);
  v_wastage:=round((v_base+v_overhead)*v_settings.wastage_percent/100,2);
  v_total:=v_base+v_overhead+v_wastage;
  v_batch_price:=case
    when v_settings.target_margin_percent>=100 then null
    else round(v_total/(1-v_settings.target_margin_percent/100),2)
  end;

  if v_recipe.yield_quantity is not null and v_recipe.yield_quantity>0 then
    v_unit_cost:=round(v_total/v_recipe.yield_quantity,2);
    v_unit_price:=round(v_batch_price/v_recipe.yield_quantity,2);
  else
    v_unit_cost:=null;
    v_unit_price:=null;
  end if;

  return jsonb_build_object(
    'recipe_id',p_recipe_id,'recipe_name',v_recipe.name,
    'yield_quantity',v_recipe.yield_quantity,'yield_unit',v_recipe.yield_unit,
    'yield_known',v_recipe.yield_quantity is not null,
    'ingredient_cost_paise',v_ingredient_cost,
    'electricity_cost_paise',coalesce(v_settings.electricity_cost_paise,0),
    'labour_cost_paise',v_settings.labour_cost_paise,
    'packaging_cost_paise',v_settings.packaging_cost_paise,
    'overhead_paise',v_overhead,'wastage_paise',v_wastage,
    'total_cost_paise',v_total,'batch_suggested_price_paise',v_batch_price,
    'cost_per_yield_unit_paise',v_unit_cost,
    'suggested_price_paise',v_unit_price,
    'target_margin_percent',v_settings.target_margin_percent,
    'ingredients',v_ingredients
  );
end;
$$;

revoke all on function public.admin_calculate_recipe_cost(uuid) from public,anon;
grant execute on function public.admin_calculate_recipe_cost(uuid) to authenticated;

commit;
