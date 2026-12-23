alter table public.lessor_settings
  add column if not exists tax_id text not null default '';

alter table public.rental_invoices
  add column if not exists seller_tax_id text;

create or replace function public.issue_rental_invoice(
  p_inquiry_id uuid,
  p_buyer_name text,
  p_buyer_address text,
  p_buyer_nip text default null,
  p_b2b_offline_confirmed boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rental public.rental_inquiries%rowtype;
  v_lessor public.lessor_settings%rowtype;
  v_existing public.rental_invoices%rowtype;
  v_invoice public.rental_invoices%rowtype;
  v_issue_date date := (now() at time zone 'Europe/Warsaw')::date;
  v_year text;
  v_month_total numeric(12,2) := 0;
  v_invoice_number text;
  v_buyer_name text := nullif(trim(coalesce(p_buyer_name, '')), '');
  v_buyer_address text := nullif(trim(coalesce(p_buyer_address, '')), '');
  v_buyer_nip text := nullif(regexp_replace(coalesce(p_buyer_nip, ''), '[[:space:]-]', '', 'g'), '');
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'Brak uprawnień do wystawienia faktury.';
  end if;
  if p_inquiry_id is null then raise exception 'Nie wskazano wynajmu.'; end if;

  select * into v_rental from public.rental_inquiries where id=p_inquiry_id for update;
  if not found then raise exception 'Nie znaleziono wynajmu.'; end if;

  select * into v_existing from public.rental_invoices where inquiry_id=p_inquiry_id;
  if found then
    return jsonb_build_object('already_issued',true,'invoice',to_jsonb(v_existing));
  end if;

  if v_rental.status not in ('confirmed','completed') then
    raise exception 'Fakturę można wystawić wyłącznie dla potwierdzonego lub zakończonego wynajmu.';
  end if;
  if v_rental.payment_recorded_at is null or nullif(trim(coalesce(v_rental.payment_method,'')),'') is null or v_rental.payment_date is null then
    raise exception 'Najpierw zapisz rozliczenie płatności.';
  end if;
  if v_buyer_name is null or v_buyer_address is null then
    raise exception 'Uzupełnij nazwę lub imię i nazwisko nabywcy oraz jego adres.';
  end if;

  if v_rental.customer_type='business' then
    if v_issue_date >= date '2027-01-01' then
      raise exception 'Od 1 stycznia 2027 r. faktury B2B wystawiaj w KSeF. Ten moduł przygotowuje wyłącznie wydruk poza KSeF.';
    end if;
    if v_buyer_nip is null then raise exception 'Dla nabywcy firmowego uzupełnij NIP.'; end if;
    if not coalesce(p_b2b_offline_confirmed,false) then
      raise exception 'Potwierdź, że łączna wartość faktur B2B wystawianych poza KSeF w tym miesiącu (również poza DIAGRENT) nie przekroczy 10 000 zł brutto.';
    end if;
    select coalesce(sum(gross_amount),0) into v_month_total
    from public.rental_invoices
    where customer_type='business'
      and date_trunc('month',issued_on::timestamp)=date_trunc('month',v_issue_date::timestamp);
    if v_month_total+coalesce(v_rental.total_price,0)>10000 then
      raise exception 'Limit 10 000 zł brutto faktur B2B poza KSeF w tym miesiącu został przekroczony w DIAGRENT.';
    end if;
  end if;

  select * into v_lessor from public.lessor_settings where id=1;
  if not found or nullif(trim(coalesce(v_lessor.full_name,'')),'') is null or nullif(trim(coalesce(v_lessor.postal_address,'')),'') is null then
    raise exception 'Uzupełnij i zapisz dane wynajmującego w Ustawieniach.';
  end if;

  v_year:=to_char(v_issue_date,'YYYY');
  v_invoice_number:='DR/FA/'||v_year||'/'||lpad(nextval('public.rental_invoice_number_seq')::text,4,'0');

  insert into public.rental_invoices (
    inquiry_id,invoice_number,issued_on,customer_type,
    seller_name,seller_address,seller_email,seller_phone,seller_tax_id,
    buyer_name,buyer_address,buyer_nip,
    product_name,product_serial_number,service_from,service_to,service_days,
    net_amount,vat_rate_label,vat_amount,gross_amount,vat_exemption_basis,
    deposit_amount,amount_paid,payment_method,payment_date,created_by
  ) values (
    v_rental.id,v_invoice_number,v_issue_date,v_rental.customer_type,
    v_lessor.full_name,v_lessor.postal_address,v_lessor.email,v_lessor.phone,nullif(trim(coalesce(v_lessor.tax_id,'')),''),
    v_buyer_name,v_buyer_address,v_buyer_nip,
    coalesce((select p.name from public.products p where p.id=v_rental.product_id),'Sprzęt'),
    (select p.serial_number from public.products p where p.id=v_rental.product_id),
    (v_rental.start_at at time zone 'Europe/Warsaw')::date,
    (v_rental.end_at at time zone 'Europe/Warsaw')::date,
    greatest(1,coalesce(v_rental.rental_days,1)),
    round(coalesce(v_rental.total_price,0),2),'zw.',0,
    round(coalesce(v_rental.total_price,0),2),
    'Zwolnienie podmiotowe z VAT — art. 113 ust. 1 i 9 ustawy o VAT',
    round(coalesce(v_rental.deposit,0),2),round(coalesce(v_rental.payment_amount,0),2),
    v_rental.payment_method,v_rental.payment_date,auth.uid()
  ) returning * into v_invoice;

  return jsonb_build_object('already_issued',false,'invoice',to_jsonb(v_invoice));
end;
$$;

revoke all on function public.issue_rental_invoice(uuid,text,text,text,boolean) from public,anon;
grant execute on function public.issue_rental_invoice(uuid,text,text,text,boolean) to authenticated;
