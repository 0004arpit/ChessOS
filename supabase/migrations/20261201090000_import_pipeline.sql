-- Day 3: import pipeline.
-- * games: display columns parsed from the PGN headers (opponent filter, opening, time control)
--   and a per-user dedup key so Chess.com imports and PGN uploads are both idempotent.
-- * Quota trigger: games per user <= profiles.games_quota, enforced in the DB so an API bug
--   can't bypass it.
-- * At most 2 linked accounts per user.
-- * import_leases acquire/release and a fixed-window rate limiter. These are RPC functions
--   executable by service_role ONLY (route handlers); anon/authenticated cannot call them.

-- ---------------------------------------------------------------------------
-- games: header columns + dedup key
-- ---------------------------------------------------------------------------
alter table public.games
  add column white_username text check (white_username is null or char_length(white_username) <= 60),
  add column black_username text check (black_username is null or char_length(black_username) <= 60),
  add column time_control   text check (time_control is null or char_length(time_control) <= 30),
  add column opening        text check (opening is null or char_length(opening) <= 120);

-- platform_game_url is the dedup key: the Chess.com game URL for imports, or
-- 'pgn:<sha256>' of the normalized game for uploads (or the PGN's chess.com Link header,
-- so an uploaded copy of an imported game is recognised as the same game).
alter table public.games
  add constraint games_user_url_key unique (user_id, platform_game_url);

-- ---------------------------------------------------------------------------
-- Quota: statement-level so a 500-row upsert does one count, not 500.
-- The transition table only holds rows actually inserted (ON CONFLICT DO NOTHING rows are not).
-- A per-user advisory lock serialises concurrent imports so two requests can't both pass.
-- ---------------------------------------------------------------------------
create function private.enforce_games_quota()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  for r in select distinct n.user_id from new_rows n order by n.user_id loop
    perform pg_advisory_xact_lock(hashtextextended('games_quota:' || r.user_id::text, 0));
    if (select count(*) from public.games g where g.user_id = r.user_id)
       > coalesce((select p.games_quota from public.profiles p where p.id = r.user_id), 0) then
      raise exception 'games quota exceeded for user %', r.user_id
        using errcode = '53400', hint = 'quota_exceeded';
    end if;
  end loop;
  return null;
end;
$$;
revoke all on function private.enforce_games_quota() from public, anon, authenticated;

create trigger games_enforce_quota
  after insert on public.games
  referencing new table as new_rows
  for each statement execute function private.enforce_games_quota();

-- ---------------------------------------------------------------------------
-- At most 2 linked accounts per user.
-- ---------------------------------------------------------------------------
create function private.enforce_chess_account_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('chess_accounts:' || new.user_id::text, 0));
  if (select count(*) from public.chess_accounts a where a.user_id = new.user_id) >= 2 then
    raise exception 'at most 2 linked accounts per user'
      using errcode = '53400', hint = 'account_limit';
  end if;
  return new;
end;
$$;
revoke all on function private.enforce_chess_account_limit() from public, anon, authenticated;

create trigger chess_accounts_enforce_limit
  before insert on public.chess_accounts
  for each row execute function private.enforce_chess_account_limit();

-- ---------------------------------------------------------------------------
-- import_leases: global cap of 2 in-flight Chess.com syncs.
-- A slot is free when holder_user_id is null (also after the holder's account was deleted)
-- or its lease expired (crashed / timed-out function). Returns the slot, or null if both busy.
-- ---------------------------------------------------------------------------
create function public.acquire_import_lease(p_user_id uuid, p_ttl_seconds integer default 120)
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

-- Only releases a lease the caller still holds (a stale lease taken over by someone else stays).
create function public.release_import_lease(p_slot smallint, p_user_id uuid)
returns boolean
language sql
set search_path = ''
as $$
  with released as (
    update public.import_leases
       set holder_user_id = null, acquired_at = null, expires_at = null
     where slot = p_slot and holder_user_id = p_user_id
    returning 1
  )
  select exists (select 1 from released);
$$;

-- ---------------------------------------------------------------------------
-- Fixed-window rate limiter. Atomically counts one hit and returns whether it is allowed.
-- ---------------------------------------------------------------------------
create function public.hit_rate_limit(
  p_user_id uuid, p_bucket text, p_window_seconds integer, p_max integer
)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_window timestamptz;
  v_count integer;
begin
  if p_window_seconds not between 1 and 604800 or p_max < 1 then
    raise exception 'invalid rate limit' using errcode = '22023';
  end if;
  v_window := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  insert into public.rate_limits as rl (user_id, bucket, window_start, count)
  values (p_user_id, p_bucket, v_window, 1)
  on conflict (user_id, bucket, window_start) do update set count = rl.count + 1
  returning rl.count into v_count;
  -- Opportunistic cleanup of this user's old windows for the bucket.
  delete from public.rate_limits
   where user_id = p_user_id and bucket = p_bucket
     and window_start < v_window - make_interval(secs => p_window_seconds);
  return v_count <= p_max;
end;
$$;

-- Functions are executable by PUBLIC by default, and Supabase also grants anon/authenticated.
revoke all on function public.acquire_import_lease(uuid, integer) from public, anon, authenticated;
revoke all on function public.release_import_lease(smallint, uuid) from public, anon, authenticated;
revoke all on function public.hit_rate_limit(uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.acquire_import_lease(uuid, integer) to service_role;
grant execute on function public.release_import_lease(smallint, uuid) to service_role;
grant execute on function public.hit_rate_limit(uuid, text, integer, integer) to service_role;
