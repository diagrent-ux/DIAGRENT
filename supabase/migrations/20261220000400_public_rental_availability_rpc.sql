-- Public availability check without exposing customer inquiries or internal calendar blocks.
begin;

create or replace function public.check_public_rental_availability(
  p_product_id uuid,
  p_from timestamptz,
  p_until timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_product_id is null or p_from is null or p_until is null or p_until <= p_from then
    return false;
  end if;

  if not exists (
    select 1
    from public.products p
    where p.id = p_product_id
      and p.active = true
  ) then
    return false;
  end if;

  return not exists (
    select 1
    from public.rental_inquiries ri
    where ri.product_id = p_product_id
      and ri.status in ('pending', 'confirmed')
      and ri.start_at < p_until
      and ri.end_at >= p_from
  )
  and not exists (
    select 1
    from public.availability_blocks ab
    where (ab.product_id is null or ab.product_id = p_product_id)
      and ab.starts_at < p_until
      and ab.ends_at >= p_from
  );
end;
$$;

revoke all on function public.check_public_rental_availability(uuid, timestamptz, timestamptz)
  from public, anon, authenticated;
grant execute on function public.check_public_rental_availability(uuid, timestamptz, timestamptz)
  to anon, authenticated;

comment on function public.check_public_rental_availability(uuid, timestamptz, timestamptz)
  is 'Returns only whether a product is available for a date range; does not expose customer inquiries or calendar block details.';

commit;
