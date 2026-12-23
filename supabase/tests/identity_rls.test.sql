-- ============================================================================
-- Test: identity tables keep each person's rows private (pgTAP)
--
-- In simple words: we make two pretend users, Kofi and Ama, inside a
-- transaction, act as each of them, and check what they can see and do.
-- Everything is undone at the end (ROLLBACK), so nothing is left behind.
--
-- Run:  npx supabase test db --remote   (online project)  or  npx supabase test db  (local)
-- Checks item 2 of the checklist in docs/3-security-owasp.md:
-- "a test that another user can't read it".
-- ============================================================================

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(15);

-- Two pretend users. The trigger from migration 2 must make their rows.
insert into auth.users (id, email, aud, role)
values ('11111111-1111-1111-1111-111111111111', 'kofi@example.test', 'authenticated', 'authenticated'),
       ('22222222-2222-2222-2222-222222222222', 'ama@example.test', 'authenticated', 'authenticated');

select is((select count(*)::int from public.profiles
           where user_id in ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222')),
          2, 'a new user gets a profile row automatically');
select is((select account_step from public.profiles where user_id = '11111111-1111-1111-1111-111111111111'),
          'verify-email', 'a new account starts at verify-email');

-- Give Kofi a PIN hash, as the server would.
update public.security_settings set pin_hash = '$argon2id$v=19$m=19456,t=2,p=1$test$test'
 where user_id = '11111111-1111-1111-1111-111111111111';

-- ── Act as Kofi ─────────────────────────────────────────────────────────
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);

select is((select count(*)::int from public.profiles), 1, 'Kofi sees only one profile');
select is((select user_id::text from public.profiles), '11111111-1111-1111-1111-111111111111', '...and it is his own');
select is((select count(*)::int from public.profiles where user_id = '22222222-2222-2222-2222-222222222222'),
          0, 'Kofi cannot read Ama''s profile');
select is((select count(*)::int from public.security_settings where user_id = '22222222-2222-2222-2222-222222222222'),
          0, 'Kofi cannot read Ama''s security settings');
select lives_ok($$ select pin_failed_attempts, pin_verified_at from public.security_settings $$,
                'Kofi can read the non-secret columns of his own security settings');
select throws_ok($$ select pin_hash from public.security_settings $$, '42501', null,
                 'Kofi cannot read a PIN hash, not even his own');

-- Writes: none allowed, whatever the row.
select throws_ok($$ update public.profiles set account_step = 'complete' $$, '42501', null,
                 'Kofi cannot move his own step forward');
select throws_ok($$ update public.security_settings set pin_failed_attempts = 0 $$, '42501', null,
                 'Kofi cannot reset his own PIN tries');
select throws_ok($$ insert into public.profiles (user_id) values (gen_random_uuid()) $$, '42501', null,
                 'Kofi cannot add profile rows');
select throws_ok($$ select public.advance_account_step('11111111-1111-1111-1111-111111111111', 'complete') $$, '42501', null,
                 'Kofi cannot call the step function');
select throws_ok($$ select * from public.record_wrong_pin('22222222-2222-2222-2222-222222222222', 5) $$, '42501', null,
                 'Kofi cannot call the PIN-tries function (so he cannot lock Ama out)');

-- ── Logged out (anon) ───────────────────────────────────────────────────
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$ select * from public.profiles $$, '42501', null, 'a logged-out visitor cannot read profiles');

-- ── As our server: the step only moves forward ──────────────────────────
reset role;
select public.advance_account_step('22222222-2222-2222-2222-222222222222', 'create-pin');
select is(public.advance_account_step('22222222-2222-2222-2222-222222222222', 'kyc-profile'),
          'create-pin', 'the step never moves back');

select * from finish();
rollback;
