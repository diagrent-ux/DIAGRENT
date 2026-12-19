-- DIAGRENT: protect completed rental inquiries for the full 5-year period.
-- Daily 12-month cleanup applies to rejected rental inquiries only.
-- Completed rentals and all linked rental documents are handled by the
-- retention-cleanup Edge Function after the five-year period.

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
  -- Rejected rental inquiries: 12 months, but only when no related records
  -- or stored files remain. Completed rentals are deliberately excluded.
  delete from public.rental_inquiries ri
   where ri.status = 'rejected'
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

  -- Service inquiries: 12 months, only after attachments have been removed.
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

  -- Pseudonymous analytics events: 12 months.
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
  'Daily 12-month cleanup of rejected rental inquiries only when no linked contract, protocol, document metadata, or Storage object remains; also removes service inquiries with no remaining attachments and site_events older than 12 months. Completed rentals are retained for the separate five-year workflow.';
