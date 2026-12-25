-- =============================================================================
-- Migration 7: "Fill Your Profile" comes before the ID check (decision 19)
--
-- In simple words: Smile ID needs the customer's name when the selfie is
-- sent, so the profile (with the name) now comes BEFORE the ID photos and
-- selfie. The order of the registration steps changes from
--   goals → ID check → profile → PIN
-- to
--   goals → profile → ID check → PIN
-- (the same list as src/features/auth/accountProgress.ts).
--
-- People already part-way through sign-up:
--   - At "ID check" (goals done, no profile yet): moved to "profile", so
--     nobody skips the profile. Any ID photos they took are kept.
--   - At "profile" (ID and selfie already sent): stay at "profile". After
--     saving it they go straight to the PIN (the server sees their check
--     was already sent).
--   - Everyone else: nothing changes.
-- Nobody can skip a step: the worst case is doing one step again.
-- =============================================================================

-- The new order. Same name and signature, so every check that uses it
-- (the profiles constraint and advance_account_step) follows at once.
create or replace function public.account_step_position(p_step text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select array_position(
    array['verify-email', 'kyc-investment-goals', 'kyc-profile', 'kyc-verify-identity',
          'create-pin', 'two-factor', 'complete'],
    p_step
  );
$$;

-- People who were waiting at the ID check without a saved profile go to
-- the profile first. (A one-off fix: advance_account_step still only moves
-- forward.)
update public.profiles p
   set account_step = 'kyc-profile'
 where p.account_step = 'kyc-verify-identity'
   and not exists (
     select 1 from public.customer_details d
      where d.user_id = p.user_id and d.full_name is not null
   );
