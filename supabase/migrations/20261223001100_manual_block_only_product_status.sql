create or replace function public.has_manual_product_availability_block(
  p_product_id uuid,
  p_day date default (now() at time zone 'Europe/Warsaw')::date
)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when p_product_id is null or p_day is null then false
    else exists (
      select 1
      from public.availability_blocks ab
      where (ab.product_id = p_product_id or ab.product_id is null)
        and p_day between
          (ab.starts_at at time zone 'Europe/Warsaw')::date
          and
          (ab.ends_at at time zone 'Europe/Warsaw')::date
    )
  end;
$$;

revoke all on function public.has_manual_product_availability_block(uuid, date)
  from public, anon, authenticated;
grant execute on function public.has_manual_product_availability_block(uuid, date)
  to anon, authenticated;

comment on function public.has_manual_product_availability_block(uuid, date) is
  'Public-safe boolean for explicitly configured availability_blocks only. Does not include pending or confirmed rentals.';
