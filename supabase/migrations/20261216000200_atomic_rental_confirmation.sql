-- DIAGRENT: serialize rental confirmations per product to prevent overlapping bookings.
create or replace function public.confirm_rental_atomic(p_inquiry_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_inquiry public.rental_inquiries%rowtype;
  v_conflict uuid;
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

  -- Concurrent confirmations for the same product must run one after another.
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

  select id into v_conflict
  from public.availability_blocks
  where (product_id is null or product_id = v_inquiry.product_id)
    and starts_at < v_inquiry.end_at
    and ends_at > v_inquiry.start_at
  limit 1;

  if v_conflict is not null then
    return jsonb_build_object('result', 'availability_block');
  end if;

  update public.rental_inquiries
  set status = 'confirmed'
  where id = p_inquiry_id and status = 'pending';

  if not found then
    return jsonb_build_object('result', 'state_changed');
  end if;

  return jsonb_build_object('result', 'confirmed');
end;
$$;

revoke all on function public.confirm_rental_atomic(uuid) from public, anon, authenticated;
grant execute on function public.confirm_rental_atomic(uuid) to service_role;
