-- Return only public availability and the next free start for the same rental duration.
-- Internal customer and calendar records remain protected by SECURITY DEFINER.
begin;

create or replace function public.get_public_rental_availability_info(
  p_product_id uuid,
  p_from timestamptz,
  p_until timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_duration interval;
  v_candidate timestamptz;
  v_conflict_end timestamptz;
  v_step integer;
begin
  if p_product_id is null or p_from is null or p_until is null or p_until <= p_from then
    return jsonb_build_object('available', false, 'next_available_from', null);
  end if;

  if not exists (
    select 1
    from public.products p
    where p.id = p_product_id
      and p.active = true
  ) then
    return jsonb_build_object('available', false, 'next_available_from', null);
  end if;

  v_duration := p_until - p_from;
  v_candidate := p_from;

  -- Move the candidate to the end of each conflicting reservation/block.
  -- Rechecking after every move also handles consecutive bookings and vacation periods.
  for v_step in 1..730 loop
    select max(conflicts.ends_at)
      into v_conflict_end
    from (
      select ri.end_at as ends_at
      from public.rental_inquiries ri
      where ri.product_id = p_product_id
        and ri.status in ('pending', 'confirmed')
        and ri.start_at < v_candidate + v_duration
        and ri.end_at > v_candidate

      union all

      select ab.ends_at
      from public.availability_blocks ab
      where (ab.product_id is null or ab.product_id = p_product_id)
        and ab.starts_at < v_candidate + v_duration
        and ab.ends_at > v_candidate
    ) conflicts;

    if v_conflict_end is null then
      return jsonb_build_object(
        'available', v_candidate = p_from,
        'next_available_from', case when v_candidate = p_from then null else v_candidate end
      );
    end if;

    v_candidate := greatest(v_candidate, v_conflict_end);
  end loop;

  return jsonb_build_object('available', false, 'next_available_from', null);
end;
$$;

revoke all on function public.get_public_rental_availability_info(uuid, timestamptz, timestamptz)
  from public, anon, authenticated;
grant execute on function public.get_public_rental_availability_info(uuid, timestamptz, timestamptz)
  to anon, authenticated, service_role;

comment on function public.get_public_rental_availability_info(uuid, timestamptz, timestamptz)
  is 'Returns only rental availability and the earliest subsequent free start for the same duration; never exposes customer or calendar-block details.';

commit;
