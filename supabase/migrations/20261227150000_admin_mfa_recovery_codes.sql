-- Five one-time administrator MFA recovery codes. Codes are high entropy and stored only as SHA-256 hashes.
create table if not exists public.admin_mfa_recovery_codes (
  user_id uuid not null references auth.users(id) on delete cascade,
  code_hash text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  used_at timestamptz,
  primary key (user_id, code_hash)
);
alter table public.admin_mfa_recovery_codes enable row level security;
revoke all on public.admin_mfa_recovery_codes from anon, authenticated;
grant all on public.admin_mfa_recovery_codes to service_role;

create table if not exists public.admin_mfa_recovery_attempts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.admin_mfa_recovery_attempts enable row level security;
revoke all on public.admin_mfa_recovery_attempts from anon, authenticated;
grant all on public.admin_mfa_recovery_attempts to service_role;

create or replace function public.consume_admin_mfa_recovery_code(p_user_id uuid, p_code_hash text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_attempts public.admin_mfa_recovery_attempts%rowtype;
  v_consumed integer;
begin
  insert into public.admin_mfa_recovery_attempts(user_id) values (p_user_id)
  on conflict (user_id) do nothing;
  select * into v_attempts from public.admin_mfa_recovery_attempts where user_id = p_user_id for update;
  if v_attempts.locked_until is not null and v_attempts.locked_until > now() then
    return false;
  end if;
  update public.admin_mfa_recovery_codes
    set used_at = now()
    where user_id = p_user_id and code_hash = p_code_hash and used_at is null;
  get diagnostics v_consumed = row_count;
  if v_consumed = 1 then
    update public.admin_mfa_recovery_attempts set failed_attempts = 0, locked_until = null, updated_at = now() where user_id = p_user_id;
    return true;
  end if;
  update public.admin_mfa_recovery_attempts
    set failed_attempts = failed_attempts + 1,
        locked_until = case when failed_attempts + 1 >= 5 then now() + interval '15 minutes' else locked_until end,
        updated_at = now()
    where user_id = p_user_id;
  return false;
end;
$$;
revoke all on function public.consume_admin_mfa_recovery_code(uuid,text) from public, anon, authenticated;
grant execute on function public.consume_admin_mfa_recovery_code(uuid,text) to service_role;
