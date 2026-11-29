-- Grants + Row Level Security for every public table.
--
-- Model
-- * Explicit grants: we first revoke Supabase's default ALL grants from anon/authenticated,
--   then grant only what each role needs. RLS policies then restrict rows.
-- * authenticated: READ its own rows (user_id = auth.uid()) on every user table.
--   Server-managed tables (chess_accounts, archive_months, games, game_analysis, tactic_events,
--   weakness_scores, puzzles) are read-only to clients: all writes go through Zod/chess.js-validated
--   route handlers using the service role. Only puzzle_reviews and own position_cache rows are
--   client-writable (FSRS state and per-user engine cache: low-trust data that only affects the user).
-- * anon: SELECT only, and only rows owned by a profile with role = 'demo'.
--   Demo rows are NOT visible to signed-in users; demo pages use a session-less client.
-- * profiles: users read their own row and may update display_name only.
--   role / games_quota / id are not client-writable (column grants + guard trigger).
-- * position_cache: read own + shared (owner_id is null); write own only.
-- * rate_limits: read own only. import_leases: no client access. Writes are service role.
-- * service_role bypasses RLS and keeps its default grants.
--
-- auth.uid() is wrapped in (select ...) so Postgres evaluates it once per statement.

-- ---------------------------------------------------------------------------
-- 1. Enable RLS everywhere
-- ---------------------------------------------------------------------------
alter table public.profiles        enable row level security;
alter table public.chess_accounts  enable row level security;
alter table public.archive_months  enable row level security;
alter table public.games           enable row level security;
alter table public.game_analysis   enable row level security;
alter table public.position_cache  enable row level security;
alter table public.tactic_events   enable row level security;
alter table public.weakness_scores enable row level security;
alter table public.puzzles         enable row level security;
alter table public.puzzle_reviews  enable row level security;
alter table public.rate_limits     enable row level security;
alter table public.import_leases   enable row level security;

-- ---------------------------------------------------------------------------
-- 2. Grants
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

-- helper used inside policies
grant usage on schema private to anon, authenticated;
revoke all on function private.is_demo_user(uuid) from public;
grant execute on function private.is_demo_user(uuid) to anon, authenticated;

-- authenticated
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;

-- server-managed: read-only for clients (writes = service role via validated server routes)
grant select on
  public.chess_accounts,
  public.archive_months,
  public.games,
  public.game_analysis,
  public.tactic_events,
  public.weakness_scores,
  public.puzzles,
  public.rate_limits
to authenticated;

-- client-writable (own rows only, enforced by policies below)
grant select, insert, update, delete on
  public.position_cache,
  public.puzzle_reviews
to authenticated;

grant usage on sequence public.position_cache_id_seq to authenticated;

-- anon (demo mode): read-only on the tables a demo report needs
grant select on
  public.profiles,
  public.chess_accounts,
  public.games,
  public.game_analysis,
  public.tactic_events,
  public.weakness_scores,
  public.puzzles
to anon;

-- ---------------------------------------------------------------------------
-- 3. Policies
-- ---------------------------------------------------------------------------

-- profiles ------------------------------------------------------------------
create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = (select auth.uid()));

create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy profiles_select_demo on public.profiles
  for select to anon
  using (role = 'demo');

-- server-managed user tables: read own rows only (no write policies, no write grants) ---
create policy chess_accounts_select_own on public.chess_accounts
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy archive_months_select_own on public.archive_months
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy games_select_own on public.games
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy game_analysis_select_own on public.game_analysis
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy tactic_events_select_own on public.tactic_events
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy weakness_scores_select_own on public.weakness_scores
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy puzzles_select_own on public.puzzles
  for select to authenticated
  using (user_id = (select auth.uid()));

-- puzzle_reviews: client-writable FSRS state, own rows only --------------------
create policy puzzle_reviews_own on public.puzzle_reviews
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- anon demo reads -------------------------------------------------------------
create policy chess_accounts_demo_read on public.chess_accounts
  for select to anon using ((select private.is_demo_user(user_id)));

create policy games_demo_read on public.games
  for select to anon using ((select private.is_demo_user(user_id)));

create policy game_analysis_demo_read on public.game_analysis
  for select to anon using ((select private.is_demo_user(user_id)));

create policy tactic_events_demo_read on public.tactic_events
  for select to anon using ((select private.is_demo_user(user_id)));

create policy weakness_scores_demo_read on public.weakness_scores
  for select to anon using ((select private.is_demo_user(user_id)));

create policy puzzles_demo_read on public.puzzles
  for select to anon using ((select private.is_demo_user(user_id)));

-- position_cache --------------------------------------------------------------
create policy position_cache_select_own_or_shared on public.position_cache
  for select to authenticated
  using (owner_id = (select auth.uid()) or owner_id is null);

create policy position_cache_insert_own on public.position_cache
  for insert to authenticated
  with check (owner_id = (select auth.uid()));

create policy position_cache_update_own on public.position_cache
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy position_cache_delete_own on public.position_cache
  for delete to authenticated
  using (owner_id = (select auth.uid()));

-- rate_limits: read own counters; writes are service role only ----------------
create policy rate_limits_select_own on public.rate_limits
  for select to authenticated
  using (user_id = (select auth.uid()));

-- import_leases: RLS on, no policies, no grants => service role only.
