-- Allow trusted Edge Functions using service_role to read email templates.
-- RLS remains enabled for client-facing roles.
grant select on table public.rental_email_templates to service_role;
