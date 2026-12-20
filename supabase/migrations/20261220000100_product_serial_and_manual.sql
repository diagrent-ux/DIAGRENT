-- Product-level serial number and private manufacturer manual.
alter table public.products
  add column if not exists serial_number text,
  add column if not exists manual_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-manuals','product-manuals',false,10485760,array['application/pdf'])
on conflict (id) do update
set public=false, file_size_limit=10485760, allowed_mime_types=array['application/pdf'];

drop policy if exists "Admins manage product manuals" on storage.objects;
create policy "Admins manage product manuals" on storage.objects
  for all to authenticated
  using (bucket_id='product-manuals' and public.is_admin())
  with check (bucket_id='product-manuals' and public.is_admin());
