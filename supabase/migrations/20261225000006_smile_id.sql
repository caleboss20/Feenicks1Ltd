-- =============================================================================
-- Migration 6: Smile ID (decision 17), server side
--
-- In simple words: when Smile ID checks an ID, we keep three things on the ID
-- check: which Smile ID job it is, Smile ID's verdict (clear, attention, block,
-- error), and the one-time camera session we opened for it. Every message
-- Smile ID sends us is also kept, once, in webhook_events, so we can prove
-- what we received and never apply the same message twice.
--
-- Customers can't see any of it (no grants to app users). Staff still decide
-- every check; Smile ID's verdict helps them (automatic approval waits for
-- rules the founder and CEO agree, decision 17).
-- =============================================================================

-- ── kyc_submissions: Smile ID's side of a check ─────────────────────────────
-- provider / provider_reference (the Smile ID job id) / provider_result exist
-- since migration 4.
alter table public.kyc_submissions
  add column provider_status            text        check (provider_status in ('processing', 'clear', 'attention', 'block', 'error')),
  add column provider_reason            text        check (char_length(provider_reason) <= 100),
  add column provider_checked_at        timestamptz,
  -- The camera session: a fingerprint (SHA-256) of the token we minted, never
  -- the token itself, when it stops working, and when the customer agreed.
  add column provider_session_hash      text        check (provider_session_hash ~ '^[0-9a-f]{64}$'),
  add column provider_session_expires_at timestamptz,
  add column provider_consent_at        timestamptz,
  add constraint kyc_submissions_job_id_format
    check (provider <> 'smileid' or provider_reference is null or provider_reference ~ '^job_[0-9a-z]{26}$');

-- One Smile ID job belongs to exactly one check (the webhook finds the check by it).
create unique index kyc_submissions_provider_job
  on public.kyc_submissions (provider, provider_reference)
  where provider_reference is not null;

-- App users keep their column grant from migration 4 (status, dates, rejection
-- reason). The new columns are NOT granted, so customers never see them.

-- ── webhook_events: every message a provider sent us ────────────────────────
create table public.webhook_events (
  id           bigint      generated always as identity primary key,
  provider     text        not null check (provider in ('smileid')),
  -- What makes a message "the same one again": for Smile ID, job id + status.
  event_key    text        not null check (char_length(event_key) between 1 and 200),
  -- The message as received (only messages whose signature was right are kept).
  payload      jsonb       not null,
  received_at  timestamptz not null default now(),
  processed_at timestamptz,
  outcome      text        check (char_length(outcome) <= 200),
  unique (provider, event_key)
);

alter table public.webhook_events enable row level security;
revoke all on table public.webhook_events from anon, authenticated;
-- No policies: no app user can read or write it. Only our server's key, below.

grant select, insert, update on public.webhook_events to service_role;
grant usage on sequence public.webhook_events_id_seq to service_role;

-- Our server already has select, insert, update, delete on kyc_submissions
-- (migration 5), which covers the new columns.
