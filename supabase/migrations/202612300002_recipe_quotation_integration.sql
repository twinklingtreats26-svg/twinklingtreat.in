-- Connect quotation line items to the recipe costing engine.
begin;
alter table public.quotation_items
  add column if not exists recipe_id uuid references public.recipes(id) on delete set null,
  add column if not exists cost_snapshot jsonb;
create index if not exists quotation_items_recipe_idx on public.quotation_items(recipe_id) where recipe_id is not null;
commit;
