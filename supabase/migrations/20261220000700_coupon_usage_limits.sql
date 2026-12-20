-- Limit the number of successful rental inquiries that can redeem a coupon.
alter table public.rental_coupons
  add column if not exists max_uses integer,
  add constraint rental_coupons_max_uses_positive
    check (max_uses is null or max_uses >= 1);

create table if not exists public.rental_coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  coupon_id uuid not null references public.rental_coupons(id) on delete restrict,
  submission_key uuid not null unique,
  rental_inquiry_id uuid references public.rental_inquiries(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists rental_coupon_redemptions_coupon_id_idx
  on public.rental_coupon_redemptions(coupon_id);

alter table public.rental_coupon_redemptions enable row level security;
grant select on public.rental_coupon_redemptions to authenticated;
grant all on public.rental_coupon_redemptions to service_role;
drop policy if exists "Admins read coupon redemptions" on public.rental_coupon_redemptions;
create policy "Admins read coupon redemptions"
on public.rental_coupon_redemptions for select to authenticated
using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));

create or replace function public.claim_rental_coupon(p_code text, p_submission_key uuid)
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
  select r.* into v_existing
  from public.rental_coupon_redemptions r
  where r.submission_key = p_submission_key;

  if found then
    select c.* into v_coupon from public.rental_coupons c where c.id = v_existing.coupon_id;
    if v_coupon.code <> upper(trim(coalesce(p_code, ''))) then
      return query select false, null::integer, 'To zapytanie ma już przypisany inny kod rabatowy.', true;
      return;
    end if;
    return query select true, v_coupon.discount_percent, 'Kod został już przypisany do tego zapytania.', true;
    return;
  end if;

  select c.* into v_coupon
  from public.rental_coupons c
  where c.code = upper(trim(coalesce(p_code, '')))
  for update;

  if not found or not v_coupon.active or (v_coupon.expires_at is not null and v_coupon.expires_at <= now()) then
    return query select false, null::integer, 'Kod rabatowy jest nieprawidłowy lub wygasł.', false;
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

create or replace function public.release_rental_coupon_claim(p_submission_key uuid)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.rental_coupon_redemptions
  where submission_key = p_submission_key
    and rental_inquiry_id is null;
$$;

revoke all on function public.claim_rental_coupon(text, uuid) from public, anon, authenticated;
revoke all on function public.release_rental_coupon_claim(uuid) from public, anon, authenticated;
grant execute on function public.claim_rental_coupon(text, uuid) to service_role;
grant execute on function public.release_rental_coupon_claim(uuid) to service_role;
