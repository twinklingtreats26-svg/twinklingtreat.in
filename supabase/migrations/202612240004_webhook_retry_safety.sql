-- Make webhook processing retryable after transient failures and interrupted executions.
begin;

alter table public.payment_webhook_events
  add column if not exists processing_started_at timestamptz;

create index if not exists payment_webhook_events_unprocessed_idx
  on public.payment_webhook_events(created_at)
  where processed_at is null;

commit;
