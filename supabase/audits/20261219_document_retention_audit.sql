-- DIAGRENT: audyt retencji dokumentów i załączników.
-- TYLKO ODCZYT. Skrypt nie usuwa ani nie modyfikuje żadnych danych.
-- Uruchom w Supabase SQL Editor i prześlij wyniki poszczególnych zapytań.

-- 1. Kolumny tabel związanych z dokumentami i zgłoszeniami.
select table_name, column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public'
  and table_name in (
    'rental_inquiries', 'service_inquiries',
    'rental_documents', 'rental_contracts', 'rental_protocols'
  )
order by table_name, ordinal_position;

-- 2. Klucze obce i zachowanie przy usuwaniu rekordu nadrzędnego.
select
  tc.table_name as child_table,
  kcu.column_name as child_column,
  ccu.table_name as parent_table,
  ccu.column_name as parent_column,
  rc.delete_rule
from information_schema.table_constraints tc
join information_schema.key_column_usage kcu
  on tc.constraint_name = kcu.constraint_name
 and tc.constraint_schema = kcu.constraint_schema
join information_schema.constraint_column_usage ccu
  on ccu.constraint_name = tc.constraint_name
 and ccu.constraint_schema = tc.constraint_schema
join information_schema.referential_constraints rc
  on rc.constraint_name = tc.constraint_name
 and rc.constraint_schema = tc.constraint_schema
where tc.constraint_type = 'FOREIGN KEY'
  and (tc.table_name in ('rental_documents','rental_contracts','rental_protocols','service_inquiries')
       or ccu.table_name in ('rental_inquiries','service_inquiries'))
order by parent_table, child_table;

-- 3. Konfiguracja bucketów (publiczny/prywatny).
select id, name, public, file_size_limit, allowed_mime_types
from storage.buckets
where id in ('service-attachments','rental-documents','product-images')
order by id;

-- 4. Liczba plików w bucketach (bez nazw plików i danych klientów).
select bucket_id, count(*) as file_count,
       min(created_at) as oldest_file,
       max(created_at) as newest_file
from storage.objects
where bucket_id in ('service-attachments','rental-documents','product-images')
group by bucket_id
order by bucket_id;

-- 5. Polityki dostępu do plików.
select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'storage'
  and tablename = 'objects'
order by policyname;

-- 6. Harmonogramy zadań związanych z retencją.
select jobid, jobname, schedule, command, active
from cron.job
where jobname ilike '%retention%'
   or command ilike '%cleanup%'
order by jobid;

-- 7. Definicja aktualnej funkcji retencji zgłoszeń.
select pg_get_functiondef('public.cleanup_expired_inquiries()'::regprocedure) as function_definition;
