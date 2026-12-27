-- Return only active product IDs with a product-specific manual block for the requested Warsaw-local day.
-- This is a batch equivalent of has_manual_product_availability_block(); it does not expose
-- block reasons, dates, customer rentals, or global vacation blocks.
begin;

create or replace function public.get_public_manual_product_availability_blocks(
  p_day date default (now() at time zone 'Europe/Warsaw')::date
)
returns table (product_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct ab.product_id
  from public.availability_blocks as ab
  join public.products as p
    on p.id = ab.product_id
   and p.active = true
  where ab.product_id is not null
    and p_day is not null
    and p_day between
      (ab.starts_at at time zone 'Europe/Warsaw')::date
      and
      ((ab.ends_at at time zone 'Europe/Warsaw') - interval '1 microsecond')::date;
$$;

revoke all on function public.get_public_manual_product_availability_blocks(date)
  from public, anon, authenticated;
grant execute on function public.get_public_manual_product_availability_blocks(date)
  to anon, authenticated;

comment on function public.get_public_manual_product_availability_blocks(date) is
  'Returns only active product IDs with product-specific manual blocks for a Warsaw-local day. Excludes global vacation blocks and rental inquiry data.';

commit;
