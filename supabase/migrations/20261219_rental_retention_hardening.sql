-- DIAGRENT: close the remaining race windows in rental retention.
-- Claimed inquiries cannot be deleted by the parallel 12-month SQL job.
-- The owning worker renews its 30-minute lease before Storage deletion batches.

create or replace function public.guard_claimed_rental_retention()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1
      from public.rental_retention_claims c
     where c.inquiry_id = old.id
  ) then
    -- Skip a concurrent DELETE without aborting the whole daily cleanup job.
    if tg_op = 'DELETE' then
      return null;
    end if;
    raise exception 'This rental is temporarily locked by the retention process. Try again later.';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_claimed_rental_retention on public.rental_inquiries;
create trigger trg_guard_claimed_rental_retention
before update of status, end_at, closed_at or delete
on public.rental_inquiries
for each row
execute function public.guard_claimed_rental_retention();

create or replace function public.renew_rental_retention_claim(
  p_inquiry_id uuid,
  p_claim_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.rental_retention_claims
     set lease_until = now() + interval '30 minutes'
   where inquiry_id = p_inquiry_id
     and claim_token = p_claim_token
     and lease_until > now();

  return found;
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
    (v_status = 'rejected' and v_closed_at is not null and v_closed_at < p_cutoff)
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

revoke all on function public.renew_rental_retention_claim(uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.delete_claimed_expired_rental_inquiry(uuid, uuid, timestamptz)
  from public, anon, authenticated;
grant execute on function public.renew_rental_retention_claim(uuid, uuid)
  to service_role;
grant execute on function public.delete_claimed_expired_rental_inquiry(uuid, uuid, timestamptz)
  to service_role;

comment on function public.renew_rental_retention_claim(uuid, uuid) is
  'Renews an unexpired rental retention claim for another 30 minutes.';
