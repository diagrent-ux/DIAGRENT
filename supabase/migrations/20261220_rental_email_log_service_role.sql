-- Allow the Edge Function service role to inspect rental email log entries.
-- RLS remains enabled; this grant is for the trusted backend service role only.
grant select on table public.rental_email_log to service_role;
