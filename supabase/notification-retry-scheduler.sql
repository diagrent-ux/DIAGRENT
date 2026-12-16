-- Run after migrations 20261216000300 and 20261216000400.
-- Uses the existing Vault secret diagrent_backup_secret, same value as
-- the Edge Function secret DIAGRENT_BACKUP_SECRET.

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule(jobid)
from cron.job
where jobname = 'diagrent-notification-retries-every-minute';

select cron.schedule(
  'diagrent-notification-retries-every-minute',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://erggabxyyzpkhbwzjwcs.supabase.co/functions/v1/retry-notifications',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'diagrent_backup_secret'
        limit 1
      )
    ),
    body := '{}'::jsonb
  );
  $$
);
