-- DIAGRENT: immutable document version history.
-- Existing PDF objects and document rows are retained; only metadata is extended.

alter table public.rental_documents
  drop constraint if exists rental_documents_document_type_check;

alter table public.rental_documents
  add constraint rental_documents_document_type_check
  check (document_type in ('contract', 'protocol', 'invoice', 'receipt'));

alter table public.rental_documents
  add column if not exists version_number integer not null default 1,
  add column if not exists previous_version_id uuid references public.rental_documents(id) on delete set null,
  add column if not exists source_record_id uuid,
  add column if not exists is_current boolean not null default true,
  add column if not exists change_reason text,
  add column if not exists superseded_at timestamptz,
  add column if not exists superseded_reason text;

alter table public.rental_documents
  add constraint rental_documents_version_number_check check (version_number > 0);

-- Backfill old archive rows as version 1 (or later, if there are already duplicates).
with ranked as (
  select
    id,
    row_number() over (
      partition by inquiry_id, document_type
      order by created_at asc, id asc
    )::integer as version_number,
    row_number() over (
      partition by inquiry_id, document_type
      order by created_at desc, id desc
    ) = 1 as is_current
  from public.rental_documents
)
update public.rental_documents d
set version_number = ranked.version_number,
    is_current = ranked.is_current
from ranked
where d.id = ranked.id;

create unique index if not exists rental_documents_version_unique
  on public.rental_documents (
    inquiry_id,
    document_type,
    (coalesce(source_record_id, '00000000-0000-0000-0000-000000000000'::uuid)),
    version_number
  );

create unique index if not exists rental_documents_one_current_version
  on public.rental_documents (
    inquiry_id,
    document_type,
    (coalesce(source_record_id, '00000000-0000-0000-0000-000000000000'::uuid))
  )
  where is_current;

create index if not exists rental_documents_history_idx
  on public.rental_documents(inquiry_id, document_type, created_at desc);

comment on column public.rental_documents.version_number is
  'Monotonic version number within one rental, document type, and source record.';
comment on column public.rental_documents.previous_version_id is
  'Previous immutable PDF version in this document history.';
comment on column public.rental_documents.source_record_id is
  'Source snapshot row for immutable records such as an issued invoice or receipt.';
comment on column public.rental_documents.is_current is
  'True only for the currently active PDF snapshot in a document history.';
comment on column public.rental_documents.change_reason is
  'Reason why this document version was created.';
comment on column public.rental_documents.superseded_reason is
  'Reason why this version stopped being the current document.';

create or replace function public.activate_rental_document_version(
  p_document_id uuid,
  p_superseded_reason text default 'Zastąpiono nowszą wersją dokumentu'
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_document public.rental_documents%rowtype;
  v_reason text := left(nullif(trim(coalesce(p_superseded_reason, '')), ''), 300);
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'Brak uprawnień do aktywowania wersji dokumentu.';
  end if;

  select * into v_document
  from public.rental_documents
  where id = p_document_id
  for update;

  if not found then
    raise exception 'Nie znaleziono zapisanej wersji dokumentu.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(
    v_document.inquiry_id::text || ':' || v_document.document_type || ':' ||
    coalesce(v_document.source_record_id::text, ''),
    0
  ));

  update public.rental_documents
  set is_current = false,
      superseded_at = coalesce(superseded_at, now()),
      superseded_reason = coalesce(v_reason, 'Zastąpiono nowszą wersją dokumentu')
  where inquiry_id = v_document.inquiry_id
    and document_type = v_document.document_type
    and source_record_id is not distinct from v_document.source_record_id
    and id <> v_document.id
    and is_current = true;

  update public.rental_documents
  set is_current = true,
      superseded_at = null,
      superseded_reason = null
  where id = v_document.id;

  return jsonb_build_object(
    'success', true,
    'document_id', v_document.id,
    'version_number', v_document.version_number,
    'document_type', v_document.document_type
  );
end;
$$;

revoke all on function public.activate_rental_document_version(uuid, text) from public, anon;
grant execute on function public.activate_rental_document_version(uuid, text) to authenticated;

-- Rental data changes make the current contract and protocol stale, but never delete
-- their stored PDF files or archive rows. The next open creates a new version.
create or replace function public.invalidate_rental_document_versions_on_rental_change()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  update public.rental_documents
  set is_current = false,
      superseded_at = coalesce(superseded_at, now()),
      superseded_reason = 'Zmieniono dane lub warunki wynajmu'
  where inquiry_id = new.id
    and document_type in ('contract', 'protocol')
    and is_current = true;

  return new;
end;
$$;

drop trigger if exists trg_invalidate_rental_documents_on_rental_change on public.rental_inquiries;
create trigger trg_invalidate_rental_documents_on_rental_change
after update of
  product_id, first_name, last_name, phone, email,
  start_at, end_at, rental_days, daily_price, total_price, deposit,
  street, house_number, apartment_number, city, tax_id, customer_type,
  pickup_location_id, pickup_place, notes, admin_note
on public.rental_inquiries
for each row
when (
  old.product_id is distinct from new.product_id or
  old.first_name is distinct from new.first_name or
  old.last_name is distinct from new.last_name or
  old.phone is distinct from new.phone or
  old.email is distinct from new.email or
  old.start_at is distinct from new.start_at or
  old.end_at is distinct from new.end_at or
  old.rental_days is distinct from new.rental_days or
  old.daily_price is distinct from new.daily_price or
  old.total_price is distinct from new.total_price or
  old.deposit is distinct from new.deposit or
  old.street is distinct from new.street or
  old.house_number is distinct from new.house_number or
  old.apartment_number is distinct from new.apartment_number or
  old.city is distinct from new.city or
  old.tax_id is distinct from new.tax_id or
  old.customer_type is distinct from new.customer_type or
  old.pickup_location_id is distinct from new.pickup_location_id or
  old.pickup_place is distinct from new.pickup_place or
  old.notes is distinct from new.notes or
  old.admin_note is distinct from new.admin_note
)
execute function public.invalidate_rental_document_versions_on_rental_change();

-- Customer master data can also appear on rental documents, so edits to a saved
-- customer profile invalidate current contract/protocol PDFs for matching rentals.
create or replace function public.invalidate_rental_documents_on_customer_details_change()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_key text;
  v_key_old text;
  v_key_new text;
begin
  if tg_op = 'DELETE' then
    v_key_old := old.customer_key;
    v_key_new := null;
  else
    v_key_old := old.customer_key;
    v_key_new := new.customer_key;
  end if;

  for v_key in
    select distinct key_value
    from unnest(array[v_key_old, v_key_new]) as keys(key_value)
    where nullif(key_value, '') is not null
  loop
    if left(v_key, 6) = 'email:' then
      update public.rental_documents d
      set is_current = false,
          superseded_at = coalesce(d.superseded_at, now()),
          superseded_reason = 'Zmieniono zapisane dane klienta'
      where d.is_current = true
        and d.document_type in ('contract', 'protocol')
        and d.inquiry_id in (
          select r.id from public.rental_inquiries r
          where lower(trim(r.email)) = lower(trim(substring(v_key from 7)))
        );
    elsif left(v_key, 6) = 'phone:' then
      update public.rental_documents d
      set is_current = false,
          superseded_at = coalesce(d.superseded_at, now()),
          superseded_reason = 'Zmieniono zapisane dane klienta'
      where d.is_current = true
        and d.document_type in ('contract', 'protocol')
        and d.inquiry_id in (
          select r.id from public.rental_inquiries r
          where regexp_replace(coalesce(r.phone, ''), '[^0-9]', '', 'g') =
                regexp_replace(substring(v_key from 7), '[^0-9]', '', 'g')
        );
    end if;
  end loop;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_invalidate_rental_documents_on_customer_details_change on public.rental_customer_details;
create trigger trg_invalidate_rental_documents_on_customer_details_change
after insert or update or delete on public.rental_customer_details
for each row
execute function public.invalidate_rental_documents_on_customer_details_change();

create or replace function public.invalidate_rental_documents_on_product_change()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  update public.rental_documents d
  set is_current = false,
      superseded_at = coalesce(d.superseded_at, now()),
      superseded_reason = 'Zmieniono dane produktu lub sprzętu'
  where d.is_current = true
    and d.document_type in ('contract', 'protocol')
    and d.inquiry_id in (
      select r.id from public.rental_inquiries r where r.product_id = new.id
    );

  return new;
end;
$$;

drop trigger if exists trg_invalidate_rental_documents_on_product_change on public.products;
create trigger trg_invalidate_rental_documents_on_product_change
after update of name, description, specifications, daily_price, deposit, serial_number, manual_path
on public.products
for each row
when (
  old.name is distinct from new.name or
  old.description is distinct from new.description or
  old.specifications is distinct from new.specifications or
  old.daily_price is distinct from new.daily_price or
  old.deposit is distinct from new.deposit or
  old.serial_number is distinct from new.serial_number or
  old.manual_path is distinct from new.manual_path
)
execute function public.invalidate_rental_documents_on_product_change();

create or replace function public.invalidate_rental_documents_on_pickup_location_change()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  update public.rental_documents d
  set is_current = false,
      superseded_at = coalesce(d.superseded_at, now()),
      superseded_reason = 'Zmieniono lokalizację odbioru'
  where d.is_current = true
    and d.document_type in ('contract', 'protocol')
    and d.inquiry_id in (
      select r.id from public.rental_inquiries r where r.pickup_location_id = new.id
    );

  return new;
end;
$$;

drop trigger if exists trg_invalidate_rental_documents_on_pickup_location_change on public.pickup_locations;
create trigger trg_invalidate_rental_documents_on_pickup_location_change
after update of name, address on public.pickup_locations
for each row
when (old.name is distinct from new.name or old.address is distinct from new.address)
execute function public.invalidate_rental_documents_on_pickup_location_change();

create or replace function public.invalidate_rental_documents_on_lessor_change()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  update public.rental_documents
  set is_current = false,
      superseded_at = coalesce(superseded_at, now()),
      superseded_reason = 'Zmieniono dane wynajmującego'
  where is_current = true
    and document_type in ('contract', 'protocol');

  return new;
end;
$$;

drop trigger if exists trg_invalidate_rental_documents_on_lessor_change on public.lessor_settings;
create trigger trg_invalidate_rental_documents_on_lessor_change
after update of full_name, postal_address, email, phone, tax_id, default_pickup_place
on public.lessor_settings
for each row
when (
  old.full_name is distinct from new.full_name or
  old.postal_address is distinct from new.postal_address or
  old.email is distinct from new.email or
  old.phone is distinct from new.phone or
  old.tax_id is distinct from new.tax_id or
  old.default_pickup_place is distinct from new.default_pickup_place
)
execute function public.invalidate_rental_documents_on_lessor_change();

-- A receipt is an immutable payment snapshot. A changed payment produces a new
-- receipt row and links it to the previous snapshot instead of updating it.
alter table public.rental_receipts
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists previous_receipt_id uuid references public.rental_receipts(id) on delete set null;

update public.rental_receipts set id = gen_random_uuid() where id is null;
alter table public.rental_receipts alter column id set not null;
alter table public.rental_receipts alter column id set default gen_random_uuid();

alter table public.rental_receipts drop constraint if exists rental_receipts_pkey;
alter table public.rental_receipts add constraint rental_receipts_pkey primary key (id);

create index if not exists rental_receipts_inquiry_history_idx
  on public.rental_receipts(inquiry_id, created_at desc);

create or replace function public.get_or_create_rental_receipt(p_inquiry_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rental public.rental_inquiries%rowtype;
  v_receipt public.rental_receipts%rowtype;
  v_previous public.rental_receipts%rowtype;
  v_year text := to_char(now() at time zone 'Europe/Warsaw', 'YYYY');
  v_due numeric(12,2);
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

  v_due := coalesce(v_rental.total_price, 0);

  select * into v_receipt
  from public.rental_receipts
  where inquiry_id = p_inquiry_id
    and amount_due = v_due
    and amount_received = v_rental.payment_amount
    and payment_method = v_rental.payment_method
    and payment_date = v_rental.payment_date
  order by created_at desc
  limit 1;

  if found then
    return jsonb_build_object(
      'receipt_id', v_receipt.id,
      'receipt_number', v_receipt.receipt_number,
      'amount_due', v_receipt.amount_due,
      'amount_received', v_receipt.amount_received,
      'payment_method', v_receipt.payment_method,
      'payment_date', v_receipt.payment_date,
      'storage_path', v_receipt.storage_path,
      'file_name', v_receipt.file_name
    );
  end if;

  select * into v_previous
  from public.rental_receipts
  where inquiry_id = p_inquiry_id
  order by created_at desc
  limit 1;

  insert into public.rental_receipts (
    inquiry_id, receipt_number, amount_due, amount_received,
    payment_method, payment_date, previous_receipt_id
  ) values (
    p_inquiry_id,
    'DR/R/' || v_year || '/' || lpad(nextval('public.rental_receipt_number_seq')::text, 4, '0'),
    v_due,
    v_rental.payment_amount,
    v_rental.payment_method,
    v_rental.payment_date,
    v_previous.id
  )
  returning * into v_receipt;

  return jsonb_build_object(
    'receipt_id', v_receipt.id,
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
