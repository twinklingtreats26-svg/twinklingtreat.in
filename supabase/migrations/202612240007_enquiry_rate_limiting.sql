-- Public enquiry abuse controls. Fingerprints are SHA-256 hashes; raw IP addresses are never stored.
begin;
create table public.enquiry_rate_limits (
  fingerprint_hash text primary key check (fingerprint_hash ~ '^[a-f0-9]{64}$'),
  window_started_at timestamptz not null,
  request_count integer not null check (request_count > 0),
  updated_at timestamptz not null default now()
);
alter table public.enquiry_rate_limits enable row level security;
revoke all on public.enquiry_rate_limits from public, anon, authenticated;

create or replace function public.consume_enquiry_rate_limit(
  p_fingerprint_hash text,
  p_limit integer default 5,
  p_window_seconds integer default 3600
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare v_count integer;
begin
  if p_fingerprint_hash !~ '^[a-f0-9]{64}$'
     or p_limit < 1 or p_limit > 20
     or p_window_seconds < 60 or p_window_seconds > 86400 then
    raise exception 'Invalid rate limit parameters';
  end if;

  insert into public.enquiry_rate_limits(fingerprint_hash,window_started_at,request_count,updated_at)
  values(p_fingerprint_hash,now(),1,now())
  on conflict(fingerprint_hash) do update set
    window_started_at = case
      when public.enquiry_rate_limits.window_started_at <= now() - make_interval(secs => p_window_seconds)
      then now() else public.enquiry_rate_limits.window_started_at end,
    request_count = case
      when public.enquiry_rate_limits.window_started_at <= now() - make_interval(secs => p_window_seconds)
      then 1 else public.enquiry_rate_limits.request_count + 1 end,
    updated_at = now()
  returning request_count into v_count;

  return v_count <= p_limit;
end;
$$;
revoke all on function public.consume_enquiry_rate_limit(text,integer,integer) from public,anon,authenticated;
grant execute on function public.consume_enquiry_rate_limit(text,integer,integer) to service_role;
commit;
