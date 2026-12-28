-- Mark rental inquiries as test records and purge all related data after 24 hours.
begin;

alter table public.rental_inquiries
  add column if not exists is_test boolean not null default false,
  add column if not exists test_marked_at timestamptz,
  add column if not exists test_expires_at timestamptz,
  add column if not exists test_marked_by uuid references auth.users(id) on delete set null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.rental_inquiries'::regclass
      and conname = 'rental_inquiries_test_marker_check'
  ) then
    alter table public.rental_inquiries
      add constraint rental_inquiries_test_marker_check
      check (
        (is_test = false and test_marked_at is null and test_expires_at is null)
        or
        (is_test = true and test_marked_at is not null
          and test_expires_at is not null and test_expires_at > test_marked_at)
      );
  end if;
end;
$$;

create index if not exists rental_inquiries_test_expiry_idx
  on public.rental_inquiries(test_expires_at)
  where is_test = true;

create table if not exists public.rental_test_retention_claims (
  inquiry_id uuid primary key references public.rental_inquiries(id) on delete cascade,
  claim_token uuid not null,
  lease_until timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.rental_test_retention_claims enable row level security;
revoke all on public.rental_test_retention_claims from public, anon, authenticated, service_role;

create or replace function public.prevent_claimed_test_rental_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if exists (
    select 1
    from public.rental_test_retention_claims c
    where c.inquiry_id = old.id
      and c.lease_until > now()
  ) then
    raise exception using
      errcode = '55000',
      message = 'TEST_RENTAL_RETENTION_IN_PROGRESS',
      detail = 'To zapytanie testowe jest właśnie usuwane przez retencję. Spróbuj ponownie po zakończeniu operacji.';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$function$;

drop trigger if exists guard_claimed_test_rental_changes on public.rental_inquiries;
create trigger guard_claimed_test_rental_changes
before update or delete on public.rental_inquiries
for each row execute function public.prevent_claimed_test_rental_changes();

create or replace function public.admin_set_rental_test(
  p_inquiry_id uuid,
  p_is_test boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_now timestamptz := now();
  v_row public.rental_inquiries%rowtype;
begin
  if auth.uid() is null or not coalesce(public.is_admin(), false) then
    raise exception using errcode = '42501', message = 'Tylko administrator może oznaczać zapytania jako testowe.';
  end if;

  if p_inquiry_id is null or p_is_test is null then
    raise exception 'Brak wymaganych parametrów.';
  end if;

  select * into v_row
  from public.rental_inquiries
  where id = p_inquiry_id
  for update;

  if not found then
    raise exception 'Nie znaleziono zapytania wynajmu.';
  end if;

  if exists (
    select 1 from public.rental_test_retention_claims c
    where c.inquiry_id = p_inquiry_id and c.lease_until > v_now
  ) then
    raise exception using
      errcode = '55000',
      message = 'TEST_RENTAL_RETENTION_IN_PROGRESS',
      detail = 'Nie można zmienić oznaczenia, ponieważ trwa usuwanie tego zapytania.';
  end if;

  if p_is_test then
    update public.rental_inquiries
       set is_test = true,
           test_marked_at = v_now,
           test_expires_at = v_now + interval '24 hours',
           test_marked_by = auth.uid()
     where id = p_inquiry_id
     returning * into v_row;
  else
    update public.rental_inquiries
       set is_test = false,
           test_marked_at = null,
           test_expires_at = null,
           test_marked_by = null
     where id = p_inquiry_id
     returning * into v_row;
  end if;

  return jsonb_build_object(
    'success', true,
    'id', v_row.id,
    'is_test', v_row.is_test,
    'test_marked_at', v_row.test_marked_at,
    'test_expires_at', v_row.test_expires_at,
    'test_marked_by', v_row.test_marked_by
  );
end;
$function$;

revoke all on function public.admin_set_rental_test(uuid, boolean) from public, anon;
grant execute on function public.admin_set_rental_test(uuid, boolean) to authenticated;

create or replace function public.claim_expired_test_rental(p_inquiry_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_expires_at timestamptz;
  v_token uuid := gen_random_uuid();
  v_claim_token uuid;
begin
  select ri.test_expires_at
    into v_expires_at
    from public.rental_inquiries ri
   where ri.id = p_inquiry_id
     and ri.is_test = true
   for update;

  if not found or v_expires_at is null or v_expires_at > now() then
    return null;
  end if;

  insert into public.rental_test_retention_claims(inquiry_id, claim_token, lease_until)
  values (p_inquiry_id, v_token, now() + interval '30 minutes')
  on conflict (inquiry_id) do update
    set claim_token = excluded.claim_token,
        lease_until = excluded.lease_until
    where public.rental_test_retention_claims.lease_until <= now()
  returning claim_token into v_claim_token;

  return v_claim_token;
end;
$function$;

create or replace function public.renew_test_rental_claim(
  p_inquiry_id uuid,
  p_claim_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update public.rental_test_retention_claims c
     set lease_until = now() + interval '30 minutes'
   where c.inquiry_id = p_inquiry_id
     and c.claim_token = p_claim_token
     and c.lease_until > now()
     and exists (
       select 1 from public.rental_inquiries ri
       where ri.id = p_inquiry_id
         and ri.is_test = true
         and ri.test_expires_at <= now()
     );
  return found;
end;
$function$;

create or replace function public.delete_claimed_test_rental_inquiry(
  p_inquiry_id uuid,
  p_claim_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_rental public.rental_inquiries%rowtype;
  v_email text;
  v_phone_digits text;
  v_coupon_code text;
begin
  perform 1
    from public.rental_test_retention_claims c
   where c.inquiry_id = p_inquiry_id
     and c.claim_token = p_claim_token
     and c.lease_until > now()
   for update;

  if not found then
    return false;
  end if;

  select * into v_rental
    from public.rental_inquiries ri
   where ri.id = p_inquiry_id
     and ri.is_test = true
     and ri.test_expires_at <= now()
   for update;

  if not found then
    return false;
  end if;

  v_email := nullif(lower(btrim(coalesce(v_rental.email, ''))), '');
  v_phone_digits := nullif(regexp_replace(coalesce(v_rental.phone, ''), '\D', '', 'g'), '');
  v_coupon_code := nullif(btrim(coalesce(v_rental.completion_coupon_code, '')), '');

  -- Remove rows created for this rental or its idempotent submission token.
  delete from public.rental_coupon_redemptions r
   where r.rental_inquiry_id = p_inquiry_id
      or (v_rental.submission_key is not null and r.submission_key = v_rental.submission_key);

  delete from public.dn_records where rental_inquiry_id = p_inquiry_id;
  delete from public.rental_receipts where inquiry_id = p_inquiry_id;
  delete from public.rental_invoices where inquiry_id = p_inquiry_id;
  delete from public.rental_contracts where inquiry_id = p_inquiry_id;
  delete from public.rental_protocols where inquiry_id = p_inquiry_id;
  delete from public.rental_documents where inquiry_id = p_inquiry_id;
  delete from public.rental_email_log where rental_id = p_inquiry_id;
  delete from public.rental_extension_requests where rental_id = p_inquiry_id;
  delete from public.rental_extension_links where rental_id = p_inquiry_id;
  delete from public.rental_retention_claims where inquiry_id = p_inquiry_id;

  -- Customer details are a shared cache. Remove only keys not used by another rental.
  if v_email is not null and not exists (
    select 1 from public.rental_inquiries ri
    where ri.id <> p_inquiry_id and lower(btrim(coalesce(ri.email, ''))) = v_email
  ) then
    delete from public.rental_customer_details
     where customer_key = 'email:' || v_email;
  end if;

  if v_phone_digits is not null and not exists (
    select 1 from public.rental_inquiries ri
    where ri.id <> p_inquiry_id
      and regexp_replace(coalesce(ri.phone, ''), '\D', '', 'g') = v_phone_digits
  ) then
    delete from public.rental_customer_details
     where customer_key = 'phone:' || v_phone_digits;
  end if;

  -- The completion email coupon is generated specifically for this rental.
  -- Shared/manual promotional coupons are intentionally preserved.
  if v_coupon_code like 'DIAG10-%' then
    delete from public.rental_coupons c
     where c.code = v_coupon_code
       and not exists (
         select 1 from public.rental_coupon_redemptions r where r.coupon_id = c.id
       );
  end if;

  delete from public.rental_test_retention_claims
   where inquiry_id = p_inquiry_id
     and claim_token = p_claim_token;
  if not found then
    return false;
  end if;

  delete from public.rental_inquiries where id = p_inquiry_id and is_test = true;
  return found;
end;
$function$;

revoke all on function public.claim_expired_test_rental(uuid) from public, anon, authenticated;
revoke all on function public.renew_test_rental_claim(uuid, uuid) from public, anon, authenticated;
revoke all on function public.delete_claimed_test_rental_inquiry(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_expired_test_rental(uuid) to service_role;
grant execute on function public.renew_test_rental_claim(uuid, uuid) to service_role;
grant execute on function public.delete_claimed_test_rental_inquiry(uuid, uuid) to service_role;

-- The regular retention policies must never be responsible for test records.
create or replace function public.cleanup_expired_inquiries()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  deleted_rentals integer := 0;
  deleted_services integer := 0;
  deleted_events integer := 0;
begin
  delete from public.rental_inquiries ri
   where ri.is_test = false
     and ri.status in ('rejected', 'cancelled')
     and ri.closed_at is not null
     and ri.closed_at < now() - interval '12 months'
     and not exists (select 1 from public.rental_contracts rc where rc.inquiry_id = ri.id)
     and not exists (select 1 from public.rental_protocols rp where rp.inquiry_id = ri.id)
     and not exists (select 1 from public.rental_documents rd where rd.inquiry_id = ri.id)
     and not exists (
       select 1 from storage.objects so
        where so.bucket_id = 'rental-documents'
          and so.name like ri.id::text || '/%'
     );
  get diagnostics deleted_rentals = row_count;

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
$function$;

create or replace function public.claim_expired_rental_inquiry(
  p_inquiry_id uuid,
  p_cutoff timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_status text;
  v_end_at timestamptz;
  v_closed_at timestamptz;
  v_is_test boolean;
  v_token uuid := gen_random_uuid();
  v_claim_token uuid;
begin
  select ri.status, ri.end_at, ri.closed_at, ri.is_test
    into v_status, v_end_at, v_closed_at, v_is_test
    from public.rental_inquiries ri
   where ri.id = p_inquiry_id
   for update;

  if not found or coalesce(v_is_test, false) or not (
    (v_status = 'completed' and v_end_at is not null and v_end_at < p_cutoff)
    or
    (v_status in ('rejected', 'cancelled') and v_closed_at is not null and v_closed_at < p_cutoff)
  ) then
    return null;
  end if;

  insert into public.rental_retention_claims (inquiry_id, claim_token, lease_until)
  values (p_inquiry_id, v_token, now() + interval '30 minutes')
  on conflict (inquiry_id) do update
    set claim_token = excluded.claim_token,
        lease_until = excluded.lease_until
    where public.rental_retention_claims.lease_until <= now()
  returning claim_token into v_claim_token;

  return v_claim_token;
end;
$function$;

create or replace function public.delete_claimed_expired_rental_inquiry(
  p_inquiry_id uuid,
  p_claim_token uuid,
  p_cutoff timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_status text;
  v_end_at timestamptz;
  v_closed_at timestamptz;
  v_is_test boolean;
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

  select ri.status, ri.end_at, ri.closed_at, ri.is_test
    into v_status, v_end_at, v_closed_at, v_is_test
    from public.rental_inquiries ri
   where ri.id = p_inquiry_id
   for update;

  if not found or coalesce(v_is_test, false) or not (
    (v_status = 'completed' and v_end_at is not null and v_end_at < p_cutoff)
    or
    (v_status in ('rejected', 'cancelled') and v_closed_at is not null and v_closed_at < p_cutoff)
  ) then
    return false;
  end if;

  delete from public.rental_retention_claims
   where inquiry_id = p_inquiry_id and claim_token = p_claim_token;
  if not found then
    return false;
  end if;

  delete from public.rental_documents where inquiry_id = p_inquiry_id;
  delete from public.rental_contracts where inquiry_id = p_inquiry_id;
  delete from public.rental_protocols where inquiry_id = p_inquiry_id;
  delete from public.rental_inquiries where id = p_inquiry_id and is_test = false;

  return found;
end;
$function$;

create or replace function public.delete_expired_rental_inquiry(
  p_inquiry_id uuid,
  p_cutoff timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_status text;
  v_end_at timestamptz;
  v_closed_at timestamptz;
  v_is_test boolean;
begin
  select ri.status, ri.end_at, ri.closed_at, ri.is_test
    into v_status, v_end_at, v_closed_at, v_is_test
    from public.rental_inquiries ri
   where ri.id = p_inquiry_id
   for update;

  if not found or coalesce(v_is_test, false) or not (
    (v_status = 'completed' and v_end_at is not null and v_end_at < p_cutoff)
    or
    (v_status = 'rejected' and v_closed_at is not null and v_closed_at < p_cutoff)
  ) then
    return false;
  end if;

  delete from public.rental_documents where inquiry_id = p_inquiry_id;
  delete from public.rental_contracts where inquiry_id = p_inquiry_id;
  delete from public.rental_protocols where inquiry_id = p_inquiry_id;
  delete from public.rental_inquiries where id = p_inquiry_id and is_test = false;

  return found;
end;
$function$;

-- Test inquiries must not reserve calendar days or block availability calculations.
create or replace function public.check_rental_day_availability(
  p_product_id uuid,
  p_from timestamptz,
  p_until timestamptz,
  p_exclude_inquiry_id uuid default null
)
returns boolean
language plpgsql
security definer
set search_path = 'pg_catalog', 'public'
as $function$
declare
  v_from_day date;
  v_until_day date;
begin
  if p_product_id is null or p_from is null or p_until is null or p_until <= p_from then
    return false;
  end if;

  v_from_day := (p_from at time zone 'Europe/Warsaw')::date;
  v_until_day := (p_until at time zone 'Europe/Warsaw')::date;

  if exists (
    select 1 from public.rental_inquiries ri
    where ri.product_id = p_product_id
      and ri.is_test = false
      and ri.status in ('pending','confirmed')
      and (p_exclude_inquiry_id is null or ri.id <> p_exclude_inquiry_id)
      and (ri.start_at at time zone 'Europe/Warsaw')::date <= v_until_day
      and (ri.end_at at time zone 'Europe/Warsaw')::date >= v_from_day
  ) then return false; end if;

  if exists (
    select 1 from public.availability_blocks ab
    where ab.product_id = p_product_id
      and (ab.starts_at at time zone 'Europe/Warsaw')::date <= v_until_day
      and ((ab.ends_at at time zone 'Europe/Warsaw') - interval '1 microsecond')::date >= v_from_day
  ) then return false; end if;

  if exists (
    select 1 from public.availability_blocks ab
    where ab.product_id is null and (
      v_from_day between (ab.starts_at at time zone 'Europe/Warsaw')::date and ((ab.ends_at at time zone 'Europe/Warsaw') - interval '1 microsecond')::date
      or v_until_day between (ab.starts_at at time zone 'Europe/Warsaw')::date and ((ab.ends_at at time zone 'Europe/Warsaw') - interval '1 microsecond')::date
    )
  ) then return false; end if;

  return true;
end;
$function$;

create or replace function public.get_public_rental_blocked_days(
  p_product_id uuid,
  p_from date,
  p_until date,
  p_exclude_inquiry_id uuid default null
)
returns table(blocked_day date)
language sql
security definer
set search_path = ''
as $function$
  with unavailable_ranges as (
    select
      (ri.start_at at time zone 'Europe/Warsaw')::date as first_day,
      (ri.end_at at time zone 'Europe/Warsaw')::date as last_day
    from public.rental_inquiries ri
    where ri.product_id = p_product_id
      and ri.is_test = false
      and ri.status in ('pending', 'confirmed')
      and (p_exclude_inquiry_id is null or ri.id <> p_exclude_inquiry_id)
      and (ri.start_at at time zone 'Europe/Warsaw')::date <= p_until
      and (ri.end_at at time zone 'Europe/Warsaw')::date >= p_from

    union all

    select
      (ab.starts_at at time zone 'Europe/Warsaw')::date as first_day,
      ((ab.ends_at at time zone 'Europe/Warsaw') - interval '1 microsecond')::date as last_day
    from public.availability_blocks ab
    where (ab.product_id is null or ab.product_id = p_product_id)
      and (ab.starts_at at time zone 'Europe/Warsaw')::date <= p_until
      and ((ab.ends_at at time zone 'Europe/Warsaw') - interval '1 microsecond')::date >= p_from
  )
  select distinct days.day_value::date as blocked_day
  from unavailable_ranges r
  cross join lateral generate_series(
    greatest(r.first_day, p_from)::timestamp,
    least(r.last_day, p_until)::timestamp,
    interval '1 day'
  ) as days(day_value)
  where r.first_day <= r.last_day
  order by blocked_day;
$function$;

create or replace function public.guard_rental_calendar_days()
returns trigger
language plpgsql
security definer
set search_path = 'pg_catalog', 'public'
as $function$
declare
  v_start_day date;
  v_end_day date;
  v_exclude_id uuid;
begin
  if new.is_test = true or new.status not in ('pending','confirmed') or new.product_id is null then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    v_exclude_id := old.id;
  else
    v_exclude_id := null;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(new.product_id::text,0));
  v_start_day := (new.start_at at time zone 'Europe/Warsaw')::date;
  v_end_day := (new.end_at at time zone 'Europe/Warsaw')::date;

  if exists (
    select 1 from public.rental_inquiries ri
    where ri.product_id = new.product_id
      and ri.is_test = false
      and ri.status in ('pending','confirmed')
      and (v_exclude_id is null or ri.id <> v_exclude_id)
      and (ri.start_at at time zone 'Europe/Warsaw')::date <= v_end_day
      and (ri.end_at at time zone 'Europe/Warsaw')::date >= v_start_day
  ) then
    raise exception using errcode='23P01', message='RENTAL_CALENDAR_DAY_CONFLICT',
      detail='One or more calendar days in this rental are already reserved.';
  end if;

  if exists (
    select 1 from public.availability_blocks ab
    where ab.product_id = new.product_id
      and (ab.starts_at at time zone 'Europe/Warsaw')::date <= v_end_day
      and ((ab.ends_at at time zone 'Europe/Warsaw')-interval '1 microsecond')::date >= v_start_day
  ) then
    raise exception using errcode='23P01', message='RENTAL_CALENDAR_BLOCK_CONFLICT',
      detail='One or more calendar days are blocked for this product.';
  end if;

  if exists (
    select 1 from public.availability_blocks ab
    where ab.product_id is null and (
      v_start_day between (ab.starts_at at time zone 'Europe/Warsaw')::date and ((ab.ends_at at time zone 'Europe/Warsaw')-interval '1 microsecond')::date
      or v_end_day between (ab.starts_at at time zone 'Europe/Warsaw')::date and ((ab.ends_at at time zone 'Europe/Warsaw')-interval '1 microsecond')::date
    )
  ) then
    raise exception using errcode='23P01', message='RENTAL_CALENDAR_BLOCK_CONFLICT',
      detail='Pickup and return cannot take place during a global DIAGRENT closure.';
  end if;
  return new;
end;
$function$;

create or replace function public.guard_availability_block_calendar_days()
returns trigger
language plpgsql
security definer
set search_path = 'pg_catalog', 'public'
as $function$
declare
  v_start_day date;
  v_end_day date;
  v_product_id uuid;
begin
  v_start_day := (new.starts_at at time zone 'Europe/Warsaw')::date;
  v_end_day := ((new.ends_at at time zone 'Europe/Warsaw') - interval '1 microsecond')::date;

  if new.product_id is null then
    for v_product_id in select p.id from public.products p order by p.id loop
      perform pg_advisory_xact_lock(hashtextextended(v_product_id::text,0));
    end loop;
    if exists (
      select 1 from public.rental_inquiries ri
      where ri.is_test = false
        and ri.status in ('pending','confirmed')
        and (tg_op <> 'UPDATE' or ri.id is distinct from old.id)
        and (
          (ri.start_at at time zone 'Europe/Warsaw')::date between v_start_day and v_end_day
          or (ri.end_at at time zone 'Europe/Warsaw')::date between v_start_day and v_end_day
        )
    ) then
      raise exception using errcode='23P01', message='RENTAL_CALENDAR_BLOCK_CONFLICT',
        detail='The global closure overlaps a rental pickup or return day.';
    end if;
  else
    perform pg_advisory_xact_lock(hashtextextended(new.product_id::text,0));
    if exists (
      select 1 from public.rental_inquiries ri
      where ri.product_id = new.product_id
        and ri.is_test = false
        and ri.status in ('pending','confirmed')
        and (tg_op <> 'UPDATE' or ri.id is distinct from old.id)
        and (ri.start_at at time zone 'Europe/Warsaw')::date <= v_end_day
        and (ri.end_at at time zone 'Europe/Warsaw')::date >= v_start_day
    ) then
      raise exception using errcode='23P01', message='RENTAL_CALENDAR_BLOCK_CONFLICT',
        detail='The product-specific block overlaps an active rental.';
    end if;
  end if;
  return new;
end;
$function$;

create or replace function public.guard_global_rental_hour_block_changes()
returns trigger
language plpgsql
security definer
set search_path = 'pg_catalog', 'public'
as $function$
begin
  perform pg_advisory_xact_lock(hashtextextended('diagrent:global-rental-hour-blocks', 0));

  if exists (
    select 1 from public.global_rental_time_blocks b
    where b.id is distinct from new.id
      and b.starts_at < new.ends_at
      and b.ends_at > new.starts_at
  ) then
    raise exception using errcode='23P01', message='GLOBAL_RENTAL_TIME_BLOCK_OVERLAP',
      detail='The new global time block overlaps an existing block.';
  end if;

  if exists (
    select 1 from public.rental_inquiries ri
    where ri.is_test = false
      and ri.status in ('pending','confirmed')
      and (
        (ri.start_at >= new.starts_at and ri.start_at < new.ends_at)
        or (ri.end_at >= new.starts_at and ri.end_at < new.ends_at)
      )
  ) then
    raise exception using errcode='23P01', message='GLOBAL_RENTAL_TIME_BLOCK_CONFLICT',
      detail='An active rental already has a pickup or return inside this time block.';
  end if;
  return new;
end;
$function$;

create or replace function public.confirm_rental_atomic(p_inquiry_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = 'pg_catalog', 'public'
as $function$
declare
  v_inquiry public.rental_inquiries%rowtype;
  v_conflict uuid;
begin
  select * into v_inquiry from public.rental_inquiries where id = p_inquiry_id for update;
  if not found then return jsonb_build_object('result', 'not_found'); end if;
  if v_inquiry.status = 'confirmed' then return jsonb_build_object('result', 'already_confirmed'); end if;
  if v_inquiry.status <> 'pending' then return jsonb_build_object('result', 'invalid_status', 'status', v_inquiry.status); end if;

  perform pg_advisory_xact_lock(hashtextextended(v_inquiry.product_id::text, 0));
  select id into v_conflict
  from public.rental_inquiries
  where product_id = v_inquiry.product_id
    and is_test = false
    and status = 'confirmed'
    and id <> p_inquiry_id
    and start_at < v_inquiry.end_at
    and end_at > v_inquiry.start_at
  limit 1;
  if v_conflict is not null then return jsonb_build_object('result', 'rental_conflict'); end if;

  select id into v_conflict
  from public.availability_blocks
  where (product_id is null or product_id = v_inquiry.product_id)
    and starts_at < v_inquiry.end_at and ends_at > v_inquiry.start_at
  limit 1;
  if v_conflict is not null then return jsonb_build_object('result', 'availability_block'); end if;

  update public.rental_inquiries
  set status = 'confirmed',
      customer_confirmation_status = 'pending',
      customer_confirmation_attempts = 0,
      customer_confirmation_next_attempt_at = now(),
      customer_confirmation_error = null
  where id = p_inquiry_id and status = 'pending';
  if not found then return jsonb_build_object('result', 'state_changed'); end if;
  return jsonb_build_object('result', 'confirmed');
end;
$function$;

create or replace function public.confirm_rental_atomic_admin(
  p_inquiry_id uuid,
  p_allow_global_vacation_override boolean,
  p_override_by uuid
)
returns jsonb
language plpgsql
security definer
set search_path = 'public', 'pg_temp'
as $function$
declare
  v_inquiry public.rental_inquiries%rowtype;
  v_conflict uuid;
  v_vacation_reason text;
begin
  select * into v_inquiry from public.rental_inquiries where id = p_inquiry_id for update;
  if not found then return jsonb_build_object('result', 'not_found'); end if;
  if v_inquiry.status = 'confirmed' then return jsonb_build_object('result', 'already_confirmed'); end if;
  if v_inquiry.status <> 'pending' then return jsonb_build_object('result', 'invalid_status', 'status', v_inquiry.status); end if;
  if coalesce(p_allow_global_vacation_override, false) and p_override_by is null then
    return jsonb_build_object('result', 'invalid_override_actor');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_inquiry.product_id::text, 0));

  select id into v_conflict
  from public.rental_inquiries
  where product_id = v_inquiry.product_id
    and is_test = false
    and status = 'confirmed'
    and id <> p_inquiry_id
    and start_at < v_inquiry.end_at
    and end_at > v_inquiry.start_at
  limit 1;
  if v_conflict is not null then return jsonb_build_object('result', 'rental_conflict'); end if;

  if coalesce(p_allow_global_vacation_override, false) then
    select string_agg(
      distinct coalesce(nullif(btrim(reason), ''), 'Urlop DIAGRENT'),
      ', ' order by coalesce(nullif(btrim(reason), ''), 'Urlop DIAGRENT')
    )
    into v_vacation_reason
    from public.availability_blocks
    where product_id is null
      and lower(coalesce(reason, '')) like '%urlop%'
      and starts_at < v_inquiry.end_at and ends_at > v_inquiry.start_at;

    if v_vacation_reason is null then return jsonb_build_object('result', 'override_not_applicable'); end if;

    select id into v_conflict
    from public.availability_blocks
    where starts_at < v_inquiry.end_at and ends_at > v_inquiry.start_at
      and (
        product_id = v_inquiry.product_id
        or (product_id is null and lower(coalesce(reason, '')) not like '%urlop%')
      )
    limit 1;
  else
    select id into v_conflict
    from public.availability_blocks
    where (product_id is null or product_id = v_inquiry.product_id)
      and starts_at < v_inquiry.end_at and ends_at > v_inquiry.start_at
    limit 1;
  end if;

  if v_conflict is not null then return jsonb_build_object('result', 'availability_block'); end if;

  update public.rental_inquiries
  set status = 'confirmed',
      availability_override_reason = case when coalesce(p_allow_global_vacation_override, false) then v_vacation_reason else null end,
      availability_override_by = case when coalesce(p_allow_global_vacation_override, false) then p_override_by else null end,
      availability_override_at = case when coalesce(p_allow_global_vacation_override, false) then now() else null end
  where id = p_inquiry_id and status = 'pending';
  if not found then return jsonb_build_object('result', 'state_changed'); end if;

  return jsonb_build_object(
    'result', 'confirmed',
    'availability_override_applied', coalesce(p_allow_global_vacation_override, false)
  );
end;
$function$;

-- Public availability endpoint also ignores records marked as tests.
create or replace function public.get_public_rental_availability_info(
  p_product_id uuid,
  p_from timestamptz,
  p_until timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = 'pg_catalog', 'public'
as $function$
declare
  v_duration interval;
  v_candidate timestamptz;
  v_candidate_local timestamp without time zone;
  v_candidate_end timestamptz;
  v_candidate_start_day date;
  v_candidate_end_day date;
  v_conflict_end_day date;
  v_unavailable_from timestamptz;
  v_unavailable_until timestamptz;
  v_day_offset integer;
  v_step integer;
  v_is_open boolean;
  v_opens_at time without time zone;
  v_closes_at time without time zone;
  v_schedule_found boolean;
begin
  if p_product_id is null or p_from is null or p_until is null or p_until <= p_from
     or not exists (select 1 from public.products p where p.id = p_product_id and p.active = true) then
    return jsonb_build_object('available', false, 'next_available_from', null,
      'unavailable_from', null, 'unavailable_until', null);
  end if;

  v_duration := p_until - p_from;
  v_candidate := p_from;

  select conflicts.starts_at, conflicts.ends_at
    into v_unavailable_from, v_unavailable_until
  from (
    select ri.start_at as starts_at, ri.end_at as ends_at
    from public.rental_inquiries ri
    where ri.product_id = p_product_id
      and ri.is_test = false
      and ri.status in ('pending', 'confirmed')
      and (ri.start_at at time zone 'Europe/Warsaw')::date <= (p_until at time zone 'Europe/Warsaw')::date
      and (ri.end_at at time zone 'Europe/Warsaw')::date >= (p_from at time zone 'Europe/Warsaw')::date

    union all

    select ab.starts_at, ab.ends_at
    from public.availability_blocks ab
    where ab.product_id = p_product_id
      and (ab.starts_at at time zone 'Europe/Warsaw')::date <= (p_until at time zone 'Europe/Warsaw')::date
      and ((ab.ends_at at time zone 'Europe/Warsaw') - interval '1 microsecond')::date >= (p_from at time zone 'Europe/Warsaw')::date

    union all

    select ab.starts_at, ab.ends_at
    from public.availability_blocks ab
    where ab.product_id is null
      and (
        (p_from at time zone 'Europe/Warsaw')::date between
          (ab.starts_at at time zone 'Europe/Warsaw')::date
          and ((ab.ends_at at time zone 'Europe/Warsaw') - interval '1 microsecond')::date
        or
        (p_until at time zone 'Europe/Warsaw')::date between
          (ab.starts_at at time zone 'Europe/Warsaw')::date
          and ((ab.ends_at at time zone 'Europe/Warsaw') - interval '1 microsecond')::date
      )
  ) conflicts
  order by conflicts.starts_at, conflicts.ends_at desc
  limit 1;

  for v_step in 1..730 loop
    v_candidate_local := v_candidate at time zone 'Europe/Warsaw';
    v_schedule_found := false;

    for v_day_offset in 0..14 loop
      select h.is_open, h.opens_at, h.closes_at
        into v_is_open, v_opens_at, v_closes_at
      from public.rental_weekly_hours h
      where h.day_of_week = extract(isodow from (v_candidate_local::date + v_day_offset))::smallint;

      if found and coalesce(v_is_open, false) then
        if v_day_offset > 0 or v_candidate_local::time < v_opens_at then
          v_candidate_local := (v_candidate_local::date + v_day_offset) + v_opens_at;
        elsif v_candidate_local::time > v_closes_at then
          continue;
        else
          v_candidate_local := v_candidate_local::date + v_candidate_local::time;
        end if;
        v_schedule_found := true;
        exit;
      end if;
    end loop;

    if not v_schedule_found then
      return jsonb_build_object('available', false, 'next_available_from', null,
        'unavailable_from', v_unavailable_from, 'unavailable_until', v_unavailable_until);
    end if;

    v_candidate := v_candidate_local at time zone 'Europe/Warsaw';
    v_candidate_end := v_candidate + v_duration;
    v_candidate_start_day := (v_candidate at time zone 'Europe/Warsaw')::date;
    v_candidate_end_day := (v_candidate_end at time zone 'Europe/Warsaw')::date;

    select max(conflicts.last_day)
      into v_conflict_end_day
    from (
      select (ri.end_at at time zone 'Europe/Warsaw')::date as last_day
      from public.rental_inquiries ri
      where ri.product_id = p_product_id
        and ri.is_test = false
        and ri.status in ('pending', 'confirmed')
        and (ri.start_at at time zone 'Europe/Warsaw')::date <= v_candidate_end_day
        and (ri.end_at at time zone 'Europe/Warsaw')::date >= v_candidate_start_day

      union all

      select ((ab.ends_at at time zone 'Europe/Warsaw') - interval '1 microsecond')::date as last_day
      from public.availability_blocks ab
      where ab.product_id = p_product_id
        and (ab.starts_at at time zone 'Europe/Warsaw')::date <= v_candidate_end_day
        and ((ab.ends_at at time zone 'Europe/Warsaw') - interval '1 microsecond')::date >= v_candidate_start_day

      union all

      select ((ab.ends_at at time zone 'Europe/Warsaw') - interval '1 microsecond')::date as last_day
      from public.availability_blocks ab
      where ab.product_id is null
        and (
          v_candidate_start_day between
            (ab.starts_at at time zone 'Europe/Warsaw')::date
            and ((ab.ends_at at time zone 'Europe/Warsaw') - interval '1 microsecond')::date
          or
          v_candidate_end_day between
            (ab.starts_at at time zone 'Europe/Warsaw')::date
            and ((ab.ends_at at time zone 'Europe/Warsaw') - interval '1 microsecond')::date
        )
    ) conflicts;

    if v_conflict_end_day is null then
      return jsonb_build_object(
        'available', v_candidate = p_from,
        'next_available_from', case when v_candidate = p_from then null else v_candidate end,
        'unavailable_from', v_unavailable_from,
        'unavailable_until', v_unavailable_until
      );
    end if;

    v_candidate_local := (v_conflict_end_day + 1)::timestamp without time zone + interval '10 hours';
    v_candidate := v_candidate_local at time zone 'Europe/Warsaw';
  end loop;

  return jsonb_build_object('available', false, 'next_available_from', null,
    'unavailable_from', v_unavailable_from, 'unavailable_until', v_unavailable_until);
end;
$function$;

-- Scheduled test cleanup runs separately from the normal 12-month and five-year retention.
create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
declare
  v_job_id bigint;
begin
  select jobid into v_job_id
  from cron.job
  where jobname = 'diagrent-test-rental-retention-24h';

  if v_job_id is not null then
    perform cron.unschedule(v_job_id);
  end if;

  perform cron.schedule(
    'diagrent-test-rental-retention-24h',
    '*/5 * * * *',
    $job$
      select net.http_post(
        url := 'https://erggabxyyzpkhbwzjwcs.supabase.co/functions/v1/rapid-endpoint',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-retention-secret', (
            select decrypted_secret
            from vault.decrypted_secrets
            where name = 'retention_cron_secret'
            limit 1
          )
        ),
        body := '{"mode":"tests_only"}'::jsonb
      );
    $job$
  );
end;
$$;

commit;
