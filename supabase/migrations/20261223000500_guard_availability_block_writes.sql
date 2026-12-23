-- Keep administrative calendar blocks consistent with active rentals.
create or replace function public.guard_availability_block_days()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_start_day date;
  v_end_day date;
  v_product_id uuid;
begin
  v_start_day := (new.starts_at at time zone 'Europe/Warsaw')::date;
  v_end_day := (new.ends_at at time zone 'Europe/Warsaw')::date;

  if new.product_id is null then
    -- Global blocks lock each affected product in stable order.
    perform pg_advisory_xact_lock(hashtextextended(p.id::text, 0))
    from public.products p
    where exists (
      select 1 from public.rental_inquiries ri
      where ri.product_id = p.id
        and ri.status in ('pending','confirmed')
        and (ri.start_at at time zone 'Europe/Warsaw')::date <= v_end_day
        and (ri.end_at at time zone 'Europe/Warsaw')::date >= v_start_day
    )
    order by p.id;
    if exists (
      select 1 from public.rental_inquiries ri
      where ri.status in ('pending','confirmed')
        and (ri.start_at at time zone 'Europe/Warsaw')::date <= v_end_day
        and (ri.end_at at time zone 'Europe/Warsaw')::date >= v_start_day
    ) then
      raise exception using errcode='23P01', message='RENTAL_CALENDAR_BLOCK_CONFLICT';
    end if;
  else
    perform pg_advisory_xact_lock(hashtextextended(new.product_id::text, 0));
    if exists (
      select 1 from public.rental_inquiries ri
      where ri.product_id = new.product_id
        and ri.status in ('pending','confirmed')
        and (ri.start_at at time zone 'Europe/Warsaw')::date <= v_end_day
        and (ri.end_at at time zone 'Europe/Warsaw')::date >= v_start_day
    ) then
      raise exception using errcode='23P01', message='RENTAL_CALENDAR_BLOCK_CONFLICT';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_availability_block_days on public.availability_blocks;
create trigger trg_guard_availability_block_days
before insert or update of product_id, starts_at, ends_at
on public.availability_blocks
for each row
execute function public.guard_availability_block_days();

revoke all on function public.guard_availability_block_days() from public, anon, authenticated;
