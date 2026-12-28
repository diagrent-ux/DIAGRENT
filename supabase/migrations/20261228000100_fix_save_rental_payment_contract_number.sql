-- Keep the production payment RPC in sync with the database.
-- Contract numbers are stored in rental_contracts, not rental_inquiries.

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
as $function$
declare
  v_rental public.rental_inquiries%rowtype;
  v_recorded_at timestamptz := now();
  v_method text := nullif(trim(coalesce(p_payment_method, '')), '');
  v_customer_type text := lower(trim(coalesce(p_customer_type, 'consumer')));
  v_product_name text;
  v_contract_number text;
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'Brak uprawnień administratora lub wymagane jest ponowne uwierzytelnienie MFA.';
  end if;
  if p_inquiry_id is null then raise exception 'Nie wskazano wynajmu.'; end if;
  if v_method is null then raise exception 'Wybierz formę płatności.'; end if;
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
  where id = p_inquiry_id and status in ('confirmed', 'completed')
  returning * into v_rental;
  if not found then
    raise exception 'Nie znaleziono potwierdzonego lub zakończonego wynajmu do rozliczenia.';
  end if;

  select p.name into v_product_name
  from public.products p where p.id = v_rental.product_id;

  select rc.contract_number into v_contract_number
  from public.rental_contracts rc
  where rc.inquiry_id = v_rental.id;

  insert into public.dn_records (
    record_type,event_date,description,customer_name,amount,amount_received,
    payment_date,deposit_amount,payment_method,document_number,notes,
    rental_inquiry_id,customer_type
  ) values (
    'income',
    (v_rental.start_at at time zone 'Europe/Warsaw')::date,
    'Wynajem: ' || coalesce(v_product_name, 'sprzęt'),
    nullif(trim(concat_ws(' ',v_rental.first_name,v_rental.last_name)), ''),
    coalesce(v_rental.total_price,0),round(p_payment_amount,2),p_payment_date,
    coalesce(v_rental.deposit,0),v_method,coalesce(v_contract_number,v_rental.order_number),
    'Rozliczenie automatycznie powiązane z umową ' || v_rental.id::text,
    v_rental.id,v_customer_type
  )
  on conflict (rental_inquiry_id) do update set
    record_type=excluded.record_type,event_date=excluded.event_date,
    description=excluded.description,customer_name=excluded.customer_name,
    amount=excluded.amount,amount_received=excluded.amount_received,
    payment_date=excluded.payment_date,deposit_amount=excluded.deposit_amount,
    payment_method=excluded.payment_method,document_number=excluded.document_number,
    notes=excluded.notes,customer_type=excluded.customer_type;

  return jsonb_build_object(
    'id',v_rental.id,'payment_method',v_method,
    'payment_amount',round(p_payment_amount,2),'payment_date',p_payment_date,
    'payment_recorded_at',v_recorded_at,'customer_type',v_customer_type,
    'ledger_saved',true
  );
end;
$function$;

revoke all on function public.save_rental_payment(uuid, text, numeric, date, text)
  from public, anon;
grant execute on function public.save_rental_payment(uuid, text, numeric, date, text)
  to authenticated;

comment on function public.save_rental_payment(uuid, text, numeric, date, text) is
  'Admin-only atomic rental payment save and ledger upsert. Contract number is read from rental_contracts.';
