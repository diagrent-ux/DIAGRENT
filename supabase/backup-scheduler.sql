-- DIAGRENT weekly backup scheduler
-- Replace the placeholder with the SAME random secret configured as the
-- Supabase Edge Function secret DIAGRENT_BACKUP_SECRET.
-- Run once in Supabase SQL Editor.

create extension if not exists pg_cron;
create extension if not exists pg_net;
create extension if not exists supabase_vault with schema vault;

select vault.create_secret(
  'REPLACE_WITH_THE_SAME_LONG_RANDOM_SECRET',
  'diagrent_backup_secret',
  'Authorization secret for DIAGRENT scheduled backups'
);

-- Remove previous jobs if this setup is being repeated.
select cron.unschedule(jobid)
from cron.job
where jobname in ('diagrent-weekly-backup-0600-utc','diagrent-weekly-backup-0700-utc');

-- The function itself proceeds only at Sunday 08:00 Europe/Warsaw.
-- Calling at both UTC hours handles winter and summer time automatically.
select cron.schedule(
  'diagrent-weekly-backup-0600-utc',
  '0 6 * * 0',
  $$
  select net.http_post(
    url := 'https://erggabxyyzpkhbwzjwcs.supabase.co/functions/v1/scheduled-backup',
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

select cron.schedule(
  'diagrent-weekly-backup-0700-utc',
  '0 7 * * 0',
  $$
  select net.http_post(
    url := 'https://erggabxyyzpkhbwzjwcs.supabase.co/functions/v1/scheduled-backup',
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
