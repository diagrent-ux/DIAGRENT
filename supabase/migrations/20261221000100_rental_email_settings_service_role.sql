-- The Edge Function service role reads the saved Facebook review URL when
-- rendering completion emails. RLS stays enabled; only the trusted backend
-- service role receives this read permission.
grant select on table public.rental_email_settings to service_role;
