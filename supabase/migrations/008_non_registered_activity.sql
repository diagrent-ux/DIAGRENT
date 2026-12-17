-- DIAGRENT: ewidencja działalności nierejestrowanej
-- Uruchom jednorazowo w Supabase SQL Editor.
create table if not exists public.dn_records (
  id uuid primary key default gen_random_uuid(),
  record_type text not null check (record_type in ('income','expense','refund')),
  event_date date not null,
  description text not null,
  customer_name text,
  amount numeric(12,2) not null default 0 check (amount >= 0),
  amount_received numeric(12,2) not null default 0 check (amount_received >= 0),
  payment_date date,
  deposit_amount numeric(12,2) not null default 0 check (deposit_amount >= 0),
  payment_method text,
  document_number text,
  document_requested boolean not null default false,
  document_type text,
  document_issued_at date,
  notes text,
  created_at timestamptz not null default now(),
  constraint dn_doc_type_valid check (document_type is null or document_type in ('Rachunek','Faktura')),
  constraint dn_income_payment_not_exceed check (record_type <> 'income' or amount_received <= amount)
);

create index if not exists dn_records_event_date_idx on public.dn_records(event_date desc);
create index if not exists dn_records_type_idx on public.dn_records(record_type);

alter table public.dn_records enable row level security;

drop policy if exists "Admins manage DN records" on public.dn_records;
create policy "Admins manage DN records"
on public.dn_records
for all
to authenticated
using (public.is_admin())
with check (public.is_admin());

grant usage on schema public to authenticated;
grant select, insert, update, delete on public.dn_records to authenticated;
