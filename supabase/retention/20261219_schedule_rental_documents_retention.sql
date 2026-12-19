-- Run once after:
-- 1) deploying the retention-cleanup Edge Function;
-- 2) storing a random secret in Supabase Vault with name = retention_cron_secret;
-- 3) setting the same value as Edge Function secret RETENTION_CRON_SECRET.
--
-- This schedules the five-year rental-document cleanup monthly at 04:00 UTC.
-- The existing inquiry-retention and monthly report jobs are not modified.

create extension if not exists pg_cron;
create extension if not exists pg_net;
create extension if not exists supabase_vault;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'diagrent-rental-documents-retention-5y') then
    perform cron.unschedule('diagrent-rental-documents-retention-5y');
  end if;
end;
$$;

select cron.schedule(
  'diagrent-rental-documents-retention-5y',
  '0 4 1 * *',
  $job$
  select net.http_post(
    url := 'https://erggabxyyzpkhbwzjwcs.supabase.co/functions/v1/retention-cleanup',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-retention-secret', (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'retention_cron_secret'
        limit 1
      )
    ),
    body := '{}'::jsonb
  );
  $job$
);
