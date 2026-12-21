-- DIAGRENT: product-scoped coupons, retained redemption history and safe deletion.
begin;

alter table public.rental_coupons
  add column if not exists product_id uuid,
  add column if not exists deleted_at timestamptz;

create index if not exists rental_coupons_product_id_idx
  on public.rental_coupons(product_id);

-- Keep a soft-deleted coupon row whenever it has redemption history, since
-- rental_coupon_redemptions intentionally references coupons with ON DELETE RESTRICT.
drop function if exists public.claim_rental_coupon(text, uuid);

create or replace function public.claim_rental_coupon(
  p_code text,
  p_submission_key uuid,
  p_product_id uuid
)
returns table(valid boolean, discount_percent integer, message text, already_claimed boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_coupon public.rental_coupons%rowtype;
  v_existing public.rental_coupon_redemptions%rowtype;
  v_used bigint;
begin
  if p_product_id is null then
    return query select false, null::integer, 'Nie wskazano produktu dla kodu rabatowego.', false;
    return;
  end if;

  select r.* into v_existing
  from public.rental_coupon_redemptions r
  where r.submission_key = p_submission_key;

  if found then
    select c.* into v_coupon from public.rental_coupons c where c.id = v_existing.coupon_id;
    if v_coupon.id is null or v_coupon.code <> upper(trim(coalesce(p_code, ''))) then
      return query select false, null::integer, 'To zapytanie ma już przypisany inny kod rabatowy.', true;
      return;
    end if;
    if v_coupon.product_id is not null and v_coupon.product_id <> p_product_id then
      return query select false, null::integer, 'Ten kod rabatowy jest przeznaczony dla innego produktu.', true;
      return;
    end if;
    return query select true, v_coupon.discount_percent, 'Kod został już przypisany do tego zapytania.', true;
    return;
  end if;

  select c.* into v_coupon
  from public.rental_coupons c
  where c.code = upper(trim(coalesce(p_code, '')))
    and c.active
    and c.deleted_at is null
    and (c.expires_at is null or c.expires_at > now())
    and (c.product_id is null or c.product_id = p_product_id)
  for update;

  if not found then
    return query select false, null::integer, 'Kod rabatowy jest nieprawidłowy, wygasł lub dotyczy innego produktu.', false;
    return;
  end if;

  select count(*) into v_used
  from public.rental_coupon_redemptions r
  where r.coupon_id = v_coupon.id;

  if v_coupon.max_uses is not null and v_used >= v_coupon.max_uses then
    return query select false, null::integer, 'Limit wykorzystania tego kodu został już osiągnięty.', false;
    return;
  end if;

  insert into public.rental_coupon_redemptions(coupon_id, submission_key)
  values (v_coupon.id, p_submission_key);

  return query select true, v_coupon.discount_percent, 'Kod rabatowy został zastosowany.', false;
end;
$$;

revoke all on function public.claim_rental_coupon(text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_rental_coupon(text, uuid, uuid) to service_role;

commit;
