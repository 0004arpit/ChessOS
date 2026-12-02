-- Security hardening sprint (audit _agent_logs/security_audit_claude_v01.md).
--
-- SEC-03  position_cache becomes server-write-only. Clients could bulk-insert unlimited rows
--         straight through PostgREST (50k rows in 0.9 s in the audit PoC) and exhaust the database.
--         The only writer is now POST /api/analysis/save with the service role (owner_id from
--         getUser()). Clients keep SELECT on their own rows and on shared rows (owner_id is null).
-- SEC-04  acquire_import_lease hands out at most one live slot per user, so a single user can no
--         longer hold both global Chess.com import slots with concurrent requests.
-- SEC-06  Default privileges in `public` are closed for objects created by `postgres` (the role
--         migrations run as): future tables / sequences / functions are no longer granted to
--         anon / authenticated, and new functions are no longer executable by PUBLIC. Every new
--         object must now be granted explicitly. audit_public_grants() lets the RLS suite check it.

-- ---------------------------------------------------------------------------
-- SEC-03: position_cache — revoke client writes, drop the write policies
-- ---------------------------------------------------------------------------
revoke insert, update, delete on public.position_cache from authenticated;
revoke usage on sequence public.position_cache_id_seq from authenticated;

drop policy if exists position_cache_insert_own on public.position_cache;
drop policy if exists position_cache_update_own on public.position_cache;
drop policy if exists position_cache_delete_own on public.position_cache;

-- Unchanged and still in force: RLS enabled, position_cache_select_own_or_shared
-- (owner_id = auth.uid() or owner_id is null), and the table CHECKs on engine_id length,
-- depth (1..40), eval (-32000..32000) and best_move (UCI).

-- ---------------------------------------------------------------------------
-- SEC-04: one live import lease per user
-- ---------------------------------------------------------------------------
create or replace function public.acquire_import_lease(p_user_id uuid, p_ttl_seconds integer default 120)
returns smallint
language plpgsql
set search_path = ''
as $$
declare
  v_slot smallint;
begin
  if p_ttl_seconds not between 10 and 600 then
    raise exception 'ttl out of range' using errcode = '22023';
  end if;
  -- Serialise acquisitions per user, so two concurrent requests from the same user can't both
  -- pass the "already holds a slot" check below.
  perform pg_advisory_xact_lock(hashtextextended('import_lease:' || p_user_id::text, 0));
  if exists (
    select 1 from public.import_leases l
     where l.holder_user_id = p_user_id and l.expires_at > now()
  ) then
    return null; -- the caller already holds a live slot: never a second one
  end if;
  select l.slot into v_slot
    from public.import_leases l
   where l.holder_user_id is null or l.expires_at < now()
   order by l.slot
   limit 1
   for update skip locked;
  if v_slot is null then
    return null;
  end if;
  update public.import_leases
     set holder_user_id = p_user_id,
         acquired_at = now(),
         expires_at = now() + make_interval(secs => p_ttl_seconds)
   where slot = v_slot;
  return v_slot;
end;
$$;

-- CREATE OR REPLACE keeps the existing ACL; restate it explicitly anyway.
revoke all on function public.acquire_import_lease(uuid, integer) from public, anon, authenticated;
grant execute on function public.acquire_import_lease(uuid, integer) to service_role;

-- ---------------------------------------------------------------------------
-- SEC-06: closed-by-default privileges for future objects created by `postgres`
-- ---------------------------------------------------------------------------
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated;
-- Functions are executable by PUBLIC by default. That is a GLOBAL built-in default, and Postgres
-- ignores a per-schema (IN SCHEMA) revoke of it, so it is revoked globally for role postgres:
-- every function `postgres` creates from now on, in any schema, needs an explicit
-- GRANT EXECUTE (as all of ours already have). Existing functions are not affected.
alter default privileges for role postgres revoke execute on functions from public;

-- Diagnostic for the RLS test suite: public functions that anon / authenticated can execute, and
-- default-privilege entries for `postgres` in `public` that still grant anything to them.
-- Service role only (it reads catalog data only, but nobody else needs it).
create or replace function public.audit_public_grants()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'executable_functions',
    coalesce((
      select jsonb_agg(p.oid::regprocedure::text order by p.oid::regprocedure::text)
        from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public'
         and (pg_catalog.has_function_privilege('anon', p.oid, 'execute')
              or pg_catalog.has_function_privilege('authenticated', p.oid, 'execute'))
    ), '[]'::jsonb),
    'default_acl_grants',
    coalesce((
      select jsonb_agg(d.defaclobjtype::text || ':' || a.grantee::regrole::text)
        from pg_catalog.pg_default_acl d
        join pg_catalog.pg_namespace n on n.oid = d.defaclnamespace
        cross join lateral pg_catalog.aclexplode(d.defaclacl) a
       where n.nspname = 'public'
         and d.defaclrole = 'postgres'::regrole
         and a.grantee in ('anon'::regrole, 'authenticated'::regrole)
    ), '[]'::jsonb),
    -- true while new functions created by postgres are still executable by PUBLIC by default
    'functions_public_execute_by_default',
    not exists (
      select 1 from pg_catalog.pg_default_acl d
       where d.defaclrole = 'postgres'::regrole
         and d.defaclnamespace = 0
         and d.defaclobjtype = 'f'
         and not exists (
           select 1 from pg_catalog.aclexplode(d.defaclacl) a
            where a.grantee = 0 and a.privilege_type = 'EXECUTE'
         )
    )
  );
$$;

revoke all on function public.audit_public_grants() from public, anon, authenticated;
grant execute on function public.audit_public_grants() to service_role;
