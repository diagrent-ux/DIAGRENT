-- DIAGRENT: allow a deliberately approved one-off exception to global vacation blocks.
-- The exception never bypasses confirmed rentals, product-specific blocks, or other global blocks.

alter table public.rental_inquiries
  add column if not exists availability_override_reason text,
  add column if not exists availability_override_by uuid,
  add column if not exists availability_override_at timestamptz;

comment on column public.rental_inquiries.availability_override_reason is
  'Global vacation block reason explicitly overridden by an administrator for this confirmed rental.';
comment on column public.rental_inquiries.availability_override_by is
  'Auth user UUID of the administrator who approved the global vacation exception.';
comment on column public.rental_inquiries.availability_override_at is
  'Timestamp when the administrator approved the global vacation exception.';

create or replace function public.confirm_rental_atomic_admin(
  p_inquiry_id uuid,
  p_allow_global_vacation_override boolean,
  p_override_by uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_inquiry public.rental_inquiries%rowtype;
  v_conflict uuid;
  v_vacation_reason text;
begin
  select * into v_inquiry
  from public.rental_inquiries
  where id = p_inquiry_id
  for update;

  if not found then
    return jsonb_build_object('result', 'not_found');
  end if;

  if v_inquiry.status = 'confirmed' then
    return jsonb_build_object('result', 'already_confirmed');
  end if;

  if v_inquiry.status <> 'pending' then
    return jsonb_build_object('result', 'invalid_status', 'status', v_inquiry.status);
  end if;

  if coalesce(p_allow_global_vacation_override, false) and p_override_by is null then
    return jsonb_build_object('result', 'invalid_override_actor');
  end if;

  -- Serialize confirmations for the same product.
  perform pg_advisory_xact_lock(hashtextextended(v_inquiry.product_id::text, 0));

  select id into v_conflict
  from public.rental_inquiries
  where product_id = v_inquiry.product_id
    and status = 'confirmed'
    and id <> p_inquiry_id
    and start_at < v_inquiry.end_at
    and end_at > v_inquiry.start_at
  limit 1;

  if v_conflict is not null then
    return jsonb_build_object('result', 'rental_conflict');
  end if;

  if coalesce(p_allow_global_vacation_override, false) then
    -- Only a named global vacation block can be overridden.
    select string_agg(
      distinct coalesce(nullif(btrim(reason), ''), 'Urlop DIAGRENT'),
      ', ' order by coalesce(nullif(btrim(reason), ''), 'Urlop DIAGRENT')
    )
    into v_vacation_reason
    from public.availability_blocks
    where product_id is null
      and lower(coalesce(reason, '')) like '%urlop%'
      and starts_at < v_inquiry.end_at
      and ends_at > v_inquiry.start_at;

    if v_vacation_reason is null then
      return jsonb_build_object('result', 'override_not_applicable');
    end if;

    -- Product-specific blocks and any other global block remain hard conflicts.
    select id into v_conflict
    from public.availability_blocks
    where starts_at < v_inquiry.end_at
      and ends_at > v_inquiry.start_at
      and (
        product_id = v_inquiry.product_id
        or (product_id is null and lower(coalesce(reason, '')) not like '%urlop%')
      )
    limit 1;
  else
    select id into v_conflict
    from public.availability_blocks
    where (product_id is null or product_id = v_inquiry.product_id)
      and starts_at < v_inquiry.end_at
      and ends_at > v_inquiry.start_at
    limit 1;
  end if;

  if v_conflict is not null then
    return jsonb_build_object('result', 'availability_block');
  end if;

  update public.rental_inquiries
  set status = 'confirmed',
      availability_override_reason = case
        when coalesce(p_allow_global_vacation_override, false) then v_vacation_reason
        else null
      end,
      availability_override_by = case
        when coalesce(p_allow_global_vacation_override, false) then p_override_by
        else null
      end,
      availability_override_at = case
        when coalesce(p_allow_global_vacation_override, false) then now()
        else null
      end
  where id = p_inquiry_id
    and status = 'pending';

  if not found then
    return jsonb_build_object('result', 'state_changed');
  end if;

  return jsonb_build_object(
    'result', 'confirmed',
    'availability_override_applied', coalesce(p_allow_global_vacation_override, false)
  );
end;
$$;

revoke all on function public.confirm_rental_atomic_admin(uuid, boolean, uuid)
  from public, anon, authenticated;
grant execute on function public.confirm_rental_atomic_admin(uuid, boolean, uuid)
  to service_role;

comment on function public.confirm_rental_atomic_admin(uuid, boolean, uuid) is
  'Atomically confirms a pending rental. An explicit service-role request may bypass only a global availability_blocks row whose reason contains Urlop; confirmed rental overlaps, product-specific blocks and other global blocks remain hard conflicts. Records administrator audit metadata.';
