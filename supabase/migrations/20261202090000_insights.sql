-- Day 5: opening book, tactic motifs, weakness profile.
--
-- * tactic_motif gets the motifs the v1 detector emits. 'fork' / 'pin' are renamed to the
--   broader labels the detector actually checks (no rows exist yet that depend on the old names).
-- * weakness_scores keeps the plan's columns (opportunities = analyzed games, misses = games with
--   >= 1 event of the motif) and adds the raw event count plus the mean win% swing (severity).
-- * game_analysis.summary holds per-side ACPL / class counts, the book length and the detected
--   opening, so the insights page doesn't need to replay PGNs. Null for rows saved before Day 5.
--
-- Note: enum values added here cannot be used in this same migration (Postgres rule).

alter type public.tactic_motif rename value 'fork' to 'fork_or_double_attack';
alter type public.tactic_motif rename value 'pin' to 'pin_or_skewer';
alter type public.tactic_motif add value if not exists 'missed_mate';
alter type public.tactic_motif add value if not exists 'allowed_mate';
alter type public.tactic_motif add value if not exists 'missed_win';
alter type public.tactic_motif add value if not exists 'opening_blunder';
alter type public.tactic_motif add value if not exists 'endgame_blunder';

alter table public.weakness_scores
  add column events   integer not null default 0 check (events >= 0),
  add column severity real check (severity between 0 and 100);

alter table public.game_analysis
  add column summary jsonb
    check (summary is null or (jsonb_typeof(summary) = 'object' and pg_column_size(summary) <= 4096));

create index tactic_events_game_idx on public.tactic_events (game_id);
