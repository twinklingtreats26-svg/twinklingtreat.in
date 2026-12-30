-- Atomic ingredient stock adjustments with an auditable movement ledger.
begin;
create or replace function public.admin_adjust_ingredient_stock(
 p_ingredient_id uuid,p_quantity_change numeric,p_movement_type text,p_reference_note text default null
) returns numeric
language plpgsql security definer set search_path=''
as $$
declare v_after numeric(14,3);
begin
 if not public.has_role(array['super_admin','admin','order_manager']::public.app_role[]) then raise exception 'Not authorized'; end if;
 if p_quantity_change is null or p_quantity_change=0 then raise exception 'Stock change must be non-zero'; end if;
 if p_movement_type not in ('purchase','usage','wastage','adjustment','opening') then raise exception 'Invalid movement type'; end if;
 update public.ingredients set stock_quantity=stock_quantity+p_quantity_change,updated_at=now()
 where id=p_ingredient_id and active and stock_quantity+p_quantity_change>=0
 returning stock_quantity into v_after;
 if not found then raise exception 'Ingredient not found or stock would become negative'; end if;
 insert into public.ingredient_stock_movements(ingredient_id,quantity_change,quantity_after,movement_type,reference_note,created_by)
 values(p_ingredient_id,p_quantity_change,v_after,p_movement_type,left(p_reference_note,300),(select auth.uid()));
 return v_after;
end;
$$;
revoke all on function public.admin_adjust_ingredient_stock(uuid,numeric,text,text) from public,anon;
grant execute on function public.admin_adjust_ingredient_stock(uuid,numeric,text,text) to authenticated;
commit;
