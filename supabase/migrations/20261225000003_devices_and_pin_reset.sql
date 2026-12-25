-- ============================================================================
-- Migration 3: remembered devices and Forgot PIN (build step 2, part 2)
--
-- In simple words: three new columns on security_settings. No new table.
--
--   trusted_devices_reset_at  "forget my devices": every "remember this device"
--                             cookie made BEFORE this time stops working.
--   pin_reset_token_hash      after a right Forgot-PIN email code, a one-time
--   pin_reset_expires_at      pass to choose a new PIN. We keep only its
--                             SHA-256 fingerprint, valid for 10 minutes.
--
-- Security rules used here (docs/3-security-owasp.md):
--   - Users can't read or write any of the three (no column right is given
--     to them, the same as pin_hash). Only our server can, after its checks.
--   - A reset pass is all or nothing: both columns set, or both empty.
--
-- Applied with: npx supabase db push --remote   (after the founder says yes)
-- ============================================================================

alter table public.security_settings
  add column trusted_devices_reset_at timestamptz,
  add column pin_reset_token_hash     text check (pin_reset_token_hash ~ '^[0-9a-f]{64}$'),
  add column pin_reset_expires_at     timestamptz,
  add constraint security_settings_pin_reset_complete check (
    (pin_reset_token_hash is null) = (pin_reset_expires_at is null)
  );

comment on column public.security_settings.trusted_devices_reset_at is
  'Remembered-device cookies issued before this time are refused. Server-only.';
comment on column public.security_settings.pin_reset_token_hash is
  'SHA-256 of the one-time Forgot-PIN pass, never the pass itself. Server-only.';

-- Nothing to grant: the "authenticated" role reads only the columns listed in
-- migration 2, so these new ones stay hidden from users automatically.
