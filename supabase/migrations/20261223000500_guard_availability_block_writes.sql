-- Keep calendar blocks and rentals mutually consistent, including global blocks.
create or replace function public.guard_availability_block_calendar_days()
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
    for v_product_id in
      select p.id from public.products p order by p.id
    loop
      perform pg_advisory_xact_lock(hashtextextended(v_product_id::text, 0));
    end loop;
  else
    perform pg_advisory_xact_lock(hashtextextended(new.product_id::text, 0));
  end if;

  if exists (
    select 1
    from public.rental_inquiries ri
    where ri.status in ('pending', 'confirmed')
      and (new.product_id is null or ri.product_id = new.product_id)
      and (tg_op <> 'UPDATE' or ri.id is distinct from old.id)
      and (ri.start_at at time zone 'Europe/Warsaw')::date <= v_end_day
      and (ri.end_at at time zone 'Europe/Warsaw')::date >= v_start_day
  ) then
    raise exception using
      errcode = '23P01',
      message = 'RENTAL_CALENDAR_BLOCK_CONFLICT',
      detail = 'The requested calendar block overlaps an active rental.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_availability_block_calendar_days on public.availability_blocks;
create trigger trg_guard_availability_block_calendar_days
before insert or update of product_id, starts_at, ends_at
on public.availability_blocks
for each row
execute function public.guard_availability_block_calendar_days();

revoke all on function public.guard_availability_block_calendar_days() from public, anon, authenticated;
