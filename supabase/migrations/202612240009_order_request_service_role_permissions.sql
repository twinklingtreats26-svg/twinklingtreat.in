-- Allow the trusted submit-order-request Edge Function (service_role) to insert
-- and return newly created quotation requests. RLS remains enabled and no
-- anon/authenticated write privileges are granted.
begin;

grant select, insert on table public.order_requests to service_role;

commit;
