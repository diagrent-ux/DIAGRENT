-- Restrict management of global and product availability blocks to DIAGRENT admins.
-- The public availability RPCs remain the only anonymous read path.
begin;

drop policy if exists "Admins manage availability blocks" on public.availability_blocks;

create policy "Admins manage availability blocks"
  on public.availability_blocks
  for all
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

grant select, insert, update, delete on table public.availability_blocks to authenticated;

comment on policy "Admins manage availability blocks" on public.availability_blocks
  is 'Only authenticated DIAGRENT administrators can view and manage availability blocks.';

commit;
