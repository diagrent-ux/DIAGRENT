-- DIAGRENT: configurable grace period when charging each additional rental day.
-- Existing rental prices and stored rental_days remain untouched; new bookings and extensions
-- use the shared setting. Calendar availability and full-day blocking are not modified.

alter table public.lessor_settings
  add column if not exists billing_grace_hours numeric(4,1) not null default 2;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'lessor_settings_billing_grace_hours_check'
      and conrelid = 'public.lessor_settings'::regclass
  ) then
    alter table public.lessor_settings
      add constraint lessor_settings_billing_grace_hours_check
      check (
        billing_grace_hours between 0 and 12
        and billing_grace_hours * 2 = trunc(billing_grace_hours * 2)
      );
  end if;
end;
$$;

comment on column public.lessor_settings.billing_grace_hours is
  'Hours of grace after each started 24-hour rental period before another billable day is added; default 2, range 0–12 in 0.5-hour steps.';

create or replace function public.get_public_rental_billing_grace_hours()
returns numeric
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(
    (select ls.billing_grace_hours from public.lessor_settings ls where ls.id = 1),
    2::numeric
  );
$$;

revoke all on function public.get_public_rental_billing_grace_hours()
  from public, anon, authenticated;
grant execute on function public.get_public_rental_billing_grace_hours()
  to anon, authenticated, service_role;

comment on function public.get_public_rental_billing_grace_hours() is
  'Returns only the public-safe rental billing grace setting; exposes no lessor profile data.';

create or replace function public.review_rental_extension(
  p_request_id uuid,
  p_decision text,
  p_admin_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_request public.rental_extension_requests%rowtype;
  v_rental public.rental_inquiries%rowtype;
  v_product public.products%rowtype;
  v_conflict uuid;
  v_days integer;
  v_billing_grace_hours numeric := 2;
  v_day integer;
  v_discount numeric(6,3);
  v_total numeric(12,2) := 0;
  v_previous_total numeric(12,2);
  v_note text := nullif(left(trim(coalesce(p_admin_note, '')), 1000), '');
begin
  if p_decision is null or p_decision not in ('approve', 'reject') then
    return jsonb_build_object('result', 'invalid_decision');
  end if;

  select * into v_request
  from public.rental_extension_requests
  where id = p_request_id
  for update;

  if not found then
    return jsonb_build_object('result', 'request_not_found');
  end if;
  if v_request.status <> 'pending' then
    return jsonb_build_object('result', 'request_already_reviewed', 'status', v_request.status);
  end if;

  select * into v_rental
  from public.rental_inquiries
  where id = v_request.rental_id
  for update;

  if not found then
    return jsonb_build_object('result', 'rental_not_found');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_rental.product_id::text, 0));

  if p_decision = 'reject' then
    update public.rental_extension_requests
    set status = 'rejected', admin_note = v_note, reviewed_at = now()
    where id = p_request_id and status = 'pending';
    return jsonb_build_object('result', 'rejected', 'rental_id', v_rental.id);
  end if;

  if v_rental.status <> 'confirmed' then
    return jsonb_build_object('result', 'rental_not_confirmed');
  end if;

  if v_rental.end_at is distinct from v_request.base_end_at
     or v_rental.rental_days is distinct from v_request.base_rental_days
     or v_rental.total_price is distinct from v_request.base_total_price then
    return jsonb_build_object('result', 'rental_changed');
  end if;

  if now() >= v_rental.end_at or v_request.requested_end_at <= v_rental.end_at then
    return jsonb_build_object('result', 'rental_expired');
  end if;

  if not public.check_rental_day_availability(
    v_rental.product_id,
    v_rental.end_at,
    v_request.requested_end_at,
    v_rental.id
  ) then
    return jsonb_build_object('result', 'availability_conflict');
  end if;

  select * into v_product
  from public.products
  where id = v_rental.product_id;

  if not found then
    return jsonb_build_object('result', 'product_not_found');
  end if;

  select coalesce(billing_grace_hours, 2)
    into v_billing_grace_hours
  from public.lessor_settings
  where id = 1;
  if not found then
    v_billing_grace_hours := 2;
  end if;

  -- Never reduce already-agreed billed days for rentals created before this rule.
  v_days := greatest(
    v_rental.rental_days,
    greatest(1, ceil(
      (extract(epoch from (v_request.requested_end_at - v_rental.start_at))
        - v_billing_grace_hours * 3600) / 86400.0
    )::integer)
  );
  v_previous_total := v_rental.total_price;
  v_total := v_previous_total;

  if coalesce(v_rental.coupon_discount_percent, 0) > 0 then
    -- A used promo code replaces the long-rental tier discount for added days.
    v_total := v_total
      + (v_rental.daily_price
      * greatest(0, v_days - v_rental.rental_days)
      * (1 - v_rental.coupon_discount_percent / 100.0));
  else
    -- Without a promo code, apply the product's standard tiered daily discounts.
    for v_day in (v_rental.rental_days + 1)..v_days loop
      v_discount := case
        when v_day = 1 then 0
        when v_day = 2 then coalesce(v_product.day2_discount_percent, 10)
        when v_day = 3 then coalesce(v_product.day3_discount_percent, 20)
        else coalesce(v_product.day4plus_discount_percent, 30)
      end;
      v_total := v_total + (v_rental.daily_price * (1 - v_discount / 100.0));
    end loop;
  end if;
  v_total := round(v_total, 2);

  update public.rental_inquiries
  set end_at = v_request.requested_end_at,
      rental_days = v_days,
      total_price = v_total
  where id = v_rental.id and status = 'confirmed';

  if not found then
    return jsonb_build_object('result', 'rental_changed');
  end if;

  update public.rental_extension_requests
  set status = 'approved',
      admin_note = v_note,
      reviewed_at = now(),
      applied_at = now(),
      additional_days = greatest(0, v_days - v_rental.rental_days),
      proposed_total_price = v_total,
      additional_price = greatest(0, v_total - v_previous_total)
  where id = p_request_id and status = 'pending';

  update public.rental_extension_links
  set expires_at = v_request.requested_end_at + interval '48 hours'
  where rental_id = v_rental.id;

  return jsonb_build_object(
    'result', 'approved',
    'rental_id', v_rental.id,
    'previous_total_price', v_previous_total,
    'new_total_price', v_total,
    'additional_price', greatest(0, v_total - v_previous_total),
    'end_at', v_request.requested_end_at,
    'rental_days', v_days
  );
end;
$$;

revoke all on function public.review_rental_extension(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.review_rental_extension(uuid, text, text)
  to service_role;
