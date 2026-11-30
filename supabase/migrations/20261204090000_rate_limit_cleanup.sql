-- Launch readiness: global cleanup of expired rate-limit windows.
--
-- hit_rate_limit() already trims the caller's own old windows for the bucket it touches, but rows of
-- users who never come back (or buckets they stop using) stay forever. cleanup_rate_limits() deletes
-- every window that started before now() - p_older_than, across all buckets (import,
-- import_attempt, pgn_upload, analysis_save, puzzle_review, games_prune, ...).
--
-- The longest window in use is 24 h (analysis_save), so the cutoff is never allowed to be shorter
-- than that: a cleanup can't reset a limit that is still running.

create function public.cleanup_rate_limits(p_older_than interval default interval '24 hours')
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  deleted integer;
begin
  delete from public.rate_limits
   where window_start < now() - greatest(coalesce(p_older_than, interval '24 hours'), interval '24 hours');
  get diagnostics deleted = row_count;
  return deleted;
end;
$$;

revoke execute on function public.cleanup_rate_limits(interval) from public, anon, authenticated;
grant execute on function public.cleanup_rate_limits(interval) to service_role;

-- Daily at 04:00 UTC via pg_cron, but only where pg_cron is installed (hosted Supabase with the
-- extension enabled). Locally the cron schema usually doesn't exist and this block does nothing,
-- so `supabase db reset` / `migration up` never fail. Dynamic SQL keeps cron.* out of the plan
-- when the schema is absent. Re-running replaces the job instead of duplicating it.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron')
     and exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $sql$select cron.unschedule(jobid) from cron.job where jobname = 'chessos-cleanup-rate-limits'$sql$;
    execute $sql$select cron.schedule('chessos-cleanup-rate-limits', '0 4 * * *', 'select public.cleanup_rate_limits()')$sql$;
  end if;
end;
$$;
