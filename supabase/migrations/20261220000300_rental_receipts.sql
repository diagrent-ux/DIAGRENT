-- DIAGRENT: numeracja rachunków powiązanych z konkretnym wynajmem.
create sequence if not exists public.rental_receipt_number_seq;

create table if not exists public.rental_receipts (
  inquiry_id uuid primary key references public.rental_inquiries(id) on delete restrict,
  receipt_number text not null unique,
  amount_due numeric(12,2) not null check (amount_due >= 0),
  amount_received numeric(12,2) not null check (amount_received > 0),
  payment_method text not null,
  payment_date date not null,
  storage_path text,
  file_name text,
  created_at timestamptz not null default now()
);

create index if not exists rental_receipts_created_at_idx on public.rental_receipts(created_at desc);
alter table public.rental_receipts enable row level security;

drop policy if exists "Admins manage rental receipts" on public.rental_receipts;
create policy "Admins manage rental receipts" on public.rental_receipts
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

grant select on public.rental_receipts to authenticated;

create or replace function public.get_or_create_rental_receipt(p_inquiry_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rental public.rental_inquiries%rowtype;
  v_receipt public.rental_receipts%rowtype;
  v_year text := to_char(now() at time zone 'Europe/Warsaw', 'YYYY');
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Brak uprawnień do utworzenia rachunku.';
  end if;

  select * into v_rental from public.rental_inquiries where id = p_inquiry_id for update;
  if not found or v_rental.status not in ('confirmed', 'completed') then
    raise exception 'Rachunek można wystawić wyłącznie dla potwierdzonego lub zakończonego wynajmu.';
  end if;
  if v_rental.payment_recorded_at is null or coalesce(v_rental.payment_amount, 0) <= 0
     or nullif(trim(coalesce(v_rental.payment_method, '')), '') is null
     or v_rental.payment_date is null then
    raise exception 'Najpierw zapisz otrzymaną płatność, jej formę i datę w rozliczeniu wynajmu.';
  end if;

  insert into public.rental_receipts (
    inquiry_id, receipt_number, amount_due, amount_received, payment_method, payment_date
  ) values (
    p_inquiry_id,
    'DR/R/' || v_year || '/' || lpad(nextval('public.rental_receipt_number_seq')::text, 4, '0'),
    coalesce(v_rental.total_price, 0),
    v_rental.payment_amount,
    v_rental.payment_method,
    v_rental.payment_date
  ) on conflict (inquiry_id) do nothing;

  select * into v_receipt from public.rental_receipts where inquiry_id = p_inquiry_id;
  return jsonb_build_object(
    'receipt_number', v_receipt.receipt_number,
    'amount_due', v_receipt.amount_due,
    'amount_received', v_receipt.amount_received,
    'payment_method', v_receipt.payment_method,
    'payment_date', v_receipt.payment_date,
    'storage_path', v_receipt.storage_path,
    'file_name', v_receipt.file_name
  );
end;
$$;

revoke all on function public.get_or_create_rental_receipt(uuid) from public, anon, authenticated;
grant execute on function public.get_or_create_rental_receipt(uuid) to service_role;
