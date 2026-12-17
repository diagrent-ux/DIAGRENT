-- DIAGRENT: anonimowe statystyki odwiedzin i interakcji
create table if not exists public.site_events (
  id bigint generated always as identity primary key,
  event_type text not null check (event_type in ('page_view','product_view','rent_click','rental_form_start','rental_submit_success')),
  page_path text not null,
  product_id uuid,
  product_name text,
  session_id text not null check (length(session_id) between 20 and 80),
  referrer_host text,
  created_at timestamptz not null default now()
);
create index if not exists site_events_created_at_idx on public.site_events(created_at desc);
create index if not exists site_events_event_type_idx on public.site_events(event_type);
create index if not exists site_events_product_id_idx on public.site_events(product_id);
alter table public.site_events enable row level security;
drop policy if exists "Public can record site analytics" on public.site_events;
create policy "Public can record site analytics" on public.site_events
 for insert to anon, authenticated with check (
  event_type in ('page_view','product_view','rent_click','rental_form_start','rental_submit_success')
  and length(page_path) <= 300
  and length(session_id) between 20 and 80
  and (product_name is null or length(product_name) <= 200)
  and (referrer_host is null or length(referrer_host) <= 200)
 );
drop policy if exists "Admins can read site analytics" on public.site_events;
create policy "Admins can read site analytics" on public.site_events
 for select to authenticated using (public.is_admin());
grant insert on public.site_events to anon, authenticated;
grant select on public.site_events to authenticated;

grant usage, select on sequence public.site_events_id_seq to anon, authenticated;
