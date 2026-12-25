-- ============================================================================
-- Migration 8: staff accounts, apart from customer accounts
--
-- In simple words:
--   1. Every account is either a CUSTOMER or STAFF (profiles.account_kind).
--      Everyone starts as a customer (sign-up). Only an admin can turn a
--      brand-new, unused account into a staff account, and never back.
--   2. Only staff accounts may hold staff roles (a check on staff_roles).
--   3. A staff session ends after 15 minutes without activity, checked by the
--      server (staff_activity), not only by the browser.
--   4. Our server may now add and remove staff roles (it could only read them).
--
-- Nobody using the app can read or change any of this except their own
-- account_kind (read only).
-- ============================================================================


-- ----------------------------------------------------------------------------
-- 1. Customer or staff
-- ----------------------------------------------------------------------------

alter table public.profiles
  add column account_kind text not null default 'customer'
  check (account_kind in ('customer', 'staff'));

comment on column public.profiles.account_kind is
  'customer (signs up in the app) or staff (made by an admin with make_staff_account). Staff accounts never use customer features.';

-- Users can already read their own profile row; they still can't write any of it.


-- ----------------------------------------------------------------------------
-- Turning a new, unused account into a staff account
--
-- Refused if the account has done anything as a customer (details, an ID
-- check, a risk profile, a PIN), so a customer can never be quietly turned
-- into staff, and nothing a customer did is mixed with staff work.
-- ----------------------------------------------------------------------------

create function public.make_staff_account(p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text;
begin
  select account_kind into v_kind from public.profiles where user_id = p_user_id for update;
  if v_kind is null then
    raise exception 'make_staff_account: no account';
  end if;
  if v_kind = 'staff' then
    return 'already-staff';
  end if;
  if exists (select 1 from public.customer_details where user_id = p_user_id)
     or exists (select 1 from public.kyc_submissions where user_id = p_user_id)
     or exists (select 1 from public.risk_profiles where user_id = p_user_id)
     or exists (select 1 from public.security_settings where user_id = p_user_id and pin_hash is not null) then
    return 'used-as-customer';
  end if;

  update public.profiles set account_kind = 'staff', updated_at = now() where user_id = p_user_id;
  return 'made-staff';
end;
$$;

revoke all on function public.make_staff_account(uuid) from public, anon, authenticated;
grant execute on function public.make_staff_account(uuid) to service_role;


-- ----------------------------------------------------------------------------
-- 2. Only staff accounts hold staff roles
-- ----------------------------------------------------------------------------

create function public.staff_roles_need_staff_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.profiles where user_id = new.user_id and account_kind = 'staff') then
    raise exception 'staff roles are only for staff accounts';
  end if;
  return new;
end;
$$;

revoke all on function public.staff_roles_need_staff_account() from public, anon, authenticated;

create trigger staff_roles_need_staff_account
  before insert or update on public.staff_roles
  for each row execute function public.staff_roles_need_staff_account();

-- The server (secret key) may now give and remove roles (scripts/staff-role.mjs).
grant insert, delete on public.staff_roles to service_role;


-- ----------------------------------------------------------------------------
-- 3. Staff sessions end after 15 minutes without activity
-- ----------------------------------------------------------------------------

create table public.staff_activity (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  last_seen_at timestamptz not null default now()
);

comment on table public.staff_activity is
  'When each staff member last did something. Older than 15 minutes = logged out (checked by the server).';

alter table public.staff_activity enable row level security;
revoke all on table public.staff_activity from anon, authenticated;
-- No policies: only our server (secret key) uses it, through the two functions below.

-- After a staff member passes two-step: the clock starts.
create function public.start_staff_activity(p_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.staff_activity (user_id, last_seen_at) values (p_user_id, now())
  on conflict (user_id) do update set last_seen_at = now();
$$;

-- On every staff page or request: true (and the clock is reset) only if the
-- last activity was less than p_idle_seconds ago. In one statement, so two
-- requests at once can't both revive a session that has run out.
create function public.touch_staff_activity(p_user_id uuid, p_idle_seconds integer)
returns boolean
language sql
security definer
set search_path = ''
as $$
  with touched as (
    update public.staff_activity
       set last_seen_at = now()
     where user_id = p_user_id
       and last_seen_at > now() - make_interval(secs => p_idle_seconds)
    returning 1
  )
  select exists (select 1 from touched);
$$;

-- Log-out or time-out: the clock is removed, so the next request is refused.
create function public.end_staff_activity(p_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.staff_activity where user_id = p_user_id;
$$;

revoke all on function public.start_staff_activity(uuid) from public, anon, authenticated;
revoke all on function public.touch_staff_activity(uuid, integer) from public, anon, authenticated;
revoke all on function public.end_staff_activity(uuid) from public, anon, authenticated;
grant execute on function public.start_staff_activity(uuid) to service_role;
grant execute on function public.touch_staff_activity(uuid, integer) to service_role;
grant execute on function public.end_staff_activity(uuid) to service_role;
