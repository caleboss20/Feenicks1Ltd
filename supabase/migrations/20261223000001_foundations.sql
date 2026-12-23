-- ============================================================================
-- Migration 1: foundations (build step 1)
--
-- In simple words: the first two tables every later feature stands on.
--
--   audit_log            a permanent diary of every security and money action.
--                        Lines can be ADDED, never changed or deleted.
--   rate_limit_counters  counts tries ("5 PIN tries in 15 minutes") so that
--                        guessing passwords or PINs is useless.
--
-- Security rules used here (docs/3-security-owasp.md):
--   - Row-level security (RLS) ON for every table, with NO policies for app
--     users: the app's users can't read or write these tables at all. Only our
--     server, with the secret key, can (it skips RLS on purpose).
--   - Rights taken away from the "anon" (not logged in) and "authenticated"
--     (logged in) roles too, as a second wall.
--   - Database functions use "set search_path = ''" and full table names, so
--     nobody can trick them into using a fake table of the same name.
--
-- Applied with: npx supabase db push   (after reading this file)
-- ============================================================================


-- ----------------------------------------------------------------------------
-- audit_log
-- ----------------------------------------------------------------------------

create table public.audit_log (
  id           bigint generated always as identity primary key,
  occurred_at  timestamptz not null default now(),
  -- what happened, as "area.action", e.g. 'auth.log-in', 'withdrawal.requested'
  action       text not null check (action ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$' and length(action) <= 100),
  -- who did it: a customer, a staff member, or the system itself (a scheduled job)
  actor_type   text not null check (actor_type in ('user', 'staff', 'system')),
  actor_id     uuid,
  -- what it was done to, e.g. ('withdrawal', 'WD48291736')
  target_type  text check (length(target_type) <= 50),
  target_id    text check (length(target_id) <= 100),
  -- links this line to the request's reference shown to the user ("ref K7Q2M9XD")
  request_id   text check (length(request_id) <= 32),
  -- extra facts; secrets are removed before saving (src/server/platform/audit/auditLog.ts)
  details      jsonb not null default '{}'::jsonb,

  -- a user or staff line must say who; a system line must not pretend to be someone
  constraint audit_log_actor_matches_type check (
    (actor_type = 'system' and actor_id is null) or (actor_type <> 'system' and actor_id is not null)
  )
);

comment on table public.audit_log is
  'Permanent record of security and money actions. Insert only: updates and deletes are refused by a trigger.';

-- Fast lookups for the Security centre ("your recent activity") and investigations.
create index audit_log_actor_idx on public.audit_log (actor_id, occurred_at desc);
create index audit_log_target_idx on public.audit_log (target_type, target_id);

alter table public.audit_log enable row level security;
revoke all on table public.audit_log from anon, authenticated;

-- The guard that makes the diary permanent: any UPDATE or DELETE is refused,
-- whoever asks (OWASP A08, A09).
create function public.refuse_audit_log_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_log lines are permanent: % is not allowed', tg_op;
end;
$$;

create trigger audit_log_is_permanent
  before update or delete on public.audit_log
  for each row execute function public.refuse_audit_log_change();

-- TRUNCATE (empty the whole table) skips row triggers, so it gets its own guard.
create trigger audit_log_cannot_be_emptied
  before truncate on public.audit_log
  for each statement execute function public.refuse_audit_log_change();


-- ----------------------------------------------------------------------------
-- rate_limit_counters
-- ----------------------------------------------------------------------------

create table public.rate_limit_counters (
  -- e.g. 'auth.login:ip:41.66.1.20' or 'security.pin-verify:user:<uuid>'
  key           text not null check (length(key) <= 200),
  -- the start of the current time window
  window_start  timestamptz not null,
  hits          integer not null default 0 check (hits >= 0),
  primary key (key, window_start)
);

comment on table public.rate_limit_counters is
  'Try counters for rate limits. Written only through rate_limit_hit().';

alter table public.rate_limit_counters enable row level security;
revoke all on table public.rate_limit_counters from anon, authenticated;

-- Counts one try and says whether it is allowed.
--
-- Worked example: the PIN allows 5 tries per 900 seconds (15 minutes).
--   10:00:10 try 1 → window starts 10:00:00, hits = 1 → allowed
--   ...      try 5 → hits = 5 → allowed
--   10:03:00 try 6 → hits = 6 → REFUSED (more than 5)
--   10:15:00 a new window starts → hits = 1 → allowed again
--
-- It is one INSERT ... ON CONFLICT statement, so two tries at the same moment
-- are counted one after the other: neither can slip through.
create function public.rate_limit_hit(p_key text, p_max integer, p_window_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_window_start timestamptz;
  v_hits integer;
begin
  if p_key is null or length(p_key) = 0 or length(p_key) > 200 then
    raise exception 'rate_limit_hit: invalid key';
  end if;
  if p_max is null or p_max < 1 or p_window_seconds is null or p_window_seconds < 1 then
    raise exception 'rate_limit_hit: invalid limit';
  end if;

  -- Windows line up on fixed boundaries: e.g. every 900 seconds since 1970.
  v_window_start := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);

  insert into public.rate_limit_counters as c (key, window_start, hits)
  values (p_key, v_window_start, 1)
  on conflict (key, window_start) do update set hits = c.hits + 1
  returning c.hits into v_hits;

  return v_hits <= p_max;
end;
$$;

-- Only our server (the service role, used with the secret key) may call it.
revoke all on function public.rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, integer, integer) to service_role;

-- Old windows are no longer needed. Removes counters older than a day; a
-- scheduled job will call this (pg_cron, set up in a later step).
create function public.rate_limit_clean_up()
returns integer
language sql
security definer
set search_path = ''
as $$
  with removed as (
    delete from public.rate_limit_counters where window_start < now() - interval '1 day' returning 1
  )
  select count(*)::integer from removed;
$$;

revoke all on function public.rate_limit_clean_up() from public, anon, authenticated;
grant execute on function public.rate_limit_clean_up() to service_role;
