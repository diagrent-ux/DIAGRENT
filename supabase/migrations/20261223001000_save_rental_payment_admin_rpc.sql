create or replace function public.save_rental_payment(
  p_inquiry_id uuid,
  p_payment_method text,
  p_payment_amount numeric,
  p_payment_date date,
  p_customer_type text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rental public.rental_inquiries%rowtype;
  v_recorded_at timestamptz := now();
  v_method text := nullif(trim(coalesce(p_payment_method, '')), '');
  v_customer_type text := lower(trim(coalesce(p_customer_type, 'consumer')));
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'Brak uprawnień do zapisania rozliczenia.';
  end if;

  if p_inquiry_id is null then
    raise exception 'Nie wskazano wynajmu.';
  end if;

  if v_method is null then
    raise exception 'Wybierz formę płatności.';
  end if;

  if p_payment_amount is null or p_payment_amount < 0 then
    raise exception 'Kwota otrzymana musi być prawidłową liczbą nieujemną.';
  end if;

  if p_payment_amount > 0 and p_payment_date is null then
    raise exception 'Wpisz datę otrzymania płatności.';
  end if;

  if v_customer_type not in ('consumer', 'business') then
    raise exception 'Nieprawidłowy typ klienta.';
  end if;

  update public.rental_inquiries
  set payment_method = v_method,
      payment_amount = round(p_payment_amount, 2),
      payment_date = p_payment_date,
      customer_type = v_customer_type,
      payment_recorded_at = v_recorded_at
  where id = p_inquiry_id
    and status in ('confirmed', 'completed')
  returning * into v_rental;

  if not found then
    raise exception 'Nie znaleziono potwierdzonego lub zakończonego wynajmu do rozliczenia.';
  end if;

  return jsonb_build_object(
    'id', v_rental.id,
    'payment_method', v_rental.payment_method,
    'payment_amount', v_rental.payment_amount,
    'payment_date', v_rental.payment_date,
    'payment_recorded_at', v_rental.payment_recorded_at,
    'customer_type', v_rental.customer_type
  );
end;
$$;

revoke all on function public.save_rental_payment(uuid, text, numeric, date, text)
  from public, anon;
grant execute on function public.save_rental_payment(uuid, text, numeric, date, text)
  to authenticated;

comment on function public.save_rental_payment(uuid, text, numeric, date, text) is
  'Admin-only payment save for rental settlement; writes through SECURITY DEFINER because rental_inquiries is intentionally read-only to direct authenticated clients.';
