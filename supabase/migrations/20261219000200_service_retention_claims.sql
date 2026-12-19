-- DIAGRENT: atomic retention claims for service inquiries.
-- No customer records or Storage objects are deleted by this migration.

begin;

create table if not exists public.service_retention_claims (
  inquiry_id uuid primary key references public.service_inquiries(id) on delete cascade,
  claim_token uuid not null,
  lease_until timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.service_retention_claims enable row level security;
revoke all on public.service_retention_claims from public, anon, authenticated, service_role;

create or replace function public.guard_claimed_service_retention()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.service_retention_claims c
    where c.inquiry_id = old.id
  ) then
    -- Skip a concurrent DELETE in the daily SQL cleanup; reject edits.
    if tg_op = 'DELETE' then return null; end if;
    raise exception 'This service inquiry is temporarily locked by the retention process. Try again later.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_claimed_service_retention on public.service_inquiries;
create trigger trg_guard_claimed_service_retention
before update or delete on public.service_inquiries
for each row execute function public.guard_claimed_service_retention();

create or replace function public.claim_expired_service_inquiry(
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
  v_closed_at timestamptz;
  v_token uuid := gen_random_uuid();
begin
  select si.status, si.closed_at into v_status, v_closed_at
  from public.service_inquiries si
  where si.id = p_inquiry_id
  for update;

  if not found or v_status not in ('rejected','completed')
     or v_closed_at is null or v_closed_at >= p_cutoff then
    return null;
  end if;

  insert into public.service_retention_claims(inquiry_id,claim_token,lease_until)
  values(p_inquiry_id,v_token,now()+interval '30 minutes')
  on conflict(inquiry_id) do update
    set claim_token=excluded.claim_token, lease_until=excluded.lease_until
    where public.service_retention_claims.lease_until <= now()
  returning claim_token into v_token;

  return v_token;
end;
$$;

create or replace function public.renew_service_retention_claim(
  p_inquiry_id uuid,
  p_claim_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.service_retention_claims
  set lease_until=now()+interval '30 minutes'
  where inquiry_id=p_inquiry_id and claim_token=p_claim_token and lease_until>now();
  return found;
end;
$$;

create or replace function public.delete_claimed_expired_service_inquiry(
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
  v_closed_at timestamptz;
begin
  perform 1 from public.service_retention_claims c
  where c.inquiry_id=p_inquiry_id and c.claim_token=p_claim_token and c.lease_until>now()
  for update;
  if not found then return false; end if;

  select si.status,si.closed_at into v_status,v_closed_at
  from public.service_inquiries si where si.id=p_inquiry_id for update;

  if not found or v_status not in ('rejected','completed')
     or v_closed_at is null or v_closed_at>=p_cutoff then
    return false;
  end if;

  delete from public.service_retention_claims
  where inquiry_id=p_inquiry_id and claim_token=p_claim_token;
  if not found then return false; end if;

  delete from public.service_inquiries where id=p_inquiry_id;
  return found;
end;
$$;

revoke all on function public.claim_expired_service_inquiry(uuid,timestamptz) from public,anon,authenticated;
revoke all on function public.renew_service_retention_claim(uuid,uuid) from public,anon,authenticated;
revoke all on function public.delete_claimed_expired_service_inquiry(uuid,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.claim_expired_service_inquiry(uuid,timestamptz) to service_role;
grant execute on function public.renew_service_retention_claim(uuid,uuid) to service_role;
grant execute on function public.delete_claimed_expired_service_inquiry(uuid,uuid,timestamptz) to service_role;

comment on table public.service_retention_claims is
  'Private 30-minute leases preventing service inquiry edits/deletes during Storage retention cleanup.';

commit;
