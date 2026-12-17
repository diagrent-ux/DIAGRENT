-- DIAGRENT: prywatne archiwum umów i protokołów PDF
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('rental-documents','rental-documents',false,10485760,array['application/pdf'])
on conflict (id) do update set public=false, file_size_limit=10485760, allowed_mime_types=array['application/pdf'];

create table if not exists public.rental_documents (
 id uuid primary key default gen_random_uuid(),
 inquiry_id uuid not null references public.rental_inquiries(id) on delete cascade,
 document_type text not null check (document_type in ('contract','protocol')),
 document_number text not null,
 storage_path text not null unique,
 file_name text not null,
 created_at timestamptz not null default now(),
 created_by uuid references auth.users(id)
);
create index if not exists rental_documents_inquiry_id_idx on public.rental_documents(inquiry_id);
alter table public.rental_documents enable row level security;
drop policy if exists "Admins manage rental documents" on public.rental_documents;
create policy "Admins manage rental documents" on public.rental_documents
 for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Admins manage rental document files" on storage.objects;
create policy "Admins manage rental document files" on storage.objects
 for all to authenticated using (bucket_id='rental-documents' and public.is_admin())
 with check (bucket_id='rental-documents' and public.is_admin());
