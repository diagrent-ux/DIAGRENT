-- DIAGRENT: atomically remove all database rows for an expired rental.
-- Storage objects must already have been removed by the Edge Function.
create or replace function public.delete_expired_rental_inquiry(
  p_inquiry_id uuid,
  p_cutoff timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_end_at timestamptz;
  v_closed_at timestamptz;
begin
  -- Serialize cleanup against updates/deletes of the parent inquiry.
  select ri.status, ri.end_at, ri.closed_at
    into v_status, v_end_at, v_closed_at
    from public.rental_inquiries ri
   where ri.id = p_inquiry_id
   for update;

  if not found then
    return false;
  end if;

  -- Revalidate eligibility while holding the row lock.
  if not (
    (v_status = 'completed' and v_end_at is not null and v_end_at < p_cutoff)
    or
    (v_status = 'rejected' and v_closed_at is not null and v_closed_at < p_cutoff)
  ) then
    return false;
  end if;

  -- All following statements run in one transaction. Any FK/SQL error
  -- rolls back every delete, including the parent inquiry.
  delete from public.rental_documents where inquiry_id = p_inquiry_id;
  delete from public.rental_contracts where inquiry_id = p_inquiry_id;
  delete from public.rental_protocols where inquiry_id = p_inquiry_id;
  delete from public.rental_inquiries where id = p_inquiry_id;

  return found;
end;
$$;

revoke all on function public.delete_expired_rental_inquiry(uuid, timestamptz)
  from public, anon, authenticated;
grant execute on function public.delete_expired_rental_inquiry(uuid, timestamptz)
  to service_role;

comment on function public.delete_expired_rental_inquiry(uuid, timestamptz) is
  'Atomically deletes rental document metadata, contract/protocol number records and the eligible expired rental inquiry. Storage files must be removed first by the retention Edge Function.';
