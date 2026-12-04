#!/usr/bin/env node
/**
 * LOCAL-ONLY performance fixture: creates (or recreates) one heavy account so page timings are
 * measured on realistic volumes, not the handful of games a dev account has.
 *
 *   pnpm --filter @chessos/web perf:seed      (needs `pnpm db:start` and apps/web/.env.local)
 *
 * The account gets 1,500 games (600 analyzed), their analyses and tactic events, the puzzles of
 * those games (half with review history) and a weakness profile. Rows are cloned from the games
 * already in the local database, so every PGN/analysis pair is a real one.
 *
 * Safety: refuses to run unless NEXT_PUBLIC_SUPABASE_URL points at 127.0.0.1 / localhost, and the
 * SQL step runs inside the local Supabase Postgres container. The fixture password
 * (perf-seed-account.mjs) is a local throwaway, not a secret.
 */
import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { PERF_EMAIL, PERF_PASSWORD } from "./perf-seed-account.mjs";

const GAMES = 1500;
const ANALYZED = 600;

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) fail("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set (apps/web/.env.local).");
const host = new URL(url).hostname;
if (host !== "127.0.0.1" && host !== "localhost") fail(`Refusing to seed a non-local Supabase (${host}).`);

const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

// Recreate the fixture user (deleting it cascades to every row it owns).
const { data: list, error: listErr } = await admin.auth.admin.listUsers({ perPage: 1000 });
if (listErr) fail(`listUsers: ${listErr.message}`);
const existing = list.users.find((u) => u.email === PERF_EMAIL);
if (existing) {
  const { error } = await admin.auth.admin.deleteUser(existing.id);
  if (error) fail(`deleteUser: ${error.message}`);
}
const { data: created, error: createErr } = await admin.auth.admin.createUser({
  email: PERF_EMAIL,
  password: PERF_PASSWORD,
  email_confirm: true,
});
if (createErr) fail(`createUser: ${createErr.message}`);
const uid = created.user.id;

const container =
  process.env.PERF_DB_CONTAINER ??
  (() => {
    const names = execFileSync("docker", ["ps", "--filter", "name=^supabase_db_", "--format", "{{.Names}}"], { encoding: "utf8" })
      .split("\n")
      .filter(Boolean);
    if (names.length !== 1) fail(`Expected one local supabase_db_* container, found ${names.length}. Set PERF_DB_CONTAINER.`);
    return names[0];
  })();

const sql = String.raw`
begin;
update public.profiles set games_quota = 2000 where id = :'uid';

create temp table tpl_done as
  select g.id as gid, row_number() over (order by g.id) as rn
  from public.games g join public.game_analysis a on a.game_id = g.id
  where g.user_id <> :'uid';
create temp table tpl_any as
  select id as gid, row_number() over (order by id) as rn from public.games where user_id <> :'uid';
create temp table m as
  select i, gen_random_uuid() as new_id,
         case when i <= ${ANALYZED}
              then (select gid from tpl_done where rn = 1 + (i - 1) % (select count(*) from tpl_done))
              else (select gid from tpl_any  where rn = 1 + (i - 1) % (select count(*) from tpl_any)) end as tpl
  from generate_series(1, ${GAMES}) as i;

insert into public.games (id, user_id, account_id, platform_game_url, pgn, played_at, time_class, user_color, result,
  white_rating, black_rating, eco, ply_count, analysis_status, white_username, black_username, time_control, opening)
select m.new_id, :'uid', null, 'https://perf.invalid/game/' || m.i, g.pgn, now() - make_interval(hours => m.i * 3),
  g.time_class, g.user_color, g.result, g.white_rating, g.black_rating, g.eco, g.ply_count,
  (case when m.i <= ${ANALYZED} then 'done' else 'pending' end)::public.analysis_status,
  g.white_username, g.black_username, g.time_control, g.opening
from m join public.games g on g.id = m.tpl;

insert into public.game_analysis (game_id, user_id, engine_id, depth, evals, best_moves, classes,
  accuracy_white, accuracy_black, critical, summary)
select m.new_id, :'uid', a.engine_id, a.depth, a.evals, a.best_moves, a.classes,
  a.accuracy_white, a.accuracy_black, a.critical, a.summary
from m join public.game_analysis a on a.game_id = m.tpl where m.i <= ${ANALYZED};

insert into public.tactic_events (user_id, game_id, ply, motif, role, eval_swing, detector_version, created_at)
select :'uid', m.new_id, e.ply, e.motif, e.role, e.eval_swing, e.detector_version, now() - make_interval(hours => m.i * 3)
from m join public.tactic_events e on e.game_id = m.tpl where m.i <= ${ANALYZED};

create temp table pm as
  select gen_random_uuid() as new_pid, p.id as old_pid, m.new_id as gid, m.i,
         row_number() over (order by m.i, p.ply) as n
  from m join public.puzzles p on p.game_id = m.tpl where m.i <= ${ANALYZED};
insert into public.puzzles (id, user_id, game_id, ply, fen, solution, motif, setup_move, played_move, win_swing, created_at)
select pm.new_pid, :'uid', pm.gid, p.ply, p.fen, p.solution, p.motif, p.setup_move, p.played_move, p.win_swing,
  now() - make_interval(hours => pm.i * 3)
from pm join public.puzzles p on p.id = pm.old_pid;
insert into public.puzzle_reviews (puzzle_id, user_id, due_at, reps, last_outcome, last_review_at, ease_factor, interval_days)
select new_pid, :'uid', now() + make_interval(days => (n % 7)::int - 3), 1 + n % 3,
  (array['solved', 'hint', 'failed'])[1 + n % 3], now() - make_interval(days => (n % 10)::int), 2.5, n % 7
from pm where n % 2 = 0;

insert into public.weakness_scores (user_id, motif, opportunities, misses, decayed_rate, shrunk_score, confidence,
  events, severity, found)
select :'uid', motif, opportunities * 20, misses * 20, decayed_rate, shrunk_score, confidence, events * 20, severity, found * 20
from public.weakness_scores
where user_id = (select user_id from public.weakness_scores where user_id <> :'uid'
                 group by user_id order by count(*) desc, user_id limit 1);
commit;

select 'games', count(*) from public.games where user_id = :'uid'
union all select 'analyses', count(*) from public.game_analysis where user_id = :'uid'
union all select 'tactic_events', count(*) from public.tactic_events where user_id = :'uid'
union all select 'puzzles', count(*) from public.puzzles where user_id = :'uid'
union all select 'puzzle_reviews', count(*) from public.puzzle_reviews where user_id = :'uid'
union all select 'weakness_scores', count(*) from public.weakness_scores where user_id = :'uid';
`;

const out = execFileSync(
  "docker",
  ["exec", "-i", container, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-v", `uid=${uid}`, "-At", "-F", " ", "-f", "-"],
  { input: sql, encoding: "utf8" },
);
console.log(`Seeded ${PERF_EMAIL} in ${container}:`);
for (const line of out.split("\n").filter((l) => /^[a-z_]+ \d+$/.test(l))) console.log(`  ${line}`);

function fail(msg) {
  console.error(`perf-seed: ${msg}`);
  process.exit(1);
}
