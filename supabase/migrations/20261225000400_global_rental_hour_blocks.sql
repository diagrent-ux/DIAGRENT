-- Global time blocks for all equipment.
-- Only pickup and return timestamps are blocked; rentals may span a blocked interval.
begin;

create table if not exists public.global_rental_time_blocks (
  id uuid primary key default gen_random_uuid(),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  created_at timestamptz not null default now(),
  constraint global_rental_time_blocks_positive_interval check (ends_at > starts_at)
);

create index if not exists global_rental_time_blocks_starts_ends_idx
  on public.global_rental_time_blocks (starts_at, ends_at);

alter table public.global_rental_time_blocks enable row level security;

drop policy if exists "Admins manage global rental time blocks"
  on public.global_rental_time_blocks;

create policy "Admins manage global rental time blocks"
  on public.global_rental_time_blocks
  for all
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

revoke all on table public.global_rental_time_blocks from public, anon;
grant select, insert, update, delete
  on table public.global_rental_time_blocks to authenticated, service_role;

comment on table public.global_rental_time_blocks is
  'Global DIAGRENT time blocks. Affects pickup and return timestamps for every product; does not block a whole date or a rental already in progress.';

create or replace function public.get_public_rental_global_time_blocks(
  p_from timestamptz,
  p_until timestamptz
)
returns table(starts_at timestamptz, ends_at timestamptz)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if p_from is null or p_until is null or p_until <= p_from
     or p_until > p_from + interval '550 days' then
    raise exception 'Invalid public rental time-block query range';
  end if;

  return query
    select b.starts_at, b.ends_at
    from public.global_rental_time_blocks b
    where b.starts_at < p_until
      and b.ends_at > p_from
    order by b.starts_at;
end;
$$;

revoke all on function public.get_public_rental_global_time_blocks(timestamptz, timestamptz)
  from public, anon, authenticated;
grant execute on function public.get_public_rental_global_time_blocks(timestamptz, timestamptz)
  to anon, authenticated, service_role;

comment on function public.get_public_rental_global_time_blocks(timestamptz, timestamptz) is
  'Returns only global blocked time intervals, without reasons, products, or customer data.';

create or replace function public.check_public_rental_hour_availability(
  p_pickup_at timestamptz,
  p_return_at timestamptz
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case
    when p_pickup_at is null or p_return_at is null or p_return_at <= p_pickup_at then false
    else not exists (
      select 1
      from public.global_rental_time_blocks b
      where (p_pickup_at >= b.starts_at and p_pickup_at < b.ends_at)
         or (p_return_at >= b.starts_at and p_return_at < b.ends_at)
    )
  end;
$$;

revoke all on function public.check_public_rental_hour_availability(timestamptz, timestamptz)
  from public, anon, authenticated;
grant execute on function public.check_public_rental_hour_availability(timestamptz, timestamptz)
  to anon, authenticated, service_role;

comment on function public.check_public_rental_hour_availability(timestamptz, timestamptz) is
  'Returns false only when pickup or return timestamp falls inside a global DIAGRENT time block.';

create or replace function public.guard_global_rental_hour_block_changes()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('diagrent:global-rental-hour-blocks', 0));

  if exists (
    select 1
    from public.global_rental_time_blocks b
    where b.id is distinct from new.id
      and b.starts_at < new.ends_at
      and b.ends_at > new.starts_at
  ) then
    raise exception using
      errcode = '23P01',
      message = 'GLOBAL_RENTAL_TIME_BLOCK_OVERLAP',
      detail = 'The new global time block overlaps an existing block.';
  end if;

  if exists (
    select 1
    from public.rental_inquiries ri
    where ri.status in ('pending', 'confirmed')
      and (
        (ri.start_at >= new.starts_at and ri.start_at < new.ends_at)
        or (ri.end_at >= new.starts_at and ri.end_at < new.ends_at)
      )
  ) then
    raise exception using
      errcode = '23P01',
      message = 'GLOBAL_RENTAL_TIME_BLOCK_CONFLICT',
      detail = 'An active rental already has a pickup or return inside this time block.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_global_rental_hour_block_changes
  on public.global_rental_time_blocks;

create trigger trg_guard_global_rental_hour_block_changes
  before insert or update of starts_at, ends_at
  on public.global_rental_time_blocks
  for each row
  execute function public.guard_global_rental_hour_block_changes();

create or replace function public.guard_rental_endpoints_against_global_time_blocks()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.status not in ('pending', 'confirmed') then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('diagrent:global-rental-hour-blocks', 0));

  if exists (
    select 1
    from public.global_rental_time_blocks b
    where (new.start_at >= b.starts_at and new.start_at < b.ends_at)
       or (new.end_at >= b.starts_at and new.end_at < b.ends_at)
  ) then
    raise exception using
      errcode = '23P01',
      message = 'GLOBAL_RENTAL_TIME_BLOCK_CONFLICT',
      detail = 'Pickup and return cannot take place inside a global DIAGRENT time block.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_rental_global_hour_blocks
  on public.rental_inquiries;

create trigger trg_guard_rental_global_hour_blocks
  before insert or update of start_at, end_at, status
  on public.rental_inquiries
  for each row
  execute function public.guard_rental_endpoints_against_global_time_blocks();

commit;
