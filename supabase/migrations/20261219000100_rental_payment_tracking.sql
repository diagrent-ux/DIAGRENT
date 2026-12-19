-- DIAGRENT: rozliczenie płatności przy każdej potwierdzonej umowie
-- Uruchom jednorazowo w Supabase SQL Editor po wdrożeniu zmian panelu.

alter table public.rental_inquiries
  add column if not exists payment_method text,
  add column if not exists payment_amount numeric(12,2) not null default 0,
  add column if not exists payment_date date,
  add column if not exists payment_recorded_at timestamptz,
  add column if not exists customer_type text;

alter table public.rental_inquiries
  alter column customer_type set default 'consumer';

alter table public.rental_inquiries
  drop constraint if exists rental_inquiries_customer_type_check;
alter table public.rental_inquiries
  add constraint rental_inquiries_customer_type_check
  check (customer_type is null or customer_type in ('consumer','business'));

alter table public.dn_records
  add column if not exists rental_inquiry_id uuid references public.rental_inquiries(id) on delete set null,
  add column if not exists customer_type text;

alter table public.dn_records
  drop constraint if exists dn_records_customer_type_check;
alter table public.dn_records
  add constraint dn_records_customer_type_check
  check (customer_type is null or customer_type in ('consumer','business'));

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'dn_records_rental_inquiry_id_key'
      and conrelid = 'public.dn_records'::regclass
  ) then
    alter table public.dn_records
      add constraint dn_records_rental_inquiry_id_key unique (rental_inquiry_id);
  end if;
end $$;

create index if not exists rental_inquiries_payment_date_idx
  on public.rental_inquiries(payment_date);
create index if not exists dn_records_customer_year_idx
  on public.dn_records(customer_type, event_date);

comment on column public.rental_inquiries.payment_method is
  'Forma zapłaty czynszu wpisywana ręcznie przez administratora.';
comment on column public.rental_inquiries.payment_amount is
  'Kwota czynszu faktycznie otrzymana; kaucja jest ewidencjonowana osobno.';
comment on column public.dn_records.rental_inquiry_id is
  'Powiązanie wpisu ewidencji przychodu z konkretną umową wynajmu.';
