-- Quotation workflow: customer requests, immutable approved pricing snapshots and private PDF storage.
begin;

create type public.order_request_status as enum ('new','in_review','quoted','approved','closed');
create type public.quotation_status as enum ('draft','approved','sent','accepted','declined','expired');

create table public.order_requests (
  id uuid primary key default gen_random_uuid(),
  request_number bigint generated always as identity unique,
  customer_name text not null check (char_length(trim(customer_name)) between 2 and 120),
  customer_phone text not null check (char_length(customer_phone) between 8 and 20),
  customer_email text,
  category text not null,
  product_name text,
  size_label text,
  quantity integer not null default 1 check (quantity between 1 and 100),
  personalisation text,
  requested_date date not null,
  fulfilment_method text not null check (fulfilment_method in ('Delivery','Pickup (subject to confirmation)')),
  pin_code text,
  landmark text,
  delivery_address text,
  customer_note text,
  status public.order_request_status not null default 'new',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index order_requests_status_created_idx on public.order_requests(status,created_at desc);
alter table public.order_requests enable row level security;
create policy "order_requests_staff_read" on public.order_requests for select to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
create policy "order_requests_staff_update" on public.order_requests for update to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]))
with check (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
grant select,update on public.order_requests to authenticated;

create table public.quotations (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique references public.order_requests(id) on delete restrict,
  quotation_number bigint generated always as identity unique,
  currency text not null default 'INR' check (currency='INR'),
  subtotal_paise integer not null default 0 check (subtotal_paise>=0),
  customisation_paise integer not null default 0 check (customisation_paise>=0),
  delivery_paise integer not null default 0 check (delivery_paise>=0),
  discount_paise integer not null default 0 check (discount_paise>=0),
  tax_paise integer not null default 0 check (tax_paise>=0),
  total_paise integer not null default 0 check (total_paise>=0),
  advance_percent integer not null default 50 check (advance_percent between 0 and 100),
  advance_paise integer not null default 0 check (advance_paise>=0),
  valid_until date not null,
  customer_message text,
  internal_note text,
  pdf_path text,
  status public.quotation_status not null default 'draft',
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  sent_at timestamptz,
  customer_response_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (discount_paise <= subtotal_paise + customisation_paise + delivery_paise + tax_paise),
  check (total_paise = subtotal_paise + customisation_paise + delivery_paise + tax_paise - discount_paise),
  check (advance_paise <= total_paise),
  check ((status='draft' and approved_at is null and approved_by is null) or status<>'draft')
);
create index quotations_status_created_idx on public.quotations(status,created_at desc);
alter table public.quotations enable row level security;
create policy "quotations_staff_read" on public.quotations for select to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
create policy "quotations_staff_insert_draft" on public.quotations for insert to authenticated
with check (status='draft' and public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
create policy "quotations_staff_update_draft" on public.quotations for update to authenticated
using (status='draft' and public.has_role(array['super_admin','admin','order_manager']::public.app_role[]))
with check (status='draft' and public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
grant select,insert,update on public.quotations to authenticated;

create table public.quotation_items (
  id uuid primary key default gen_random_uuid(),
  quotation_id uuid not null references public.quotations(id) on delete cascade,
  description text not null check (char_length(trim(description)) between 2 and 240),
  quantity integer not null default 1 check (quantity between 1 and 100),
  unit_price_paise integer not null check (unit_price_paise>=0),
  line_total_paise integer not null check (line_total_paise=quantity*unit_price_paise),
  sort_order integer not null default 0
);
create index quotation_items_quote_idx on public.quotation_items(quotation_id,sort_order);
alter table public.quotation_items enable row level security;
create policy "quotation_items_staff_read" on public.quotation_items for select to authenticated
using (public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
create policy "quotation_items_staff_manage_draft" on public.quotation_items for all to authenticated
using (exists(select 1 from public.quotations q where q.id=quotation_id and q.status='draft')
  and public.has_role(array['super_admin','admin','order_manager']::public.app_role[]))
with check (exists(select 1 from public.quotations q where q.id=quotation_id and q.status='draft')
  and public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
grant select,insert,update,delete on public.quotation_items to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('quotation-pdfs','quotation-pdfs',false,5242880,array['application/pdf'])
on conflict(id) do update set public=false,file_size_limit=5242880,allowed_mime_types=array['application/pdf'];

create policy "quotation_pdf_staff_read" on storage.objects for select to authenticated
using (bucket_id='quotation-pdfs' and public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
create policy "quotation_pdf_staff_upload" on storage.objects for insert to authenticated
with check (bucket_id='quotation-pdfs' and public.has_role(array['super_admin','admin','order_manager']::public.app_role[]));
create policy "quotation_pdf_staff_update" on storage.objects for update to authenticated
using (bucket_id='quotation-pdfs' and public.has_role(array['super_admin','admin']::public.app_role[]))
with check (bucket_id='quotation-pdfs' and public.has_role(array['super_admin','admin']::public.app_role[]));
create policy "quotation_pdf_staff_delete" on storage.objects for delete to authenticated
using (bucket_id='quotation-pdfs' and public.has_role(array['super_admin','admin']::public.app_role[]));

-- Atomic approval: only an authenticated administrator verified by the Edge Function may invoke this service-role RPC.
create or replace function public.admin_approve_quotation(p_quotation_id uuid,p_actor uuid)
returns void language plpgsql security definer set search_path=''
as $quotation$
declare
  v_request_id uuid;
  v_status public.quotation_status;
  v_pdf text;
  v_total integer;
  v_valid date;
  v_subtotal integer;
  v_advance integer;
  v_advance_percent integer;
  v_items_total bigint;
  v_item_count integer;
begin
  if p_actor is null or not exists(
    select 1 from public.user_roles ur
    where ur.user_id=p_actor
      and ur.role in ('super_admin'::public.app_role,'admin'::public.app_role)
  ) then
    raise exception 'Only an administrator can approve quotations';
  end if;

  select request_id,status,pdf_path,total_paise,valid_until,subtotal_paise,advance_paise,advance_percent
    into v_request_id,v_status,v_pdf,v_total,v_valid,v_subtotal,v_advance,v_advance_percent
    from public.quotations where id=p_quotation_id for update;
  if not found then raise exception 'Quotation not found'; end if;
  if v_status<>'draft' then raise exception 'Only draft quotations can be approved'; end if;
  if v_pdf is null or right(v_pdf,4)<>'.pdf' then raise exception 'Generate and upload the PDF before approval'; end if;
  if not exists(
    select 1 from storage.objects so
    where so.bucket_id='quotation-pdfs' and so.name=v_pdf
  ) then
    raise exception 'The quotation PDF could not be found in private storage';
  end if;
  if v_total<=0 then raise exception 'Quotation total must be greater than zero'; end if;
  if v_valid < (now() at time zone 'Asia/Kolkata')::date then
    raise exception 'Quotation validity date has passed';
  end if;

  select coalesce(sum(qi.line_total_paise),0),count(*)
    into v_items_total,v_item_count
    from public.quotation_items qi where qi.quotation_id=p_quotation_id;
  if v_item_count=0 then raise exception 'Add at least one quotation item'; end if;
  if v_items_total<>v_subtotal then raise exception 'Quotation line items do not match the saved subtotal'; end if;
  if v_advance<>round(v_total*v_advance_percent/100.0)::integer then
    raise exception 'Advance amount does not match the selected percentage';
  end if;

  update public.quotations
    set status='approved',approved_by=p_actor,approved_at=now(),updated_at=now()
    where id=p_quotation_id;
  update public.order_requests set status='approved',updated_at=now() where id=v_request_id;
  insert into public.admin_activity_logs(admin_id,action,entity_type,entity_id,metadata)
    values(p_actor,'quotation.approved','quotation',p_quotation_id::text,jsonb_build_object('total_paise',v_total));
end;
$quotation$;
revoke all on function public.admin_approve_quotation(uuid,uuid) from public,anon,authenticated;
grant execute on function public.admin_approve_quotation(uuid,uuid) to service_role;

commit;
