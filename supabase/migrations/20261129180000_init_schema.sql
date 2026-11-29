-- ChessOS initial schema (Day 2).
-- Eleven tables from the build plan, plus import_leases (Day 3 Chess.com concurrency cap).
-- RLS, grants and policies live in 20261129180200_rls_policies.sql.
--
-- Conventions
-- * Every user-owned row carries user_id -> profiles(id) ON DELETE CASCADE, so deleting the
--   auth user (auth.users -> profiles) wipes all of that user's data.
-- * Child tables reference their parent with a composite FK (parent_id, user_id) so a row can
--   never point at another user's parent row, even if a policy were wrong.
-- * Evals are smallint centipawns from White's point of view, clamped to +-10000.
--   Mate is encoded as sign * (32000 - plies_to_mate), so |eval| > 30000 means mate.

-- ---------------------------------------------------------------------------
-- Private schema: helper functions that must NOT be reachable through PostgREST.
-- (Only `public` and `graphql_public` are exposed by the Data API.)
-- ---------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.user_role as enum ('user', 'admin', 'demo');
create type public.chess_platform as enum ('chesscom', 'lichess');
create type public.archive_status as enum ('pending', 'partial', 'complete', 'error');
create type public.time_class as enum ('bullet', 'blitz', 'rapid', 'daily', 'classical');
create type public.piece_color as enum ('white', 'black');
create type public.game_result as enum ('win', 'loss', 'draw');
create type public.analysis_status as enum ('pending', 'queued', 'running', 'done', 'failed');
create type public.tactic_motif as enum ('hanging_piece', 'fork', 'pin', 'back_rank');
create type public.tactic_role as enum ('found', 'missed', 'allowed');
create type public.confidence_level as enum ('low', 'medium', 'high');

-- ---------------------------------------------------------------------------
-- Shared trigger: updated_at
-- ---------------------------------------------------------------------------
create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- profiles: one row per auth user (created by the signup trigger)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  role         public.user_role not null default 'user',
  games_quota  integer not null default 1500 check (games_quota between 0 and 100000),
  display_name text check (display_name is null or char_length(display_name) between 1 and 50),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
comment on table public.profiles is 'One row per account. role and games_quota are server-managed (not client-writable).';

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

-- Defense in depth: even if a column grant were widened by mistake, API roles can never
-- change their own role or quota. Service role / migrations (other DB roles) can.
create function private.guard_profile_privileged_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated')
     and (new.role is distinct from old.role
          or new.games_quota is distinct from old.games_quota
          or new.id is distinct from old.id) then
    raise exception 'profiles.role, games_quota and id are not client-writable'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger profiles_guard_privileged_columns
  before update on public.profiles
  for each row execute function private.guard_profile_privileged_columns();

-- Used by anon "demo" read policies. SECURITY DEFINER so it can look up the owner's role
-- without depending on the caller's RLS view of profiles.
create function private.is_demo_user(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p where p.id = uid and p.role = 'demo'
  );
$$;

-- ---------------------------------------------------------------------------
-- chess_accounts: linked Chess.com usernames (at most 2 per user, enforced Day 3)
-- ---------------------------------------------------------------------------
create table public.chess_accounts (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references public.profiles (id) on delete cascade,
  platform       public.chess_platform not null default 'chesscom',
  username       text not null check (username ~ '^[a-z0-9_-]{3,25}$'),
  last_synced_at timestamptz,
  created_at     timestamptz not null default now(),
  unique (user_id, platform, username),
  unique (id, user_id) -- target for composite FKs
);
comment on column public.chess_accounts.username is 'Lower-cased platform username.';

-- ---------------------------------------------------------------------------
-- archive_months: import bookkeeping per account per month
-- ---------------------------------------------------------------------------
create table public.archive_months (
  account_id      uuid not null,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  year_month      text not null check (year_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  etag            text check (etag is null or char_length(etag) <= 200),
  status          public.archive_status not null default 'pending',
  game_count      integer not null default 0 check (game_count >= 0),
  last_fetched_at timestamptz,
  primary key (account_id, year_month),
  foreign key (account_id, user_id) references public.chess_accounts (id, user_id) on delete cascade
);
create index archive_months_user_idx on public.archive_months (user_id);

-- ---------------------------------------------------------------------------
-- games
-- ---------------------------------------------------------------------------
create table public.games (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references public.profiles (id) on delete cascade,
  account_id        uuid, -- null for PGN uploads
  platform_game_url text check (platform_game_url is null or char_length(platform_game_url) <= 300),
  pgn               text not null check (char_length(pgn) between 1 and 100000),
  played_at         timestamptz not null,
  time_class        public.time_class not null,
  user_color        public.piece_color not null,
  result            public.game_result not null, -- from the user's point of view
  white_rating      smallint check (white_rating between 0 and 4000),
  black_rating      smallint check (black_rating between 0 and 4000),
  eco               text check (eco is null or eco ~ '^[A-E][0-9]{2}$'),
  ply_count         smallint not null check (ply_count between 0 and 2000),
  analysis_status   public.analysis_status not null default 'pending',
  created_at        timestamptz not null default now(),
  unique (account_id, platform_game_url), -- idempotent upsert on import
  unique (id, user_id),
  foreign key (account_id, user_id) references public.chess_accounts (id, user_id) on delete cascade
);
create index games_user_played_idx on public.games (user_id, played_at desc);
create index games_user_status_idx on public.games (user_id, analysis_status);

-- ---------------------------------------------------------------------------
-- game_analysis: one compact row per game
-- evals/best_moves: one entry per position (ply_count + 1); classes: one per ply.
-- ---------------------------------------------------------------------------
create table public.game_analysis (
  game_id        uuid primary key,
  user_id        uuid not null references public.profiles (id) on delete cascade,
  engine_id      text not null check (char_length(engine_id) <= 40),
  depth          smallint not null check (depth between 1 and 40),
  evals          smallint[] not null,
  best_moves     text[] not null,
  classes        smallint[] not null,
  accuracy_white real check (accuracy_white between 0 and 100),
  accuracy_black real check (accuracy_black between 0 and 100),
  critical       jsonb not null default '[]'::jsonb
                   check (jsonb_typeof(critical) = 'array' and pg_column_size(critical) <= 16384),
  created_at     timestamptz not null default now(),
  check (cardinality(evals) between 1 and 2001),
  check (cardinality(best_moves) = cardinality(evals)),
  check (cardinality(classes) = cardinality(evals) - 1),
  foreign key (game_id, user_id) references public.games (id, user_id) on delete cascade
);
create index game_analysis_user_idx on public.game_analysis (user_id);

-- ---------------------------------------------------------------------------
-- position_cache: per-user cache; owner_id null = trusted shared row (service role only)
-- fen_key: 64-bit hash of the first four FEN fields.
-- ---------------------------------------------------------------------------
create table public.position_cache (
  id         bigint generated always as identity primary key,
  owner_id   uuid references public.profiles (id) on delete cascade,
  fen_key    bigint not null,
  engine_id  text not null check (char_length(engine_id) <= 40),
  depth      smallint not null check (depth between 1 and 40),
  eval       smallint not null check (eval between -32000 and 32000),
  best_move  text check (best_move is null or best_move ~ '^[a-h][1-8][a-h][1-8][qrbn]?$'),
  created_at timestamptz not null default now()
);
create unique index position_cache_key_uidx
  on public.position_cache (owner_id, fen_key, engine_id, depth) nulls not distinct;

-- ---------------------------------------------------------------------------
-- tactic_events
-- ---------------------------------------------------------------------------
create table public.tactic_events (
  id               bigint generated always as identity primary key,
  user_id          uuid not null references public.profiles (id) on delete cascade,
  game_id          uuid not null,
  ply              smallint not null check (ply between 0 and 2000),
  motif            public.tactic_motif not null,
  role             public.tactic_role not null,
  eval_swing       real not null check (eval_swing between 0 and 100), -- win% points
  detector_version smallint not null check (detector_version >= 1),
  created_at       timestamptz not null default now(),
  unique (game_id, ply, motif, role, detector_version),
  foreign key (game_id, user_id) references public.games (id, user_id) on delete cascade
);
create index tactic_events_user_motif_idx on public.tactic_events (user_id, motif);

-- ---------------------------------------------------------------------------
-- weakness_scores: recomputed per user after each analysis batch
-- ---------------------------------------------------------------------------
create table public.weakness_scores (
  user_id       uuid not null references public.profiles (id) on delete cascade,
  motif         public.tactic_motif not null,
  opportunities integer not null default 0 check (opportunities >= 0),
  misses        integer not null default 0 check (misses between 0 and opportunities),
  decayed_rate  real check (decayed_rate between 0 and 1),
  shrunk_score  real check (shrunk_score between 0 and 1),
  confidence    public.confidence_level not null default 'low',
  updated_at    timestamptz not null default now(),
  primary key (user_id, motif)
);

create trigger weakness_scores_set_updated_at
  before update on public.weakness_scores
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- puzzles: generated from the user's own blunders and missed tactics
-- ---------------------------------------------------------------------------
create table public.puzzles (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  game_id    uuid not null,
  ply        smallint not null check (ply between 0 and 2000),
  fen        text not null check (char_length(fen) between 20 and 100),
  solution   text[] not null check (cardinality(solution) between 1 and 20),
  motif      public.tactic_motif, -- null for plain blunder puzzles
  created_at timestamptz not null default now(),
  unique (game_id, ply),
  unique (id, user_id),
  foreign key (game_id, user_id) references public.games (id, user_id) on delete cascade
);
create index puzzles_user_idx on public.puzzles (user_id);

-- ---------------------------------------------------------------------------
-- puzzle_reviews: FSRS state (ts-fsrs)
-- ---------------------------------------------------------------------------
create table public.puzzle_reviews (
  puzzle_id      uuid primary key,
  user_id        uuid not null references public.profiles (id) on delete cascade,
  due_at         timestamptz not null default now(),
  stability      real not null default 0 check (stability >= 0),
  difficulty     real not null default 0 check (difficulty >= 0),
  reps           integer not null default 0 check (reps >= 0),
  lapses         integer not null default 0 check (lapses >= 0),
  state          smallint not null default 0 check (state between 0 and 3), -- FSRS: New/Learning/Review/Relearning
  last_review_at timestamptz,
  foreign key (puzzle_id, user_id) references public.puzzles (id, user_id) on delete cascade
);
create index puzzle_reviews_user_due_idx on public.puzzle_reviews (user_id, due_at);

-- ---------------------------------------------------------------------------
-- rate_limits: fixed-window counters, written only by the server (service role)
-- ---------------------------------------------------------------------------
create table public.rate_limits (
  user_id      uuid not null references public.profiles (id) on delete cascade,
  bucket       text not null check (bucket ~ '^[a-z_]{1,40}$'),
  window_start timestamptz not null,
  count        integer not null default 0 check (count >= 0),
  primary key (user_id, bucket, window_start)
);

-- ---------------------------------------------------------------------------
-- import_leases: global 2-slot cap on in-flight Chess.com requests (Day 3)
-- Not user-owned; service role only.
-- ---------------------------------------------------------------------------
create table public.import_leases (
  slot           smallint primary key check (slot between 1 and 2),
  holder_user_id uuid references public.profiles (id) on delete set null,
  acquired_at    timestamptz,
  expires_at     timestamptz,
  -- One-way implication, not equality: ON DELETE SET NULL on holder_user_id must be able to
  -- clear the holder while expires_at is still set (a stale expiry on a free slot is harmless).
  check (holder_user_id is null or expires_at is not null)
);
insert into public.import_leases (slot) values (1), (2);
