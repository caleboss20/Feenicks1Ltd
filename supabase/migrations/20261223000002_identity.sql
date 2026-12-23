-- ============================================================================
-- Migration 2: identity (build step 2)
--
-- In simple words: two small tables for each person who signs up.
--
--   profiles           how far they have got through registration (their "step")
--   security_settings  their PIN (as a slow hash, never the 4 digits), how many
--                      wrong PIN tries in a row, when the PIN was last entered,
--                      and which two-step method they chose
--
-- A row in each is made automatically the moment Supabase Auth creates a
-- user, by a trigger, so no code can forget it.
--
-- Security rules used here (docs/3-security-owasp.md):
--   - RLS ON. One policy per table: a logged-in user may READ only their own
--     row. There is no write policy, so users can never change these rows
--     themselves; only our server (secret key) can, after its checks.
--   - security_settings.pin_hash can't be read by users at all, not even their
--     own: with it, someone holding a stolen session could try all 10,000 PINs
--     on their own computer and skip the 5-try lock. Only the server reads it.
--   - Functions use "set search_path = ''" and full names (see migration 1).
--
-- Applied with: npx supabase db push --remote   (after the founder says yes)
-- ============================================================================


-- ----------------------------------------------------------------------------
-- The registration steps, in order (the same list as
-- src/features/auth/accountProgress.ts). Steps only move forward.
-- ----------------------------------------------------------------------------

create function public.account_step_position(p_step text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select array_position(
    array['verify-email', 'kyc-investment-goals', 'kyc-verify-identity', 'kyc-profile',
          'create-pin', 'two-factor', 'complete'],
    p_step
  );
$$;


-- ----------------------------------------------------------------------------
-- profiles
-- ----------------------------------------------------------------------------

create table public.profiles (
  user_id        uuid primary key references auth.users (id) on delete cascade,
  account_step   text not null default 'verify-email'
                 check (public.account_step_position(account_step) is not null),
  -- the friend's invite code, if they came from one (rewarded later, in step 6)
  referred_by_code text check (referred_by_code ~ '^[A-Z0-9-]{3,32}$'),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

comment on table public.profiles is
  'One row per user: registration step and other non-secret account facts. Users read their own row; only the server writes.';

alter table public.profiles enable row level security;
revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to authenticated;

create policy "users read their own profile" on public.profiles
  for select to authenticated
  using ((select auth.uid()) = user_id);


-- ----------------------------------------------------------------------------
-- security_settings
-- ----------------------------------------------------------------------------

create table public.security_settings (
  user_id              uuid primary key references auth.users (id) on delete cascade,
  -- Argon2id hash of the PIN, e.g. "$argon2id$v=19$m=19456,t=2,p=1$…". Never the PIN.
  pin_hash             text check (pin_hash like '$argon2id$%'),
  pin_set_at           timestamptz,
  -- wrong PINs in a row; at 5 the PIN is locked (pin_locked_at is set)
  pin_failed_attempts  integer not null default 0 check (pin_failed_attempts between 0 and 5),
  pin_locked_at        timestamptz,
  -- last correct PIN; money actions need this within the last 5 minutes
  pin_verified_at      timestamptz,
  two_factor_method    text check (two_factor_method in ('sms', 'authenticator-app', 'biometric')),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

comment on table public.security_settings is
  'One row per user: PIN hash, PIN tries and lock, last PIN time, two-step method. pin_hash is server-only.';

alter table public.security_settings enable row level security;
revoke all on table public.security_settings from anon, authenticated;
-- Every column EXCEPT pin_hash (see the note at the top).
grant select (user_id, pin_set_at, pin_failed_attempts, pin_locked_at, pin_verified_at,
              two_factor_method, created_at, updated_at)
  on table public.security_settings to authenticated;

create policy "users read their own security settings" on public.security_settings
  for select to authenticated
  using ((select auth.uid()) = user_id);


-- ----------------------------------------------------------------------------
-- updated_at, kept right by the database
-- ----------------------------------------------------------------------------

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger security_settings_updated_at before update on public.security_settings
  for each row execute function public.set_updated_at();


-- ----------------------------------------------------------------------------
-- A new Supabase Auth user gets both rows straight away
-- ----------------------------------------------------------------------------

create function public.create_identity_rows_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (user_id) values (new.id) on conflict do nothing;
  insert into public.security_settings (user_id) values (new.id) on conflict do nothing;
  return new;
end;
$$;

revoke all on function public.create_identity_rows_for_new_user() from public, anon, authenticated;

create trigger on_auth_user_created_make_identity_rows
  after insert on auth.users
  for each row execute function public.create_identity_rows_for_new_user();

-- Users made before this migration (normally none) get their rows too.
insert into public.profiles (user_id) select id from auth.users on conflict do nothing;
insert into public.security_settings (user_id) select id from auth.users on conflict do nothing;


-- ----------------------------------------------------------------------------
-- Moving a user's step forward (never back)
--
-- Example: Ama is at 'create-pin'.
--   advance to 'two-factor'  → moved, returns 'two-factor'
--   advance to 'kyc-profile' → earlier step, nothing changes, returns 'two-factor'
-- One UPDATE with the check inside it, so two requests at once can't move her back.
-- ----------------------------------------------------------------------------

create function public.advance_account_step(p_user_id uuid, p_to text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_step text;
begin
  if public.account_step_position(p_to) is null then
    raise exception 'advance_account_step: unknown step';
  end if;

  update public.profiles
     set account_step = p_to
   where user_id = p_user_id
     and public.account_step_position(account_step) < public.account_step_position(p_to);

  select account_step into v_step from public.profiles where user_id = p_user_id;
  if v_step is null then
    raise exception 'advance_account_step: no profile for this user';
  end if;
  return v_step;
end;
$$;

revoke all on function public.advance_account_step(uuid, text) from public, anon, authenticated;
grant execute on function public.advance_account_step(uuid, text) to service_role;


-- ----------------------------------------------------------------------------
-- Counting a wrong PIN, in one step
--
-- Example (limit 5): wrong tries 1 to 4 → attempts 1..4, not locked.
-- Wrong try 5 → attempts 5, locked now. After that, every try is refused until
-- the PIN is reset. Done in one UPDATE so two quick tries can't both be
-- counted as the 4th.
-- ----------------------------------------------------------------------------

create function public.record_wrong_pin(p_user_id uuid, p_max_attempts integer)
returns table (failed_attempts integer, is_locked boolean)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_max_attempts is null or p_max_attempts < 1 or p_max_attempts > 5 then
    raise exception 'record_wrong_pin: invalid limit';
  end if;

  return query
  update public.security_settings s
     set pin_failed_attempts = least(s.pin_failed_attempts + 1, p_max_attempts),
         pin_locked_at = case
           when s.pin_failed_attempts + 1 >= p_max_attempts then coalesce(s.pin_locked_at, now())
           else s.pin_locked_at
         end
   where s.user_id = p_user_id
  returning s.pin_failed_attempts, s.pin_locked_at is not null;
end;
$$;

revoke all on function public.record_wrong_pin(uuid, integer) from public, anon, authenticated;
grant execute on function public.record_wrong_pin(uuid, integer) to service_role;
