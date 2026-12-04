-- Product rename (ChessOS -> Chessus): move the daily rate-limit cleanup job to its new name.
--
-- 20261204090000_rate_limit_cleanup.sql scheduled 'chessos-cleanup-rate-limits'. Applied migrations
-- are never edited, so this one unschedules the old job and schedules the same command and schedule
-- under 'chessus-cleanup-rate-limits'. Same guard as the original: it does nothing where pg_cron is
-- not installed (local stacks), and re-running replaces the job instead of duplicating it.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron')
     and exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $sql$select cron.unschedule(jobid) from cron.job
                 where jobname in ('chessos-cleanup-rate-limits', 'chessus-cleanup-rate-limits')$sql$;
    execute $sql$select cron.schedule('chessus-cleanup-rate-limits', '0 4 * * *', 'select public.cleanup_rate_limits()')$sql$;
  end if;
end;
$$;
