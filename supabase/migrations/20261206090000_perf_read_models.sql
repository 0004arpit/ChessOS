-- M2 performance: read models so pages stop reading every row the user owns.
--
-- Before this migration, /dashboard, /insights and /puzzles fetched whole tables in 1,000-row pages
-- and aggregated them in JavaScript. These objects return only what each page renders.
--
-- Security model (same as the rest of the schema):
-- * Every function is SECURITY INVOKER with an empty search_path and fully qualified names, so the
--   caller's RLS policies still apply.
-- * Every body ALSO filters on user_id = (select auth.uid()) explicitly. That is defence in depth,
--   and it lets the planner use the (user_id, ...) indexes.
-- * The view uses security_invoker = true, so it never runs with its owner's rights.
-- * Only `authenticated` may call or read them. anon and public get nothing. (Supabase's default
--   privileges grant new objects to anon/authenticated, so the grants are revoked explicitly.)
--
-- Semantics deliberately mirror the JavaScript they replace (apps/web/lib/insights/build.ts, the
-- dashboard's loadAccuracy and app/puzzles/page.tsx); tie-breaks keep the old stable order (id).

-- ---------------------------------------------------------------------------
-- user_overview(): one row of counters for the dashboard, the games page and the app shell
-- ---------------------------------------------------------------------------
create function public.user_overview()
returns table (
  games          integer,
  analyzed       integer,
  pending        integer,
  games_quota    integer,
  role           public.user_role,
  puzzles        integer,
  puzzles_due    integer,
  accuracy_white double precision,
  accuracy_black double precision
)
language sql
stable
security invoker
set search_path = ''
as $$
  -- One pass per table: counters over games, counters over puzzles, and the accuracy join.
  with me as (select (select auth.uid()) as uid),
  gc as (
    select count(*)::integer                                                  as games,
           (count(*) filter (where g.analysis_status = 'done'))::integer      as analyzed,
           (count(*) filter (where g.analysis_status = 'pending'))::integer   as pending
      from public.games g, me
     where g.user_id = me.uid
  ),
  pc as (
    select count(*)::integer                                                          as puzzles,
           (count(*) filter (where r.puzzle_id is null or r.due_at <= now()))::integer as due
      from public.puzzles z
      left join public.puzzle_reviews r on r.puzzle_id = z.id and r.user_id = z.user_id
      cross join me
     where z.user_id = me.uid
  ),
  -- Mean accuracy of the user's own side over analyzed games (null when there are none).
  ac as (
    select avg(a.accuracy_white) filter (where g.user_color = 'white') as white,
           avg(a.accuracy_black) filter (where g.user_color = 'black') as black
      from public.game_analysis a
      join public.games g on g.id = a.game_id and g.user_id = a.user_id
      cross join me
     where a.user_id = me.uid and g.analysis_status = 'done'
  )
  select gc.games, gc.analyzed, gc.pending, p.games_quota, p.role, pc.puzzles, pc.due, ac.white, ac.black
    from me
   cross join gc
   cross join pc
   cross join ac
    left join public.profiles p on p.id = me.uid
   where me.uid is not null;
$$;

-- ---------------------------------------------------------------------------
-- insights_overall(): the "Overall" section of /insights
-- class_counts is the element-wise sum of the user's side `counts` arrays from game_analysis.summary,
-- indexed like MOVE_CLASSES in packages/core. The app picks the class codes it needs, so no class
-- index is hard-coded here.
-- ---------------------------------------------------------------------------
create function public.insights_overall()
returns table (
  games          integer,
  analyzed       integer,
  accuracy_white double precision,
  accuracy_black double precision,
  accuracy       double precision,
  acpl           double precision,
  moves          bigint,
  summarised     integer,
  class_counts   bigint[]
)
language sql
stable
security invoker
set search_path = ''
as $$
  with me as (select (select auth.uid()) as uid),
  ug as (
    select g.id, g.user_color from public.games g, me where g.user_id = me.uid
  ),
  ua as (
    select a.game_id, a.summary, ug.user_color,
           case when ug.user_color = 'white' then a.accuracy_white else a.accuracy_black end as acc
      from public.game_analysis a
      join ug on ug.id = a.game_id
      cross join me
     where a.user_id = me.uid
  ),
  -- The user's side of every well-formed v1 summary (rows saved before summaries existed have null).
  sides as (
    select case when user_color = 'white' then summary -> 'white' else summary -> 'black' end as side
      from ua
     where summary ->> 'v' = '1'
       and jsonb_typeof(summary -> 'white' -> 'counts') = 'array'
       and jsonb_typeof(summary -> 'black' -> 'counts') = 'array'
       and jsonb_typeof(summary -> 'white' -> 'moves') = 'number'
       and jsonb_typeof(summary -> 'black' -> 'moves') = 'number'
  ),
  cc as (
    select t.idx, sum(t.c::bigint) as total
      from sides
      cross join lateral jsonb_array_elements_text(sides.side -> 'counts') with ordinality as t(c, idx)
     group by t.idx
  )
  select
    (select count(*)::integer from ug),
    (select count(*)::integer from ua),
    (select avg(acc) from ua where user_color = 'white'),
    (select avg(acc) from ua where user_color = 'black'),
    (select avg(acc) from ua),
    (select avg((side ->> 'acpl')::double precision) from sides where jsonb_typeof(side -> 'acpl') = 'number'),
    (select coalesce(sum((side ->> 'moves')::bigint), 0)::bigint from sides),
    (select count(*)::integer from sides),
    (select coalesce(array_agg(total order by idx), '{}'::bigint[]) from cc)
  from me
  where me.uid is not null;
$$;

-- ---------------------------------------------------------------------------
-- insights_examples(per_motif): the worst missed/allowed positions per motif, with the opponent
-- Order per motif: biggest swing, then newest game, then earliest ply, then event id.
-- ---------------------------------------------------------------------------
create function public.insights_examples(p_per_motif integer default 3)
returns table (
  motif      public.tactic_motif,
  game_id    uuid,
  ply        smallint,
  role       public.tactic_role,
  eval_swing real,
  opponent   text,
  played_at  timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select x.motif, x.game_id, x.ply, x.role, x.eval_swing, x.opponent, x.played_at
    from (
      select e.motif, e.game_id, e.ply, e.role, e.eval_swing, g.played_at,
             coalesce(case when g.user_color = 'white' then g.black_username else g.white_username end, 'Opponent')
               as opponent,
             row_number() over (
               partition by e.motif
               order by e.eval_swing desc, g.played_at desc, e.ply asc, e.id asc
             ) as rn
        from public.tactic_events e
        join public.games g on g.id = e.game_id and g.user_id = e.user_id
       where e.user_id = (select auth.uid())
         and e.role <> 'found'
    ) x
   where x.rn <= least(greatest(coalesce(p_per_motif, 3), 1), 10)
   order by x.motif, x.rn;
$$;

-- ---------------------------------------------------------------------------
-- insights_openings(): results and accuracy per (opening, colour), before the app's top-N cut
-- Opening name/ECO: the game's own header first, else the opening detected in the analysis summary.
-- ---------------------------------------------------------------------------
create function public.insights_openings()
returns table (
  label    text,
  color    public.piece_color,
  eco      text,
  games    integer,
  wins     integer,
  draws    integer,
  losses   integer,
  analyzed integer,
  accuracy double precision
)
language sql
stable
security invoker
set search_path = ''
as $$
  with opening_rows as (
    select g.id, g.user_color, g.result, a.game_id is not null as has_analysis,
           case when g.user_color = 'white' then a.accuracy_white else a.accuracy_black end as acc,
           -- nullif: an empty string counts as missing, like the JavaScript truthiness checks it replaces
           coalesce(nullif(g.opening, ''), case when s.ok then nullif(a.summary -> 'opening' ->> 'name', '') end) as name,
           coalesce(nullif(g.eco, ''), case when s.ok then nullif(a.summary -> 'opening' ->> 'eco', '') end) as eco
      from public.games g
      left join public.game_analysis a on a.game_id = g.id and a.user_id = g.user_id
      cross join lateral (
        select coalesce(a.summary ->> 'v' = '1' and jsonb_typeof(a.summary -> 'opening') = 'object', false) as ok
      ) s
     where g.user_id = (select auth.uid())
  )
  select coalesce(name, case when eco is not null then 'ECO ' || eco end, 'Unknown opening') as label,
         user_color,
         (array_agg(eco order by id) filter (where eco is not null))[1],
         count(*)::integer,
         count(*) filter (where result = 'win')::integer,
         count(*) filter (where result = 'draw')::integer,
         count(*) filter (where result not in ('win', 'draw'))::integer,
         count(*) filter (where has_analysis)::integer,
         avg(acc) filter (where has_analysis)
    from opening_rows
   group by 1, 2;
$$;

-- ---------------------------------------------------------------------------
-- puzzle_queue: each puzzle with its review state and source game, for /puzzles
-- ---------------------------------------------------------------------------
create view public.puzzle_queue
with (security_invoker = true)
as
select p.id, p.user_id, p.game_id, p.ply, p.fen, p.setup_move, p.solution, p.motif, p.played_move,
       p.win_swing, p.created_at,
       r.puzzle_id is not null                                  as has_review,
       r.due_at, r.reps, r.last_outcome, r.last_review_at,
       (r.puzzle_id is null or r.due_at <= now())                as is_due,
       (r.puzzle_id is not null and (r.last_outcome in ('solved', 'hint') or r.reps > 0)) as is_solved,
       coalesce(r.last_review_at, r.due_at)                     as last_seen_at,
       -- Ordering helpers: new (never reviewed) puzzles sort newest first, reviewed ones by due date.
       case when r.puzzle_id is null then p.created_at end       as new_created_at,
       case when r.puzzle_id is null then p.ply end              as new_ply,
       case when g.user_color = 'white' then g.black_username else g.white_username end as opponent,
       g.played_at
  from public.puzzles p
  left join public.puzzle_reviews r on r.puzzle_id = p.id and r.user_id = p.user_id
  left join public.games g on g.id = p.game_id and g.user_id = p.user_id
 where p.user_id = (select auth.uid());

-- ---------------------------------------------------------------------------
-- puzzle_counts(): per-motif counts for the Due / Solved / All tabs (motif is null for plain blunders)
-- ---------------------------------------------------------------------------
create function public.puzzle_counts()
returns table (motif public.tactic_motif, due integer, solved integer, total integer)
language sql
stable
security invoker
set search_path = ''
as $$
  select q.motif,
         count(*) filter (where q.is_due)::integer,
         count(*) filter (where q.is_solved)::integer,
         count(*)::integer
    from public.puzzle_queue q
   where q.user_id = (select auth.uid())
   group by q.motif;
$$;

-- ---------------------------------------------------------------------------
-- grants: authenticated only
-- ---------------------------------------------------------------------------
revoke all on public.puzzle_queue from public, anon, authenticated;
grant select on public.puzzle_queue to authenticated;

revoke execute on function public.user_overview() from public, anon;
revoke execute on function public.insights_overall() from public, anon;
revoke execute on function public.insights_examples(integer) from public, anon;
revoke execute on function public.insights_openings() from public, anon;
revoke execute on function public.puzzle_counts() from public, anon;
grant execute on function public.user_overview() to authenticated;
grant execute on function public.insights_overall() to authenticated;
grant execute on function public.insights_examples(integer) to authenticated;
grant execute on function public.insights_openings() to authenticated;
grant execute on function public.puzzle_counts() to authenticated;

-- ---------------------------------------------------------------------------
-- SEC-06, revised: the functions above are the first ones in `public` that clients may call.
-- The invariant changes from "no client-callable functions" to "an explicit allowlist (kept in the
-- RLS suite) of SECURITY INVOKER functions with a pinned search_path, none of them callable by anon".
-- The diagnostic reports each of those properties so the suite can assert them exactly.
-- ---------------------------------------------------------------------------
create or replace function public.audit_public_grants()
returns jsonb
language sql
stable
set search_path = ''
as $$
  with client_fns as (
    select p.oid, p.oid::regprocedure::text as sig, p.prosecdef, p.proconfig,
           pg_catalog.has_function_privilege('anon', p.oid, 'execute') as anon_exec
      from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and (pg_catalog.has_function_privilege('anon', p.oid, 'execute')
            or pg_catalog.has_function_privilege('authenticated', p.oid, 'execute'))
  )
  select jsonb_build_object(
    'executable_functions',
    coalesce((select jsonb_agg(sig order by sig) from client_fns), '[]'::jsonb),
    'anon_executable',
    coalesce((select jsonb_agg(sig order by sig) from client_fns where anon_exec), '[]'::jsonb),
    'client_executable_definer',
    coalesce((select jsonb_agg(sig order by sig) from client_fns where prosecdef), '[]'::jsonb),
    'client_executable_unpinned_path',
    coalesce((
      select jsonb_agg(sig order by sig) from client_fns
       where proconfig is null or not ('search_path=""' = any (proconfig))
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
