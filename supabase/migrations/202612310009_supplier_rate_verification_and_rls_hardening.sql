-- Twinkling Treats: supplier-invoice verification and pricing/RLS hardening.
begin;

-- Staff may view cost-control data; only administrators may change master pricing data.
drop policy if exists "suppliers_staff_manage" on public.suppliers;
create policy suppliers_staff_read on public.suppliers for select to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
create policy suppliers_admin_manage on public.suppliers for all to authenticated
using (public.has_role(array['super_admin','admin']::public.app_role[]))
with check (public.has_role(array['super_admin','admin']::public.app_role[]));

drop policy if exists "ingredients_staff_manage" on public.ingredients;
create policy ingredients_staff_read on public.ingredients for select to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
create policy ingredients_admin_manage on public.ingredients for all to authenticated
using (public.has_role(array['super_admin','admin']::public.app_role[]))
with check (public.has_role(array['super_admin','admin']::public.app_role[]));

drop policy if exists "recipes_staff_manage" on public.recipes;
create policy recipes_staff_read on public.recipes for select to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
create policy recipes_admin_manage on public.recipes for all to authenticated
using (public.has_role(array['super_admin','admin']::public.app_role[]))
with check (public.has_role(array['super_admin','admin']::public.app_role[]));

drop policy if exists "recipe_ingredients_staff_manage" on public.recipe_ingredients;
create policy recipe_ingredients_staff_read on public.recipe_ingredients for select to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
create policy recipe_ingredients_admin_manage on public.recipe_ingredients for all to authenticated
using (public.has_role(array['super_admin','admin']::public.app_role[]))
with check (public.has_role(array['super_admin','admin']::public.app_role[]));

drop policy if exists source_recipe_staff_manage on public.source_recipe_library;
create policy source_recipe_staff_read on public.source_recipe_library for select to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
create policy source_recipe_admin_manage on public.source_recipe_library for all to authenticated
using (public.has_role(array['super_admin','admin']::public.app_role[]))
with check (public.has_role(array['super_admin','admin']::public.app_role[]));

drop policy if exists source_recipe_ingredients_staff_manage on public.source_recipe_ingredients;
create policy source_recipe_ingredients_staff_read on public.source_recipe_ingredients for select to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
create policy source_recipe_ingredients_admin_manage on public.source_recipe_ingredients for all to authenticated
using (public.has_role(array['super_admin','admin']::public.app_role[]))
with check (public.has_role(array['super_admin','admin']::public.app_role[]));

drop policy if exists source_recipe_steps_staff_manage on public.source_recipe_steps;
create policy source_recipe_steps_staff_read on public.source_recipe_steps for select to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
create policy source_recipe_steps_admin_manage on public.source_recipe_steps for all to authenticated
using (public.has_role(array['super_admin','admin']::public.app_role[]))
with check (public.has_role(array['super_admin','admin']::public.app_role[]));

drop policy if exists source_recipe_variations_staff_manage on public.source_recipe_variations;
create policy source_recipe_variations_staff_read on public.source_recipe_variations for select to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
create policy source_recipe_variations_admin_manage on public.source_recipe_variations for all to authenticated
using (public.has_role(array['super_admin','admin']::public.app_role[]))
with check (public.has_role(array['super_admin','admin']::public.app_role[]));

-- Rate history can only be appended through the guarded security-definer RPC.
drop policy if exists "ingredient_rates_admin_insert" on public.ingredient_rate_history;
revoke insert, update, delete on public.ingredient_rate_history from authenticated;

create or replace function public.admin_record_ingredient_rate(
 p_ingredient_id uuid,p_supplier_id uuid,p_pack_label text,
 p_pack_quantity_base numeric,p_pack_price_paise integer,
 p_effective_date date default (now() at time zone 'Asia/Kolkata')::date,
 p_notes text default null
) returns numeric
language plpgsql security definer set search_path=''
as $$
declare
 v_unit_cost numeric(14,4);
 v_effective_date date:=coalesce(p_effective_date,(now() at time zone 'Asia/Kolkata')::date);
begin
 if not public.has_role(array['super_admin','admin']::public.app_role[]) then raise exception 'Not authorized'; end if;
 if p_supplier_id is null or not exists(select 1 from public.suppliers where id=p_supplier_id and active) then
   raise exception 'Choose an active supplier for invoice-backed rates';
 end if;
 if p_pack_quantity_base is null or p_pack_quantity_base<=0 or p_pack_price_paise is null or p_pack_price_paise<=0 then
   raise exception 'Pack quantity and purchase price must be greater than zero';
 end if;
 if char_length(trim(coalesce(p_pack_label,''))) not between 1 and 120 then raise exception 'Enter a purchase pack description'; end if;
 if char_length(trim(coalesce(p_notes,''))) not between 5 and 500 then raise exception 'Enter the supplier invoice or receipt reference'; end if;
 if v_effective_date>(now() at time zone 'Asia/Kolkata')::date or
    v_effective_date<(now() at time zone 'Asia/Kolkata')::date-7 then
   raise exception 'Supplier invoice rate must be dated within the last 7 days';
 end if;
 if not exists(select 1 from public.ingredients where id=p_ingredient_id and active) then raise exception 'Active ingredient not found'; end if;
 insert into public.ingredient_rate_history(
   ingredient_id,supplier_id,purchase_pack_label,pack_quantity_base,pack_price_paise,
   effective_date,source,approved,notes,created_by
 ) values(
   p_ingredient_id,p_supplier_id,trim(p_pack_label),p_pack_quantity_base,p_pack_price_paise,
   v_effective_date,'purchase_invoice',true,trim(p_notes),(select auth.uid())
 ) returning unit_cost_paise into v_unit_cost;
 update public.ingredients set current_unit_cost_paise=v_unit_cost,
   current_supplier_id=p_supplier_id,current_rate_date=v_effective_date,updated_at=now()
 where id=p_ingredient_id;
 return v_unit_cost;
end;
$$;
revoke all on function public.admin_record_ingredient_rate(uuid,uuid,text,numeric,integer,date,text) from public,anon;
grant execute on function public.admin_record_ingredient_rate(uuid,uuid,text,numeric,integer,date,text) to authenticated;

-- Costing refuses legacy, unapproved, stale, supplier-less or mismatched rate records.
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
 if not public.has_role(array['super_admin','admin','order_manager']::public.app_role[]) then raise exception 'Not authorized'; end if;
 select * into v_recipe from public.recipes where id=p_recipe_id and active;
 if not found then raise exception 'Active recipe not found'; end if;
 if exists(
   select 1
   from public.recipe_ingredients ri
   join public.ingredients i on i.id=ri.ingredient_id and i.active
   left join lateral(
     select h.supplier_id,h.unit_cost_paise,h.effective_date,h.source,h.notes
     from public.ingredient_rate_history h
     where h.ingredient_id=i.id and h.approved
     order by h.effective_date desc,h.created_at desc
     limit 1
   ) latest on true
   where ri.recipe_id=p_recipe_id and (
     latest.source is distinct from 'purchase_invoice'
     or latest.supplier_id is null
     or latest.supplier_id is distinct from i.current_supplier_id
     or latest.unit_cost_paise is distinct from i.current_unit_cost_paise
     or latest.effective_date is distinct from i.current_rate_date
     or latest.effective_date<(now() at time zone 'Asia/Kolkata')::date-7
     or latest.effective_date>(now() at time zone 'Asia/Kolkata')::date
     or nullif(trim(latest.notes),'') is null
   )
 ) then raise exception 'Recipe costing blocked: one or more ingredients need a matching supplier invoice rate dated within the last 7 days'; end if;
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
 if jsonb_array_length(v_ingredients)=0 then raise exception 'Add ingredients to this recipe before costing'; end if;
 v_base:=v_ingredient_cost+coalesce(v_settings.electricity_cost_paise,0)
   +v_settings.labour_cost_paise+v_settings.packaging_cost_paise;
 v_overhead:=round(v_base*v_settings.overhead_percent/100,2);
 v_wastage:=round((v_base+v_overhead)*v_settings.wastage_percent/100,2);
 v_total:=v_base+v_overhead+v_wastage;
 v_batch_price:=case when v_settings.target_margin_percent>=100 then null
   else round(v_total/(1-v_settings.target_margin_percent/100),2) end;
 if v_recipe.yield_quantity is not null and v_recipe.yield_quantity>0 then
   v_unit_cost:=round(v_total/v_recipe.yield_quantity,2);
   v_unit_price:=round(v_batch_price/v_recipe.yield_quantity,2);
 else v_unit_cost:=null;v_unit_price:=null; end if;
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
   'cost_per_yield_unit_paise',v_unit_cost,'suggested_price_paise',v_unit_price,
   'target_margin_percent',v_settings.target_margin_percent,
   'ingredients',v_ingredients
 );
end;
$$;
revoke all on function public.admin_calculate_recipe_cost(uuid) from public,anon;
grant execute on function public.admin_calculate_recipe_cost(uuid) to authenticated;

commit;
