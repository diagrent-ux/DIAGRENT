-- Numerowane faktury wystawiane wyłącznie ręcznie na wyraźne żądanie klienta.
-- Nie ma triggera, automatycznej wysyłki ani automatycznego wystawiania.

create sequence if not exists public.rental_invoice_number_seq
  as bigint
  start with 1
  increment by 1
  no minvalue
  no maxvalue
  cache 1;

create table if not exists public.rental_invoices (
  id uuid primary key default gen_random_uuid(),
  inquiry_id uuid not null references public.rental_inquiries(id) on delete restrict,
  invoice_number text not null unique,
  issued_on date not null,
  customer_type text not null check (customer_type in ('consumer', 'business')),
  seller_name text not null,
  seller_address text not null,
  seller_email text,
  seller_phone text,
  buyer_name text not null,
  buyer_address text not null,
  buyer_nip text,
  product_name text not null,
  product_serial_number text,
  service_from date not null,
  service_to date not null,
  service_days integer not null check (service_days > 0),
  net_amount numeric(12,2) not null check (net_amount >= 0),
  vat_rate_label text not null default 'zw.',
  vat_amount numeric(12,2) not null default 0 check (vat_amount = 0),
  gross_amount numeric(12,2) not null check (gross_amount >= 0),
  vat_exemption_basis text not null,
  deposit_amount numeric(12,2) not null default 0,
  amount_paid numeric(12,2) not null default 0,
  payment_method text,
  payment_date date,
  created_at timestamptz not null default now(),
  created_by uuid,
  constraint rental_invoices_one_per_rental unique (inquiry_id),
  constraint rental_invoices_service_period_check check (service_to >= service_from)
);

create index if not exists rental_invoices_issued_on_idx
  on public.rental_invoices (issued_on desc);

alter table public.rental_invoices enable row level security;

drop policy if exists "Admins read rental invoices" on public.rental_invoices;
create policy "Admins read rental invoices"
  on public.rental_invoices
  for select
  to authenticated
  using (public.is_admin());

revoke all on table public.rental_invoices from anon, authenticated;
grant select on table public.rental_invoices to authenticated;
revoke all on sequence public.rental_invoice_number_seq from public, anon, authenticated;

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

  if p_inquiry_id is null then
    raise exception 'Nie wskazano wynajmu.';
  end if;

  -- Lock the rental row so a double click cannot issue two different invoices.
  select * into v_rental
  from public.rental_inquiries
  where id = p_inquiry_id
  for update;

  if not found then
    raise exception 'Nie znaleziono wynajmu.';
  end if;

  -- Once issued, always return the original immutable invoice snapshot.
  select * into v_existing
  from public.rental_invoices
  where inquiry_id = p_inquiry_id;

  if found then
    return jsonb_build_object('already_issued', true, 'invoice', to_jsonb(v_existing));
  end if;

  if v_rental.status not in ('confirmed', 'completed') then
    raise exception 'Fakturę można wystawić wyłącznie dla potwierdzonego lub zakończonego wynajmu.';
  end if;

  if v_rental.payment_recorded_at is null
     or nullif(trim(coalesce(v_rental.payment_method, '')), '') is null
     or v_rental.payment_date is null then
    raise exception 'Najpierw zapisz rozliczenie płatności.';
  end if;

  if v_buyer_name is null or v_buyer_address is null then
    raise exception 'Uzupełnij nazwę lub imię i nazwisko nabywcy oraz jego adres.';
  end if;

  if v_rental.customer_type = 'business' then
    if v_issue_date >= date '2027-01-01' then
      raise exception 'Od 1 stycznia 2027 r. faktury B2B podlegają obowiązkowi KSeF. Ten moduł przygotowuje wyłącznie wydruk poza KSeF — fakturę dla firmy wystaw w KSeF.';
    end if;
    if v_buyer_nip is null then
      raise exception 'Dla nabywcy firmowego uzupełnij NIP.';
    end if;
    if not coalesce(p_b2b_offline_confirmed, false) then
      raise exception 'Potwierdź, że wystawienie faktury B2B poza KSeF jest dopuszczalne w Twojej sytuacji.';
    end if;

    -- The transitional offline limit applies to all B2B invoices issued by the seller,
    -- not only those stored by this application. The operator confirms the full amount.
    select coalesce(sum(gross_amount), 0)
      into v_month_total
    from public.rental_invoices
    where customer_type = 'business'
      and date_trunc('month', issued_on::timestamp) = date_trunc('month', v_issue_date::timestamp);

    if v_month_total + coalesce(v_rental.total_price, 0) > 10000 then
      raise exception 'Limit 10 000 zł brutto faktur B2B wystawianych poza KSeF w tym miesiącu został przekroczony w DIAGRENT.';
    end if;
  end if;

  select * into v_lessor
  from public.lessor_settings
  where id = 1;

  if not found or nullif(trim(coalesce(v_lessor.full_name, '')), '') is null
     or nullif(trim(coalesce(v_lessor.postal_address, '')), '') is null then
    raise exception 'Uzupełnij i zapisz dane wynajmującego w Ustawieniach.';
  end if;

  v_year := to_char(v_issue_date, 'YYYY');
  v_invoice_number := 'DR/FA/' || v_year || '/' ||
    lpad(nextval('public.rental_invoice_number_seq')::text, 4, '0');

  insert into public.rental_invoices (
    inquiry_id, invoice_number, issued_on, customer_type,
    seller_name, seller_address, seller_email, seller_phone,
    buyer_name, buyer_address, buyer_nip,
    product_name, product_serial_number,
    service_from, service_to, service_days,
    net_amount, vat_rate_label, vat_amount, gross_amount, vat_exemption_basis,
    deposit_amount, amount_paid, payment_method, payment_date, created_by
  ) values (
    v_rental.id, v_invoice_number, v_issue_date, v_rental.customer_type,
    v_lessor.full_name, v_lessor.postal_address, v_lessor.email, v_lessor.phone,
    v_buyer_name, v_buyer_address, v_buyer_nip,
    coalesce((select p.name from public.products p where p.id = v_rental.product_id), 'Sprzęt'),
    (select p.serial_number from public.products p where p.id = v_rental.product_id),
    (v_rental.start_at at time zone 'Europe/Warsaw')::date,
    (v_rental.end_at at time zone 'Europe/Warsaw')::date,
    greatest(1, coalesce(v_rental.rental_days, 1)),
    round(coalesce(v_rental.total_price, 0), 2),
    'zw.', 0,
    round(coalesce(v_rental.total_price, 0), 2),
    'Zwolnienie podmiotowe z VAT — art. 113 ust. 1 i 9 ustawy o VAT',
    round(coalesce(v_rental.deposit, 0), 2),
    round(coalesce(v_rental.payment_amount, 0), 2),
    v_rental.payment_method, v_rental.payment_date, auth.uid()
  )
  returning * into v_invoice;

  return jsonb_build_object('already_issued', false, 'invoice', to_jsonb(v_invoice));
end;
$$;

revoke all on function public.issue_rental_invoice(uuid, text, text, text, boolean)
  from public, anon;
grant execute on function public.issue_rental_invoice(uuid, text, text, text, boolean)
  to authenticated;

comment on table public.rental_invoices is
  'Immutable snapshots of manually issued, on-demand rental invoices. No automatic issuance or email dispatch.';
