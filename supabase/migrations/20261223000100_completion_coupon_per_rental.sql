-- Give every completed rental its own reusable-once 10% coupon for any product.
begin;

alter table public.rental_inquiries
  add column if not exists completion_coupon_code text;

create unique index if not exists rental_inquiries_completion_coupon_code_uidx
  on public.rental_inquiries(completion_coupon_code)
  where completion_coupon_code is not null;

comment on column public.rental_inquiries.completion_coupon_code is
  'Unique 10% single-use coupon generated for the completion email; applies to all products.';

create or replace function public.ensure_rental_completion_coupon(p_rental_id uuid)
returns text
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_inquiry public.rental_inquiries%rowtype;
  v_code text;
  v_attempt integer;
begin
  select *
    into v_inquiry
  from public.rental_inquiries
  where id = p_rental_id
  for update;

  if not found then
    raise exception 'Nie znaleziono wynajmu.';
  end if;

  if v_inquiry.status is distinct from 'completed' then
    raise exception 'Kod rabatowy można wygenerować wyłącznie po zakończeniu wynajmu.';
  end if;

  if nullif(trim(v_inquiry.completion_coupon_code), '') is not null then
    return v_inquiry.completion_coupon_code;
  end if;

  for v_attempt in 1..10 loop
    v_code := 'DIAG10-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));

    begin
      insert into public.rental_coupons (
        code,
        discount_percent,
        active,
        expires_at,
        max_uses,
        product_id
      )
      values (v_code, 10, true, null, 1, null);

      update public.rental_inquiries
      set completion_coupon_code = v_code
      where id = p_rental_id;

      return v_code;
    exception
      when unique_violation then
        if v_attempt = 10 then
          raise;
        end if;
    end;
  end loop;

  raise exception 'Nie udało się wygenerować kodu rabatowego.';
end;
$$;

revoke all on function public.ensure_rental_completion_coupon(uuid) from public, anon, authenticated;
grant execute on function public.ensure_rental_completion_coupon(uuid) to service_role;

commit;
