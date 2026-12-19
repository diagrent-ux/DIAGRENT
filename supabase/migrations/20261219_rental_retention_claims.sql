-- DIAGRENT: claim and lock expired rentals while their Storage objects are removed.
-- The claim remains as a safety lock after failures; an expired claim can be
-- reclaimed by the next retention run. This prevents edits during Storage cleanup.

create table if not exists public.rental_retention_claims (
  inquiry_id uuid primary key references public.rental_inquiries(id) on delete cascade,
  claim_token uuid not null,
  lease_until timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.rental_retention_claims enable row level security;
revoke all on public.rental_retention_claims from public, anon, authenticated, service_role;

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
    raise exception 'This rental is temporarily locked by the retention process. Try again later.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_claimed_rental_retention on public.rental_inquiries;
create trigger trg_guard_claimed_rental_retention
before update of status, end_at, closed_at
on public.rental_inquiries
for each row
execute function public.guard_claimed_rental_retention();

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
    (v_status = 'rejected' and v_closed_at is not null and v_closed_at < p_cutoff)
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

  -- NULL means another worker currently owns a valid lease.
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
    (v_status = 'rejected' and v_closed_at is not null and v_closed_at < p_cutoff)
  ) then
    return false;
  end if;

  delete from public.rental_documents where inquiry_id = p_inquiry_id;
  delete from public.rental_contracts where inquiry_id = p_inquiry_id;
  delete from public.rental_protocols where inquiry_id = p_inquiry_id;
  delete from public.rental_inquiries where id = p_inquiry_id;

  -- The claim row is removed by ON DELETE CASCADE in the same transaction.
  return found;
end;
$$;

revoke all on function public.claim_expired_rental_inquiry(uuid, timestamptz)
  from public, anon, authenticated;
revoke all on function public.delete_claimed_expired_rental_inquiry(uuid, uuid, timestamptz)
  from public, anon, authenticated;
grant execute on function public.claim_expired_rental_inquiry(uuid, timestamptz)
  to service_role;
grant execute on function public.delete_claimed_expired_rental_inquiry(uuid, uuid, timestamptz)
  to service_role;

comment on table public.rental_retention_claims is
  'Private work claims that lock eligibility fields while expired rental Storage objects are being removed. Expired claims are reclaimed by a later retention run.';
