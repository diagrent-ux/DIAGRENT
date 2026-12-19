-- DIAGRENT: edytowalne szablony wiadomości i rejestr wysyłek.
create table if not exists public.rental_email_templates (
  code text primary key check (code in ('received','confirmation','documents','completion','rejection')),
  name text not null,
  subject text not null,
  html_body text not null,
  updated_at timestamptz not null default now()
);
alter table public.rental_email_templates drop constraint if exists rental_email_templates_code_check;
alter table public.rental_email_templates add constraint rental_email_templates_code_check check (code in ('received','confirmation','documents','completion','rejection'));
alter table public.rental_email_templates enable row level security;
drop policy if exists "Admins manage rental email templates" on public.rental_email_templates;
create policy "Admins manage rental email templates" on public.rental_email_templates
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.rental_email_templates to authenticated;

insert into public.rental_email_templates(code,name,subject,html_body) values
('received','Otrzymanie zapytania','Otrzymaliśmy Twoje zapytanie – DIAGRENT',
'<h2>Dziękujemy za zapytanie!</h2><p>Dzień dobry {{customer_name}},</p><p>Otrzymaliśmy Twoje zapytanie dotyczące wynajmu sprzętu <b>{{product_name}}</b>.</p><p>Wybrany termin: {{start_date}} – {{end_date}}.</p><p>To potwierdzenie otrzymania zapytania, a nie potwierdzenie rezerwacji. Sprawdzimy dostępność sprzętu i skontaktujemy się z Tobą.</p><p>Kontakt: {{company_phone}} · {{company_email}}</p><p>Pozdrawiamy,<br>DIAGRENT</p>'),
('confirmation','Potwierdzenie wynajmu','Potwierdzenie wynajmu – DIAGRENT',
'<h2>Potwierdzamy wynajem!</h2><p>Dzień dobry {{customer_name}},</p><p>Potwierdzamy przyjęcie wynajmu sprzętu <b>{{product_name}}</b>.</p><p>Termin: {{start_date}} – {{end_date}}<br>Cena całkowita: {{total_price}}<br>Kaucja: {{deposit}}</p><p>Odbiór i zwrot osobisty. Dokładne miejsce oraz godziny ustalimy indywidualnie w kontakcie bezpośrednim.</p><p>Kontakt: {{company_phone}} · {{company_email}}</p><p>Pozdrawiamy,<br>DIAGRENT</p>'),
('rejection','Odrzucenie wynajmu','Informacja o wynajmie – DIAGRENT',
'<h2>Informacja dotycząca zapytania</h2><p>Dzień dobry {{customer_name}},</p><p>Niestety, nie możemy zrealizować wynajmu sprzętu <b>{{product_name}}</b> w wybranym terminie ({{start_date}} – {{end_date}}).</p><p>W razie pytań prosimy o kontakt: {{company_phone}} · {{company_email}}.</p><p>Pozdrawiamy,<br>DIAGRENT</p>'),
('documents','Pakiet dokumentów','Dokumenty dotyczące wynajmu – DIAGRENT',
'<p>Dzień dobry {{customer_name}},</p><p>W załączeniu przekazujemy pakiet dokumentów dotyczących wynajmu sprzętu <b>{{product_name}}</b>.</p><p>Termin: {{start_date}} – {{end_date}}<br>Cena: {{total_price}}<br>Kaucja: {{deposit}}</p><p>Umowa i protokół zostaną przekazane do podpisu przy wydaniu sprzętu.</p><p>Pozdrawiamy,<br>DIAGRENT</p>'),
('completion','Zakończenie wynajmu','Dziękujemy za skorzystanie z DIAGRENT',
'<p>Dzień dobry {{customer_name}},</p><p>Dziękujemy za skorzystanie z wynajmu sprzętu <b>{{product_name}}</b>. Mamy nadzieję, że wszystko przebiegło pomyślnie.</p><p>Będzie nam bardzo miło, jeśli podzielisz się opinią o DIAGRENT: <a href="{{review_url}}">Dodaj opinię</a>.</p><p>Dziękujemy i zapraszamy ponownie!<br>DIAGRENT</p>')
on conflict(code) do nothing;

create table if not exists public.rental_email_settings (
  id integer primary key default 1 check (id=1),
  review_url text not null default '',
  updated_at timestamptz not null default now()
);
alter table public.rental_email_settings enable row level security;
drop policy if exists "Admins manage rental email settings" on public.rental_email_settings;
create policy "Admins manage rental email settings" on public.rental_email_settings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.rental_email_settings to authenticated;
insert into public.rental_email_settings(id,review_url) values(1,'') on conflict(id) do nothing;

create table if not exists public.rental_email_log (
  id uuid primary key default gen_random_uuid(),
  rental_id uuid not null references public.rental_inquiries(id) on delete cascade,
  event_key text not null unique,
  template_code text not null,
  recipient text not null,
  subject text not null,
  status text not null check(status in ('sending','sent','failed')),
  error text,
  attempts integer not null default 1,
  next_attempt_at timestamptz default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz
);
alter table public.rental_email_log add column if not exists updated_at timestamptz not null default now();
create index if not exists rental_email_log_rental_created_idx on public.rental_email_log(rental_id,created_at desc);
alter table public.rental_email_log enable row level security;
drop policy if exists "Admins read rental email log" on public.rental_email_log;
create policy "Admins read rental email log" on public.rental_email_log
  for select to authenticated using (public.is_admin());
grant select on public.rental_email_log to authenticated;

create or replace function public.claim_rental_email(
  p_rental_id uuid,p_event_key text,p_template_code text,p_recipient text,p_subject text
) returns table(claimed boolean, log_id uuid)
language plpgsql security definer set search_path=public as $$
declare v_id uuid;
begin
  insert into public.rental_email_log(rental_id,event_key,template_code,recipient,subject,status)
  values(p_rental_id,p_event_key,p_template_code,p_recipient,p_subject,'sending')
  on conflict(event_key) do nothing returning id into v_id;
  if v_id is not null then return query select true,v_id; return; end if;
  update public.rental_email_log l set status='sending',error=null,attempts=l.attempts+1,next_attempt_at=null,recipient=p_recipient,subject=p_subject,updated_at=now()
  where l.event_key=p_event_key and l.attempts<5 and (l.status='failed' or (l.status='sending' and l.updated_at < now()-interval '15 minutes')) returning id into v_id;
  return query select (v_id is not null),v_id;
end $$;
revoke all on function public.claim_rental_email(uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.claim_rental_email(uuid,text,text,text,text) to service_role;

create or replace function public.finish_rental_email(p_log_id uuid,p_success boolean,p_error text default null)
returns void language sql security definer set search_path=public as $$
 update public.rental_email_log set status=case when p_success then 'sent' else 'failed' end,
 error=case when p_success then null else left(coalesce(p_error,'Email delivery failed'),1000) end,
 sent_at=case when p_success then now() else null end,
 updated_at=now(),
 next_attempt_at=case when p_success then null else now()+case attempts when 1 then interval '5 minutes' when 2 then interval '30 minutes' when 3 then interval '2 hours' else interval '6 hours' end end where id=p_log_id;
$$;
revoke all on function public.finish_rental_email(uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.finish_rental_email(uuid,boolean,text) to service_role;
