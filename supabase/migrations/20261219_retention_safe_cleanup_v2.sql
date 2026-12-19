-- DIAGRENT: safe retention cleanup.
-- Inquiry records are removed after 12 months only when no contractual documents
-- or stored attachments are linked. Rental documents are deliberately preserved;
-- their 5-year lifecycle requires Storage API deletion, not direct SQL deletion
-- from storage.objects (which would leave the underlying object unmanaged).

create or replace function public.cleanup_expired_inquiries()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  deleted_rentals integer := 0;
  deleted_services integer := 0;
  deleted_events integer := 0;
begin
  -- Rental inquiries: never delete a parent row while any contract, protocol,
  -- document metadata, or Storage object remains linked to it.
  delete from public.rental_inquiries ri
   where ri.status in ('rejected', 'completed')
     and ri.closed_at is not null
     and ri.closed_at < now() - interval '12 months'
     and not exists (
       select 1 from public.rental_contracts rc where rc.inquiry_id = ri.id
     )
     and not exists (
       select 1 from public.rental_protocols rp where rp.inquiry_id = ri.id
     )
     and not exists (
       select 1 from public.rental_documents rd where rd.inquiry_id = ri.id
     )
     and not exists (
       select 1 from storage.objects so
        where so.bucket_id = 'rental-documents'
          and so.name like ri.id::text || '/%'
     );
  get diagnostics deleted_rentals = row_count;

  -- Service inquiries: retain the inquiry while either its path list or any
  -- actual object in the private bucket remains. Storage objects are not
  -- deleted by removing database rows.
  delete from public.service_inquiries si
   where si.status in ('rejected', 'completed')
     and si.closed_at is not null
     and si.closed_at < now() - interval '12 months'
     and coalesce(cardinality(si.attachment_paths), 0) = 0
     and not exists (
       select 1 from storage.objects so
        where so.bucket_id = 'service-attachments'
          and so.name like si.id::text || '/%'
     );
  get diagnostics deleted_services = row_count;

  -- Pseudonymous analytics events have a separate 12-month retention period.
  delete from public.site_events se
   where se.created_at < now() - interval '12 months';
  get diagnostics deleted_events = row_count;

  return jsonb_build_object(
    'deleted_rental_inquiries', deleted_rentals,
    'deleted_service_inquiries', deleted_services,
    'deleted_site_events', deleted_events,
    'executed_at', now()
  );
end;
$$;

revoke all on function public.cleanup_expired_inquiries() from public, anon, authenticated;
grant execute on function public.cleanup_expired_inquiries() to service_role;

comment on function public.cleanup_expired_inquiries() is
  'Daily 12-month cleanup of terminal inquiries only when no linked contract, protocol, document metadata, or Storage object remains; also removes site_events older than 12 months. Rental PDFs and service attachments are preserved until a Storage API retention workflow is deployed.';
