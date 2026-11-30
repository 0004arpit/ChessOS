-- Day 6: atomic tactic-event replacement, detector v2 "found" counts, personal puzzles, SM-2 reviews.
--
-- * replace_game_tactic_events: delete + insert of one game's events in one transaction
--   (a function body runs in the caller's transaction, so a failed insert rolls back the delete).
--   Service role only, like the other server RPCs.
-- * weakness_scores.found: how often the user played the motif themselves (role = 'found').
--   misses / events / severity keep counting only 'missed' + 'allowed'.
-- * puzzles: the start position may be one ply before the user's move (setup_move = the opponent's
--   move the UI animates first); played_move / win_swing describe the original mistake.
-- * puzzle_reviews: the trainer schedules with SM-2 (ease factor + interval). The FSRS columns
--   from the initial schema stay (reps / lapses / due_at / last_review_at are reused; state is
--   kept in sync as New / Learning / Review / Relearning).

-- ---------------------------------------------------------------------------
-- tactic events RPC
-- ---------------------------------------------------------------------------
create function public.replace_game_tactic_events(p_user_id uuid, p_game_id uuid, p_events jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  inserted integer;
begin
  if p_events is null or jsonb_typeof(p_events) <> 'array' then
    raise exception 'p_events must be a JSON array' using errcode = '22023';
  end if;
  if jsonb_array_length(p_events) > 1000 then
    raise exception 'too many tactic events' using errcode = '22023';
  end if;

  delete from public.tactic_events where user_id = p_user_id and game_id = p_game_id;

  insert into public.tactic_events (user_id, game_id, ply, motif, role, eval_swing, detector_version)
  select p_user_id, p_game_id, e.ply, e.motif, e.role, e.eval_swing, e.detector_version
  from jsonb_to_recordset(p_events) as e(
    ply smallint,
    motif public.tactic_motif,
    role public.tactic_role,
    eval_swing real,
    detector_version smallint
  );
  get diagnostics inserted = row_count;
  return inserted;
end;
$$;

revoke execute on function public.replace_game_tactic_events(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.replace_game_tactic_events(uuid, uuid, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- weakness_scores: found count
-- ---------------------------------------------------------------------------
alter table public.weakness_scores
  add column found integer not null default 0 check (found >= 0);

-- ---------------------------------------------------------------------------
-- puzzles
-- ---------------------------------------------------------------------------
alter table public.puzzles
  add column setup_move  text check (setup_move is null or setup_move ~ '^[a-h][1-8][a-h][1-8][qrbn]?$'),
  add column played_move text check (played_move is null or played_move ~ '^[a-h][1-8][a-h][1-8][qrbn]?$'),
  add column win_swing   real check (win_swing between 0 and 100),
  add constraint puzzles_solution_uci check (
    array_to_string(solution, ' ') ~ '^[a-h][1-8][a-h][1-8][qrbn]?( [a-h][1-8][a-h][1-8][qrbn]?)*$'
  );

-- ---------------------------------------------------------------------------
-- puzzle_reviews: SM-2 state
-- ---------------------------------------------------------------------------
alter table public.puzzle_reviews
  add column ease_factor   real not null default 2.5 check (ease_factor between 1.3 and 5),
  add column interval_days real not null default 0 check (interval_days between 0 and 36500),
  add column last_outcome  text check (last_outcome in ('solved', 'hint', 'failed')),
  add column last_time_ms  integer check (last_time_ms between 0 and 3600000);
