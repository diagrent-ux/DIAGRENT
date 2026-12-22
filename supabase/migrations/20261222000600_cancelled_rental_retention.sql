-- DIAGRENT: treat cancelled rentals as terminal inquiries.
-- Cancelled reservations are closed immediately, stop occupying availability,
-- and follow the same retention lifecycle as rejected inquiries.
begin;

alter table public.rental_email_templates
  drop constraint if exists rental_email_templates_code_check;
alter table public.rental_email_templates
  add constraint rental_email_templates_code_check
  check (code in ('received','confirmation','documents','completion','rejection','date_changed','cancellation'));

insert into public.rental_email_templates (code,name,subject,html_body)
values (
  'cancellation',
  'Anulowanie wynajmu',
  'Informacja o anulowaniu wynajmu – DIAGRENT',
  $cancellation$
<p style="margin:0 0 14px">Dzień dobry {{customer_name}},</p>
<p style="margin:0 0 16px">Informujemy, że zlecenie wynajmu sprzętu <b>{{product_name}}</b> zostało anulowane.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;background:#fff8f1;border:1px solid #f1dfcf">
<tr><td style="padding:15px 16px">
<p style="margin:0 0 8px;font-size:12px;font-weight:700;color:#8b6a51;text-transform:uppercase">Planowany termin wynajmu</p>
<p style="margin:0;font-size:14px;line-height:1.6"><b>Od:</b> {{start_date}}<br><b>Do:</b> {{end_date}}</p>
</td></tr></table>
<p style="margin:18px 0 0">W razie pytań prosimy o kontakt z DIAGRENT.</p>
$cancellation$
)
on conflict (code) do nothing;


create or replace function public.set_rental_inquiry_closed_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status in ('rejected', 'completed', 'cancelled') then
    if tg_op = 'INSERT' or old.status is distinct from new.status or new.closed_at is null then
      new.closed_at := coalesce(new.closed_at, now());
    end if;
  else
    new.closed_at := null;
  end if;
  return new;
end;
$$;

comment on column public.rental_inquiries.closed_at is
  'Timestamp when the rental inquiry entered a terminal status (rejected/completed/cancelled); used for retention review.';

create or replace function public.cleanup_expired_inquiries()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  deleted_rentals integer := 0;
  deleted_services integer := 0;
  deleted_events integer := 0;
begin
  -- Rejected/cancelled rental inquiries: 12 months, but only when no related records
  -- or stored files remain. Completed rentals are handled by the separate 5-year workflow.
  delete from public.rental_inquiries ri
   where ri.status in ('rejected', 'cancelled')
     and ri.closed_at is not null
     and ri.closed_at < now() - interval '12 months'
     and not exists (
       select 1 from public.rental_contracts rc where rc.inquiry_id = ri.id
     )
     and not exists (
       select 1 from public.rental_protocols rp where rp.inquiry_id = ri.id
     )
     and not exists (
       select 1 from public.rental_documents rd where rd.inquiry_id = ri.id
     )
     and not exists (
       select 1 from storage.objects so
        where so.bucket_id = 'rental-documents'
          and so.name like ri.id::text || '/%'
     );
  get diagnostics deleted_rentals = row_count;

  -- Service inquiries retain their existing independent 12-month policy.
  delete from public.service_inquiries si
   where si.status in ('rejected', 'completed')
     and si.closed_at is not null
     and si.closed_at < now() - interval '12 months'
     and coalesce(cardinality(si.attachment_paths), 0) = 0
     and not exists (
       select 1 from storage.objects so
        where so.bucket_id = 'service-attachments'
          and so.name like si.id::text || '/%'
     );
  get diagnostics deleted_services = row_count;

  delete from public.site_events se
   where se.created_at < now() - interval '12 months';
  get diagnostics deleted_events = row_count;

  return jsonb_build_object(
    'deleted_rental_inquiries', deleted_rentals,
    'deleted_service_inquiries', deleted_services,
    'deleted_site_events', deleted_events,
    'executed_at', now()
  );
end;
$$;

create or replace function public.claim_expired_rental_inquiry(
  p_inquiry_id uuid,
  p_cutoff timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_end_at timestamptz;
  v_closed_at timestamptz;
  v_token uuid := gen_random_uuid();
begin
  select ri.status, ri.end_at, ri.closed_at
    into v_status, v_end_at, v_closed_at
    from public.rental_inquiries ri
   where ri.id = p_inquiry_id
   for update;

  if not found or not (
    (v_status = 'completed' and v_end_at is not null and v_end_at < p_cutoff)
    or
    (v_status in ('rejected', 'cancelled') and v_closed_at is not null and v_closed_at < p_cutoff)
  ) then
    return null;
  end if;

  insert into public.rental_retention_claims (
    inquiry_id, claim_token, lease_until
  )
  values (
    p_inquiry_id, v_token, now() + interval '30 minutes'
  )
  on conflict (inquiry_id) do update
    set claim_token = excluded.claim_token,
        lease_until = excluded.lease_until
    where public.rental_retention_claims.lease_until <= now()
  returning claim_token into v_token;

  return v_token;
end;
$$;

create or replace function public.delete_claimed_expired_rental_inquiry(
  p_inquiry_id uuid,
  p_claim_token uuid,
  p_cutoff timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_end_at timestamptz;
  v_closed_at timestamptz;
begin
  perform 1
    from public.rental_retention_claims c
   where c.inquiry_id = p_inquiry_id
     and c.claim_token = p_claim_token
     and c.lease_until > now()
   for update;

  if not found then
    return false;
  end if;

  select ri.status, ri.end_at, ri.closed_at
    into v_status, v_end_at, v_closed_at
    from public.rental_inquiries ri
   where ri.id = p_inquiry_id
   for update;

  if not found or not (
    (v_status = 'completed' and v_end_at is not null and v_end_at < p_cutoff)
    or
    (v_status in ('rejected', 'cancelled') and v_closed_at is not null and v_closed_at < p_cutoff)
  ) then
    return false;
  end if;

  -- Release our own claim only after locking and revalidating the inquiry.
  -- The inquiry row lock remains held until commit, so another worker cannot
  -- claim it between this DELETE and the parent DELETE below.
  delete from public.rental_retention_claims
   where inquiry_id = p_inquiry_id
     and claim_token = p_claim_token;
  if not found then
    return false;
  end if;

  delete from public.rental_documents where inquiry_id = p_inquiry_id;
  delete from public.rental_contracts where inquiry_id = p_inquiry_id;
  delete from public.rental_protocols where inquiry_id = p_inquiry_id;
  delete from public.rental_inquiries where id = p_inquiry_id;

  return found;
end;
$$;

revoke all on function public.cleanup_expired_inquiries() from public, anon, authenticated;
grant execute on function public.cleanup_expired_inquiries() to service_role;
revoke all on function public.claim_expired_rental_inquiry(uuid, timestamptz)
  from public, anon, authenticated;
revoke all on function public.delete_claimed_expired_rental_inquiry(uuid, uuid, timestamptz)
  from public, anon, authenticated;
grant execute on function public.claim_expired_rental_inquiry(uuid, timestamptz)
  to service_role;
grant execute on function public.delete_claimed_expired_rental_inquiry(uuid, uuid, timestamptz)
  to service_role;

comment on function public.cleanup_expired_inquiries() is
  'Daily 12-month cleanup of rejected/cancelled rental inquiries only when no linked contract, protocol, document metadata, or Storage object remains; also removes service inquiries with no remaining attachments and site_events older than 12 months. Completed rentals are retained for the separate five-year workflow.';
comment on function public.claim_expired_rental_inquiry(uuid, timestamptz) is
  'Claims completed rentals and rejected/cancelled inquiries eligible for five-year Storage-backed retention cleanup.';
comment on function public.delete_claimed_expired_rental_inquiry(uuid, uuid, timestamptz) is
  'Deletes a five-year-eligible completed rental or rejected/cancelled inquiry after its retention claim is revalidated.';

commit;
