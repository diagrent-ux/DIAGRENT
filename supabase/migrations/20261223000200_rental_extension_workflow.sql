-- Customer-requested rental extensions: tokenized access, request history and atomic approval.
create table if not exists public.rental_extension_links (
  rental_id uuid primary key references public.rental_inquiries(id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists public.rental_extension_requests (
  id uuid primary key default gen_random_uuid(),
  rental_id uuid not null references public.rental_inquiries(id) on delete cascade,
  base_end_at timestamptz not null,
  base_rental_days integer not null check (base_rental_days >= 1),
  base_total_price numeric(12,2) not null check (base_total_price >= 0),
  requested_end_at timestamptz not null,
  additional_days integer not null check (additional_days >= 0),
  proposed_total_price numeric(12,2) not null check (proposed_total_price >= 0),
  additional_price numeric(12,2) not null check (additional_price >= 0),
  customer_note text,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  admin_note text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  applied_at timestamptz,
  check (requested_end_at > base_end_at),
  check (customer_note is null or char_length(customer_note) <= 500),
  check (admin_note is null or char_length(admin_note) <= 1000)
);

create index if not exists rental_extension_requests_rental_created_idx
  on public.rental_extension_requests(rental_id, created_at desc);
create index if not exists rental_extension_requests_pending_created_idx
  on public.rental_extension_requests(created_at desc) where status = 'pending';
create unique index if not exists rental_extension_one_pending_per_rental
  on public.rental_extension_requests(rental_id) where status = 'pending';

alter table public.rental_extension_links enable row level security;
alter table public.rental_extension_requests enable row level security;

revoke all on public.rental_extension_links from public, anon, authenticated;
grant all on public.rental_extension_links to service_role;

revoke all on public.rental_extension_requests from public, anon, authenticated;
grant select on public.rental_extension_requests to authenticated;
grant all on public.rental_extension_requests to service_role;

drop policy if exists rental_extension_requests_admin_select on public.rental_extension_requests;
create policy rental_extension_requests_admin_select
  on public.rental_extension_requests
  for select to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and lower(coalesce(p.role, '')) = 'admin'
    )
  );

create or replace function public.review_rental_extension(
  p_request_id uuid,
  p_decision text,
  p_admin_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_request public.rental_extension_requests%rowtype;
  v_rental public.rental_inquiries%rowtype;
  v_product public.products%rowtype;
  v_conflict uuid;
  v_days integer;
  v_day integer;
  v_discount numeric(6,3);
  v_total numeric(12,2) := 0;
  v_previous_total numeric(12,2);
  v_note text := nullif(left(trim(coalesce(p_admin_note, '')), 1000), '');
begin
  if p_decision not in ('approve', 'reject') then
    return jsonb_build_object('result', 'invalid_decision');
  end if;

  select * into v_request
  from public.rental_extension_requests
  where id = p_request_id
  for update;

  if not found then
    return jsonb_build_object('result', 'request_not_found');
  end if;
  if v_request.status <> 'pending' then
    return jsonb_build_object('result', 'request_already_reviewed', 'status', v_request.status);
  end if;

  select * into v_rental
  from public.rental_inquiries
  where id = v_request.rental_id
  for update;

  if not found then
    return jsonb_build_object('result', 'rental_not_found');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_rental.product_id::text, 0));

  if p_decision = 'reject' then
    update public.rental_extension_requests
    set status = 'rejected', admin_note = v_note, reviewed_at = now()
    where id = p_request_id and status = 'pending';
    return jsonb_build_object('result', 'rejected', 'rental_id', v_rental.id);
  end if;

  if v_rental.status <> 'confirmed' then
    return jsonb_build_object('result', 'rental_not_confirmed');
  end if;

  if v_rental.end_at is distinct from v_request.base_end_at
     or v_rental.rental_days is distinct from v_request.base_rental_days
     or v_rental.total_price is distinct from v_request.base_total_price then
    return jsonb_build_object('result', 'rental_changed');
  end if;

  if now() >= v_rental.end_at or v_request.requested_end_at <= v_rental.end_at then
    return jsonb_build_object('result', 'rental_expired');
  end if;

  select id into v_conflict
  from public.rental_inquiries
  where product_id = v_rental.product_id
    and id <> v_rental.id
    and status in ('pending', 'confirmed')
    and start_at < v_request.requested_end_at
    and end_at > v_rental.end_at
  limit 1;

  if v_conflict is not null then
    return jsonb_build_object('result', 'availability_conflict');
  end if;

  select id into v_conflict
  from public.availability_blocks
  where (product_id is null or product_id = v_rental.product_id)
    and starts_at < v_request.requested_end_at
    and ends_at > v_rental.end_at
  limit 1;

  if v_conflict is not null then
    return jsonb_build_object('result', 'availability_block');
  end if;

  select * into v_product
  from public.products
  where id = v_rental.product_id;

  if not found then
    return jsonb_build_object('result', 'product_not_found');
  end if;

  v_days := greatest(1, ceil(extract(epoch from (v_request.requested_end_at - v_rental.start_at)) / 86400.0)::integer);
  v_previous_total := v_rental.total_price;

  -- Preserve the original agreed price. Only newly added billed days are charged,
  -- with the product's standard tiered daily discounts; a previously used coupon
  -- is not applied a second time to the extension.
  v_total := v_previous_total;
  for v_day in (v_rental.rental_days + 1)..v_days loop
    v_discount := case
      when v_day = 1 then 0
      when v_day = 2 then coalesce(v_product.day2_discount_percent, 10)
      when v_day = 3 then coalesce(v_product.day3_discount_percent, 20)
      else coalesce(v_product.day4plus_discount_percent, 30)
    end;
    v_total := v_total + (v_rental.daily_price * (1 - v_discount / 100.0));
  end loop;
  v_total := round(v_total, 2);

  update public.rental_inquiries
  set end_at = v_request.requested_end_at,
      rental_days = v_days,
      total_price = v_total
  where id = v_rental.id and status = 'confirmed';

  if not found then
    return jsonb_build_object('result', 'rental_changed');
  end if;

  update public.rental_extension_requests
  set status = 'approved',
      admin_note = v_note,
      reviewed_at = now(),
      applied_at = now(),
      additional_days = greatest(0, v_days - v_rental.rental_days),
      proposed_total_price = v_total,
      additional_price = greatest(0, v_total - v_previous_total)
  where id = p_request_id and status = 'pending';

  update public.rental_extension_links
  set expires_at = v_request.requested_end_at + interval '48 hours'
  where rental_id = v_rental.id;

  return jsonb_build_object(
    'result', 'approved',
    'rental_id', v_rental.id,
    'previous_total_price', v_previous_total,
    'new_total_price', v_total,
    'additional_price', greatest(0, v_total - v_previous_total),
    'end_at', v_request.requested_end_at,
    'rental_days', v_days
  );
end;
$$;

revoke all on function public.review_rental_extension(uuid, text, text) from public, anon, authenticated;
grant execute on function public.review_rental_extension(uuid, text, text) to service_role;

-- Allow the two transactional message types introduced by this workflow.
alter table public.rental_email_templates
  drop constraint if exists rental_email_templates_code_check;
alter table public.rental_email_templates
  add constraint rental_email_templates_code_check
  check (code = any (array[
    'received','confirmation','documents','completion','rejection',
    'date_changed','cancellation','extension_approved','extension_rejected'
  ]));

-- Customer-facing outcome messages for the extension workflow.
insert into public.rental_email_templates (code, name, subject, html_body)
values
(
  'extension_approved',
  'Przedłużenie wynajmu zatwierdzone',
  'Przedłużenie wynajmu zostało potwierdzone – DIAGRENT',
  '<p>Dzień dobry {{customer_name}},</p><p>Potwierdzamy przedłużenie wynajmu sprzętu <b>{{product_name}}</b>.</p><p><b>Nowy termin zwrotu:</b> {{end_date}}<br><b>Łączna cena wynajmu:</b> {{total_price}}</p><p>Zmiana została zapisana w systemie DIAGRENT. W razie pytań skontaktuj się z nami:<br>Telefon: {{company_phone}}<br>Mail: {{company_email}}</p><p>Pozdrawiamy,<br>DIAGRENT</p>'
),
(
  'extension_rejected',
  'Przedłużenie wynajmu niepotwierdzone',
  'Informacja o prośbie o przedłużenie wynajmu – DIAGRENT',
  '<p>Dzień dobry {{customer_name}},</p><p>Niestety nie możemy potwierdzić prośby o przedłużenie wynajmu sprzętu <b>{{product_name}}</b> do dnia {{end_date}}.</p><p>Dotychczasowy termin zwrotu pozostaje bez zmian. Skontaktuj się z nami, jeżeli chcesz omówić inne rozwiązanie:<br>Telefon: {{company_phone}}<br>Mail: {{company_email}}</p><p>Pozdrawiamy,<br>DIAGRENT</p>'
)
on conflict (code) do update set
  name = excluded.name,
  subject = excluded.subject,
  html_body = excluded.html_body,
  updated_at = now();
