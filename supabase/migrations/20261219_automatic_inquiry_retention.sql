-- DIAGRENT: automatic retention for closed, unsuccessful inquiries.
-- Deletes only terminal inquiries (completed/rejected) closed at least 12 months ago.
-- Pending/in-progress/confirmed inquiries and inquiries without closed_at are preserved.
-- Contract/accounting records are outside this cleanup scope.

create extension if not exists pg_cron;

create or replace function public.cleanup_expired_inquiries()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  deleted_rentals integer := 0;
  deleted_services integer := 0;
begin
  delete from public.rental_inquiries
   where status in ('rejected', 'completed')
     and closed_at is not null
     and closed_at < now() - interval '12 months';
  get diagnostics deleted_rentals = row_count;

  delete from public.service_inquiries
   where status in ('rejected', 'completed')
     and closed_at is not null
     and closed_at < now() - interval '12 months';
  get diagnostics deleted_services = row_count;

  return jsonb_build_object(
    'deleted_rental_inquiries', deleted_rentals,
    'deleted_service_inquiries', deleted_services,
    'executed_at', now()
  );
end;
$$;

revoke all on function public.cleanup_expired_inquiries() from public, anon, authenticated;
grant execute on function public.cleanup_expired_inquiries() to service_role;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'diagrent-inquiry-retention-12m') then
    perform cron.unschedule('diagrent-inquiry-retention-12m');
  end if;

  perform cron.schedule(
    'diagrent-inquiry-retention-12m',
    '17 3 * * *',
    $job$select public.cleanup_expired_inquiries();$job$
  );
end;
$$;

comment on function public.cleanup_expired_inquiries() is
  'Daily cleanup of rejected/completed rental and service inquiries closed more than 12 months ago. Does not delete attachments from Storage or contract/accounting records.';
